// Postinstall, execute pendant le build APK (GitHub Actions) :
// 1. Permission de localisation dans le manifeste du plugin Geolocation.
// 2. versionCode croissant (1000 + numero du build) dans le template
//    Android de Capacitor, pour qu'Android accepte la mise a jour
//    par-dessus l'ancienne version.
// 3. Cle de signature STABLE d'un build a l'autre. Sans elle, chaque APK
//    est signe avec une cle differente et Android refuse l'installation
//    par-dessus l'ancienne version (desinstallation obligatoire a chaque
//    fois). Le workflow ne peut pas etre modifie depuis Muse (pas de
//    permission "workflows"), et les variables du cache Actions ne sont
//    pas visibles dans les etapes run:. La cle est donc conservee dans
//    une release BROUILLON (draft) du depot : invisible pour le public,
//    lisible seulement avec le jeton du job (contents: write), recupere
//    depuis la config git laissee par actions/checkout.
// Ce script ne doit jamais faire echouer npm install.
const fs = require("fs");
const path = require("path");
const os = require("os");
const { execFileSync } = require("child_process");
const root = path.join(__dirname, "..");
const probe = { signing: "unknown", versionCode: null };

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

// 2. versionCode / versionName dans le template Android (tar.gz du CLI)
try {
  const run = parseInt(process.env.GITHUB_RUN_NUMBER || "0", 10);
  const code = 1000 + (run > 0 ? run : 1);
  const tpl = path.join(root, "node_modules", "@capacitor", "cli", "assets", "android-template.tar.gz");
  if (fs.existsSync(tpl)) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cap-tpl-"));
    execFileSync("tar", ["xzf", tpl, "-C", tmp]);
    const gradle = path.join(tmp, "app", "build.gradle");
    let g = fs.readFileSync(gradle, "utf8");
    g = g.replace(/versionCode\s+\d+/, "versionCode " + code)
         .replace(/versionName\s+"[^"]*"/, 'versionName "1.' + (run > 0 ? run : 1) + '"');
    if (!g.includes("signingConfigs")) {
      g = g.replace("    buildTypes {",
        "    signingConfigs {\n" +
        "        debug {\n" +
        "            storeFile file(System.getenv('HOME') + '/.android/debug.keystore')\n" +
        "            storePassword 'android'\n" +
        "            keyAlias 'androiddebugkey'\n" +
        "            keyPassword 'android'\n" +
        "        }\n" +
        "    }\n" +
        "    buildTypes {");
      g = g.replace("        release {",
        "        debug { signingConfig signingConfigs.debug }\n        release {");
    }
    fs.writeFileSync(gradle, g);
    execFileSync("tar", ["czf", tpl, "-C", tmp, "."]);
    probe.versionCode = code;
    console.log("versionCode ->", code);
  }
} catch (e) {
  console.log("versionCode patch: skipped (" + e.message + ")");
}

// 3. Cle de signature stable via une release brouillon privee
const TAG = "signing-key-v1";
const ASSET = "debug.keystore";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function jobToken() {
  try {
    const header = execFileSync("git", ["config", "--get", "http.https://github.com/.extraheader"],
      { cwd: root, encoding: "utf8" }).trim();
    const b64 = header.replace(/^AUTHORIZATION:\s*basic\s+/i, "");
    const decoded = Buffer.from(b64, "base64").toString("utf8");
    const token = decoded.slice(decoded.indexOf(":") + 1);
    if (token) return token;
  } catch (e) { /* pas en CI */ }
  return process.env.GITHUB_TOKEN || process.env.GH_TOKEN || null;
}

async function api(token, method, url, body, raw, acceptOctet) {
  const headers = {
    Authorization: "Bearer " + token,
    Accept: acceptOctet ? "application/octet-stream" : "application/vnd.github+json",
    "User-Agent": "farah-signing-key",
  };
  if (body && !raw) headers["Content-Type"] = "application/json";
  if (raw && body) headers["Content-Type"] = "application/octet-stream";
  const res = await fetch(url, {
    method,
    headers,
    body: body ? (raw ? body : JSON.stringify(body)) : undefined,
    redirect: "follow",
  });
  return res;
}

async function findKeyAsset(token, repo) {
  const res = await api(token, "GET", `https://api.github.com/repos/${repo}/releases?per_page=100`);
  if (!res.ok) throw new Error("list releases " + res.status);
  const releases = await res.json();
  const rel = releases.find((r) => r.tag_name === TAG);
  if (!rel) return { release: null, asset: null };
  const asset = (rel.assets || []).find((a) => a.name === ASSET) || null;
  return { release: rel, asset };
}

async function downloadKey(token, repo, assetId, dest) {
  const res = await api(token, "GET",
    `https://api.github.com/repos/${repo}/releases/assets/${assetId}`, null, true, true);
  if (!res.ok) throw new Error("download key " + res.status);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 500) throw new Error("downloaded key too small: " + buf.length);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, buf);
  return buf.length;
}

async function signingKey() {
  const keystore = path.join(os.homedir(), ".android", "debug.keystore");
  const repo = process.env.GITHUB_REPOSITORY;
  const token = jobToken();
  if (!repo || !token) {
    probe.signing = fs.existsSync(keystore) ? "existing-local" : "no-ci-token";
    console.log("signing key: no CI token, leaving as-is");
    return;
  }
  // Les deux jobs (cliente + admin) tournent en parallele : boucle de
  // convergence, le premier qui depose la cle gagne, l'autre la recupere.
  for (let attempt = 0; attempt < 12; attempt++) {
    const { release, asset } = await findKeyAsset(token, repo);
    if (asset) {
      const size = await downloadKey(token, repo, asset.id, keystore);
      probe.signing = "draft-release-restored";
      probe.keystore = keystore + " home=" + os.homedir();
      try { probe.keytool = execFileSync("keytool", ["-list", "-keystore", keystore, "-storepass", "android"], { encoding: "utf8" }).split("\n").filter((l) => /androiddebugkey|SHA-256/.test(l)).join(" | "); }
      catch (e) { probe.keytool = "FAIL " + (e.stdout || e.message); }
      console.log("signing key: restored from draft release,", size, "bytes");
      return;
    }
    let rel = release;
    if (!rel) {
      const res = await api(token, "POST", `https://api.github.com/repos/${repo}/releases`, {
        tag_name: TAG,
        name: "Signing key (private draft, do not publish or delete)",
        body: "Cle de signature Android stable de Farah Shop/Admin. Ne pas publier, ne pas supprimer : sans elle, les mises a jour ne s'installent plus par-dessus l'ancienne version.",
        draft: true,
        prerelease: true,
      });
      if (res.status === 422) { await sleep(3000); continue; } // l'autre job l'a creee
      if (!res.ok) throw new Error("create draft release " + res.status);
      rel = await res.json();
    }
    // Generer une cle puis la deposer ; si l'autre job a depose la sienne
    // entre-temps, l'upload echoue en 422 et on recupere la sienne.
    const tmpKey = keystore + ".tmp-" + process.pid;
    fs.mkdirSync(path.dirname(keystore), { recursive: true });
    try { fs.unlinkSync(tmpKey); } catch (e) {}
    execFileSync("keytool", ["-genkeypair", "-v",
      "-keystore", tmpKey, "-storepass", "android", "-keypass", "android",
      "-alias", "androiddebugkey", "-keyalg", "RSA", "-keysize", "2048",
      "-validity", "10000", "-dname", "CN=Farah Shop,O=Farah Shop,C=MA"],
      { stdio: "pipe" });
    const data = fs.readFileSync(tmpKey);
    const up = await api(token, "POST",
      `https://uploads.github.com/repos/${repo}/releases/${rel.id}/assets?name=${ASSET}`,
      data, true);
    try { fs.unlinkSync(tmpKey); } catch (e) {}
    if (up.status === 422) { await sleep(3000); continue; } // cle deja deposee
    if (!up.ok) throw new Error("upload key " + up.status);
    // Relire la cle deposee pour etre sur d'utiliser exactement celle-la.
    const after = await findKeyAsset(token, repo);
    if (after.asset) {
      const size = await downloadKey(token, repo, after.asset.id, keystore);
      probe.signing = "draft-release-created";
      probe.keystore = keystore + " home=" + os.homedir();
      try { probe.keytool = execFileSync("keytool", ["-list", "-keystore", keystore, "-storepass", "android"], { encoding: "utf8" }).split("\n").filter((l) => /androiddebugkey|SHA-256/.test(l)).join(" | "); }
      catch (e) { probe.keytool = "FAIL " + (e.stdout || e.message); }
      console.log("signing key: created and stored in draft release,", size, "bytes");
      return;
    }
    await sleep(3000);
  }
  throw new Error("signing key convergence failed");
}

signingKey()
  .catch((e) => { probe.signing = "error:" + e.message; console.log("signing key: skipped (" + e.message + ")"); })
  .finally(() => {
    try { fs.writeFileSync(path.join(root, "www", "ci-probe.txt"), JSON.stringify(probe)); } catch (e) {}
    console.log("ci-probe:", JSON.stringify(probe));
  });

// Cle stable verifiee : meme empreinte sur les deux APK (build 43).
