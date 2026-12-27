// Gibt aus, ob die Version im Ordner "erweiterung" noch nicht in updates.json steht.
import fs from "node:fs";
const { version, browser_specific_settings: { gecko } } = JSON.parse(fs.readFileSync("erweiterung/manifest.json", "utf8"));
if (!/^\d+(\.\d+){1,3}$/.test(version)) throw new Error("Ungültige Versionsnummer");
const list = JSON.parse(fs.readFileSync("updates.json", "utf8")).addons[gecko.id].updates.map((u) => u.version);
const parts = (v) => v.split(".").map(Number);
const newer = (a, b) => { for (let i = 0; i < 4; i++) { const d = (parts(a)[i] || 0) - (parts(b)[i] || 0); if (d) return d > 0; } return false; };
if (!list.includes(version) && !list.every((v) => newer(version, v))) throw new Error(`Version ${version} ist älter als eine schon verteilte.`);
console.log(`version=${version}\nneu=${list.includes(version) ? "nein" : "ja"}`);
