#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT
# Match server/phone.ts. A dedicated config prevents LibreSSL defaults from
# duplicating extension identifiers (Apple SecTrust rejects those certificates).
cat > "$temp/tls.cnf" <<'CONFIG'
[req]
distinguished_name = subject
prompt = no
x509_extensions = phone_tls
[subject]
CN = U1 AI
[phone_tls]
subjectAltName = IP:192.168.1.20
basicConstraints = critical,CA:FALSE
keyUsage = critical,digitalSignature,keyEncipherment
extendedKeyUsage = serverAuth
CONFIG
openssl req -x509 -newkey rsa:2048 -nodes -sha256 -days 390 \
  -config "$temp/tls.cnf" -extensions phone_tls -keyout "$temp/key.pem" -out "$temp/cert.pem" 2>/dev/null
openssl x509 -in "$temp/cert.pem" -outform DER -out "$temp/cert.der"
xcrun swiftc U1AICompanion/MobilePolicy.swift tests/main.swift -o "$temp/check"
"$temp/check" "$temp/cert.der"
