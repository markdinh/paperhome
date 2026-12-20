#!/usr/bin/env python3
import argparse
import shutil
from pathlib import Path
import xml.etree.ElementTree as ET
from zipfile import ZipFile

parser = argparse.ArgumentParser(
    description="Prepare Samsung SSSP deployment"
)
parser.add_argument("wgt", type=Path)
parser.add_argument("--revision", type=int, required=True)
parser.add_argument("--output", type=Path,
                    default=Path("dist"))
args = parser.parse_args()

if args.revision < 1:
    parser.error("Revision must be positive")

with ZipFile(args.wgt) as z:
    names = set(z.namelist())
    required = {
        "config.xml", "index.html",
        "author-signature.xml", "signature1.xml"
    }
    if not required.issubset(names):
        parser.error("Missing application or signature files")

args.output.mkdir(parents=True, exist_ok=True)

target = args.output / "PaperHomeDiagnostics.wgt"
if args.wgt.resolve() != target.resolve():
    shutil.copy2(args.wgt, target)

root = ET.Element("widget")

for key, value in [
    ("ver", str(args.revision)),
    ("size", str(target.stat().st_size)),
    ("widgetname", "PaperHomeDiagnostics"),
    ("webtype", "tizen")
]:
    ET.SubElement(root, key).text = value

ET.indent(root, space="    ")
ET.ElementTree(root).write(
    args.output / "sssp_config.xml",
    encoding="UTF-8",
    xml_declaration=True
)

print("Deployment prepared:", args.output)
print("Package bytes:", target.stat().st_size)
print("Deployment revision:", args.revision)
