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
            // R8 was stripping WorkDatabase_Impl (Room/WorkManager reflection) → crash at launch
            minifyEnabled false
            shrinkResources false
        }
    }
}
`;
}
fs.writeFileSync(gradlePath, g);

// keep rules (safety net in case minification is ever turned back on)
const proPath = "android/app/proguard-rules.pro";
const keep = `
# added by scripts/harden-android.mjs
-keep class * extends androidx.room.RoomDatabase { <init>(); }
-keep class androidx.work.impl.WorkDatabase_Impl { <init>(); }
-keep class androidx.work.** { *; }
-keep class ee.forgr.capacitor_updater.** { *; }
`;
fs.appendFileSync(proPath, keep);

// ── immersive fullscreen: hide the phone's top status bar (battery / network) and the navigation bar ──
// (swipe from the edge shows them for a moment, then they hide again)
const javaRoot = "android/app/src/main/java";
const findMain = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = `${dir}/${e.name}`;
    if (e.isDirectory()) {
      const r = findMain(f);
      if (r) return r;
    } else if (e.name === "MainActivity.java") return f;
  }
  return null;
};
const mainFile = fs.existsSync(javaRoot) ? findMain(javaRoot) : null;
if (mainFile) {
  const pkg = /package\s+([\w.]+)\s*;/.exec(fs.readFileSync(mainFile, "utf8"))?.[1] ?? "com.unbeaten.chess";
  fs.writeFileSync(
    mainFile,
    `package ${pkg};

import android.os.Build;
import android.os.Bundle;
import android.view.Window;
import android.view.WindowManager;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

// added by scripts/harden-android.mjs – full-screen game: no status bar, no navigation bar
public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        hideSystemBars();
    }

    @Override
    public void onResume() {
        super.onResume();
        hideSystemBars();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemBars();
    }

    private void hideSystemBars() {
        Window window = getWindow();
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= 28) {
            window.getAttributes().layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        }
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
        controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        controller.hide(WindowInsetsCompat.Type.systemBars());
    }
}
`,
  );
  console.log("immersive fullscreen enabled in " + mainFile);
} else {
  console.warn("MainActivity.java not found – status bar will not be hidden");
}

console.log(`android hardened (versionCode ${code}, versionName ${name})`);
