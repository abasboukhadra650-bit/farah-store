// Le plugin Geolocation ne déclare pas la permission de localisation :
// on l'ajoute à son manifeste, fusionné ensuite dans celui de l'application.
const fs = require("fs");
const path = require("path");
const p = path.join(__dirname, "..", "node_modules", "@capacitor", "geolocation", "android", "src", "main", "AndroidManifest.xml");
try {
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
