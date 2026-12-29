// Läuft in der Webseite. Der Wert des letzten Ausdrucks geht an background.js.
(async () => {
  try {
    const epaper = await globalThis.lesehilfeEpaper(globalThis.lesehilfeViaLink);
    if (epaper) return epaper;
    const start = await globalThis.lesehilfeEpaperStart(globalThis.lesehilfeViaLink);
    if (start) return start;
    const oon = globalThis.lesehilfeOonArtikel();
    if (oon) return oon;
    const orf = globalThis.lesehilfeOrfStart() || globalThis.lesehilfeOrfArtikel();
    if (orf) return orf;
  } catch (e) {
    console.warn("Lesehilfe:", e);
  }
  const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
  const styleOf = (el) => el.ownerDocument.defaultView.getComputedStyle(el);
  const isHidden = (style) => style.display === "none" || style.visibility === "hidden";
  // Symbolschriften schreiben Wörter wie "close" in die Seite, die als Zeichen erscheinen.
  const isIcon = (style) => /material (icons|symbols)|font ?awesome|icomoon|glyphicons/i.test(style.fontFamily);

  // Kopie ohne die Elemente, für die drop() wahr ist. Die Seite selbst bleibt unverändert.
  function copyWithout(root, drop) {
    const clone = root.cloneNode(true);
    const live = root.querySelectorAll("*");
    const copy = clone.querySelectorAll("*");
    const remove = [];
    live.forEach((el, i) => { if (drop(el, styleOf(el))) remove.push(copy[i]); });
    remove.forEach((el) => el.remove());
    return clone;
  }

  // Ganze Seite ohne Unsichtbares, Menüs und schwebende Banner.
  function fullPage() {
    const clone = copyWithout(document.body, (el, s) => isHidden(s) || isIcon(s) || s.position === "fixed");
    clone.querySelectorAll("nav, footer, script, style, noscript, template, [role=navigation]").forEach((el) => el.remove());
    return clone.innerHTML;
  }

  // Sichtbare Textblöcke in der Reihenfolge der Seite
  function textBlocks(root) {
    const blocks = new Map();
    const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.data.trim()) continue;
      let el = node.parentElement;
      if (!el || el.closest("script, style, noscript, template, [aria-hidden=true]")) continue;
      while (el !== root && /^(inline|contents)/.test(styleOf(el).display)) el = el.parentElement;
      if (blocks.has(el)) continue;
      const rect = el.getBoundingClientRect();
      const s = styleOf(el);
      if (rect.width < 2 || rect.height < 2 || isHidden(s) || isIcon(s)) continue;
      blocks.set(el, clean(el.textContent));
    }
    return [...blocks].map(([el, text]) => ({ el, text }));
  }
  const linkShare = (el) => {
    const all = clean(el.textContent).length || 1;
    if (el.closest("a, button")) return 1;
    return [...el.querySelectorAll("a, button")].reduce((n, a) => n + clean(a.textContent).length, 0) / all;
  };
  // Bedienleisten, die nur aus solchen Wörtern bestehen
  const CONTROLS_ASCII = /\b(textgroesse|schriftgroesse|drucken|teilen|merken|schliessen|kommentare|vorlesen|vorheriger?|naechster?|zurueck|weiter|artikel|seite)\b/gi; // \b kennt keine Umlaute
  const isControls = (el) => {
    const text = clean(el.textContent).replace(/ß/g, "ss").replace(/[äÄ]/g, "ae").replace(/[öÖ]/g, "oe").replace(/[üÜ]/g, "ue");
    return text.length > 0 && text.length < 120 && !/[a-z0-9]/i.test(text.replace(CONTROLS_ASCII, ""));
  };
  const CONSENT = /cookie|consent|gdpr|didomi|usercentrics|onetrust|sourcepoint|\bcmp\b/i;

  // Liegt ein Fenster mit Text über der Seite, zum Beispiel ein geöffneter Artikel im ePaper?
  function findWindow() {
    for (const y of [0.5, 0.3, 0.7]) {
      let el = document.elementFromPoint(innerWidth / 2, innerHeight * y);
      for (; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
        const s = styleOf(el);
        const floats = s.position === "fixed" || (s.position === "absolute" && Number(s.zIndex) >= 10);
        if (!floats && !el.matches("dialog[open], [role=dialog], [aria-modal=true]")) {
          if (el.tagName !== "IFRAME") continue;
        }
        const rect = el.getBoundingClientRect();
        if (rect.width < innerWidth * 0.3 || rect.height < innerHeight * 0.4) continue;
        if (CONSENT.test(el.id + " " + el.className)) break;
        const found = readWindow(el);
        if (found) return found;
      }
    }
    return null;
  }
  function readWindow(el) {
    let root = el;
    // Artikel in einem eingebetteten Rahmen derselben Webseite
    const frame = el.tagName === "IFRAME" ? el : [...el.querySelectorAll("iframe")].find((f) => f.getBoundingClientRect().height > innerHeight * 0.3);
    if (frame && (frame === el || clean(el.innerText).length < 200)) {
      try { root = frame.contentDocument.body; } catch { return null; }
      if (!root) return null;
    }
    // In Fenstern zum Wischen liegen Nachbarartikel seitlich außerhalb des sichtbaren Bereichs.
    const width = root.ownerDocument.defaultView.innerWidth;
    const inView = (x) => { const r = x.getBoundingClientRect(); return r.right > 0 && r.left < width; };
    const area0 = root === el ? el.getBoundingClientRect() : { left: 0, right: width };
    const blocks = textBlocks(root).filter((b) => { const r = b.el.getBoundingClientRect(); return inView(b.el) && r.right > area0.left && r.left < area0.right; });
    const long = blocks.filter((b) => b.text.length >= 60 && linkShare(b.el) < 0.5);
    const length = long.reduce((n, b) => n + b.text.length, 0);
    if (length < 120 || CONSENT.test(long.map((b) => b.text).join(" ").slice(0, 400))) return null;

    // Überschrift: echtes Überschriften-Element vor dem ersten langen Absatz, sonst die größte Schrift davor.
    const firstLong = blocks.indexOf(long[0]);
    const before = blocks.slice(0, firstLong + 1).filter((b) => b.text.length >= 8 && b.text.length <= 250 && linkShare(b.el) < 0.5);
    const size = (b) => parseFloat(styleOf(b.el).fontSize);
    const heading = before.find((b) => b.el.closest("h1, h2, h3") && root.contains(b.el.closest("h1, h2, h3"))) ||
      before.reduce((best, b) => (!best || size(b) > size(best) ? b : best), null);

    // Kleinster gemeinsamer Bereich, damit Kopf- und Fußleiste des Fensters wegfallen
    let area = long[0].el;
    while (area !== root && ![heading, ...long].every((b) => !b || area.contains(b.el))) area = area.parentElement;
    const start = heading ? heading.el : long[0].el;
    const isBefore = (x) => !x.contains(start) && !!(x.compareDocumentPosition(start) & Node.DOCUMENT_POSITION_FOLLOWING);
    const clone = copyWithout(area, (x, s) => isHidden(s) || isIcon(s) || isBefore(x) || isControls(x) || x.getAttribute("aria-hidden") === "true" ||
      x.matches("button, nav, script, style, noscript, template, [role=button], [role=navigation]"));
    return { html: clone.innerHTML || clean(clone.textContent), title: heading ? heading.text : "", length, sample: long[0].text };
  }

  // Viele Zeitungen stellen den Vorspann außerhalb des Artikeltextes, dort geht er sonst verloren.
  function missingLead(main) {
    const parsed = new DOMParser().parseFromString(main.content, "text/html").body;
    const have = clean(parsed.textContent);
    const blocks = textBlocks(document.body);
    const paragraphs = [...parsed.querySelectorAll("p, div")].map((p) => clean(p.textContent)).filter((t) => t.length >= 40);
    const first = blocks.findIndex((b) => b.text.length >= 40 && !b.el.closest("h1, h2") && paragraphs.some((t) => t.startsWith(b.text.slice(0, 60))));
    if (first < 0) return "";
    const title = clean(main.title);
    let head = -1;
    for (let i = 0; i < first; i++) {
      if (blocks[i].el.closest("h1") || (blocks[i].text.length > 10 && title.startsWith(blocks[i].text))) head = i;
    }
    if (head < 0 || first - head > 15) return "";
    return blocks.slice(head + 1, first).filter((b) =>
      b.text.length >= 40 && b.text.length <= 900 && !have.includes(b.text) && linkShare(b.el) < 0.3 &&
      !b.el.closest("nav, aside, figure, figcaption, form, footer, [role=navigation]") &&
      !CONSENT.test(b.text)).map((b) => b.text).slice(0, 3);
  }
  function asParagraphs(texts) {
    const box = document.implementation.createHTMLDocument("").createElement("div");
    for (const t of texts) {
      const p = box.ownerDocument.createElement("p");
      const strong = box.ownerDocument.createElement("strong");
      strong.textContent = t;
      p.append(strong);
      box.append(p);
    }
    return box.innerHTML;
  }

  let main = null;
  let isArticle = false;
  try {
    isArticle = isProbablyReaderable(document);
    const copy = copyWithout(document, (el, s) => isIcon(s));
    // Überschriften, die mit einem Knopf oder Link in einem Rahmen stecken, würden sonst als Beiwerk wegfallen.
    copy.querySelectorAll("div > h2, div > h3, div > h4").forEach((h) => {
      const extra = clean(h.parentElement.textContent).length - clean(h.textContent).length;
      if (clean(h.textContent) && extra <= 40 && h.parentElement.querySelectorAll("h2, h3, h4, p, img").length === 1) h.parentElement.replaceWith(h);
    });
    main = new Readability(copy).parse();
  } catch (e) {
    console.warn("Lesehilfe:", e);
  }
  if (!main || (main.textContent || "").trim().length < 200) main = null;
  // Unter dem Artikel folgen bei manchen Zeitungen (derstandard.at) Werkzeuge und Forum. Ab dieser Überschrift fällt alles weg.
  const AFTER_ARTICLE = /^(Artikel-Tools|Forum: ?[\d.]* ?Postings?|Ihre Meinung zählt\.?)$/i;
  function cutAfterArticle(html) {
    const { body } = new DOMParser().parseFromString(html, "text/html");
    const mark = [...body.querySelectorAll("h1, h2, h3, h4, h5, h6, p, strong, span, div")].find((el) => AFTER_ARTICLE.test(clean(el.textContent)));
    if (!mark) return html;
    const rest = body.ownerDocument.createRange();
    rest.setStartBefore(mark);
    rest.setEnd(body, body.childNodes.length);
    rest.deleteContents();
    return clean(body.textContent).length >= 200 ? body.innerHTML : html;
  }
  let content = main ? cutAfterArticle(main.content) : "";
  if (main) {
    try { const lead = missingLead(main); if (lead.length) content = asParagraphs(lead) + content; }
    catch (e) { console.warn("Lesehilfe:", e); }
  }

  let wiki = null;
  try { wiki = globalThis.lesehilfeWiki(); } catch (e) { console.warn("Lesehilfe:", e); }
  if (wiki) return { ...wiki, full: fullPage() };

  let popup = null;
  try { popup = findWindow(); } catch (e) { console.warn("Lesehilfe:", e); }
  // Ein kleines Fenster über einem richtigen Artikel ist meist Werbung. Steckt der Artikel selbst im Fenster, reicht der Artikel.
  if (popup && isArticle && main && (popup.length < 600 || clean(main.textContent).includes(popup.sample))) popup = null;

  let byline = "";
  try {
    if (main && isArticle && !popup) byline = globalThis.lesehilfeAngabe(document, new DOMParser().parseFromString(content, "text/html").body.textContent, main.byline);
  } catch (e) { console.warn("Lesehilfe:", e); }
  return {
    url: location.href,
    byline,
    base: document.baseURI,
    title: (popup && popup.title) || (main && !popup && main.title) || document.title || location.hostname,
    lang: document.documentElement.lang || "de",
    article: popup ? popup.html : content,
    full: fullPage(),
    preferFull: !popup && (!main || !isArticle),
  };
})();
