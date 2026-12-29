// Autor und Datum für die letzte Zeile eines Artikels: "Von Eva Muster aus Linz, 28. Dezember 2026, 20 Uhr".
(() => {
  const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
  const MONTHS = ["Jänner", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
  const join = (list) => list.join(", ").replace(/, ([^,]*)$/, " und $1");
  const clock = (h, min) => (h === undefined ? "" : ", " + Number(h) + (Number(min) ? "." + min : "") + " Uhr");
  // Versteht "28. Dezember 2026, 20:00 Uhr", "29.12.2026 17.04" und "2026-12-28T19:00:00Z"
  const DATE = /(\d{1,2})\.\s?(?:(\d{1,2})\.\s?|(\p{L}{3,9})\s)(\d{4})(?:,?\s(\d{1,2})[.:](\d\d)(?!\d))?/u;
  function when(text) {
    const m = clean(text).match(DATE);
    if (m) return Number(m[1]) + ". " + (m[3] || MONTHS[m[2] - 1]) + " " + m[4] + clock(m[5], m[6]);
    if (!/^\d{4}-\d\d-\d\d/.test(text || "")) return "";
    const timed = /T(?!00:00)/.test(text), d = new Date(timed ? text : text.slice(0, 10) + "T12:00:00");
    if (isNaN(d)) return "";
    return d.getDate() + ". " + MONTHS[d.getMonth()] + " " + d.getFullYear() + (timed ? clock(d.getHours(), String(d.getMinutes()).padStart(2, "0")) : "");
  }
  const PERSON = /^\p{Lu}[\p{L}'’.-]+(?: (?:\p{Lu}[\p{L}'’.-]*|von|van|vom|de|del|der|den|di|da|el|al|zu|aus))+$/u;
  const isPerson = (s) => s.length <= 60 && PERSON.test(s) && !/^(ORF|APA|DPA|AFP|DER STANDARD|Die |Der |Das )|Redaktion|Agentur|Nachrichten|News|Zeitung|Verlag/i.test(s);
  const line = (who, date) => [who, date].filter(Boolean).join(", ");

  // OÖNachrichten: "Von Eva Muster Aus Linz, 28. Dezember 2026, 20:00 Uhr"
  globalThis.lesehilfeAngabeOon = (header) => {
    const texts = [...header.querySelectorAll("div, p")].filter((el) => !el.querySelector("div, p, figure")).map((el) => clean(el.textContent));
    const found = texts.find((t) => t.length < 200 && DATE.test(t) && /Uhr$|\d{4}$/.test(t));
    if (!found) return "";
    const who = found.slice(0, found.search(DATE)).replace(/[\s,|]+$/, "").replace(/ Aus (?=\p{Lu})/u, " aus ");
    return line(who, when(found));
  };

  // ORF: "red, ORF.at/Agenturen" oder "Eva Muster, ORF Wissen". Kleingeschriebene Kürzel sagen Zuhörern nichts.
  globalThis.lesehilfeAngabeOrf = (names, date) => {
    const parts = clean(names).split(/\s*[,/]\s*/).filter((s) => s && !/^\p{Ll}+$/u.test(s));
    const people = parts.filter(isPerson), sources = parts.filter((s) => !isPerson(s));
    const who = people.length ? line("Von " + join(people), sources.join(", ")) : sources.length ? "Quelle: " + join(sources) : "";
    return line(who, when(date));
  };

  // Andere Seiten: Angaben, die die Seite selbst für Suchmaschinen macht. Steht etwas davon schon im Text, fällt es weg.
  globalThis.lesehilfeAngabe = (doc, text, byline) => {
    const body = clean(text), start = body.slice(0, 300), end = body.slice(-200);
    if (/\d{1,2}\.\s?(?:\d{1,2}\.|\p{L}{3,9})\s?\d{4}\s?\)?\.?$/u.test(end)) return ""; // zum Beispiel "(Eva Muster, 29.12.2026)"
    let info = {};
    for (const script of doc.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        const data = JSON.parse(script.textContent);
        const all = [data, data && data["@graph"]].flat(2).filter(Boolean);
        info = all.find((x) => /Article|BlogPosting/.test([x["@type"]].flat().join(" "))) || info;
      } catch { /* fehlerhafte Angaben der Seite */ }
    }
    const meta = (q) => (doc.querySelector(q) || { content: "" }).content;
    const strip = (s) => clean(s).replace(/^(?:von|by)\s+/i, "");
    let people = [info.author].flat().filter((a) => a && a["@type"] !== "Organization").map((a) => strip(typeof a === "string" ? a : a.name)).filter(isPerson);
    if (!people.length) people = [meta('meta[name="author"]'), byline].map(strip).filter(isPerson).slice(0, 1);
    people = [...new Set(people)].filter((p) => !start.includes(p) && !end.includes(p));
    const date = when(info.datePublished || meta('meta[property="article:published_time"]'));
    return line(people.length ? "Von " + join(people) : "", date && !start.includes(date.split(",")[0]) ? date : "");
  };
})();
