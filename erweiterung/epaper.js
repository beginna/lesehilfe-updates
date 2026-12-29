// ePaper der OÖNachrichten (nachrichten.at): Artikelliste der Ausgabe und der gerade geöffnete Artikel.
// Gibt null zurück, wenn die Seite kein solches ePaper ist.
globalThis.lesehilfeEpaper = async (viaLink) => {
  const overview = document.querySelector('[data-fcms-domid="interactive-overview"]');
  if (!overview) return null;
  const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
  const nice = (s) => clean(s).replace(/ \| /g, ": ");
  const base = (document.querySelector('link[rel="canonical"]') || {}).href || location.origin + location.pathname;
  const urlOf = (id) => { const u = new URL(base); u.searchParams.set("interactivelayer", id); return u.href; };

  // Die Seite nennt in ihren Einstellungen zu jedem Artikel die Zeitungsseite und die Nummer der Artikelseite auf nachrichten.at.
  const pageIds = new Map();
  const pageNumbers = new Map();
  const numberOfPage = new Map(); // Kennung aus der Adresse (?page=p600352) und Seitenzahl. Die Kennungen sind nicht immer fortlaufend.
  const wordCounts = new Map();
  for (const script of document.querySelectorAll("script:not([src])")) {
    let page = 0;
    for (const m of script.textContent.matchAll(/"id":\s*(\d+),\s*"type":\s*"page",\s*"number":\s*(\d+)|"id":\s*(\d+),\s*"type":\s*"article",[^{}]*?"unique":\s*"article-(\d+)"(?:,\s*"article":\s*\{[^{}]*?"wordCount":\s*(\d+))?/g)) {
      if (m[1]) { page = Number(m[2]); numberOfPage.set(m[1], page); continue; }
      pageIds.set(m[3], m[4]);
      wordCounts.set(m[3], Number(m[5]) || 0);
      if (page) pageNumbers.set(m[3], page);
    }
  }
  const linksOf = (id) => {
    const paperUrl = urlOf(id);
    return pageIds.has(id) ? { url: new URL("/" + pageIds.get(id), base).href, paperUrl } : { url: paperUrl };
  };

  const sections = [];
  for (const el of overview.querySelectorAll("a.ressort, a.headline")) {
    if (el.matches(".ressort")) {
      const name = clean(el.textContent);
      // Mehrere Seiten desselben Ressorts hintereinander zusammenfassen
      if (!sections.length || sections[sections.length - 1].name !== name) sections.push({ name, items: [] });
      continue;
    }
    const id = el.getAttribute("data-fcms-interactiveoverview-interactive-id");
    const title = nice(el.textContent);
    if (!/^\d+$/.test(id || "") || !title) continue;
    if (!sections.length) sections.push({ name: "", items: [] });
    sections[sections.length - 1].items.push({ id, title, page: pageNumbers.get(id) || 0, words: wordCounts.get(id) || 0, ...linksOf(id) });
  }
  const filled = sections.filter((s) => s.items.length);
  if (!filled.length) return null;

  // Der Leser hält links und rechts schon den vorigen und nächsten Artikel bereit. Gültig ist nur der sichtbare.
  const openArticle = () => {
    for (const slide of document.querySelectorAll(".swiper-slide-active[data-fcms-swipe-object-id]")) {
      const art = slide.querySelector("article");
      if (art && art.getBoundingClientRect().height > 0 && clean(art.textContent)) return { id: slide.getAttribute("data-fcms-swipe-object-id"), art };
    }
    return null;
  };
  const wanted = viaLink ? new URL(location.href).searchParams.get("interactivelayer") : null;
  let open = openArticle();
  if (wanted) {
    // Nach einem Klick in unserer Artikelliste öffnet die Seite den Artikel erst nach dem Laden.
    for (let i = 0; i < 48 && !(open && open.id === wanted); i++) {
      if (i === 10 || i === 28) {
        const link = [...overview.querySelectorAll("a.headline")].find((a) => a.getAttribute("data-fcms-interactiveoverview-interactive-id") === wanted);
        if (link) {
          // Die Seite reagiert selbst auf den Klick, dem Pseudo-Link "javascript;" darf niemand folgen.
          addEventListener("click", (e) => e.preventDefault(), { once: true });
          link.click();
        }
      }
      await new Promise((r) => setTimeout(r, 250));
      open = openArticle();
    }
    if (open && open.id !== wanted) open = null;
  }

  const date = clean((document.querySelector("#interactive-popup-title") || {}).textContent).replace(/ - /g, ", ");
  const index = { title: date ? "Zeitung vom " + date : "Artikel dieser Ausgabe", sections: filled, current: open ? open.id : wanted, failed: !!wanted && !open };
  const result = { url: location.href, base: document.baseURI, lang: "de", title: index.title, article: "", full: "", preferFull: false, index };
  // Wer die Lesehilfe auf einer Zeitungsseite startet, bekommt nur die Artikel dieser Seite oder Doppelseite.
  // Über unsere eigene Auswahl ("Heutige Zeitung lesen") kommt die ganze Ausgabe.
  if (!viaLink && pageNumbers.size) {
    let shown = [...document.querySelectorAll('[data-fcms-domid="pages-container"] [data-fcms-domid$="-click"]')]
      .filter((el) => el.getClientRects().length).map((el) => parseInt(el.getAttribute("data-fcms-domid"), 10)).filter(Boolean).sort((a, b) => a - b);
    const last = Math.max(...numberOfPage.values());
    const wide = innerWidth > innerHeight;
    if (!shown.length || shown.length > 2) {
      const number = numberOfPage.get((new URL(location.href).searchParams.get("page") || "").replace(/^p/, ""));
      shown = !number ? [] : !wide || number === 1 ? [number] : [number - number % 2, number - number % 2 + 1].filter((n) => n <= last);
    }
    // Titelseite und letzte Seite stehen auch in der Ansicht mit Doppelseiten allein.
    index.double = shown.length === 2 || (wide && (shown[0] === 1 || shown[0] === last));
    index.lastPage = last;
    const page = open && pageNumbers.get(open.id);
    if (page && !shown.includes(page)) shown = !index.double || page === 1 ? [page] : [page - page % 2, page - page % 2 + 1].filter((n) => n <= last);
    if (shown.length) index.spread = shown;
  }
  if (!open) return result;

  const copy = open.art.cloneNode(true);
  const heading = copy.querySelector("header h2, h2");
  result.title = nice(heading && heading.textContent) || index.title;
  result.url = urlOf(open.id);
  copy.querySelectorAll("header, style, script, button, .no-print, .only-print, .visually-hidden, .material-symbols-outlined, [id^=additionalContent]").forEach((el) => el.remove());
  if (heading && copy.contains(heading)) heading.remove();
  copy.querySelectorAll("h2.text-intro").forEach((el) => {
    const p = document.createElement("p");
    const strong = document.createElement("strong");
    strong.textContent = clean(el.textContent);
    p.append(strong);
    el.replaceWith(p);
  });
  result.article = copy.innerHTML;
  return result;
};

// Artikelseite auf nachrichten.at: nur Überschrift, Vorspann und Text, ohne Merken, Teilen, Kommentare und Empfehlungen.
// Gibt null zurück, wenn die Seite keine solche Artikelseite ist oder keinen Text enthält.
// doc kann auch eine nachgeladene Seite sein. words zählt den Text ohne Vorspann, wie die Zeitung selbst.
globalThis.lesehilfeOonArtikel = (doc = document, url = location.href) => {
  const content = doc.querySelector("article.articleDetail #artikeldetailText");
  const heading = content && content.closest("article").querySelector("h1");
  if (!heading) return null;
  const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
  const out = document.createElement("div");
  const lead = content.closest("article").querySelector("h2.text-intro");
  if (lead && clean(lead.textContent)) {
    const p = document.createElement("p");
    const strong = document.createElement("strong");
    strong.textContent = clean(lead.textContent);
    p.append(strong);
    out.append(p);
  }
  // Nur bekannte Textbausteine übernehmen. Eingebaute Kästen, Werbung und Knöpfe bleiben so draußen.
  const wanted = "p, h2, h3, h4, h5, h6, ul, ol, blockquote, table, figure";
  let hasText = false, words = 0;
  for (const el of content.querySelectorAll(wanted)) {
    const known = el.parentElement === content || el.matches(".ArtikelText, figure");
    if (!known || el.parentElement.closest(wanted) || el.closest(".artDetailMeineThemen, [aria-hidden=true]")) continue;
    const copy = el.cloneNode(true);
    copy.querySelectorAll("script, style, button, iframe, .no-print, .visually-hidden, .material-icons, .material-symbols-outlined").forEach((x) => x.remove());
    if (!el.matches("figure") && !clean(copy.textContent)) continue;
    if (!el.matches("figure")) { hasText = true; words += clean(copy.textContent).split(" ").length; }
    out.append(copy);
  }
  if (!hasText) return null;
  const byline = globalThis.lesehilfeAngabeOon(heading.closest("header") || heading.parentElement);
  return { url, base: url, words, byline, lang: "de", title: clean(heading.textContent), article: out.innerHTML, full: "", preferFull: false };
};

// Einstiegsseite des ePapers: heutige Zeitung zuerst, dann die vorige und die Beilagen.
// Menüs, Konto und Werbung bleiben draußen. Gibt null zurück, wenn die Seite keine solche Auswahl ist.
globalThis.lesehilfeEpaperStart = async (via) => {
  const box = document.querySelector("#epaperMain #mainEditions");
  if (!box) return null;
  const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
  const links = (selector) => [...document.querySelectorAll(selector)].filter((a) => /-\d{4}-\d\d-\d\d-epa-\d+/.test(a.href));
  const dayOf = (a) => a.href.match(/-(\d{4}-\d\d-\d\d)-epa-/)[1];
  const say = (day) => new Date(day + "T12:00:00").toLocaleDateString("de-AT", { weekday: "long", day: "numeric", month: "long" });
  // Die Seite blendet erst nach dem Laden alle Regionalausgaben bis auf die gewählte aus.
  let main = null;
  for (let i = 0; i < 16 && !main; i++) {
    if (i) await new Promise((r) => setTimeout(r, 250));
    const visible = links("#mainEditions .mainEdition a[href]").filter((a) => a.closest(".mainEdition").getClientRects().length);
    if (visible.length === 1) main = visible[0];
  }
  main ||= links("#mainEditions #Linz a[href]")[0] || links("#mainEditions a[href]")[0];
  const items = [], seen = new Set();
  const add = (list, item) => { if (!seen.has(item.url)) { seen.add(item.url); list.push({ id: item.url, page: 0, words: 0, ...item }); } };
  const start = location.origin + location.pathname;
  let day = "";
  if (main) {
    day = dayOf(main);
    const at = (days) => new Date(Date.now() + days * 864e5).toLocaleDateString("sv-SE", { timeZone: "Europe/Vienna" });
    const name = day === at(0) ? "Heutige Zeitung lesen" : day === at(-1) ? "Gestrige Zeitung lesen" : day === at(1) ? "Morgige Zeitung lesen" : "Zeitung lesen";
    add(items, { title: name + ", " + say(day), url: main.href, main: true });
    if (document.querySelector("#epaper-prev-day")) add(items, { title: "Vorige Zeitung", url: start + "#vorige", older: day });
  }
  const next = document.querySelector("#epaper-next-day");
  if (via === "older" || !main || (next && !next.disabled)) add(items, { title: "Neueste Zeitung", url: start });
  const extras = [];
  for (const a of links("#supplementEditions a[href], #pastSupplementEditions a[href]")) {
    const title = clean(a.textContent);
    if (title) add(extras, { title: dayOf(a) === day ? title : title + ", " + say(dayOf(a)), url: a.href });
  }
  if (!main && !extras.length) return null;
  const sections = [{ name: "", items }, { name: "Beilagen", items: extras }].filter((s) => s.items.length);
  const index = { title: "OÖNachrichten", sections, current: null, failed: false, site: "start" };
  return { url: location.href, base: document.baseURI, lang: "de", title: index.title, article: "", full: "", preferFull: false, index };
};
