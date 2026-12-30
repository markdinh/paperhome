#!/usr/bin/env python3
"""Sign or verify a Tizen widget (.wgt) in the Tizen Studio format (RSA-SHA512).

  verify PACKAGE.wgt
  sign APP_DIR OUT.wgt --author author.p12 --distributor distributor.p12

Passwords are asked for on the terminal and never stored or printed.
"""
import argparse, base64, getpass, hashlib, io, sys, zipfile
from pathlib import Path
from urllib.parse import quote, unquote
from lxml import etree
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding
from cryptography.hazmat.primitives.serialization import pkcs12
from cryptography import x509

DS = "http://www.w3.org/2000/09/xmldsig#"
SIGNATURES = ("author-signature.xml", "signature1.xml", "signature2.xml")

def b64(data, lead=False):
    text = base64.b64encode(data).decode()
    lines = "\n".join(text[i:i + 76] for i in range(0, len(text), 76))
    return f"\n{lines}\n" if lead else lines

def prop(sig_id):
    role = "author" if sig_id == "AuthorSignature" else "distributor"
    return (f'<Object Id="prop"><SignatureProperties xmlns:dsp="http://www.w3.org/2009/xmldsig-properties">'
            f'<SignatureProperty Id="profile" Target="#{sig_id}"><dsp:Profile URI="http://www.w3.org/ns/widgets-digsig#profile"></dsp:Profile></SignatureProperty>'
            f'<SignatureProperty Id="role" Target="#{sig_id}"><dsp:Role URI="http://www.w3.org/ns/widgets-digsig#role-{role}"></dsp:Role></SignatureProperty>'
            f'<SignatureProperty Id="identifier" Target="#{sig_id}"><dsp:Identifier></dsp:Identifier></SignatureProperty>'
            f'</SignatureProperties></Object>')

def prop_digest(sig_id):
    # Samsung's signers hash the Object text with the inherited namespace added
    # (matches Tizen Studio packages and the VS Code extension's fixed digest).
    text = prop(sig_id).replace('<Object Id="prop">', f'<Object xmlns="{DS}" Id="prop">', 1)
    return hashlib.sha512(text.encode()).digest()

def reference(uri, digest):
    transform = ('<Transforms>\n<Transform Algorithm="http://www.w3.org/2006/12/xml-c14n11"></Transform>\n</Transforms>\n'
                 if uri == "#prop" else "")
    return (f'<Reference URI="{uri}">\n{transform}'
            '<DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha512"></DigestMethod>\n'
            f'<DigestValue>{b64(digest)}</DigestValue>\n</Reference>\n')

def signed_info(refs):
    return ('<SignedInfo>\n<CanonicalizationMethod Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"></CanonicalizationMethod>\n'
            '<SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#rsa-sha512"></SignatureMethod>\n'
            + "".join(reference(u, d) for u, d in refs) + '</SignedInfo>\n')

def canonical_signed_info(info):
    doc = etree.fromstring(f'<Signature xmlns="{DS}">{info}</Signature>'.encode())
    return etree.tostring(doc[0], method="c14n", exclusive=True)

def document(sig_id, info, value, certs):
    keyinfo = "".join(f"<X509Certificate>{b64(c, lead=True)}</X509Certificate>\n" for c in certs)
    return (f'<Signature xmlns="{DS}" Id="{sig_id}">\n{info}<SignatureValue>{b64(value, lead=True)}</SignatureValue>\n'
            f"<KeyInfo>\n<X509Data>\n{keyinfo}</X509Data>\n</KeyInfo>\n{prop(sig_id)}\n</Signature>")

def covered(files, sig_id):
    skip = SIGNATURES if sig_id == "AuthorSignature" else SIGNATURES[1:]
    return sorted(n for n in files if n not in skip)

def build(files, sig_id, key, certs):
    refs = [(quote(n, safe="/"), hashlib.sha512(files[n]).digest()) for n in covered(files, sig_id)]
    refs.append(("#prop", prop_digest(sig_id)))
    info = signed_info(refs)
    value = key.sign(canonical_signed_info(info), padding.PKCS1v15(), hashes.SHA512())
    return document(sig_id, info, value, certs).encode()

def verify_one(files, name):
    xml = files[name]
    root = etree.fromstring(xml)
    ns = {"d": DS}
    sig_id = root.get("Id")
    info_el = root.find("d:SignedInfo", ns)
    uris = []
    for ref in info_el.findall("d:Reference", ns):
        uri, digest = ref.get("URI"), base64.b64decode(ref.findtext("d:DigestValue", namespaces=ns))
        expected = prop_digest(sig_id) if uri == "#prop" else hashlib.sha512(files[unquote(uri)]).digest()
        if digest != expected:
            return f"{name}: digest mismatch for {uri}"
        uris.append(uri)
    missing = set(covered(files, sig_id)) - {unquote(u) for u in uris}
    if missing:
        return f"{name}: files not covered {sorted(missing)}"
    certs = [base64.b64decode(c.text) for c in root.iter(f"{{{DS}}}X509Certificate")]
    value = base64.b64decode(root.findtext("d:SignatureValue", namespaces=ns))
    x509.load_der_x509_certificate(certs[0]).public_key().verify(
        value, etree.tostring(info_el, method="c14n", exclusive=True), padding.PKCS1v15(), hashes.SHA512())
    # Our generator must reproduce the file exactly, so signing uses the proven layout.
    text = xml.decode()
    info = text[text.index("<SignedInfo>"):text.index("</SignedInfo>\n") + len("</SignedInfo>\n")]
    if document(sig_id, info, value, certs).encode() != xml:
        return f"{name}: valid, but layout differs from this tool's output"
    return f"{name}: OK ({len(uris) - 1} files, signer cert {hashlib.sha256(certs[0]).hexdigest()[:12]})"

def read(package):
    with zipfile.ZipFile(package) as z:
        return {n: z.read(n) for n in z.namelist() if not n.endswith("/")}

def cmd_verify(a):
    files = read(a.package)
    results = [verify_one(files, n) for n in ("author-signature.xml", "signature1.xml") if n in files]
    print("\n".join(results) or "no signatures")
    return 0 if results and all(": OK" in r for r in results) else 1

def load(path, label):
    data = Path(path).read_bytes()
    key, cert, extra = pkcs12.load_key_and_certificates(data, getpass.getpass(f"{label} certificate password: ").encode())
    return key, [cert.public_bytes(serialization.Encoding.DER)] + [c.public_bytes(serialization.Encoding.DER) for c in extra or []]

def cmd_sign(a):
    app, out = Path(a.app), Path(a.out)
    if out.exists():
        sys.exit("Output exists; choose a new file")
    files = {str(p.relative_to(app)).replace("\\", "/"): p.read_bytes() for p in sorted(app.rglob("*"))
             if p.is_file() and not any(part.startswith(".") for part in p.relative_to(app).parts)}
    for n in SIGNATURES:
        files.pop(n, None)
    author = load(a.author, "Author")
    distributor = load(a.distributor, "Distributor")
    files["author-signature.xml"] = build(files, "AuthorSignature", *author)
    files["signature1.xml"] = build(files, "DistributorSignature", *distributor)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for n in sorted(files):
            z.writestr(n, files[n])
    out.write_bytes(buf.getvalue())
    print(f"Wrote {out} ({out.stat().st_size} bytes)")
    print("\n".join(verify_one(files, n) for n in ("author-signature.xml", "signature1.xml")))

def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    v = sub.add_parser("verify"); v.add_argument("package"); v.set_defaults(fn=cmd_verify)
    s = sub.add_parser("sign"); s.add_argument("app"); s.add_argument("out")
    s.add_argument("--author", required=True); s.add_argument("--distributor", required=True); s.set_defaults(fn=cmd_sign)
    a = p.parse_args()
    sys.exit(a.fn(a))

if __name__ == "__main__":
    main()
