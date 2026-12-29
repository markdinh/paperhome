"""Optional browser exercise of the offline image cache (cache.js).

Ported from the 0.4.19 cache check. It needs Playwright and a local Chrome or
Chromium, so it only runs when PAPERHOME_BROWSER_TESTS=1:

    PAPERHOME_BROWSER_TESTS=1 python3 -m unittest tests.test_cache_browser -v

Set PAPERHOME_BROWSER_CHANNEL (default "chrome") to "" to use Playwright's
bundled Chromium. Images are synthetic and generated in memory.
"""
import os
import struct
import unittest
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ENABLED = os.environ.get("PAPERHOME_BROWSER_TESTS") == "1"


def synthetic_png(width, height):
    """Return an 8-bit grayscale PNG with a striped pattern (well over 1,000 bytes)."""
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)
    rows = bytearray()
    for y in range(height):
        rows.append(0)
        rows.extend(((x * 7 + y * 13) % 251 for x in range(width)))
    header = struct.pack(">IIBBBBB", width, height, 8, 0, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(bytes(rows), 6)) + chunk(b"IEND", b"")


@unittest.skipUnless(ENABLED, "set PAPERHOME_BROWSER_TESTS=1 to run the browser cache test")
class BrowserCacheTest(unittest.TestCase):
    def test_cache_restore_recovery_and_layout_isolation(self):
        from playwright.sync_api import sync_playwright

        portrait, landscape = synthetic_png(1440, 2560), synthetic_png(2560, 1440)
        html = (ROOT / "index.html").read_text().split("state.starts++;")[0]
        html = html.replace('<script src="$WEBAPIS/webapis/webapis.js"></script>', "")
        html += """window.messages=[]; log=m=>messages.push(m); clockCheck=()=>{};
window.run=()=>new Promise(done=>download(3,done));
</script>"""
        current = {"image": portrait, "layout": "main-portrait"}
        channel = os.environ.get("PAPERHOME_BROWSER_CHANNEL", "chrome") or None
        with sync_playwright() as driver:
            browser = driver.chromium.launch(channel=channel) if channel else driver.chromium.launch()
            page = browser.new_page()
            errors = []
            page.on("pageerror", lambda err: errors.append(str(err)))

            def route(req):
                url = req.request.url
                if url == "http://localhost/":
                    req.fulfill(body=html, content_type="text/html")
                elif url.startswith("http://localhost/") and url.endswith(".js"):
                    req.fulfill(path=ROOT / url.split("/")[-1], content_type="text/javascript")
                elif "/display/selected.png?" in url:
                    req.fulfill(body=current["image"], content_type="image/png", headers={
                        "Access-Control-Allow-Origin": "*",
                        "Access-Control-Expose-Headers": "X-PaperHome-Layout",
                        "X-PaperHome-Layout": current["layout"]})
                else:
                    req.abort()

            page.route("**/*", route)
            page.set_default_timeout(6000)

            def boot():
                page.goto("http://localhost/")
                page.evaluate("restoreImage()")

            def send():
                page.evaluate("messages.length=0")
                self.assertTrue(page.evaluate("run()"))
                page.wait_for_function('messages.some(m=>m.startsWith("Dashboard cached locally"))')

            def width():
                return page.evaluate("document.querySelector('#dashboard').naturalWidth")

            # A large PNG persists and is restored after reload.
            boot()
            self.assertEqual(width(), 0)
            send()
            boot()
            self.assertEqual(width(), 1440)

            # An interrupted replacement keeps the last good frame.
            page.evaluate("""() => {
                const put=IDBObjectStore.prototype.put;
                IDBObjectStore.prototype.put=function(value,key){
                    const r=put.call(this,value,key);
                    if(key==='active')this.transaction.abort();
                    return r;
                };
            }""")
            current["image"] = landscape
            self.assertTrue(page.evaluate("run()"))
            page.wait_for_function('messages.some(m=>m.startsWith("WARNING: Image cache failed"))')
            boot()
            self.assertEqual(width(), 1440)

            # An invalid network image is rejected; a corrupt current slot is recovered.
            current["image"] = b"bad" * 2000
            self.assertFalse(page.evaluate("run()"))
            self.assertEqual(width(), 1440)
            current["image"] = landscape
            send()  # same layout key: exercises same-layout history
            boot()
            self.assertEqual(width(), 2560)
            page.evaluate("""async () => {
              const db=await openFrames(), active=await readFrame(db,'active');
              const tx=db.transaction('images','readwrite');
              tx.objectStore('images').put(new ArrayBuffer(32),active.slot);
              await new Promise(r=>tx.oncomplete=r);
              db.close()
            }""")
            boot()
            self.assertEqual(width(), 1440)

            # A new layout gets its own history, and a live image wins over a slow restore.
            current["layout"] = "guest-landscape"
            send()
            boot()
            self.assertEqual(width(), 2560)
            self.assertTrue(page.evaluate("""async () => {
                const db=await openFrames(), a=await readFrame(db,'active');
                return !await readFrame(db,a.slot==='b'?'a':'b')
            }"""))
            page.evaluate("""() => {
              const fn=readFrame;
              readFrame=async function(db,k){await new Promise(r=>setTimeout(r,300));return fn(db,k)};
              window.slow=restoreImage()
            }""")
            current["image"], current["layout"] = portrait, "guest-portrait"
            send()
            page.evaluate("slow")
            self.assertEqual(width(), 1440)
            self.assertEqual(errors, [])
            browser.close()


if __name__ == "__main__":
    unittest.main()
