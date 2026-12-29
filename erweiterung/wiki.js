// Wikipedia und andere Seiten mit derselben Software (MediaWiki): Einleitung zuerst, Kapitel mit Überschriften,
// ohne Fußnoten, Lautschrift, Koordinaten und Quellenanhang. Der Infokasten kommt getrennt mit.
// Gibt null zurück, wenn die Seite kein solcher Artikel ist.
globalThis.lesehilfeWiki = (doc = document, url = location.href) => {
  const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
  const heading = doc.querySelector("#firstHeading, h1.firstHeading");
  // Auch kleine Kästen am Seitenrand heißen so, der Artikel ist der längste.
  const live = [...doc.querySelectorAll("#mw-content-text .mw-parser-output, #bodyContent .mw-parser-output, #mw-content-text")]
    .sort((a, b) => b.matches(".mw-parser-output") - a.matches(".mw-parser-output") || b.textContent.length - a.textContent.length)[0];
  if (!heading || !live) return null;
  const root = live.cloneNode(true);
  const title = clean(heading.textContent);
  const make = (tag, content) => { const el = doc.createElement(tag); el.textContent = content; return el; };

  root.querySelectorAll([
    "style, script, link, noscript, .mw-editsection, .mw-empty-elt, .mw-indicators, .mw-jump-link",
    "sup.reference, sup.noprint, .mw-ref, .references, .reflist, .refbegin, ol.references",
    "#toc, .toc, .navbox, .NavFrame, .navigation-not-searchable, .hatnote, .rellink, .metadata, .ambox, .sistersitebox, .sister-wikipedia, .catlinks, .printfooter, .mw-authority-control, #normdaten, .normdaten",
    "#Vorlage_Dieser_Artikel, #Vorlage_Begriffsklaerung, #coordinates, .coordinates, .geo-default, .geo-nondefault, .geo",
    ".IPA, .ext-phonos, .mw-tmh-player, .mw-kartographer-container, [style*='display:none'], [style*='display: none']",
  ].join(",")).forEach((el) => el.remove());
  // Winzige Bilder sind Fähnchen und Symbole
  root.querySelectorAll("img").forEach((img) => { if (Number(img.getAttribute("width")) < 50 && img.hasAttribute("width")) img.remove(); });

  // Infokasten: aus jeder Tabellenzeile wird ein Satz wie "Fläche: 124,5 km²"
  const info = doc.createElement("div");
  const isInfo = (el) => /infobox|taxobox/i.test(el.className + " " + el.id);
  for (const box of [...root.querySelectorAll("table, div.infobox")].filter(isInfo)) {
    if (!root.contains(box)) continue; // steckte in einem anderen Kasten
    box.querySelectorAll("br").forEach((br) => br.replaceWith(", "));
    for (const row of box.querySelectorAll("tr")) {
      if (row.querySelector("table")) continue;
      const cells = [...row.children].map((c) => clean(c.textContent).replace(/,\s*\(/g, " (").replace(/([:,])(\s*,)+/g, "$1").replace(/( ?,)+$/, "").replace(/^(, ?)+/, "")).filter(Boolean);
      if (!cells.length || cells[0] === title || /^(Koordinaten|Coordinates|Karte)\b/i.test(cells[0])) continue;
      if (cells.length > 1) info.append(make("p", cells[0].replace(/:$/, "") + ": " + cells.slice(1).join(", ")));
      else info.append(make(row.querySelector("th") ? "h3" : "p", cells[0]));
    }
    box.remove();
  }
  info.querySelectorAll("h3").forEach((h) => { if (!h.nextElementSibling || h.nextElementSibling.tagName === "H3") h.remove(); });

  // Bilder samt Text darunter, damit beides mit "Bilder zeigen" kommt und geht
  for (const el of root.querySelectorAll("div.thumb, li.gallerybox")) {
    const figure = doc.createElement("figure");
    figure.append(...el.querySelectorAll("img"));
    const caption = el.querySelector(".thumbcaption, .gallerytext");
    if (caption && clean(caption.textContent)) figure.append(make("figcaption", clean(caption.textContent)));
    if (figure.childNodes.length) el.replaceWith(figure); else el.remove();
  }
  root.querySelectorAll("ul.gallery").forEach((list) => {
    list.querySelectorAll(".gallerycaption").forEach((el) => el.remove());
    list.replaceWith(...list.children);
  });

  // Überschriften stecken mit dem Knopf "Bearbeiten" in einem Rahmen, Kapitel manchmal in eigenen Abschnitten.
  root.querySelectorAll(".mw-heading").forEach((box) => { const h = box.querySelector("h1, h2, h3, h4, h5, h6"); if (h) box.replaceWith(h); });
  for (const section of [...root.querySelectorAll("section")].reverse()) section.replaceWith(...section.childNodes);
  const level = (el) => (/^H[1-6]$/.test(el.tagName) ? Number(el.tagName[1]) : 0);
  const APPENDIX = /^(Einzelnachweise|Einzelbelege|Belege|Nachweise|Quellen|Fußnoten|Anmerkungen|Literatur|Weblinks|Literatur und Weblinks|Weblinks und Literatur|Quellen und Literatur|Anmerkungen und Einzelnachweise|Einzelnachweise und Anmerkungen|References|Notes|Notes and references|Citations|Sources|Further reading|External links)$/i;
  for (const h of [...root.querySelectorAll("h2, h3, h4, h5, h6")]) {
    h.textContent = clean(h.textContent);
    if (!h.isConnected && !root.contains(h)) continue;
    if (!APPENDIX.test(h.textContent)) continue;
    while (h.nextElementSibling && !(level(h.nextElementSibling) && level(h.nextElementSibling) <= level(h))) h.nextElementSibling.remove();
    h.remove();
  }
  // Übrig gebliebene Überschriften ohne Inhalt
  for (const h of [...root.querySelectorAll("h2, h3, h4, h5, h6")].reverse()) {
    const next = h.nextElementSibling;
    if (h.parentElement === root && (!next || (level(next) && level(next) <= level(h)))) h.remove();
  }
  if (clean(root.textContent).length < 80) return null;
  return { url, base: doc === document ? document.baseURI : url, title, lang: doc.documentElement.lang || "de", article: root.innerHTML, full: "", preferFull: false, extras: info.childElementCount ? { title: "Infokasten", html: info.innerHTML } : null };
};
