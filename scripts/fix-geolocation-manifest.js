// Postinstall, execute pendant le build APK (GitHub Actions) :
// 1. Permission de localisation dans le manifeste du plugin Geolocation.
// 2. versionCode croissant (numero du build) dans le template Android,
//    pour qu'Android accepte la mise a jour par-dessus l'ancienne version.
// 3. Cle de signature stable d'un build a l'autre, conservee dans le cache
//    Actions : sans elle, chaque APK est signe avec une cle differente et
//    Android refuse l'installation par-dessus l'ancienne version.
//    (Le workflow ne peut pas etre modifie depuis Muse : pas de permission
//    "workflows" sur l'integration GitHub, d'ou ce script.)
// Ce script ne doit jamais faire echouer npm install.
const fs = require("fs");
const path = require("path");
const os = require("os");
const { execFileSync } = require("child_process");
const root = path.join(__dirname, "..");

// 1. Geolocation manifest
try {
  const p = path.join(root, "node_modules", "@capacitor", "geolocation", "android", "src", "main", "AndroidManifest.xml");
  let m = fs.readFileSync(p, "utf8");
  if (!m.includes("ACCESS_FINE_LOCATION")) {
    const perms =
      '    <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />\n' +
      '    <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />\n';
    m = m.replace(/<\/manifest>/, perms + "</manifest>");
    fs.writeFileSync(p, m);
  }
  console.log("geolocation manifest:", fs.readFileSync(p, "utf8").includes("ACCESS_FINE_LOCATION") ? "ok" : "MISSING");
} catch (e) {
  console.log("geolocation manifest: skipped (" + e.message + ")");
}

// 2. versionCode / versionName dans les templates Android de Capacitor
try {
  const run = parseInt(process.env.GITHUB_RUN_NUMBER || "0", 10);
  if (run > 0) {
    const walk = (dir, depth) => {
      if (depth > 6) return;
      for (const name of fs.readdirSync(dir)) {
        const f = path.join(dir, name);
        let st;
        try { st = fs.statSync(f); } catch (e) { continue; }
        if (st.isDirectory()) { if (name !== "node_modules" || depth === 0) walk(f, depth + 1); }
        else if (/build\.gradle(\.kts)?$/.test(name)) {
          let g = fs.readFileSync(f, "utf8");
          if (/versionCode\s+1\b/.test(g)) {
            g = g.replace(/versionCode\s+1\b/, "versionCode " + run)
                 .replace(/versionName\s+"1\.0"/, 'versionName "1.' + run + '"');
            fs.writeFileSync(f, g);
            console.log("versionCode ->", run, "in", path.relative(root, f));
          }
        }
      }
    };
    walk(path.join(root, "node_modules", "@capacitor"), 0);
  }
} catch (e) {
  console.log("versionCode patch: skipped (" + e.message + ")");
}

// 3. Cle de signature stable via le cache Actions
const probe = {
  cacheUrl: !!process.env.ACTIONS_CACHE_URL,
  runtimeToken: !!process.env.ACTIONS_RUNTIME_TOKEN,
  runNumber: process.env.GITHUB_RUN_NUMBER || null,
  signing: "unknown",
};
async function signingKey() {
  const keystore = path.join(os.homedir(), ".android", "debug.keystore");
  fs.mkdirSync(path.dirname(keystore), { recursive: true });
  let cache = null;
  try { cache = require("@actions/cache"); } catch (e) { /* absent en local */ }
  const canCache = !!(cache && process.env.ACTIONS_CACHE_URL && process.env.ACTIONS_RUNTIME_TOKEN);
  const restore = async () => {
    if (!canCache) return null;
    try {
      return await cache.restoreCache([keystore], "farah-debug-keystore-v1", ["farah-debug-keystore-"]);
    } catch (e) { console.log("cache restore:", e.message); return null; }
  };
  let hit = await restore();
  if (!hit && canCache) {
    // Les deux jobs (cliente + admin) demarrent ensemble : attendre un peu
    // puis re-verifier, pour ne pas generer deux cles differentes.
    await new Promise(r => setTimeout(r, 15000 + Math.random() * 30000));
    hit = await restore();
  }
  if (fs.existsSync(keystore)) {
    // Deja presente (cache restaure par le workflow, secret, ou restore ci-dessus) : ne jamais l'ecraser.
    probe.signing = hit ? "cache-restored" : "existing-kept";
    console.log("signing key: existing kept");
  } else {
    execFileSync("keytool", ["-genkeypair", "-v",
      "-keystore", keystore, "-storepass", "android", "-keypass", "android",
      "-alias", "androiddebugkey", "-keyalg", "RSA", "-keysize", "2048",
      "-validity", "10000", "-dname", "CN=Android Debug,O=Android,C=US"],
      { stdio: "pipe" });
    probe.signing = canCache ? "generated" : "generated-nocache";
    console.log("signing key: generated");
    if (canCache) {
      try {
        await cache.saveCache([keystore], "farah-debug-keystore-" + (process.env.GITHUB_RUN_ID || Date.now()));
        probe.signing = "generated-saved";
        console.log("signing key: saved to cache");
      } catch (e) { console.log("cache save:", e.message); }
    }
  }
}
signingKey()
  .catch(e => { probe.signing = "error:" + e.message; console.log("signing key: skipped (" + e.message + ")"); })
  .finally(() => {
    try { fs.writeFileSync(path.join(root, "www", "ci-probe.txt"), JSON.stringify(probe)); } catch (e) {}
    console.log("ci-probe:", JSON.stringify(probe));
  });
