import json
import re
import socket
import struct
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
APP_FILES = ("index.html", "config.xml", "settings.js", "battery.js",
             "clock.js", "prediction.js", "sleep.js", "cache.js")

def run(*args):
    return subprocess.run([sys.executable, *map(str, args)], cwd=ROOT,
                          capture_output=True, text=True)

class ToolsTest(unittest.TestCase):
    def test_configure_isolates_private_config(self):
        original = {f: (ROOT / f).read_bytes() for f in APP_FILES}
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / "app"
            result = run("tools/configure.py", "example.test", "--telemetry-port",
                         1234, "--dashboard-port", 5678, "--output", target)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual({p.name for p in target.iterdir()}, set(APP_FILES) | {"notices"})
            for notice in (ROOT / "notices").iterdir():
                self.assertEqual((target / "notices" / notice.name).read_bytes(), notice.read_bytes())
            xml = ET.parse(target / "config.xml")
            origins = {p.attrib["origin"] for p in
                       xml.findall("{http://www.w3.org/ns/widgets}access")}
            self.assertEqual(origins, {"http://example.test:1234", "http://example.test:5678"})
            config = json.loads((target / "settings.js").read_text().split("=", 1)[1].strip().rstrip(";"))
            self.assertEqual(config["dashboardUrl"], "http://example.test:5678/display/selected.png")
            self.assertEqual(config["telemetryUrl"], "http://example.test:1234")
            self.assertNotEqual(run("tools/configure.py", "example.test", "--output", target).returncode, 0)
            self.assertFalse((Path(tmp) / "bad").exists())
            self.assertNotEqual(run("tools/configure.py", "http://example.test", "--output", Path(tmp) / "bad").returncode, 0)
            self.assertNotEqual(run("tools/configure.py", "999.999.1.2", "--output", Path(tmp) / "bad").returncode, 0)
            self.assertNotEqual(run("tools/configure.py", "example.test", "--dashboard-port", 0,
                                    "--output", Path(tmp) / "bad").returncode, 0)
        self.assertEqual(original, {f: (ROOT / f).read_bytes() for f in APP_FILES})

    def test_deployment_metadata(self):
        with tempfile.TemporaryDirectory() as tmp:
            package = Path(tmp) / "fixture.wgt"
            with zipfile.ZipFile(package, "w") as z:
                for name in APP_FILES:
                    z.write(ROOT / name, name)
                # Structural fixture only; these are not real signatures.
                for name in ("author-signature.xml", "signature1.xml"):
                    z.writestr(name, "<fixture/>")
            dist = Path(tmp) / "dist"
            result = run("tools/deployment.py", package, "--revision", 7, "--output", dist)
            self.assertEqual(result.returncode, 0, result.stderr)
            root = ET.parse(dist / "sssp_config.xml").getroot()
            self.assertEqual(root.findtext("ver"), "7")
            self.assertEqual(root.findtext("size"), str(package.stat().st_size))
            self.assertEqual(root.findtext("widgetname"), "PaperHomeDiagnostics")
            self.assertEqual(root.findtext("webtype"), "tizen")
            self.assertEqual((dist / "PaperHomeDiagnostics.wgt").read_bytes(), package.read_bytes())
            self.assertNotEqual(run("tools/deployment.py", package, "--revision", 0,
                                    "--output", dist).returncode, 0)
            unsigned = Path(tmp) / "unsigned.wgt"
            with zipfile.ZipFile(unsigned, "w") as z:
                z.writestr("config.xml", "<widget/>")
            self.assertNotEqual(run("tools/deployment.py", unsigned, "--revision", 1,
                                    "--output", dist).returncode, 0)

    def test_build_includes_every_loaded_script(self):
        html = (ROOT / "index.html").read_text()
        loaded = {src for src in re.findall(r'<script\b[^>]*\bsrc="([^"]+)"', html, re.I)
                  if not src.startswith("$")}
        self.assertTrue(loaded)
        self.assertLessEqual(loaded, set(APP_FILES))
        manifest = ET.parse(ROOT / "config.xml").getroot().get("version")
        self.assertEqual(re.search(r'var VERSION = "([^"]+)"', html).group(1), manifest)

    def test_manifest_and_scripts(self):
        ET.parse(ROOT / "config.xml")
        for script in ROOT.glob("*.js"):
            subprocess.run(["node", "--check", str(script)], check=True)
        with tempfile.TemporaryDirectory() as tmp:
            for i, script in enumerate(re.findall(r"<script\b[^>]*>(.*?)</script>",
                                                   (ROOT / "index.html").read_text(), re.S | re.I)):
                if script.strip():
                    file = Path(tmp) / f"inline-{i}.js"
                    file.write_text(script)
                    subprocess.run(["node", "--check", str(file)], check=True)

    def test_demo_server(self):
        def chunk(kind, payload):
            return struct.pack(">I", len(payload)) + kind + payload + struct.pack(">I", zlib.crc32(kind + payload))
        with tempfile.TemporaryDirectory() as tmp:
            png = Path(tmp) / "image.png"
            # Generate a valid, non-private grayscale PNG (large enough for client).
            w, h = 1440, 2560
            image = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w,h,8,0,0,0,0))
            image += chunk(b"IDAT", zlib.compress((b"\x00" + b"\xff" * w) * h)) + chunk(b"IEND", b"")
            png.write_bytes(image)
            with socket.socket() as sock:
                sock.bind(("127.0.0.1", 0))
                port = sock.getsockname()[1]
            proc = subprocess.Popen([sys.executable, str(ROOT/"tools/demo_server.py"), str(png),
                                     "--port", str(port)], stdout=subprocess.DEVNULL,
                                    stderr=subprocess.DEVNULL)
            try:
                url = f"http://127.0.0.1:{port}"
                for i in range(50):
                    try:
                        with urllib.request.urlopen(url+"/display/selected.png", timeout=1) as response:
                            self.assertEqual(response.read(), image)
                            self.assertTrue(response.headers["Date"])
                            self.assertEqual(response.headers["Cache-Control"], "no-store")
                        break
                    except OSError:
                        time.sleep(.05)
                else:
                    self.fail("Demo server did not launch")
                with urllib.request.urlopen(urllib.request.Request(url+"/display/selected.png", method="HEAD")) as response:
                    self.assertEqual(response.status, 200)
                    self.assertEqual(response.read(), b"")
                with urllib.request.urlopen(url+"/diagnostic?event=test") as response:
                    self.assertEqual(response.status, 200)
                batch = urllib.request.Request(url+"/diagnostic-batch", method="POST",
                                               data=json.dumps(["line 1", "line 2"]).encode())
                with urllib.request.urlopen(batch) as response:
                    self.assertEqual(response.status, 204)
                bad = urllib.request.Request(url+"/diagnostic-batch", method="POST", data=b'{"a":1}')
                with self.assertRaises(urllib.error.HTTPError) as error:
                    urllib.request.urlopen(bad)
                self.assertEqual(error.exception.code, 400)
                error.exception.close()
                with urllib.request.urlopen(url+"/display/manual") as response:
                    self.assertEqual(json.load(response), {"enabled": False})
            finally:
                proc.terminate()
                proc.wait(timeout=5)

if __name__ == "__main__":
    unittest.main()
