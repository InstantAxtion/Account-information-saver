# Android release recovery

The retired key is compromised. Never use any keystore from an older checkout, release or source ZIP. Keep the package ID `com.accountvault.app`. No database change or password reset is needed.

## Protect the vault before any reinstall

1. Keep the working device signed in. Wait for sync to finish with zero queued changes. Record the item count and check a few recent items.
2. In **Backup**, create a password-protected backup. Save two copies outside the app, including one off the phone. Keep its password separately in a password manager you can open without this app.
3. In **Backup → Restore**, choose the saved file and enter its backup password. The current app decrypts and checks duplicates before any write. Expect “Nothing to restore” and the correct total. If it asks to restore missing items, cancel. Investigate discrepancies before proceeding.
4. On a second trusted device, verify the same project hostname and sign in with the existing owner account and original vault password. Verify the expected count and recent entries. Do not create a replacement account or reset the password in Supabase. Stop if anything is missing, pending or inaccessible.
5. Android usually rejects an in-place update when signing keys change. Uninstalling deletes local app data. Keep the working installation until the backup, second device and new signing fingerprint have all been verified.

## Signing identity

If you already have a secure replacement, keep it. Check its certificate and backup first. GitHub cannot return stored secrets. Only generate a key when you need a new identity.

On a trusted computer with JDK 21, open a private folder **outside any repository or synced folder**. Use a fresh filename. Run this command and choose a unique, long random password at the prompt. This PKCS12 setup uses one password for both store and key.

```sh
keytool -genkeypair -storetype PKCS12 -keystore hunters-release.p12 -alias hunters-release -keyalg RSA -keysize 4096 -sigalg SHA256withRSA -validity 12000 -dname "CN=Hunters Account Security System"
keytool -list -v -keystore hunters-release.p12 -alias hunters-release
```

Record the public certificate SHA256 fingerprint. Copy the keystore to two encrypted offline locations. Run the second command against each copy and compare fingerprints. Store the alias and password separately. Never upload the keystore to chat or commit it. Never use a throwaway test key.

## GitHub setup

Review the workflow and protect the default branch. Check [repository secrets](https://github.com/InstantAxtion/Account-information-saver/settings/secrets/actions) before adding anything. Do not overwrite a known good signing identity. With GitHub CLI authenticated on your trusted computer, use PowerShell in the private folder to send the Base64 directly to GitHub.

```powershell
$repo = 'InstantAxtion/Account-information-saver'
[Convert]::ToBase64String([IO.File]::ReadAllBytes((Resolve-Path './hunters-release.p12').Path)) | gh secret set ANDROID_KEYSTORE_BASE64 -R $repo
gh secret set ANDROID_KEY_ALIAS -R $repo
gh secret set ANDROID_STORE_PASSWORD -R $repo
gh secret set ANDROID_KEY_PASSWORD -R $repo
gh secret list -R $repo
gh variable set ANDROID_CERT_SHA256 -R $repo --body (Read-Host "Public certificate SHA256")
```

Enter the alias and passwords at the hidden prompts. For the last command enter only the public certificate SHA256 hex, with or without colons. This repository variable pins the approved certificate. The workflow also checks the retired fingerprint before signing.

Once GitHub Actions billing permits runs, use **Actions → Build apps → Run workflow** on the default branch with **Android only** checked. Use a fresh run to obtain a higher version code. Default-branch pushes still build all three platforms. Verify the run summary, latest release, APK checksum and certificate before installing.

## Local signing when hosted runners are unavailable

Use Bash on Linux with JDK 21 and Android SDK Build Tools 37.0.0. Verify the unsigned APK checksum against the build report. In an empty private working folder, use the following for the above PKCS12 setup. Replace the paths and use the actual unsigned build's version code. The script makes no network requests.

```bash
(
  set -euo pipefail
  set +x
  export ANDROID_HOME="$HOME/Android/Sdk" GITHUB_RUN_NUMBER=32 KEY_ALIAS=hunters-release
  read -rsp 'Keystore password: ' STORE_PASS
  echo
  export STORE_PASS KEY_PASS="$STORE_PASS"
  read -rp 'Public certificate SHA256: ' ANDROID_CERT_SHA256
  export ANDROID_CERT_SHA256
  KEYSTORE_B64=$(base64 -w0 /private/hunters-release.p12)
  export KEYSTORE_B64
  bash /path/to/Account-information-saver/scripts/sign-android.sh /path/to/app-release-unsigned.apk
)
```

Only the signed APK and its public certificate fingerprint are needed for independent verification and publication. Keep the signing key and passwords offline.
