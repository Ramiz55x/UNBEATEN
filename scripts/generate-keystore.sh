#!/usr/bin/env bash
# Creates the permanent release signing key for the Android app (run ONCE, keep the file safe!)
# Then add the 4 GitHub secrets printed at the end (Settings → Secrets and variables → Actions).
set -euo pipefail
OUT="${1:-unbeaten-release.jks}"
ALIAS="unbeaten"
read -r -s -p "Choose a keystore password (min 8 chars): " PASS; echo
keytool -genkeypair -v -keystore "$OUT" -alias "$ALIAS" -keyalg RSA -keysize 4096 -validity 36500 \
  -storepass "$PASS" -keypass "$PASS" -dname "CN=UNBEATEN, O=UNBEATEN, C=SA"
echo
echo "Done → $OUT   (back it up – if you lose it you can never update installed apps)"
echo
echo "Add these GitHub secrets:"
echo "  ANDROID_KEYSTORE_BASE64   = $(base64 -w0 "$OUT" 2>/dev/null | cut -c1-24)…  (run: base64 -w0 $OUT)"
echo "  ANDROID_KEYSTORE_PASSWORD = (the password you typed)"
echo "  ANDROID_KEY_ALIAS         = $ALIAS"
echo "  ANDROID_KEY_PASSWORD      = (the same password)"
