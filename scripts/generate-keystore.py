#!/usr/bin/env python3
"""Gera a chave de assinatura do APK de forma determinística a partir da
senha guardada como segredo (ANDROID_KEYSTORE_PASSWORD).

A mesma senha sempre produz a mesma chave e o mesmo certificado, então a
assinatura do APK é estável entre compilações sem precisar guardar o
arquivo da chave em segredo longo. Sem a senha, a chave não pode ser
reproduzida.
"""
import hashlib
import os
import subprocess
import sys
import tempfile

E = 65537


def expand(seed: bytes, nbytes: int) -> bytes:
    out = b""
    counter = 0
    while len(out) < nbytes:
        out += hashlib.sha256(seed + counter.to_bytes(4, "big")).digest()
        counter += 1
    return out[:nbytes]


def is_probable_prime(n: int) -> bool:
    small = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47]
    for p in small:
        if n % p == 0:
            return n == p
    d, r = n - 1, 0
    while d % 2 == 0:
        d //= 2
        r += 1
    for a in small:
        x = pow(a, d, n)
        if x in (1, n - 1):
            continue
        for _ in range(r - 1):
            x = x * x % n
            if x == n - 1:
                break
        else:
            return False
    return True


def gen_prime(seed: bytes) -> int:
    raw = bytearray(expand(seed, 128))
    raw[0] |= 0xC0  # garante módulo de 2048 bits
    raw[-1] |= 1
    n = int.from_bytes(raw, "big")
    while not is_probable_prime(n) or (n - 1) % E == 0:
        n += 2
    return n


def der_len(n: int) -> bytes:
    if n < 128:
        return bytes([n])
    b = n.to_bytes((n.bit_length() + 7) // 8, "big")
    return bytes([0x80 | len(b)]) + b


def tlv(tag: int, content: bytes) -> bytes:
    return bytes([tag]) + der_len(len(content)) + content


def der_int(n: int) -> bytes:
    b = n.to_bytes(max(1, (n.bit_length() + 7) // 8), "big")
    if b[0] & 0x80:
        b = b"\x00" + b
    return tlv(0x02, b)


def der_seq(*items: bytes) -> bytes:
    return tlv(0x30, b"".join(items))


def der_oid(arcs) -> bytes:
    out = bytes([arcs[0] * 40 + arcs[1]])
    for arc in arcs[2:]:
        stack = [arc & 0x7F]
        arc >>= 7
        while arc:
            stack.append(0x80 | (arc & 0x7F))
            arc >>= 7
        out += bytes(reversed(stack))
    return tlv(0x06, out)


def pem(label: str, der: bytes) -> str:
    import base64

    body = base64.encodebytes(der).decode()
    return f"-----BEGIN {label}-----\n{body}-----END {label}-----\n"


def main() -> int:
    password = os.environ.get("ANDROID_KEYSTORE_PASSWORD", "")
    out_path = sys.argv[1] if len(sys.argv) > 1 else "scriptor-release.p12"
    if not password:
        print("ANDROID_KEYSTORE_PASSWORD ausente", file=sys.stderr)
        return 1
    seed = ("scriptor-signing-v1:" + password).encode()
    p = gen_prime(seed + b":p")
    q = gen_prime(seed + b":q")
    if p == q:
        q = gen_prime(seed + b":q2")
    n = p * q
    phi = (p - 1) * (q - 1)
    d = pow(E, -1, phi)
    key_der = der_seq(
        der_int(0), der_int(n), der_int(E), der_int(d), der_int(p), der_int(q),
        der_int(d % (p - 1)), der_int(d % (q - 1)), der_int(pow(q, -1, p)),
    )
    # Certificado autoassinado determinístico (datas e serial fixos).
    alg = der_seq(der_oid([1, 2, 840, 113549, 1, 1, 11]), tlv(0x05, b""))
    name = der_seq(tlv(0x31, der_seq(der_oid([2, 5, 4, 3]), tlv(0x0C, b"Scriptor"))))
    validity = der_seq(tlv(0x17, b"260101000000Z"), tlv(0x17, b"560101000000Z"))
    spki = der_seq(
        der_seq(der_oid([1, 2, 840, 113549, 1, 1, 1]), tlv(0x05, b"")),
        tlv(0x03, b"\x00" + der_seq(der_int(n), der_int(E))),
    )
    tbs = der_seq(
        tlv(0xA0, der_int(2)), der_int(1), alg, name, validity, name, spki,
    )
    digest = hashlib.sha256(tbs).digest()
    digest_info = der_seq(
        der_seq(der_oid([2, 16, 840, 1, 101, 3, 4, 2, 1]), tlv(0x05, b"")),
        tlv(0x04, digest),
    )
    k = (n.bit_length() + 7) // 8
    padded = b"\x00\x01" + b"\xff" * (k - len(digest_info) - 3) + b"\x00" + digest_info
    signature = pow(int.from_bytes(padded, "big"), d, n).to_bytes(k, "big")
    cert_der = der_seq(tbs, alg, tlv(0x03, b"\x00" + signature))

    with tempfile.TemporaryDirectory() as tmp:
        key_pem = os.path.join(tmp, "key.pem")
        cert_pem = os.path.join(tmp, "cert.pem")
        with open(key_pem, "w") as f:
            f.write(pem("RSA PRIVATE KEY", key_der))
        with open(cert_pem, "w") as f:
            f.write(pem("CERTIFICATE", cert_der))
        subprocess.run(
            ["openssl", "pkcs12", "-export", "-legacy", "-inkey", key_pem,
             "-in", cert_pem, "-name", "scriptor", "-out", out_path,
             "-passout", "pass:" + password],
            check=True,
        )
        fp = subprocess.run(
            ["openssl", "x509", "-in", cert_pem, "-noout", "-fingerprint", "-sha1"],
            check=True, capture_output=True, text=True,
        ).stdout.strip()
    print(fp)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
