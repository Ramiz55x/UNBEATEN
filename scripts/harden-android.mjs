// Runs in CI right after `npx cap add android`.
//  • turns the generated project into a hardened, *release-signed* build
//  • no cleartext HTTP, no backups, not debuggable
//  • version code / name come from the CI run number
import fs from "fs";

const manifestPath = "android/app/src/main/AndroidManifest.xml";
const gradlePath = "android/app/build.gradle";

// ── manifest ────────────────────────────────────────────────
let m = fs.readFileSync(manifestPath, "utf8");
const set = (attr, value) => {
  const re = new RegExp(`\\s${attr.replace(":", "\\:")}="[^"]*"`);
  if (re.test(m)) m = m.replace(re, ` ${attr}="${value}"`);
  else m = m.replace("<application", `<application\n        ${attr}="${value}"`);
};
set("android:allowBackup", "false");
set("android:usesCleartextTraffic", "false");
set("android:networkSecurityConfig", "@xml/network_security_config");
fs.writeFileSync(manifestPath, m);

fs.mkdirSync("android/app/src/main/res/xml", { recursive: true });
fs.writeFileSync(
  "android/app/src/main/res/xml/network_security_config.xml",
  `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <base-config cleartextTrafficPermitted="false">
        <trust-anchors>
            <certificates src="system" />
        </trust-anchors>
    </base-config>
</network-security-config>
`,
);

// ── gradle: version + release signing ───────────────────────
let g = fs.readFileSync(gradlePath, "utf8");
const code = process.env.VERSION_CODE || "1";
const name = process.env.VERSION_NAME || "1.0.0";
g = g.replace(/versionCode\s+\d+/, `versionCode ${code}`).replace(/versionName\s+"[^"]*"/, `versionName "${name}"`);

if (!g.includes("unbeaten-release-signing")) {
  g += `

// unbeaten-release-signing (added by scripts/harden-android.mjs)
android {
    signingConfigs {
        release {
            storeFile file(System.getenv("KEYSTORE_PATH"))
            storePassword System.getenv("KEYSTORE_PASSWORD")
            keyAlias System.getenv("KEY_ALIAS")
            keyPassword System.getenv("KEY_PASSWORD")
        }
    }
    buildTypes {
        release {
            signingConfig signingConfigs.release
            debuggable false
        }
    }
}
`;
}
fs.writeFileSync(gradlePath, g);
console.log(`android hardened (versionCode ${code}, versionName ${name})`);
