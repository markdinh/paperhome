#!/usr/bin/env python3
"""Minimal static-image backend for development on a trusted network."""
import argparse
import struct
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("image", type=Path, help="1440x2560 or 2560x1440 PNG")
    p.add_argument("--bind", default="127.0.0.1")
    p.add_argument("--port", type=int, default=8080)
    args = p.parse_args()
    image = args.image.read_bytes()
    if len(image) < 1000 or image[:8] != b"\x89PNG\r\n\x1a\n" or image[12:16] != b"IHDR":
        p.error("Provide a valid PNG of at least 1,000 bytes")
    if struct.unpack(">II", image[16:24]) not in {(1440, 2560), (2560, 1440)}:
        p.error("PNG must be 1440x2560 or 2560x1440")

    class Handler(BaseHTTPRequestHandler):
        def respond(self, status, body=b"", media="text/plain"):
            self.send_response(status)
            self.send_header("Content-Type", media)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            # This deliberately serves non-private demo data only.
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Expose-Headers", "Date, Age, X-PaperHome-Layout, X-PaperHome-Wakes")
            self.end_headers()
            if self.command != "HEAD" and body:
                self.wfile.write(body)

        def do_GET(self):
            path = urlsplit(self.path).path
            if path == "/display/selected.png":
                self.respond(200, image, "image/png")
            elif path == "/diagnostic":
                # Acknowledge without storing diagnostic messages.
                self.respond(204)
            elif path == "/display/manual":
                self.respond(200, b'{"enabled":false}', "application/json")
            else:
                self.respond(404, b"Not found")

        do_HEAD = do_GET

        def log_message(self, fmt, *args):
            # Do not print telemetry query strings or client addresses.
            pass

    print(f"Serving static demo image on {args.bind}:{args.port}", flush=True)
    with ThreadingHTTPServer((args.bind, args.port), Handler) as server:
        server.serve_forever()

if __name__ == "__main__":
    main()
