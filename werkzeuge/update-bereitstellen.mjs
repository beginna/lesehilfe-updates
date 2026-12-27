// node update-bereitstellen.mjs <signierte.xpi> <Ordner des Update-Repos>
// Prüft die signierte Datei, kopiert sie in den Ordner und trägt sie in updates.json ein.
import fs from "node:fs"; import path from "node:path"; import { createHash } from "node:crypto"; import { execFileSync } from "node:child_process";
const [xpi, dir] = process.argv.slice(2);
const stop = (m) => { console.error("Abgebrochen: " + m); process.exit(1); };
if (!xpi || !dir) stop("node update-bereitstellen.mjs <signierte.xpi> <Ordner>");
const files = execFileSync("unzip", ["-Z1", xpi], { encoding: "utf8" }).split("\n");
if (!files.some((f) => /^META-INF\/mozilla\.(rsa|sf)$/i.test(f))) stop("Die Datei ist nicht von Mozilla signiert.");
const { version, browser_specific_settings: { gecko } } = JSON.parse(execFileSync("unzip", ["-p", xpi, "manifest.json"], { encoding: "utf8" }));
if (!gecko.update_url) stop("In dieser Version fehlt die Update-Adresse, danach kämen keine Updates mehr an.");
const listFile = path.join(dir, "updates.json");
const list = JSON.parse(fs.readFileSync(listFile, "utf8"));
const updates = list.addons[gecko.id]?.updates;
if (!updates) stop("Unbekannte Kennung " + gecko.id);
if (updates.some((u) => u.version === version)) stop("Version " + version + " ist schon eingetragen.");
const name = `lesehilfe-${version}.xpi`;
fs.copyFileSync(xpi, path.join(dir, name));
updates.push({
  version,
  update_link: new URL(name, gecko.update_url).href,
  update_hash: "sha256:" + createHash("sha256").update(fs.readFileSync(xpi)).digest("hex"),
  applications: { gecko: { strict_min_version: gecko.strict_min_version } },
});
fs.writeFileSync(listFile, JSON.stringify(list, null, 2) + "\n");
console.log(`Version ${version} eingetragen. Jetzt den Ordner nach GitHub übertragen.`);
