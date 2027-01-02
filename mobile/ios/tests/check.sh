#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=U1 test' -addext 'subjectAltName=IP:192.168.1.20' -keyout "$temp/key.pem" -out "$temp/cert.pem" 2>/dev/null
openssl x509 -in "$temp/cert.pem" -outform DER -out "$temp/cert.der"
xcrun swiftc U1AICompanion/MobilePolicy.swift tests/main.swift -o "$temp/check"
"$temp/check" "$temp/cert.der"
