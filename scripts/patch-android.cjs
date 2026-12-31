// Run after `npx cap add android`: adds the app icon, the autofill service and its bridge plugin.
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const main = path.join(root, "android/app/src/main");

fs.cpSync(path.join(root, "resources/android/res"), path.join(main, "res"), { recursive: true });
fs.cpSync(path.join(root, "resources/android/java"), path.join(main, "java"), { recursive: true });

const manifestPath = path.join(main, "AndroidManifest.xml");
let manifest = fs.readFileSync(manifestPath, "utf8");
if (!manifest.includes("VaultAutofillService")) {
  manifest = manifest.replace(
    "</application>",
    `    <service
            android:name=".VaultAutofillService"
            android:label="Hunter&apos;s Account Security System"
            android:permission="android.permission.BIND_AUTOFILL_SERVICE"
            android:exported="true">
            <intent-filter>
                <action android:name="android.service.autofill.AutofillService" />
            </intent-filter>
            <meta-data android:name="android.autofill" android:resource="@xml/autofill_service" />
        </service>
    </application>`
  );
  fs.writeFileSync(manifestPath, manifest);
}
// In-app updates: allow the app to open Android's installer for a downloaded APK.
if (!manifest.includes("REQUEST_INSTALL_PACKAGES")) {
  manifest = manifest.replace("</manifest>", `    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />
</manifest>`);
  fs.writeFileSync(manifestPath, manifest);
}
// Do not back up the WebView's session and vault to device backups.
manifest = manifest.replace(/android:allowBackup="[^"]*"/, 'android:allowBackup="false"');
if (!manifest.includes('android:allowBackup="false"')) throw new Error("Check Android backup settings");
fs.writeFileSync(manifestPath, manifest);

// Signing happens outside Gradle, only for release APKs.
const gradlePath = path.join(root, "android/app/build.gradle");
let gradle = fs.readFileSync(gradlePath, "utf8");
if (gradle.includes("account-vault.keystore")) throw new Error("Regenerate the Android project to remove legacy signing credentials");
const build = Number(process.env.GITHUB_RUN_NUMBER ?? require("../package.json").version.split(".")[2]);
if (!Number.isSafeInteger(build) || build <= 31 || build > 2100000000) {
  throw new Error("Android versionCode must exceed the retired build 31 and fit Android limits");
}
gradle = gradle.replace(/versionCode \d+/, `versionCode ${build}`).replace(/versionName "[^"]*"/, `versionName "1.0.${build}"`);
fs.writeFileSync(gradlePath, gradle);
// Fingerprint / screen-lock prompt (DevicePlugin).
{
  let g = fs.readFileSync(gradlePath, "utf8");
  if (!g.includes("androidx.biometric")) {
    g = g.replace(/dependencies \{\n/, `dependencies {\n    implementation "androidx.biometric:biometric:1.1.0"\n`);
    if (!g.includes("androidx.biometric")) throw new Error("could not add biometric dependency");
    fs.writeFileSync(gradlePath, g);
  }
}
console.log("android project patched");
