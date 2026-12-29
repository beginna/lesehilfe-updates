(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const root = document.documentElement;
  const text = $("text");
  const ext = globalThis.chrome && chrome.runtime && chrome.runtime.id ? chrome : null;
  const params = new URLSearchParams(location.search);
  const ALL_SITES = { origins: ["http://*/*", "https://*/*"] };

  // ---------- Einstellungen ----------
  const SIZE_MIN = 24, SIZE_MAX = 220, SIZE_STEP = 1.2;
  const settings = { size: 56, theme: "yellow", bold: false, images: false, rate: 1, voice: "" };

  async function loadSettings() {
    try {
      const saved = ext ? (await ext.storage.local.get("settings")).settings
                        : JSON.parse(localStorage.getItem("lesehilfe") || "null");
      Object.assign(settings, saved);
    } catch (e) { console.warn(e); }
  }
  function saveSettings() {
    try {
      if (ext) ext.storage.local.set({ settings });
      else localStorage.setItem("lesehilfe", JSON.stringify(settings));
    } catch (e) { console.warn(e); }
  }
  function applySettings() {
    root.dataset.farbe = settings.theme;
    root.style.setProperty("--size", settings.size + "px");
    root.classList.toggle("bold", settings.bold);
    root.classList.toggle("no-images", !settings.images);
    $("smaller").disabled = settings.size <= SIZE_MIN;
    $("bigger").disabled = settings.size >= SIZE_MAX;
    $("bold").setAttribute("aria-pressed", settings.bold);
    $("images").setAttribute("aria-pressed", settings.images);
    document.querySelectorAll("#themes button").forEach((b) =>
      b.setAttribute("aria-pressed", b.dataset.farbe === settings.theme));
    $("rate").textContent = "Tempo: " + Math.round(settings.rate * 100) + " Prozent";
  }
  function change(patch) {
    Object.assign(settings, patch);
    applySettings();
    saveSettings();
  }

  // Beim Vergrößern soll die gerade gelesene Stelle stehen bleiben.
  function resize(factor) {
    const anchor = firstVisibleRange();
    change({ size: Math.round(Math.min(SIZE_MAX, Math.max(SIZE_MIN, settings.size * factor))) });
    if (speech.state === "playing") scrollToOffset(speech.index, speech.offset, true);
    else if (anchor) window.scrollBy(0, anchor.range.getBoundingClientRect().top - anchor.top);
  }
  function firstVisibleRange() {
    if (window.scrollY < 5) return null;
    for (const s of sentences) {
      const rects = s.range.getClientRects();
      if (!rects.length || rects[rects.length - 1].bottom < 0) continue;
      // Lange Sätze: das erste sichtbare Wort suchen
      for (const m of s.text.matchAll(/\S+/g)) {
        const range = rangeAt(s.parts, s.start + m.index, s.start + m.index + 1);
        const top = range.getBoundingClientRect().top;
        if (top >= 0) return { range, top };
      }
    }
    return null;
  }

  // ---------- Text sicher aufbauen ----------
  // Fremdes HTML wird nie direkt eingesetzt, nur erlaubte Elemente werden neu erzeugt.
  const KEEP = new Set(("P H1 H2 H3 H4 H5 H6 UL OL LI BLOCKQUOTE PRE DL DT DD TABLE THEAD TBODY TFOOT TR TD TH CAPTION " +
    "FIGURE FIGCAPTION STRONG B EM I SUB SUP DIV SECTION ARTICLE MAIN HEADER ASIDE ADDRESS DETAILS SUMMARY").split(" "));
  const DROP = new Set(("SCRIPT STYLE NOSCRIPT TEMPLATE IFRAME OBJECT EMBED SVG MATH CANVAS VIDEO AUDIO FORM INPUT SELECT " +
    "TEXTAREA BUTTON LINK META HEAD TITLE DIALOG").split(" "));

  function safeUrl(value, base) {
    try {
      const url = new URL(value, base);
      return /^https?:$/.test(url.protocol) ? url : null;
    } catch { return null; }
  }
  function copyInto(target, source, article) {
    for (const node of source.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) { target.append(node.data); continue; }
      if (node.nodeType !== Node.ELEMENT_NODE) continue;
      const tag = node.tagName.toUpperCase();
      if (tag === "FORM") { copyInto(target, node, article); continue; } // manche Seiten stecken ganz in einem Formular
      if (DROP.has(tag)) continue;
      if (tag === "BR") { target.append(document.createElement("br"), "\n"); continue; }
      if (tag === "IMG") {
        const url = safeUrl(node.getAttribute("src") || node.getAttribute("data-src") || "", article.base);
        if (!url) continue;
        const img = document.createElement("img");
        img.loading = "lazy";
        img.alt = node.getAttribute("alt") || "";
        img.dataset.src = url.href; // wird erst geladen, wenn Bilder eingeschaltet sind
        target.append(img);
        continue;
      }
      let el = target;
      if (tag === "A") {
        const url = safeUrl(node.getAttribute("href") || "", article.base);
        const samePage = url && url.hash && url.href.split("#")[0] === article.url.split("#")[0];
        if (url && !samePage && node.textContent.trim()) {
          el = document.createElement("a");
          el.href = url.href;
        }
      } else if (KEEP.has(tag)) {
        el = document.createElement(tag === "DETAILS" || tag === "SUMMARY" ? "div" : tag);
      }
      copyInto(el, node, article);
      if (el !== target && (el.textContent.trim() || el.querySelector("img"))) target.append(el);
    }
  }

  let article = null;
  let showFull = false;
  let listPage = 0; // hervorgehobene Zeitungsseite in der Artikelliste
  let showList = false; // Artikelliste einer Zeitungsausgabe statt des Artikels

  function render() {
    stopSpeech();
    text.replaceChildren();
    text.lang = article.lang;
    updatePaperUi();
    if (showList) { if (article.index) renderList(); else renderChapterList(); return; }
    document.title = article.title;
    const title = document.createElement("h1");
    title.textContent = article.title;
    const html = showFull ? article.full : article.article;
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const same = (a, b) => a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();
    for (const h of parsed.querySelectorAll("h1, h2")) if (same(h.textContent, article.title)) { h.remove(); break; }
    text.append(title);
    if (!showFull) dropFootnotes(parsed.body);
    copyInto(text, parsed.body, article);
    if (!showFull && article.extras) addExtras();
    linkPageRefs();
    if (!showFull && article.byline) {
      const p = document.createElement("p");
      p.className = "byline";
      p.textContent = article.byline;
      text.append(p);
    }
    addNextArticle();
    loadImages();
    buildSentences();
    $("scope").textContent = showFull ? "Nur den Artikel zeigen" : "Ganze Seite zeigen";
    $("scope").hidden = !(article.article && article.full);
    window.scrollTo(0, 0);
  }
  // Fußnotenzeichen und Lautschrift stören beim Lesen und noch mehr beim Zuhören. Hochzahlen wie in km² bleiben.
  function dropFootnotes(body) {
    body.querySelectorAll("sup").forEach((sup) => {
      const mark = sup.textContent.trim();
      if (/^(\[[^\]]{1,20}\]\s*)+$/.test(mark) || (mark.length <= 6 && sup.querySelector("a[href*='#']"))) sup.remove();
    });
    const NOISE = /\s*\[(?:\d{1,3}|(?:Anm|A)\.\s?\d{1,3}|[^\]]{0,120}[ˈˌːəɛɔɪʊʃʒŋʁʀɐʏɑʌθðɲɕʑʲ][^\]]{0,120}|[\s,;]*)\]|\s*\((?:[\s,;:/]|anhören|\?\/i|ⓘ)*\)/g;
    for (const block of body.querySelectorAll("p, li, dd, td, figcaption")) {
      if (block.querySelector("p, li, dd, td")) continue;
      const walker = body.ownerDocument.createTreeWalker(block, NodeFilter.SHOW_TEXT);
      const nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      // Die Klammern können sich über Links und andere Teile verteilen.
      for (const m of [...nodes.map((n) => n.data).join("").matchAll(NOISE)].reverse()) {
        let pos = 0;
        for (const node of nodes) {
          const from = Math.max(0, m.index - pos), to = Math.min(node.data.length, m.index + m[0].length - pos);
          pos += node.data.length;
          if (from < to) node.data = node.data.slice(0, from) + node.data.slice(to);
        }
      }
    }
  }
  // Der Infokasten wird nur auf Wunsch gezeigt und vorgelesen.
  function addExtras() {
    const { title, html } = article.extras;
    const button = document.createElement("button");
    button.type = "button";
    button.id = "extras";
    button.textContent = title + " zeigen";
    button.onclick = () => {
      stopSpeech();
      const heading = document.createElement("h2");
      heading.textContent = title;
      const body = new DOMParser().parseFromString(html, "text/html").body;
      dropFootnotes(body);
      button.replaceWith(heading);
      copyInto(text, body, article);
      buildSentences();
      heading.scrollIntoView();
    };
    text.append(button);
  }

  // ---------- Zeitungsausgabe: Artikelliste, voriger und nächster Artikel ----------
  const paperItems = () => (article && article.index ? article.index.sections.flatMap((s) => s.items) : []);
  const paperPos = () => paperItems().findIndex((i) => i.id === article.index.current);
  function renderList() {
    const { spread, current } = article.index;
    const title = spread ? spreadTitle(spread) : article.index.title;
    const sections = spread ? spreadSections(spread) : article.index.sections;
    document.title = title;
    const make = (tag, content) => { const el = document.createElement(tag); el.textContent = content; return el; };
    text.append(make("h1", title));
    for (const section of sections) {
      if (section.name && !(spread && sections.length === 1)) text.append(make("h2", section.name));
      for (const item of section.items) {
        const link = make("a", item.title);
        link.href = item.url;
        link.className = "paper-item";
        link.classList.toggle("paper-main", !!item.main);
        if (listPage ? item.page === listPage : item.id === current) link.classList.add("last-read");
        text.append(link);
      }
    }
    if (!sections.length) text.append(make("p", "Auf dieser Seite gibt es keine Artikel."));
    buildSentences();
    $("scope").hidden = true;
    const last = text.querySelector(".last-read");
    if (last) last.scrollIntoView({ block: "center" });
    else window.scrollTo(0, 0);
  }
  // ---------- Zeitung nach Seiten ----------
  // index.spread sind die gezeigten Seiten, zum Beispiel [2, 3]. Fehlt es, zeigt die Liste die ganze Ausgabe.
  const spreadOf = (page) => {
    const { double, lastPage } = article.index;
    return !double || page === 1 ? [page] : [page - page % 2, page - page % 2 + 1].filter((n) => n <= lastPage);
  };
  const spreadSections = (spread) => article.index.sections
    .map((s) => ({ name: s.name, items: s.items.filter((i) => spread.includes(i.page)) })).filter((s) => s.items.length);
  const spreadLabel = (spread) => (spread[0] === 1 ? "Titelseite" : "Seite " + spread.join(" und "));
  const spreadTitle = (spread) => [spreadLabel(spread), ...new Set(spreadSections(spread).map((s) => s.name).filter((n) => n && !/^Seite \d/.test(n)))].join(", ");
  // Nächste oder vorige Seite mit Artikeln. Seiten nur mit Werbung werden übersprungen.
  function nextSpread(delta) {
    const { spread } = article.index;
    const pages = paperItems().map((i) => i.page).filter((p) => p && (delta > 0 ? p > spread[spread.length - 1] : p < spread[0]));
    return pages.length ? spreadOf(delta > 0 ? Math.min(...pages) : Math.max(...pages)) : null;
  }
  const keepArticle = () => { if (ext && params.get("id")) ext.storage.session.set({ [params.get("id")]: article }).catch((e) => console.warn(e)); };
  function stepSpread(delta) {
    const to = nextSpread(delta);
    if (!to) return;
    const play = speech.state === "playing";
    listPage = 0;
    article.index.spread = to;
    keepArticle();
    render();
    window.scrollTo(0, 0);
    if (play) speakFrom(0);
  }
  // Wechselt zwischen den Artikeln der Seite und allen Artikeln der Ausgabe
  function setWhole(whole) {
    const { index } = article;
    if (whole === !index.spread) return;
    listPage = 0;
    if (whole) { index.lastSpread = index.spread; index.spread = null; }
    else index.spread = index.lastSpread;
    keepArticle();
    render();
    if (whole && !text.querySelector(".last-read")) {
      const first = paperItems().find((i) => i.page >= index.lastSpread[0]);
      const link = first && [...text.querySelectorAll(".paper-item")].find((a) => a.href === new URL(first.url).href);
      if (link) link.scrollIntoView({ block: "center" });
    }
  }

  // Verweise am Absatzende wie "Seite 3, Leitartikel Seite 4" führen zum passenden Artikel der Ausgabe.
  function findRef(label, page) {
    const items = paperItems().filter((i) => i.page === page && i.id !== article.index.current);
    if (items.length < 2) return items[0] || null;
    if (label) {
      const named = items.filter((i) => i.title.toLowerCase().startsWith(label.toLowerCase()));
      if (named.length === 1) return named[0];
    }
    // Sonst zählen gemeinsame Wörter (Wortanfänge). Nur ein klarer Sieger gilt.
    const stems = (s) => new Set((s.match(/\p{L}{5,}|\p{Lu}{3,}/gu) || []).map((w) => w.toLowerCase().slice(0, 6)));
    const inTitle = stems(article.title), inText = stems(text.textContent);
    const ranked = items.map((item) => {
      let score = 0;
      for (const stem of stems(item.title)) score += inTitle.has(stem) ? 2 : inText.has(stem) ? 1 : 0;
      return { item, score };
    }).sort((a, b) => b.score - a.score);
    return ranked[0].score >= 2 && ranked[0].score > ranked[1].score ? ranked[0].item : null;
  }
  function linkPageRefs() {
    if (!article.index) return;
    const onlyRefs = /^(?:[\s,;.()\d–-]|und|bis|siehe|Seiten?|\p{Lu}[\p{L}-]*)*$/u;
    for (const block of text.querySelectorAll("p, li")) {
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
      const nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      let after = "";
      for (const node of nodes.reverse()) {
        const data = node.data;
        if (!node.parentElement.closest("a")) {
          const refs = [...data.matchAll(/(?:(\p{Lu}[\p{L}-]+)\s+)?Seiten?\s+(\d{1,3})/gu)].reverse();
          for (const m of refs) {
            const rest = data.slice(m.index + m[0].length) + after;
            const page = Number(m[2]);
            if (rest.length > 120 || !onlyRefs.test(rest) || !paperItems().some((i) => i.page === page)) continue;
            const item = findRef(m[1], page);
            const link = document.createElement("a");
            link.className = "paper-ref";
            link.href = item ? item.url : "#";
            if (item) link.title = item.title;
            else link.dataset.page = page;
            const target = node.splitText(m.index);
            target.splitText(m[0].length);
            target.replaceWith(link);
            link.append(target);
          }
        }
        after = data + after;
      }
    }
  }
  // Ein Knopf in der Leiste öffnet die Liste der Artikel oder Kapitel. Dort stehen oben auch Voriger und Nächster.
  const hasList = () => !!article && (article.index ? !!article.article : chapters.length >= 3);
  const canStep = () => hasList() || !!(showList && article && article.index && article.index.spread);
  // Ziel von Voriger oder Nächster, sonst -1
  function stepTarget(delta) {
    const paper = !!article.index;
    const from = paper ? paperPos() : showList ? beforeList.chapter : currentChapter();
    const to = from + delta;
    return from >= 0 && to >= 0 && to < (paper ? paperItems() : chapters).length ? to : -1;
  }
  function updatePaperUi() {
    const paper = !!(article && article.index), list = hasList();
    const bySpread = paper && showList && !!(article.index.spread || article.index.lastSpread);
    if (bySpread) {
      const { spread, lastSpread } = article.index;
      $("bar").classList.add("has-list");
      $("paper-list").hidden = false;
      $("paper-list").textContent = spread ? "Alle Artikel" : spreadLabel(lastSpread);
      $("step-row").hidden = !spread;
      if (!spread) return;
      $("paper-prev").textContent = "Vorige Seite";
      $("paper-next").textContent = "Nächste Seite";
      $("paper-prev").disabled = !nextSpread(-1);
      $("paper-next").disabled = !nextSpread(1);
      return;
    }
    $("bar").classList.toggle("has-list", list);
    $("paper-list").hidden = !list;
    $("paper-list").textContent = paper ? (showList ? "Zum Artikel" : "Artikel") : showList ? "Zum Text" : "Kapitel";
    $("step-row").hidden = !(list && showList);
    if ($("step-row").hidden) return;
    $("paper-prev").textContent = paper ? "Voriger Artikel" : "Voriges Kapitel";
    $("paper-next").textContent = paper ? "Nächster Artikel" : "Nächstes Kapitel";
    $("paper-prev").disabled = stepTarget(-1) < 0;
    $("paper-next").disabled = stepTarget(1) < 0;
  }
  // Am Ende eines Zeitungsartikels geht es ohne Umweg weiter.
  function addNextArticle() {
    if (!article.index || !article.article || stepTarget(1) < 0) return;
    const button = document.createElement("button");
    button.type = "button";
    button.id = "next-article";
    button.textContent = "Nächster Artikel";
    button.onclick = () => stepPaper(1);
    text.append(button);
  }

  // ---------- Kapitel in langen Texten ----------
  let chapters = []; // { title, sub, el, sentence }
  let jumped = null; // letzter Sprung: Ganz unten lässt sich eine Überschrift nicht bis nach oben schieben
  let beforeList = { scroll: 0, playing: false, chapter: 0, sentence: 0 };
  function findChapters() {
    if (showList) return;
    chapters = [];
    if (!article.index && !showFull) {
      const first = text.querySelector("h1");
      const heads = [...text.querySelectorAll("h2, h3")].filter((h) => settings.images || !onlyPictures(h));
      if (first && !/^H[23]$/.test(first.nextElementSibling ? first.nextElementSibling.tagName : "")) heads.unshift(first);
      chapters = heads.map((el) => ({ title: el === first ? "Einleitung" : el.textContent.trim(), sub: el.tagName === "H3", el,
        sentence: sentences.findIndex((s) => s.block === el) })).filter((c) => c.sentence >= 0);
    }
    jumped = null;
    updatePaperUi();
  }
  function currentChapter() {
    if (speech.state !== "stopped") return Math.max(0, chapters.findLastIndex((c) => c.sentence <= speech.index));
    if (jumped && Math.abs(jumped.scroll - scrollY) < 5) return jumped.chapter;
    return Math.max(0, chapters.findLastIndex((c) => c.el.getBoundingClientRect().top <= 120));
  }
  function goToChapter(index, play) {
    const chapter = chapters[index];
    if (!chapter) return;
    if (!play) stopSpeech();
    if (index === 0) window.scrollTo(0, 0);
    else chapter.el.scrollIntoView();
    jumped = { chapter: index, scroll: scrollY };
    if (play) speakFrom(chapter.sentence);
  }
  function closeChapterList() {
    showList = false;
    render();
    window.scrollTo(0, beforeList.scroll);
    if (beforeList.playing) speakFrom(beforeList.sentence);
  }
  function openChapterList() {
    beforeList = { scroll: scrollY, playing: speech.state === "playing", chapter: currentChapter(), sentence: speech.index };
    showList = true;
    render();
  }
  function renderChapterList() {
    const title = document.createElement("h1");
    title.textContent = "Kapitel";
    text.append(title);
    chapters.forEach((chapter, i) => {
      const link = document.createElement("a");
      link.textContent = chapter.title;
      link.href = "#";
      link.className = "paper-item";
      link.dataset.chapter = i;
      link.classList.toggle("sub", chapter.sub);
      link.classList.toggle("last-read", i === beforeList.chapter);
      text.append(link);
    });
    buildSentences();
    $("scope").hidden = true;
    if (beforeList.chapter > 0) text.querySelector(".last-read").scrollIntoView({ block: "center" });
    else window.scrollTo(0, 0);
  }

  // ---------- Zurück-Taste ----------
  // Zurück führt vom Text in die Liste, aus der er geöffnet wurde, auch nach mehreren „Nächster Artikel“.
  // depth zählt unsere eigenen Einträge im Verlauf, damit das X trotzdem mit einem Schritt zur Webseite kommt.
  let listScroll = { scroll: 0, id: "" }; // Stelle in der Artikelliste
  const place = () => ({ view: "", depth: 0, ...history.state });
  function setPlace(view, push, all = false) {
    const next = { ...place(), view, all, depth: place().depth + (push ? 1 : 0) };
    if (push) history.pushState(next, "");
    else history.replaceState(next, "");
  }
  function openPaperList() {
    showList = true;
    const { index } = article;
    const page = listPage || (paperItems()[paperPos()] || {}).page;
    if (index.spread && page) index.spread = spreadOf(page);
    render();
    if (!listPage && listScroll.id && listScroll.id === article.index.current) window.scrollTo(0, listScroll.scroll);
  }
  // Der Knopf „Artikel“ oder „Kapitel“ und sein Gegenstück „Zum Artikel“ oder „Zum Text“
  function toggleList() {
    const paper = !!article.index;
    if (showList && paper && (article.index.spread || article.index.lastSpread)) {
      if (article.index.spread) { setWhole(true); setPlace("list", true, true); }
      else if (place().all && place().depth > 0) history.back();
      else { setWhole(false); setPlace("list", false); }
      return;
    }
    if (showList) {
      if (!paper) { history.back(); return; }
      showList = false;
      render();
      setPlace("text", true);
    } else if (place().depth > (paper ? 0 : 1)) history.back(); // die Liste liegt schon im Verlauf
    else if (paper) { openPaperList(); setPlace("list", false); }
    else { openChapterList(); setPlace("list", true); }
  }
  window.addEventListener("popstate", () => {
    if (place().view === "home") {
      // Vor der Artikelliste liegt die Auswahl der Ausgaben, dazwischen nur die normale Webseite.
      leaving = true;
      const steps = article.home - place().pos;
      history.go(steps < 0 ? steps : -2);
      return;
    }
    const list = place().view === "list";
    if ($("settings").open) $("settings").close();
    if (!article) return;
    if (list && article.index && (article.index.spread || article.index.lastSpread)) {
      // Seitenliste und ganze Liste sind zwei Einträge im Verlauf.
      if (showList) { setWhole(!!place().all); return; }
      if (!!place().all === !!article.index.spread) {
        const { index } = article;
        if (place().all) { index.lastSpread = index.spread; index.spread = null; }
        else index.spread = index.lastSpread;
      }
    }
    if (list === showList) return;
    if (article.index) {
      if (list) openPaperList();
      else { showList = false; render(); }
    } else if (!list) closeChapterList();
    else if (chapters.length >= 3) openChapterList();
  });

  let paperAllowed = false, loadingPaper = false;
  const paperOrigin = (url) => {
    const { protocol, hostname } = new URL(url); // Firefox kennt hier keine Portnummer
    // Schlagzeilen auf ORF.at führen auch zu sport.ORF.at, wien.ORF.at und so weiter. Eine Frage soll für alle reichen.
    if (/(^|\.)orf\.at$/.test(hostname)) return { origins: ["https://*.orf.at/*"] };
    return { origins: [protocol + "//" + hostname + "/*"] };
  };
  async function openPaperArticle(item) {
    if (!ext || loadingPaper) return;
    loadingPaper = true;
    // Beim ersten Mal fragt der Browser nach der Erlaubnis für diese Zeitung. Das muss direkt auf das Antippen folgen.
    const asked = ext.permissions.request(paperOrigin(item.url));
    stopSpeech();
    root.classList.add("loading");
    // Im Vollbild wäre die Frage des Browsers nicht zu sehen.
    if (!paperAllowed) leaveFullscreen();
    try {
      paperAllowed = await asked.catch((e) => { console.warn(e); return false; });
      const index = { ...article.index, current: item.id, failed: false };
      if (index.spread && item.page) index.spread = spreadOf(item.page);
      if (index.site === "start") { await openIssue(item, index); return; }
      const next = paperAllowed && (item.paperUrl || index.site) ? await fetchPaperArticle(item) : null;
      if (next) { await showInPlace({ ...next, index }); return; }
      leaving = true;
      ext.runtime.sendMessage({ type: "follow-link", url: item.url, index });
    } finally {
      loadingPaper = false;
      root.classList.remove("loading");
    }
  }
  // Von der Auswahl der Ausgaben in eine Zeitung oder Beilage
  async function openIssue(item, index) {
    if (item.older && !paperAllowed) { notice("Dafür braucht die Lesehilfe Ihre Erlaubnis für diese Webseite. Bitte versuchen Sie es noch einmal."); return; }
    // Bei der Rückkehr ist die gewählte Zeile markiert.
    if (!item.older) await ext.storage.session.set({ [params.get("id")]: { ...article, index } }).catch((e) => console.warn(e));
    leaving = true;
    const home = place().pos + place().depth;
    ext.runtime.sendMessage(item.older ? { type: "older-paper", url: article.url, shown: item.older, home } : { type: "follow-link", url: item.url, home });
  }
  // Holt den Artikel, ohne diese Seite zu verlassen. Nur so bleibt das Vollbild beim Blättern bestehen.
  async function fetchPaperArticle(item) {
    try {
      const response = await fetch(item.url, { credentials: "include", signal: AbortSignal.timeout(6000) });
      if (!response.ok) return null;
      const doc = new DOMParser().parseFromString(await response.text(), "text/html");
      const read = article.index.site === "orf" ? globalThis.lesehilfeOrfArtikel : globalThis.lesehilfeOonArtikel;
      const found = read(doc, response.url) || (article.index.site ? readAnyPage(doc, response.url) : null);
      // Fehlt ein Teil des Textes, etwa ohne Anmeldung, lieber die richtige Seite öffnen.
      return found && found.words >= (item.words || 0) * 0.7 ? found : null;
    } catch (e) { console.warn(e); return null; }
  }
  // Seiten mit anderem Aufbau, auf die eine Schlagzeile führt
  function readAnyPage(doc, url) {
    const base = doc.createElement("base");
    base.href = url;
    doc.head.prepend(base);
    const info = doc.cloneNode(true); // Readability verändert die Seite
    const main = new Readability(doc).parse();
    const words = main ? main.textContent.trim().split(/\s+/).length : 0;
    return words < 150 ? null : { url, base: url, words, byline: globalThis.lesehilfeAngabe(info, main.textContent, main.byline), lang: "de", title: main.title, article: main.content, full: "", preferFull: false };
  }
  async function showInPlace(next) {
    if (showList) listScroll = { scroll: scrollY, id: next.index.current };
    const fromList = showList;
    article = next;
    showList = showFull = false;
    listPage = 0;
    // Damit auch nach dem Neuladen dieser Artikel dasteht
    params.set("url", article.url);
    history[fromList ? "pushState" : "replaceState"]({ ...place(), all: false, view: "text", depth: place().depth + (fromList ? 1 : 0) }, "", "?" + params);
    await ext.storage.session.set({ [params.get("id")]: article }).catch((e) => console.warn(e));
    render();
  }
  function stepPaper(delta) {
    if (showList && article.index && article.index.spread) { stepSpread(delta); return; }
    const to = stepTarget(delta);
    if (to < 0) return;
    if (article.index) { openPaperArticle(paperItems()[to]); return; }
    let play = speech.state === "playing";
    if (showList) { play = beforeList.playing; showList = false; render(); setPlace("text", true); }
    goToChapter(to, play);
  }
  $("paper-prev").onclick = () => stepPaper(-1);
  $("paper-next").onclick = () => stepPaper(1);
  $("paper-list").onclick = () => { listPage = 0; toggleList(); };

  function loadImages() {
    if (settings.images) text.querySelectorAll("img:not([src])").forEach((img) => { img.src = img.dataset.src; });
  }

  // ---------- Sätze finden ----------
  // Jeder Satz kennt seine Textknoten, damit er markiert und verfolgt werden kann.
  let sentences = [];
  const INLINE = new Set(["A", "STRONG", "B", "EM", "I", "SUB", "SUP"]);
  const segmenter = Intl.Segmenter ? new Intl.Segmenter("de", { granularity: "sentence" }) : null;
  // Nach diesen Abkürzungen endet kein Satz.
  const ABBR = /(?:^|[\s(„"])(?:ul|św|dt|sog|engl|lat|jr|z|B|d|h|u|a|o|ä|s|S|i|v|Chr|Dr|Prof|Nr|Mr|Mrs|St|Str|bzw|ca|usw|vgl|inkl|evtl|ggf|geb|gest|Mio|Mrd|Tel|Abs|Art|Hr|Fr|Ing|Mag|Jan|Feb|Aug|Sept|Okt|Nov|Dez|[0-9]{1,2}|(?:[Zz]um|[Aa]m|[Ii]m|[Dd]e[rmns]|[Dd]ie|[Dd]as) [0-9]{3})\.\s*$/;

  function splitSentences(str) {
    const pieces = segmenter ? [...segmenter.segment(str)].map((s) => s.segment) : str.match(/[^.!?]+[.!?]*\s*/g) || [str];
    const out = [];
    for (const piece of pieces) {
      if (out.length && ABBR.test(out[out.length - 1])) out[out.length - 1] += piece;
      else out.push(piece);
    }
    return out.flatMap(splitBeforeNumber);
  }
  // "… wird kürzer. 2027 umfasst …": Der Browser sieht hier kein Satzende, weil nach der Zahl klein weitergeschrieben wird.
  const SHORT = /(?:^|[^\p{L}])(?:max|min|mind|Abb|Kap|Bd|Anm|Hrsg|Jän|Apr|Jun|Jul|Mär|exkl|zzgl|Aufl|Ausg|Tab|Fig|Ziff|Std|Pos|Vol|Lit|Jh|sen|jun|Kl|Kat|Bez|Pkt|Sek|Stk|Fam)\.\s*$/iu;
  function splitBeforeNumber(sentence) {
    const out = [];
    for (const piece of sentence.split(/(?<=(?:\p{L}{3}|\d{4}|[)“"»%])\.["“»)]?\s+)(?=\d)/u)) {
      const last = out[out.length - 1];
      if (last && (ABBR.test(last) || SHORT.test(last))) out[out.length - 1] += piece;
      else out.push(piece);
    }
    return out;
  }
  // Unter manchen Überschriften stehen nur Bilder. Ohne Bilder wird auch die Überschrift nicht vorgelesen.
  function onlyPictures(heading) {
    let next = heading && heading.nextElementSibling;
    if (!next || next.tagName !== "FIGURE") return false;
    while (next && next.tagName === "FIGURE") next = next.nextElementSibling;
    return !next || (/^H[2-6]$/.test(next.tagName) && next.tagName <= heading.tagName);
  }
  function buildSentences() {
    sentences = [];
    const blockOf = (node) => {
      let el = node.parentElement;
      // Jede Zeile der Artikelliste ist zwar ein Link, wird aber einzeln vorgelesen.
      while (el !== text && INLINE.has(el.tagName) && !el.classList.contains("paper-item")) el = el.parentElement;
      return el;
    };
    let parts = [], length = 0, current = null;
    const flush = () => {
      const str = parts.map((p) => p.node.data).join("").replace(/\s/g, " ");
      let pos = 0;
      for (const piece of splitSentences(str)) {
        const lead = piece.length - piece.trimStart().length;
        const body = piece.trim();
        if (/[\p{L}\p{N}]/u.test(body)) {
          const start = pos + lead;
          sentences.push({ block: current, parts, start, text: body, range: rangeAt(parts, start, start + body.length) });
        }
        pos += piece.length;
      }
      parts = []; length = 0;
    };
    const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.parentElement.closest("button")) continue;
      if (!settings.images && (node.parentElement.closest("figcaption") || onlyPictures(node.parentElement.closest("h2, h3, h4, h5, h6")))) continue;
      const block = blockOf(node);
      if (block !== current) { if (parts.length) flush(); current = block; }
      parts.push({ node, start: length });
      length += node.data.length;
    }
    if (parts.length) flush();
    findChapters();
  }
  function rangeAt(parts, from, to) {
    const range = document.createRange();
    const find = (pos, end) => {
      for (const p of parts) {
        const stop = p.start + p.node.data.length;
        if (end ? pos <= stop : pos < stop) return [p.node, Math.max(0, pos - p.start)];
      }
      const last = parts[parts.length - 1];
      return [last.node, last.node.data.length];
    };
    range.setStart(...find(from, false));
    range.setEnd(...find(to, true));
    return range;
  }

  // ---------- Vorlesen ----------
  const synth = window.speechSynthesis;
  const speech = { state: "stopped", index: 0, offset: 0, run: 0, utterance: null, charsPerSecond: 14 };
  let watchTimer = 0, followTimer = 0, lastScroll = 0, wakeLock = null;

  // Firefox auf Android meldet "deu-DEU-…", Samsung "de_DE", die übrigen "de-DE".
  const isGerman = (voice) => /^(de|deu|ger)([-_]|$)/i.test(voice.lang);
  function germanVoices() {
    return (synth ? synth.getVoices() : []).filter(isGerman)
      .sort((a, b) => (b.localService - a.localService) || a.name.localeCompare(b.name));
  }
  function currentVoice() {
    const voices = germanVoices();
    return voices.find((v) => v.voiceURI === settings.voice) || voices[0] || null;
  }
  function fillVoices() {
    const voices = germanVoices();
    const chosen = currentVoice();
    $("voice").replaceChildren(...voices.map((v) => {
      const option = document.createElement("option");
      option.value = v.voiceURI;
      option.textContent = v.name + (v.localService ? "" : " (online)");
      option.selected = v === chosen;
      return option;
    }));
    $("voice").disabled = !voices.length;
    $("voice-hint").textContent = !voices.length
      ? "Der Browser meldet keine deutsche Stimme. Bitte „Stimme anhören“ ausprobieren."
      : voices.some((v) => !v.localService)
        ? "Bei Stimmen mit „online“ geht der vorgelesene Text an den Anbieter der Stimme. Die anderen arbeiten nur auf diesem Gerät."
        : "";
  }

  function makeUtterance(str) {
    const u = new SpeechSynthesisUtterance(str);
    const voice = currentVoice();
    if (voice) u.voice = voice;
    u.lang = voice ? voice.lang : "de-DE";
    u.rate = settings.rate;
    return u;
  }
  const NO_VOICE = "Das Vorlesen startet nicht. Wahrscheinlich fehlt auf diesem Gerät eine deutsche Stimme. " +
    "Bei Android: Einstellungen, dann „Text-in-Sprache“ suchen und Deutsch laden. " +
    "Bei Windows: Einstellungen, Zeit und Sprache, Spracherkennung, dann Stimmen hinzufügen. " +
    "Danach den Browser neu starten.";

  // Nach Schlagzeilen, Zwischenüberschriften und Vorspann folgt eine hörbare Pause.
  const HEADLINE_PAUSE = 900;
  function pauseAfter(index) {
    const s = sentences[index], next = sentences[index + 1];
    if (!next || next.block === s.block) return 0;
    const only = s.block.firstElementChild;
    const isLead = only && only.tagName === "STRONG" && only.textContent.trim() === s.block.textContent.trim();
    return isLead || s.block.matches("h1, h2, h3, h4, h5, h6, .paper-item") ? HEADLINE_PAUSE : 0;
  }

  function speakFrom(index) {
    clearTimeout(watchTimer);
    clearInterval(followTimer);
    const run = ++speech.run; // macht Rückmeldungen älterer Sätze ungültig
    if (!synth) { notice("Dieser Browser kann nicht vorlesen."); return; }
    synth.cancel();
    if (index >= sentences.length) { stopSpeech(); return; }
    speech.index = Math.max(0, index);
    speech.offset = 0;
    speech.state = "playing";
    updateSpeechUi();
    keepAwake(true);
    const sentence = sentences[speech.index];
    markSentence(sentence);
    scrollToOffset(speech.index, 0);

    const spoken = globalThis.lesehilfeAussprache(sentence.text);
    const u = speech.utterance = makeUtterance(spoken.text);
    let started = 0, hasBoundary = false;
    const alive = () => run === speech.run;
    const fail = () => {
      if (!alive()) return;
      stopSpeech();
      notice(NO_VOICE);
    };
    u.onstart = () => {
      if (!alive()) return;
      clearTimeout(watchTimer);
      started = performance.now();
      // Ohne Wort-Meldungen der Stimme wird die Stelle aus dem Sprechtempo geschätzt.
      followTimer = setInterval(() => {
        if (!alive() || hasBoundary) return;
        const guess = (performance.now() - started) / 1000 * speech.charsPerSecond * settings.rate;
        scrollToOffset(speech.index, Math.min(sentence.text.length - 1, Math.floor(guess)));
      }, 400);
    };
    u.onboundary = (e) => {
      if (!alive()) return;
      hasBoundary = true;
      scrollToOffset(speech.index, Math.min(spoken.toSource(e.charIndex), sentence.text.length - 1));
    };
    u.onend = () => {
      if (!alive()) return;
      if (started && sentence.text.length > 40) {
        const measured = sentence.text.length / ((performance.now() - started) / 1000) / settings.rate;
        if (measured > 4 && measured < 40) speech.charsPerSecond = (speech.charsPerSecond + measured) / 2;
      }
      clearInterval(followTimer);
      // Wird in der Pause angehalten oder gesprungen, ist dieser Lauf ungültig.
      setTimeout(() => { if (alive()) speakFrom(speech.index + 1); }, pauseAfter(speech.index));
    };
    u.onerror = (e) => { if (e.error !== "canceled" && e.error !== "interrupted") fail(); };
    // Kurze Pause, weil manche Browser direkt nach cancel() den nächsten Satz verschlucken.
    setTimeout(() => {
      if (!alive()) return;
      synth.speak(u);
      watchTimer = setTimeout(fail, 8000);
    }, 40);
  }
  // Pause merkt sich den Satz. Das eingebaute pause() ist auf Android unzuverlässig.
  function haltSpeech(state) {
    speech.run++;
    clearTimeout(watchTimer);
    clearInterval(followTimer);
    if (synth) synth.cancel();
    speech.state = state;
    keepAwake(false);
    updateSpeechUi();
  }
  function stopSpeech() {
    haltSpeech("stopped");
    markSentence(null);
  }
  function togglePlay() {
    if (speech.state === "playing") haltSpeech("paused");
    else if (speech.state === "paused") speakFrom(speech.index);
    else {
      const first = sentences.findIndex((s) => {
        const r = s.range.getBoundingClientRect();
        return r.height > 0 && r.bottom > viewTop() && (r.top >= viewTop() || r.bottom > viewBottom() / 2);
      });
      speakFrom(Math.max(0, first));
    }
  }
  function step(delta) {
    const target = Math.max(0, Math.min(sentences.length - 1, speech.index + delta));
    speakFrom(target);
  }
  function updateSpeechUi() {
    $("play").textContent = { stopped: "Vorlesen", playing: "Pause", paused: "Weiterlesen" }[speech.state];
    const on = speech.state !== "stopped";
    // Fällt der Knopf mit dem Tastaturfokus weg, springt der Fokus auf Vorlesen statt ins Leere.
    const lost = on ? ["smaller", "bigger", "full"] : ["prev", "next", "stop"];
    if (lost.includes(document.activeElement && document.activeElement.id)) $("play").focus({ preventScroll: true });
    $("bar").classList.toggle("speaking", on);
    for (const id of ["smaller", "bigger", "full"]) $(id).hidden = on;
    for (const id of ["prev", "next", "stop"]) $(id).hidden = !on;
    updatePaperUi();
    measureBar();
  }
  function markSentence(sentence) {
    text.querySelectorAll(".speaking").forEach((el) => el.classList.remove("speaking"));
    if (window.CSS && CSS.highlights) {
      CSS.highlights.delete("satz");
      if (sentence) CSS.highlights.set("satz", new Highlight(sentence.range));
    } else if (sentence && sentence.block !== text) sentence.block.classList.add("speaking");
  }
  // Oben verdecken das X im Vollbild und die Knöpfe über einer Liste den Text.
  const viewTop = () => Math.max($("exit-full").hidden ? 0 : $("exit-full").getBoundingClientRect().bottom,
    $("step-row").hidden ? 0 : $("step-row").offsetHeight);
  const viewBottom = () => window.innerHeight - $("bar").offsetHeight;
  // Hält das gesprochene Wort im Bild, auch wenn ein Satz höher ist als der Bildschirm.
  function scrollToOffset(index, offset, force) {
    const s = sentences[index];
    if (!s) return;
    speech.offset = offset;
    const rect = rangeAt(s.parts, s.start + offset, s.start + offset + 1).getBoundingClientRect();
    if (!rect.height) return;
    const bottom = viewBottom();
    const top = viewTop();
    if (force || rect.top < top || rect.bottom > bottom - rect.height * 0.5) {
      // Folgen die Sprünge dicht aufeinander, würde sanftes Scrollen nie ankommen.
      const now = performance.now();
      const smooth = !force && now - lastScroll > 1200 && !matchMedia("(prefers-reduced-motion: reduce)").matches;
      lastScroll = now;
      window.scrollBy({ top: rect.top - top - Math.min(24, bottom * 0.1), behavior: smooth ? "smooth" : "auto" });
    }
  }
  async function keepAwake(on) {
    try {
      if (on && !wakeLock && navigator.wakeLock) {
        wakeLock = navigator.wakeLock.request("screen");
        const lock = await wakeLock;
        lock.addEventListener("release", () => { wakeLock = null; });
      } else if (!on && wakeLock) {
        const lock = await wakeLock;
        wakeLock = null;
        await lock.release();
      }
    } catch { wakeLock = null; }
  }

  // ---------- Bedienung ----------
  function notice(message) {
    $("notice-text").textContent = message;
    $("notice").hidden = false;
    $("notice-close").focus();
  }
  function measureBar() { root.style.setProperty("--bar-height", $("bar").offsetHeight + "px"); }

  $("notice-close").onclick = () => { $("notice").hidden = true; };
  $("smaller").onclick = () => resize(1 / SIZE_STEP);
  $("bigger").onclick = () => resize(SIZE_STEP);
  $("play").onclick = togglePlay;
  $("stop").onclick = stopSpeech;
  $("prev").onclick = () => step(-1);
  $("next").onclick = () => step(1);
  $("menu").onclick = () => {
    if (speech.state === "playing") haltSpeech("paused");
    fillVoices();
    $("settings").showModal();
    $("settings").scrollTop = 0;
  };
  $("settings-close").onclick = () => $("settings").close();
  $("settings").addEventListener("close", () => { if (synth && speech.state !== "playing") synth.cancel(); });
  $("themes").onclick = (e) => { if (e.target.dataset.farbe) change({ theme: e.target.dataset.farbe }); };
  $("bold").onclick = () => change({ bold: !settings.bold });
  $("images").onclick = () => {
    stopSpeech();
    change({ images: !settings.images });
    loadImages();
    buildSentences();
  };
  const setRate = (delta) => change({ rate: Math.round(Math.min(2, Math.max(0.5, settings.rate + delta)) * 10) / 10 });
  $("slower").onclick = () => setRate(-0.1);
  $("faster").onclick = () => setRate(0.1);
  $("voice").onchange = (e) => change({ voice: e.target.value });
  $("voice-test").onclick = () => {
    if (!synth) { notice("Dieser Browser kann nicht vorlesen."); return; }
    synth.cancel();
    const u = speech.utterance = makeUtterance("Guten Tag. So klingt diese Stimme beim Vorlesen.");
    $("voice-hint").textContent = "";
    let ok = false;
    u.onstart = () => { ok = true; };
    setTimeout(() => synth.speak(u), 40);
    setTimeout(() => { if (!ok && speech.utterance === u) $("voice-hint").textContent = NO_VOICE; }, 6000);
  };
  $("scope").onclick = () => { showList = false; showFull = !showFull; render(); $("settings").close(); };
  $("original").onclick = showOriginal;
  $("go-back").onclick = () => { leaving = true; history.go(-2 - place().depth); }; // Leseansicht, Webseite, Leseansicht

  text.addEventListener("click", (e) => {
    const link = e.target.closest("a");
    if (link) {
      if (link.dataset.chapter) {
        e.preventDefault();
        showList = false;
        render();
        setPlace("text", true);
        goToChapter(Number(link.dataset.chapter), beforeList.playing);
        return;
      }
      if (link.dataset.page) {
        e.preventDefault();
        listPage = Number(link.dataset.page);
        toggleList();
        return;
      }
      if ((link.classList.contains("paper-item") || link.classList.contains("paper-ref")) && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        e.preventDefault();
        openPaperArticle(paperItems().find((i) => i.url === link.href));
        return;
      }
      if (ext && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        e.preventDefault();
        stopSpeech();
        leaving = true;
        ext.runtime.sendMessage({ type: "follow-link", url: link.href });
      }
      return;
    }
    // Während des Vorlesens: auf einen Satz tippen, um dort weiterzulesen.
    if (speech.state === "stopped" || !getSelection().isCollapsed) return;
    const hit = sentences.findIndex((s) => [...s.range.getClientRects()].some((r) =>
      e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom));
    if (hit >= 0) speakFrom(hit);
  });

  document.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || $("settings").open) return;
    if (e.key === "+") resize(SIZE_STEP);
    else if (e.key === "-") resize(1 / SIZE_STEP);
    else if (e.key.toLowerCase() === "v") togglePlay();
    else if (e.key.toLowerCase() === "f" && canFullscreen) toggleFullscreen();
    else if (e.key === "Escape") stopSpeech();
    else if (canStep() && e.key.toLowerCase() === "n") stepPaper(1);
    else if (canStep() && e.key.toLowerCase() === "p") stepPaper(-1);
    else if (speech.state !== "stopped" && e.key === "ArrowLeft") step(-1);
    else if (speech.state !== "stopped" && e.key === "ArrowRight") step(1);
    else return;
    e.preventDefault();
  });

  // Die Webseite liegt im Verlauf direkt vor der Leseansicht. Zurück erhält dort die Stelle auf der Seite.
  function showOriginal() {
    if (!article || !article.url) return;
    leaving = true;
    stopSpeech();
    if (history.length > 1 + place().depth) history.go(-1 - place().depth);
    else location.href = article.url;
  }
  // Klick auf das Symbol in der Leiste, während die Leseansicht offen ist
  if (ext) ext.runtime.onMessage.addListener((msg, sender) => {
    if (sender.id !== ext.runtime.id || msg.type !== "show-original") return;
    ext.tabs.getCurrent().then((tab) => { if (tab && tab.id === msg.tabId) showOriginal(); });
  });

  // ---------- Vollbild ----------
  // Nur auf ausdrücklichen Wunsch: über den Knopf oder die Taste F, nie von selbst.
  const canFullscreen = !!document.fullscreenEnabled;
  let leaving = false;
  const isFull = () => !!document.fullscreenElement;
  async function leaveFullscreen() {
    if (isFull()) await document.exitFullscreen().catch((e) => console.warn(e));
  }
  async function toggleFullscreen() {
    if (isFull()) { leaveFullscreen(); return; }
    try { await root.requestFullscreen({ navigationUI: "hide" }); }
    catch (e) { console.warn(e); notice("Vollbild ist hier leider nicht möglich."); }
  }
  document.addEventListener("fullscreenchange", () => {
    const on = isFull();
    $("full").textContent = on ? "Vollbild aus" : "Vollbild";
    $("fullscreen").setAttribute("aria-pressed", on);
    $("exit-full").hidden = !on;
    root.classList.toggle("is-fullscreen", on);
    measureBar();
  });
  $("full").onclick = toggleFullscreen;
  $("fullscreen").onclick = toggleFullscreen;
  // Das X beendet alles auf einmal: Vollbild aus und zurück zur normalen Webseite.
  $("exit-full").onclick = async () => {
    await leaveFullscreen();
    // Hinter der Testseite steckt keine normale Webseite, dort endet nur das Vollbild.
    if (ext) showOriginal();
  };

  async function showEverywhere() {
    if (!ext) { $("everywhere-section").hidden = true; return; }
    $("everywhere").setAttribute("aria-pressed", await ext.permissions.contains(ALL_SITES));
  }
  $("everywhere").onclick = async () => {
    // request() muss direkt auf das Antippen folgen, sonst lehnt der Browser ab.
    const on = $("everywhere").getAttribute("aria-pressed") === "true";
    try { await (on ? ext.permissions.remove(ALL_SITES) : ext.permissions.request(ALL_SITES)); }
    catch (e) { console.warn(e); }
    ext.runtime.sendMessage({ type: "everywhere-changed" });
    showEverywhere();
  };

  window.addEventListener("resize", measureBar);
  window.addEventListener("pagehide", () => { leaving = true;
    if (synth) synth.cancel();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && speech.state === "playing") keepAwake(true);
  });
  if (synth) synth.addEventListener("voiceschanged", fillVoices);

  // ---------- Start ----------
  function infoPage(title, paragraphs, url) {
    const html = document.createElement("div");
    for (const t of paragraphs) { const p = document.createElement("p"); p.textContent = t; html.append(p); }
    article = { url: url || "", base: url || "https://example.invalid/", title, lang: "de", article: html.innerHTML, full: "" };
    $("original").hidden = !url;
  }
  async function start() {
    await loadSettings();
    applySettings();
    root.classList.toggle("no-fullscreen", !canFullscreen);
    $("fullscreen").hidden = !canFullscreen;
    fillVoices();
    showEverywhere();
    const id = params.get("id");
    if (globalThis.LESEHILFE_DEMO) { article = globalThis.LESEHILFE_DEMO; $("nav-section").hidden = true; }
    else if (id && ext) article = (await ext.storage.session.get(id))[id];
    if (!article) {
      const url = safeUrl(params.get("url") || "");
      if (params.has("fehler")) infoPage("Diese Seite geht leider nicht", [
        "Der Browser erlaubt der Lesehilfe hier keinen Zugriff. Das gilt zum Beispiel für PDF-Dateien, leere Tabs und Einstellungsseiten.",
        "Öffnen Sie eine Webseite und drücken Sie dann noch einmal auf die Lesehilfe."]);
      else infoPage("Diese Seite ist nicht mehr gespeichert", [
        url ? "Drücken Sie auf „Mehr“ und dann auf „Normale Webseite zeigen“. Danach können Sie die Lesehilfe neu starten."
            : "Öffnen Sie eine Webseite und drücken Sie dann auf die Lesehilfe."], url && url.href);
    }
    const back = place();
    // Nach dem Neuladen oder der Rückkehr von einer anderen Seite steht im Verlauf, ob zuletzt die Liste offen war.
    showList = !!article.index && (!article.article || back.view === "list");
    history.scrollRestoration = "manual";
    if (showList && back.view === "list" && !back.all && article.index.lastSpread && !article.index.spread) article.index.spread = article.index.lastSpread;
    showFull = !!article.preferFull && !!article.full;
    const first = paperItems()[0];
    if (first) ext.permissions.contains(paperOrigin(first.url)).then((yes) => { paperAllowed = yes; });
    $("go-back").hidden = params.get("via") !== "link";
    render();
    if (!back.view) {
      history.replaceState({ ...place(), pos: history.length - 1 }, "");
      if (article.home !== undefined && showList) { setPlace("home", false); setPlace("list", true); }
      // Kam der Artikel aus der Liste, aber über seine Webseite, liegt die Liste noch nicht hinter ihm.
      else if (article.index && !showList && params.get("via") === "link") { setPlace("list", false); setPlace("text", true); }
      else setPlace(showList ? "list" : "text", false);
    } else if (back.view === "list" && !article.index && chapters.length >= 3) openChapterList();
    measureBar();
    if (article.index && article.index.failed) notice(article.index.site === "start"
      ? "Die vorige Zeitung ließ sich nicht öffnen. Bitte versuchen Sie es noch einmal."
      : "Der Artikel ließ sich nicht öffnen. Bitte versuchen Sie es noch einmal oder wählen Sie einen anderen.");
  }
  start();
})();
