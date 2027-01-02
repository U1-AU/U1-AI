"""Verify a single artifact SHA-256 manifest; support Windows CRLF and UTF-8 BOM."""
import hashlib
import pathlib
import re
import sys
import tempfile
import unittest


def verify(file: pathlib.Path, manifest: pathlib.Path) -> str:
    if not file.is_file() or file.is_symlink() or not manifest.is_file() or manifest.is_symlink():
        raise ValueError("Expected regular artifact and checksum files")
    if manifest.stat().st_size > 1024:
        raise ValueError("Checksum manifest too large")
    # PowerShell Set-Content writes a single SHA-256 followed by Windows CRLF.
    # GNU sha256sum adds the basename separated by whitespace. Accept just
    # these unambiguous forms, never a mismatched basename or extra entries.
    lines = manifest.read_text(encoding="utf-8-sig").splitlines()
    if len(lines) != 1:
        raise ValueError("Checksum manifest must contain exactly one entry")
    match = re.fullmatch(r"([0-9a-fA-F]{64})(?:[ \t]+(\*?[^\r\n]+))?", lines[0])
    if not match:
        raise ValueError("Malformed SHA-256 manifest")
    name = match.group(2)
    if name is not None and name.removeprefix("*") != file.name:
        raise ValueError("Checksum manifest filename mismatch")
    actual = hashlib.sha256()
    with file.open("rb") as data:
        for chunk in iter(lambda: data.read(1024 * 1024), b""):
            actual.update(chunk)
    digest = actual.hexdigest()
    if digest != match.group(1).lower():
        raise ValueError("SHA-256 content mismatch")
    manifest.write_text(f"{digest}  {file.name}\n", encoding="ascii")
    return digest


class ChecksumTest(unittest.TestCase):
    def test_supported_and_rejected_formats(self):
        with tempfile.TemporaryDirectory() as folder:
            file = pathlib.Path(folder) / "U1-AI-windows-x64.zip"
            manifest = file.with_suffix(".zip.sha256")
            file.write_bytes(b"synthetic test")
            digest = hashlib.sha256(file.read_bytes()).hexdigest()
            for raw in [digest.encode() + b"\r\n",
                        b"\xef\xbb\xbf" + digest.upper().encode() + b"\r\n",
                        f"{digest}  {file.name}\n".encode(),
                        f"{digest} *{file.name}\n".encode()]:
                manifest.write_bytes(raw)
                self.assertEqual(verify(file, manifest), digest)
                self.assertEqual(manifest.read_bytes(), f"{digest}  {file.name}\n".encode())
            for raw in [("0" * 64 + "\r\n").encode(), b"not-a-hash\r\n",
                        f"{digest}  another.zip\n".encode(),
                        f"{digest}\n{digest}\n".encode()]:
                manifest.write_bytes(raw)
                with self.assertRaises(ValueError):
                    verify(file, manifest)


if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        unittest.main(argv=[sys.argv[0]])
    elif len(sys.argv) == 3:
        print("Verified SHA-256:", verify(pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])))
    else:
        sys.exit("Usage: verify-release-checksum.py ARTIFACT CHECKSUM")
