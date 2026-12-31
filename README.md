# 🔐 Hunter's Account Security System

A private, end-to-end encrypted vault for all your Google accounts and their passwords. It runs on **Android** and **Windows**, and **syncs live** between all your devices.

## Features

- **Owner sign-in** uses an existing Supabase account. The database restricts access to its immutable user ID.
- **Stay signed in** on trusted devices. Android also offers an optional fingerprint or screen lock.
- **Encrypted automatically**: your data is encrypted on your device (AES‑256‑GCM) before upload, with a key protected by your login password. The sync server only ever stores scrambled data.
- **Live sync**: changes appear on your other devices within seconds. It also re-syncs when the app regains focus, every 30 seconds, and when you come back online. An encrypted local cache lets you view the vault offline.
- **Simple entries**: just an email and a password for each account, plus its status.
- **Status labels**: **Active**, **Unused**, **Banned**, **Deleted**. Change one from the list, or select several accounts and change them all at once.
- **Filters and search**: favorites, each status, **weak** passwords, and **reused** passwords. Search covers names, emails, tags, and notes. Sort by name, recently updated, or last used.
- **eBay sign-in**:
  - **Android**: the app works as your phone's autofill service. Turn it on from ☰ → *eBay autofill*. In the eBay app or your browser, tap the email box and pick an account, then do the same on the password screen. Banned and Deleted accounts aren't offered.
  - **Windows**: the bag button on an account opens eBay in a window just for that account and fills in the email and password. Each account stays signed in to its own window.
- **Gmail generator** (✉ button): ideas for new Gmail usernames based on your name, a keyword or random words, each one saveable with a strong password. It also makes dot and +tag aliases of an existing Gmail, which all deliver to the same inbox.
- **Password tools**: a generator (length and character sets), a strength meter, and **password history** (the last 20 passwords for each account).
- **Safe copying**: one tap copies an email or password, and the clipboard clears itself after 30 seconds.
- **Easy second device**: ☰ → *Set up another device* shows a code. Paste it into the new device and sign in.
- **Change password** from the ☰ menu. Your saved accounts stay readable.
- **Import / export CSV**: import works with Google Password Manager / Chrome exports.

## Secure setup and migration

**Existing users should first make a password-protected backup, keep its password separately and verify access on another trusted device.** Keep the existing Supabase user and project. Recreating an account with the same email gives it a different ID and will not restore the vault.

1. In a dedicated Supabase project, disable **Allow new users to sign up** in Authentication settings. Review existing users and check the sign-in history. On a new project, create the owner in **Authentication → Users** with a unique, strong password and a verified email you control.
2. Copy the owner's UUID from **Authentication → Users**. In the Supabase SQL editor, paste [schema.sql](supabase/schema.sql), replace `REPLACE_WITH_AUTH_USER_UUID` there and run the whole transaction. Keep the personalized SQL out of Git. The migration removes the old automatic confirmation trigger and restricts both tables to this ID. Other users' rows remain stored but inaccessible to app clients. Database admins and service-role keys can bypass row-level security.
3. On first launch choose **First time? Enter server details instead**. Use the project's HTTPS URL and its publishable or legacy anon key. Never enter a secret or service-role key. Check the displayed project hostname against your own dashboard before typing your password, even with a setup code.
4. Sign in and check existing entries, then save a harmless test entry and verify it syncs to your other device. Remove the test entry. If data is missing, check the project and UUID before writing anything else.
5. Use **Set up another device** to transfer settings. Treat setup codes like links to a sign-in page. Only use codes from your own trusted device.

The public client key identifies your project and ships in any build that embeds it. The database policy protects the rows. Earlier revisions and releases still contain the old project settings. For a local build only, copy `.env.example` to `.env.production.local` and supply the two client settings. Hosted Supabase URLs ending in `.supabase.co` are supported.

There is no forgotten-password recovery for encrypted data. Use **Change password** inside the vault. Resetting the password in Supabase alone cannot rewrap your vault key.

## Android signing and distribution

**Treat the previous Android signing key as compromised.** Anyone with the old repository or source ZIP can obtain it. This affects trust in APK updates. It does not grant access to Supabase by itself. Removing the file from the latest version cannot revoke copies. Retire old downloads and avoid distributing old source archives.

1. Generate a new private signing key on a trusted machine outside the checkout using Android Studio's **Generate Signed Bundle / APK → Create new**. Keep a secure offline copy of the keystore, alias and passwords. Never reuse the committed key.
2. In GitHub **Settings → Secrets and variables → Actions**, add `ANDROID_KEYSTORE_BASE64` (single-line base64 of the new keystore), `ANDROID_KEY_ALIAS`, `ANDROID_STORE_PASSWORD` and `ANDROID_KEY_PASSWORD`. Protect the default branch and review workflow changes before merging. Never place signing material in Vite variables.
3. Set the public Actions variable `ANDROID_CERT_SHA256` from the approved certificate. See [Android release recovery](ANDROID-RELEASE.md) for backup verification, signing and Android-only dispatch. The default-branch workflow signs and verifies a release APK and publishes it alongside the Windows and browser builds. Verify the signing certificate fingerprint with `apksigner verify --print-certs` against your new key before installation. Only install from your trusted release. Windows installers are unsigned.
4. A new signing identity normally requires uninstalling the old sideloaded app. **Verify your encrypted backup and account access first.** Uninstalling erases local data. Install the new build, configure the same project, sign in and re-enable autofill as needed.

## Developing locally

```bash
npm ci
npm test               # isolated PostgreSQL policy and extension checks
npm run dev            # web version at http://localhost:5173
npm run electron       # desktop app
npm run dist:desktop   # Windows installer -> release/
# Android (needs Node 24, JDK 21, Android SDK):
npm run build && npx cap add android && node scripts/patch-android.cjs && npm run android:sync && npx cap open android
```

## Security notes

- Your accounts are encrypted with a random vault key. That key is stored on the server encrypted with your login password (PBKDF2‑SHA256, 600k iterations), so the server can't read your data.
- Each signed-in device remembers the vault key locally, so the app doesn't ask for anything when you open it. Anyone who can use your unlocked phone or computer can open the app, the same as a browser with saved passwords. Sign out on any device you don't control.
- Removing an entry leaves an empty "tombstone" row, so the removal syncs to every device.
- CSV exports are **not** encrypted. Delete them once you're done.

- The extension saves queued login prompts in browser session storage. Open the vault to import them before closing the browser. Manual fill can still send a credential to the selected HTTPS site. Check the destination first. Android autofill may offer entries to other apps and browsers.
- Protect signed-in devices. The vault key and optional GitHub update token are stored locally. If you use an update token, restrict it to read-only Contents access on this one repository. Revoke it if the device or token is exposed.
