// ORF.at: Startseite als Schlagzeilenliste und einzelne Meldungen. Erkannt wird der Aufbau der Seite, sonst kommt null zurück.
(() => {
  const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
  const strongLead = (text) => {
    const p = document.createElement("p");
    const strong = document.createElement("strong");
    strong.textContent = text;
    p.append(strong);
    return p;
  };
  // Nur Absätze, Zwischenüberschriften, Listen und Bilder. Videos, Tonbeiträge, Teilen und Verweiskästen bleiben draußen.
  const WANTED = "p, h2, h3, h4, ul, ol, blockquote, table, figure";
  function storyText(box) {
    const out = document.createElement("div");
    let words = 0;
    for (const el of box.querySelectorAll(WANTED)) {
      if (el.parentElement.closest(WANTED) || el.closest("aside, section, form, .audio-embed, .video, .story-footer, .ticker-story-meta, .story-banner, [aria-hidden=true]")) continue;
      const copy = el.cloneNode(true);
      copy.querySelectorAll("script, style, button, iframe, aside, footer, .sr-only, [aria-hidden=true]").forEach((x) => x.remove());
      const text = clean(copy.textContent);
      if (!el.matches("figure")) {
        if (!text) continue;
        words += text.split(" ").length;
      }
      out.append(copy);
    }
    return { html: out.innerHTML, words };
  }

  // Eigene Seite einer Meldung. doc kann auch eine nachgeladene Seite sein.
  globalThis.lesehilfeOrfArtikel = (doc = document, url = location.href) => {
    const heading = doc.querySelector(".story-lead-headline, .mosaik-story-lead h1");
    const box = doc.querySelector(".story-content .story-story, .mosaik-story-template .story-components");
    if (!heading || !box) return null;
    const { html, words } = storyText(box);
    if (words < 15) return null; // zum Beispiel ein Liveticker, der erst später geladen wird
    const head = heading.closest(".story-lead, .mosaik-story-lead");
    const get = (selector) => clean((head && head.querySelector(selector) || {}).textContent);
    const keyword = get(".keyword"), lead = get(".story-lead-text, .content > .text");
    const title = clean(heading.textContent);
    const meta = heading.closest(".story-lead, .mosaik-story-lead, .story-wrapper, main, body");
    const find = (selector) => (meta.querySelector(selector) || doc.querySelector(selector) || {}).textContent;
    const byline = globalThis.lesehilfeAngabeOrf(find(".story-footer .byline, .story-meta .meta"), find(".story-meta-dates .print-only, .story-meta .date"));
    return { url, base: url, words, byline, lang: "de", title: keyword ? keyword + ": " + title : title,
      article: (lead ? strongLead(lead).outerHTML : "") + html, full: "", preferFull: false };
  };

  globalThis.lesehilfeOrfStart = () => {
    const ticker = document.querySelector("#ticker");
    if (!ticker || !ticker.querySelector(".ticker-ressort article.ticker-story")) return null;
    const seen = new Set();
    const titles = new Set();
    // Oben zählt jedes Bild mit eigenem Titel. Weiter unten fällt weg, was oben schon steht.
    const collect = (links, top) => links.map(({ link, title }) => {
      const url = link && /^https?:$/.test(link.protocol) ? link.href : "";
      if (!url || !title || titles.has(title) || (!top && seen.has(url))) return null;
      const id = seen.has(url) ? url + "#" + seen.size : url;
      seen.add(url);
      titles.add(title);
      return { id, title, url, page: 0, words: 0 };
    }).filter(Boolean);
    const sections = [];
    // Oben stehen die Themen mit Bild. Ihr Titel kommt zweimal vor, die Fassung fürs Handy ist nicht gekürzt.
    sections.push({ name: "Topthemen", items: collect([...document.querySelectorAll(".oon-grid a[href], .oon-grid-item a[href]")].map((link) => {
      const texts = [".oon-grid-texts-container-mobile h1", "h1", "h2, h3", ".oon-grid-texts-headline"].map((q) => clean((link.querySelector(q) || {}).textContent));
      return { link, title: texts.find(Boolean) || clean((link.querySelector("img[alt]") || { alt: "" }).alt) };
    }), true) });
    for (const ressort of ticker.querySelectorAll(".ticker-ressort")) {
      sections.push({ name: clean((ressort.querySelector(".ticker-ressort-title") || {}).textContent),
        items: collect([...ressort.querySelectorAll("article.ticker-story .ticker-story-headline a[href]")].map((link) => ({ link, title: clean(link.textContent) }))) });
    }
    const index = { title: "Nachrichten von ORF.at", sections: sections.filter((s) => s.items.length), current: null, failed: false, site: "orf" };
    const result = { url: location.href, base: document.baseURI, lang: "de", title: index.title, article: "", full: "", preferFull: false, index };

    // Eine auf der Startseite aufgeklappte Meldung steht in der Adresse: orf.at/#/stories/3452338/
    const open = (location.hash.match(/stories\/(\d+)/) || [])[1];
    const story = open && ticker.querySelector(`article.ticker-story[data-id="${open}"]`);
    const box = story && story.querySelector(".ticker-story-text .story-story");
    const link = story && story.querySelector(".ticker-story-headline a[href]");
    if (box && link) {
      const { html, words } = storyText(box);
      if (words >= 15) {
        index.current = link.href;
        result.title = clean(link.textContent);
        result.article = html;
        result.byline = globalThis.lesehilfeAngabeOrf((story.querySelector(".ticker-story-meta .byline") || {}).textContent, "");
      }
    }
    return result;
  };
})();
