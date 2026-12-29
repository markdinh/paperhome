#!/usr/bin/env python3
"""Prepare an unsigned, configured app directory without modifying the source."""
import argparse
import ipaddress
import json
import re
import shutil
from pathlib import Path
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parent.parent
APP_FILES = ("index.html", "config.xml", "settings.js", "battery.js",
             "clock.js", "prediction.js", "sleep.js", "cache.js")

def validate_host(host):
    try:
        return str(ipaddress.IPv4Address(host))
    except ValueError:
        pass
    if re.fullmatch(r"[0-9.]+", host):
        raise ValueError("Invalid IPv4 address")
    if len(host) > 253 or not all(
        re.fullmatch(r"[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?", part)
        for part in host.split(".")
    ):
        raise ValueError("Use a hostname or IPv4 address (without scheme or port)")
    return host

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("host")
    parser.add_argument("--telemetry-port", type=int, default=8088)
    parser.add_argument("--dashboard-port", type=int, default=8080)
    parser.add_argument("--output", type=Path, default=ROOT / "build" / "app")
    args = parser.parse_args()
    try:
        host = validate_host(args.host.strip())
    except ValueError as exc:
        parser.error(str(exc))
    for port in (args.telemetry_port, args.dashboard_port):
        if not 1 <= port <= 65535:
            parser.error("Ports must be between 1 and 65535")
    output = args.output.resolve()
    if output == ROOT or output in ROOT.parents:
        parser.error("Choose a separate output directory")
    if output.exists():
        parser.error("Output already exists; choose a new directory")
    telemetry = f"http://{host}:{args.telemetry_port}"
    dashboard = f"http://{host}:{args.dashboard_port}"
    config = {"telemetryUrl": telemetry,
              "dashboardUrl": dashboard + "/display/selected.png"}
    xml = (ROOT / "config.xml").read_text()
    access = "\n    ".join(
        f'<access origin="{escape(origin)}" subdomains="false"/>'
        for origin in dict.fromkeys([telemetry, dashboard])
    )
    xml = re.sub(r"\s*<access\b[^>]*/>", "", xml)
    xml = xml.replace("</widget>", "    " + access + "\n</widget>")
    output.mkdir(parents=True)
    for name in APP_FILES:
        if name == "config.xml":
            (output / name).write_text(xml)
        elif name == "settings.js":
            (output / name).write_text("var PAPERHOME_CONFIG = " +
                                       json.dumps(config, indent=4) + ";\n")
        else:
            (output / name).write_bytes((ROOT / name).read_bytes())
    # Third-party license and notices travel with every package.
    shutil.copytree(ROOT / "notices", output / "notices")
    print("Unsigned application:", output)
    print("Telemetry:", telemetry)
    print("Dashboard:", dashboard)

if __name__ == "__main__":
    main()
