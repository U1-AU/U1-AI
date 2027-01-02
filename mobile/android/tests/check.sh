#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=U1-test -keyout "$temp/key.pem" -out "$temp/cert.pem" 2>/dev/null
javac -d "$temp" app/src/main/java/au/u1ai/companion/MobilePolicy.java app/src/main/java/au/u1ai/companion/WidgetActionPolicy.java tests/MobilePolicyTest.java tests/WidgetActionPolicyTest.java
java -cp "$temp" au.u1ai.companion.MobilePolicyTest "$temp/cert.pem"
java -cp "$temp" au.u1ai.companion.WidgetActionPolicyTest
