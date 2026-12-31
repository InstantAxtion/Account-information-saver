#!/usr/bin/env bash
# Run only on the trusted signing machine. No private material in arguments or logs.
set -euo pipefail
umask 077
: "${KEYSTORE_B64:?}" "${STORE_PASS:?}" "${KEY_ALIAS:?}" "${KEY_PASS:?}" "${GITHUB_RUN_NUMBER:?}"
tools="$ANDROID_HOME/build-tools/37.0.0"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
printf '%s' "$KEYSTORE_B64" | base64 --decode > "$work/key"
unset KEYSTORE_B64
cert=$(keytool -exportcert -keystore "$work/key" -alias "$KEY_ALIAS" -storepass:env STORE_PASS 2>"$work/error" | sha256sum | cut -d' ' -f1) || {
  echo "Unable to read signing certificate" >&2
  exit 1
}
# Public SHA-256 of the compromised signing certificate.
if [[ "$cert" == 0ae1c0882c165206f06c3d25842d5d95cec25028b8e73ed735f440db3b431ea3 ]]; then
  echo "Refusing the compromised certificate" >&2
  exit 1
fi
expected=$(printf '%s' "${ANDROID_CERT_SHA256:?Set the public certificate fingerprint}" | tr -d ' :\r\n' | tr A-F a-f)
[[ "$cert" == "$expected" ]] || { echo "Signing certificate mismatch" >&2; exit 1; }
unsigned=${1:-android/app/build/outputs/apk/release/app-release-unsigned.apk}
apk=Hunters-Account-Security-System-Android.apk
"$tools/zipalign" -f -P 16 4 "$unsigned" "$work/aligned.apk"
"$tools/apksigner" sign --ks "$work/key" --ks-key-alias "$KEY_ALIAS" --ks-pass env:STORE_PASS --key-pass env:KEY_PASS --out "$work/signed.apk" "$work/aligned.apk" 2>"$work/error" || {
  echo "APK signing failed. Check the key alias and passwords." >&2
  exit 1
}
unset STORE_PASS KEY_PASS KEY_ALIAS
"$tools/zipalign" -c -P 16 4 "$work/signed.apk"
info=$("$tools/aapt" dump badging "$work/signed.apk")
grep -Fq "package: name='com.accountvault.app' versionCode='$GITHUB_RUN_NUMBER' versionName='1.0.$GITHUB_RUN_NUMBER'" <<< "$info"
if grep -q '^application-debuggable' <<< "$info"; then exit 1; fi
signature=$("$tools/apksigner" verify --verbose --print-certs "$work/signed.apk")
# Build Tools 37 labels certificates by signature scheme instead of signer number.
actual=$(awk '/certificate SHA-256 digest:/ {print tolower($NF)}' <<< "$signature" | sort -u)
[[ "$actual" == "$cert" ]] || { echo "Unexpected APK certificate" >&2; exit 1; }
grep -Fxq "Number of signers: 1" <<< "$signature"
mv "$work/signed.apk" "$apk"
echo "Android versionCode $GITHUB_RUN_NUMBER"
echo "Certificate SHA-256 $cert"
sha256sum "$apk" | tee "$apk.sha256"
