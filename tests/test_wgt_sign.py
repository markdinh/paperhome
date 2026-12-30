"""wgt_sign.py round trip with throwaway self-signed certificates (no Samsung keys)."""
import datetime
import importlib.util
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
try:
    import lxml  # noqa: F401
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import rsa
    from cryptography.hazmat.primitives.serialization import pkcs12
    from cryptography.x509.oid import NameOID
    HAVE = True
except ImportError:
    HAVE = False

PASSWORD = "throwaway-test-password"


def p12(path, name):
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    subject = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, name)])
    now = datetime.datetime.now(datetime.timezone.utc)
    cert = (x509.CertificateBuilder().subject_name(subject).issuer_name(subject).public_key(key.public_key())
            .serial_number(x509.random_serial_number()).not_valid_before(now)
            .not_valid_after(now + datetime.timedelta(days=1)).sign(key, hashes.SHA256()))
    path.write_bytes(pkcs12.serialize_key_and_certificates(
        name.encode(), key, cert, None, serialization.BestAvailableEncryption(PASSWORD.encode())))


@unittest.skipUnless(HAVE, "needs lxml and cryptography")
class WgtSignTest(unittest.TestCase):
    def setUp(self):
        spec = importlib.util.spec_from_file_location("wgt_sign", ROOT / "tools/wgt_sign.py")
        self.tool = importlib.util.module_from_spec(spec); spec.loader.exec_module(self.tool)
        self.tmp = Path(tempfile.mkdtemp()); self.addCleanup(lambda: __import__("shutil").rmtree(self.tmp))
        app = self.tmp / "app"; (app / "css").mkdir(parents=True)
        (app / "config.xml").write_text("<widget/>"); (app / "index.html").write_text("<p>hi</p>")
        (app / "css" / "a b.css").write_text("p{}")          # space in a name is URI-escaped
        (app / ".hidden").write_text("skip me")
        p12(self.tmp / "author.p12", "Test Author"); p12(self.tmp / "dist.p12", "Test Distributor")
        self.out = self.tmp / "app.wgt"
        with patch("getpass.getpass", return_value=PASSWORD), patch("sys.stdout"):
            self.tool.cmd_sign(type("A", (), dict(app=app, out=self.out, author=self.tmp / "author.p12",
                                                   distributor=self.tmp / "dist.p12")))

    def verify(self, package):
        return subprocess.run([sys.executable, ROOT / "tools/wgt_sign.py", "verify", package],
                              capture_output=True, text=True)

    def test_round_trip_verifies_and_skips_hidden_files(self):
        result = self.verify(self.out)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(result.stdout.count(": OK"), 2)
        names = zipfile.ZipFile(self.out).namelist()
        self.assertEqual(sorted(names), ["author-signature.xml", "config.xml", "css/a b.css", "index.html", "signature1.xml"])
        self.assertIn(b'URI="css/a%20b.css"', zipfile.ZipFile(self.out).read("author-signature.xml"))

    def test_tampered_file_fails(self):
        bad = self.tmp / "bad.wgt"
        with zipfile.ZipFile(self.out) as src, zipfile.ZipFile(bad, "w") as dst:
            for n in src.namelist():
                dst.writestr(n, b"<p>changed</p>" if n == "index.html" else src.read(n))
        result = self.verify(bad)
        self.assertEqual(result.returncode, 1)
        self.assertIn("digest mismatch for index.html", result.stdout)

    def test_refuses_to_overwrite_output(self):
        with self.assertRaises(SystemExit):
            self.tool.cmd_sign(type("A", (), dict(app=self.tmp / "app", out=self.out, author="", distributor="")))


if __name__ == "__main__":
    unittest.main()
