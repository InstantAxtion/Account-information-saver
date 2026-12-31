#!/usr/bin/env bash
# One-time Android setup for InstantAxtion. Run in Termux with GitHub CLI and OpenJDK.
# No vault access. No keystore or password is written to the checkout.
set +x
set -euo pipefail
umask 077
export LC_ALL=C GH_HOST=github.com GH_PAGER=cat
unset GH_DEBUG
repo=InstantAxtion/Account-information-saver
branch=claudez/loving-newton-r9or43
approved=2fc1c5cec221ace1d1129c4f813682f0bc23fe94
alias_name=hunters-release
dir="$HOME/.hunters-signing"
key="$dir/hunters-release.p12"
names=(ANDROID_KEYSTORE_BASE64 ANDROID_KEY_ALIAS ANDROID_STORE_PASSWORD ANDROID_KEY_PASSWORD)

stop() { echo "Stopped. $*" >&2; exit 1; }
for tool in keytool gh termux-open base64 sha256sum; do
  command -v "$tool" > /dev/null || stop "Missing $tool"
done
check_source() {
  local head
  head=$(gh api "repos/$repo/commits/$branch" --jq .sha)
  [[ $head == "$approved" ]] || stop "The app source changed. Have the new commit checked before signing."
}
check_source
echo "Checking GitHub settings for $repo..."
# Query names only. Older versions of the app used a compromised key.
existing=$(gh api --paginate "repos/$repo/actions/secrets?per_page=100" --jq '.secrets[].name')
variables=$(gh api --paginate "repos/$repo/actions/variables?per_page=100" --jq '.variables[].name')
pin=''
if grep -Fxq ANDROID_CERT_SHA256 <<< "$variables"; then
  pin=$(gh api "repos/$repo/actions/variables/ANDROID_CERT_SHA256" --jq '.value')
  pin=$(printf '%s' "$pin" | tr -d ' :\r\n' | tr A-F a-f)
  [[ -n $pin && -f $key ]] || stop "An Android certificate is already configured. Keep the original replacement key."
fi
for name in "${names[@]}"; do
  if grep -Fxq "$name" <<< "$existing" && [[ -z $pin ]]; then
    stop "Found existing signing settings without a pin. No settings overwritten."
  fi
done
mkdir -p "$dir"
cd "$dir"
[[ ! -L $key ]] || stop "Unexpected signing file."
read_password() {
  IFS= read -rs -p "$1" password
  echo
}
certificate() {
  HUNTERS_PASSWORD="$password" keytool -exportcert -keystore "$1" -alias "$alias_name" \
    -storepass:env HUNTERS_PASSWORD | sha256sum | cut -d' ' -f1
}
if [[ ! -e $key ]]; then
  echo "Only proceed if you do not already have a replacement signing key."
  echo "Save a new random password separately, outside this vault. Use 20+ letters, digits or symbols without spaces."
  read_password 'New signing password (hidden): '
  [[ $password =~ ^[[:graph:]]{20,}$ ]] || stop "Use 20+ printable ASCII characters without spaces."
  IFS= read -rs -p 'Repeat password (hidden): ' repeat
  echo
  [[ $password == "$repeat" ]] || stop "Passwords differ. No key created."
  unset repeat
  echo "Generating the key in Termux private storage..."
  HUNTERS_PASSWORD="$password" keytool -genkeypair -storetype PKCS12 -keystore "$key" \
    -alias "$alias_name" -storepass:env HUNTERS_PASSWORD -keyalg RSA -keysize 4096 \
    -sigalg SHA256withRSA -validity 12000 -dname 'CN=Hunters Account Security System'
else
  read_password 'Existing signing password (hidden): '
fi
cert=$(certificate "$key") || stop "Could not unlock your key. Keep the file and retry."
unset password
[[ $cert =~ ^[a-f0-9]{64}$ && $cert != 0ae1c0882c165206f06c3d25842d5d95cec25028b8e73ed735f440db3b431ea3 ]] || stop "Unacceptable certificate."
[[ -z $pin || $pin == "$cert" ]] || stop "The configured signing certificate is different. Nothing overwritten."
echo "Public certificate SHA-256: $cert"
echo "Keep two copies of hunters-release.p12 in secure storage outside Termux, including an offline backup."
echo "Choose private storage only. Do not send this file to anyone."
while true; do
  termux-open --send --chooser --content-type application/octet-stream "$key"
  IFS= read -r -p 'Return after saving. Type AGAIN for another copy or BACKEDUP after checking the copies: ' answer
  case "$answer" in
    AGAIN) continue ;;
    BACKEDUP) break ;;
    *) stop "No settings uploaded. Rerun to continue with the same key." ;;
  esac
done
read_password 'Re-enter the saved signing password to confirm and start the GitHub release: '
verified=$(certificate "$key") || stop "Wrong password. No settings uploaded."
[[ $cert == "$verified" ]] || stop "Certificate changed."
check_source
# Pin first so an interrupted setup can resume with the same certificate.
if [[ -z $pin ]]; then
  gh variable set ANDROID_CERT_SHA256 -R "$repo" --body "$cert"
fi
for name in "${names[@]}"; do
  if grep -Fxq "$name" <<< "$existing"; then continue; fi
  echo "Setting $name"
  case "$name" in
    ANDROID_KEYSTORE_BASE64) base64 -w0 "$key" ;;
    ANDROID_KEY_ALIAS) printf '%s' "$alias_name" ;;
    ANDROID_STORE_PASSWORD|ANDROID_KEY_PASSWORD) printf '%s' "$password" ;;
  esac | gh secret set "$name" -R "$repo"
done
unset password
configured=$(gh api --paginate "repos/$repo/actions/secrets?per_page=100" --jq '.secrets[].name')
for name in "${names[@]}"; do
  grep -Fxq "$name" <<< "$configured" || stop "GitHub has not confirmed $name. Retry later with this key."
done
check_source
gh workflow run build.yml -R "$repo" --ref "$branch" -f android_only=true
echo "Android build requested. Keep the existing app installed. No vault changes were made."
