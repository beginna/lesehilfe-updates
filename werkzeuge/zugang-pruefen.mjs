// Prüft lesend, ob die Zugangsdaten bei Mozilla gelten und die Lesehilfe zum Konto gehört. Gibt keine Zugangsdaten aus.
import { createHmac, randomUUID } from "node:crypto";
const { AMO_ISSUER: iss, AMO_SECRET: secret } = process.env;
if (!iss || !secret) { console.log(`::error::Es fehlt: ${[!iss && "AMO_JWT_ISSUER", !secret && "AMO_JWT_SECRET"].filter(Boolean).join(" und ")}`); process.exit(1); }
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const iat = Math.floor(Date.now() / 1000);
const body = b64({ alg: "HS256", typ: "JWT" }) + "." + b64({ iss, jti: randomUUID(), iat, exp: iat + 60 });
const token = body + "." + createHmac("sha256", secret).update(body).digest("base64url");
const r = await fetch("https://addons.mozilla.org/api/v5/addons/addon/lesehilfe@leseapp.local/versions/?filter=all_with_unlisted",
  { headers: { Authorization: "JWT " + token } });
if (!r.ok) { console.log(`::error::Mozilla antwortet mit ${r.status} (401: Zugangsdaten falsch, 403 oder 404: anderes Konto)`); process.exit(1); }
const versions = (await r.json()).results.map((v) => `${v.version} (${v.channel}, ${v.file.status})`);
console.log("::notice::Zugang in Ordnung. Versionen bei Mozilla: " + versions.join(", "));
