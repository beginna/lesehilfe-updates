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
  const settings = { size: 56, theme: "yellow", bold: false, images: false, rate: 1, voice: "", fullscreen: false };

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

  function render() {
    stopSpeech();
    text.replaceChildren();
    text.lang = article.lang;
    document.title = article.title;
    const title = document.createElement("h1");
    title.textContent = article.title;
    const html = showFull ? article.full : article.article;
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const same = (a, b) => a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();
    for (const h of parsed.querySelectorAll("h1, h2")) if (same(h.textContent, article.title)) { h.remove(); break; }
    text.append(title);
    copyInto(text, parsed.body, article);
    loadImages();
    buildSentences();
    $("scope").textContent = showFull ? "Nur den Artikel zeigen" : "Ganze Seite zeigen";
    $("scope").hidden = !(article.article && article.full);
    window.scrollTo(0, 0);
  }
  function loadImages() {
    if (settings.images) text.querySelectorAll("img:not([src])").forEach((img) => { img.src = img.dataset.src; });
  }

  // ---------- Sätze finden ----------
  // Jeder Satz kennt seine Textknoten, damit er markiert und verfolgt werden kann.
  let sentences = [];
  const INLINE = new Set(["A", "STRONG", "B", "EM", "I", "SUB", "SUP"]);
  const segmenter = Intl.Segmenter ? new Intl.Segmenter("de", { granularity: "sentence" }) : null;
  // Nach diesen Abkürzungen endet kein Satz.
  const ABBR = /(?:^|[\s(„"])(?:z|B|d|h|u|a|o|ä|s|S|i|v|Chr|Dr|Prof|Nr|Mr|Mrs|St|Str|bzw|ca|usw|vgl|inkl|evtl|ggf|geb|gest|Mio|Mrd|Tel|Abs|Art|Hr|Fr|Ing|Mag|Jan|Feb|Aug|Sept|Okt|Nov|Dez|[0-9]{1,2})\.\s*$/;

  function splitSentences(str) {
    const pieces = segmenter ? [...segmenter.segment(str)].map((s) => s.segment) : str.match(/[^.!?]+[.!?]*\s*/g) || [str];
    const out = [];
    for (const piece of pieces) {
      if (out.length && ABBR.test(out[out.length - 1])) out[out.length - 1] += piece;
      else out.push(piece);
    }
    return out;
  }
  function buildSentences() {
    sentences = [];
    const blockOf = (node) => {
      let el = node.parentElement;
      while (el !== text && INLINE.has(el.tagName)) el = el.parentElement;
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
      if (!settings.images && node.parentElement.closest("figcaption")) continue;
      const block = blockOf(node);
      if (block !== current) { if (parts.length) flush(); current = block; }
      parts.push({ node, start: length });
      length += node.data.length;
    }
    if (parts.length) flush();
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

    const u = speech.utterance = makeUtterance(sentence.text);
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
      scrollToOffset(speech.index, Math.min(e.charIndex, sentence.text.length - 1));
    };
    u.onend = () => {
      if (!alive()) return;
      if (started && sentence.text.length > 40) {
        const measured = sentence.text.length / ((performance.now() - started) / 1000) / settings.rate;
        if (measured > 4 && measured < 40) speech.charsPerSecond = (speech.charsPerSecond + measured) / 2;
      }
      speakFrom(speech.index + 1);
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
        return r.height > 0 && r.bottom > 0 && (r.top >= 0 || r.bottom > viewBottom() / 2);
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
    $("speech-row").hidden = speech.state === "stopped";
    measureBar();
  }
  function markSentence(sentence) {
    text.querySelectorAll(".speaking").forEach((el) => el.classList.remove("speaking"));
    if (window.CSS && CSS.highlights) {
      CSS.highlights.delete("satz");
      if (sentence) CSS.highlights.set("satz", new Highlight(sentence.range));
    } else if (sentence && sentence.block !== text) sentence.block.classList.add("speaking");
  }
  const viewBottom = () => window.innerHeight - $("bar").offsetHeight;
  // Hält das gesprochene Wort im Bild, auch wenn ein Satz höher ist als der Bildschirm.
  function scrollToOffset(index, offset, force) {
    const s = sentences[index];
    if (!s) return;
    speech.offset = offset;
    const rect = rangeAt(s.parts, s.start + offset, s.start + offset + 1).getBoundingClientRect();
    if (!rect.height) return;
    const bottom = viewBottom();
    const top = $("exit-full").hidden ? 0 : $("exit-full").getBoundingClientRect().bottom; // nichts unter dem X vorlesen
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
  $("scope").onclick = () => { showFull = !showFull; render(); $("settings").close(); };
  $("original").onclick = showOriginal;
  $("go-back").onclick = () => { leaving = true; history.go(-2); }; // Leseansicht, Webseite, Leseansicht

  text.addEventListener("click", (e) => {
    const link = e.target.closest("a");
    if (link) {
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
    if (history.length > 1) history.back();
    else location.href = article.url;
  }
  // Klick auf das Symbol in der Leiste, während die Leseansicht offen ist
  if (ext) ext.runtime.onMessage.addListener((msg, sender) => {
    if (sender.id !== ext.runtime.id || msg.type !== "show-original") return;
    ext.tabs.getCurrent().then((tab) => { if (tab && tab.id === msg.tabId) showOriginal(); });
  });

  // ---------- Vollbild ----------
  // Der Browser beendet Vollbild bei jedem Seitenwechsel und erlaubt den Start nur beim Antippen.
  // Darum wird der Wunsch gemerkt und beim nächsten Tippen wiederhergestellt.
  const canFullscreen = !!document.fullscreenEnabled;
  let leaving = false;
  async function enterFullscreen() {
    try { await root.requestFullscreen({ navigationUI: "hide" }); return true; }
    catch (e) { console.warn(e); return false; }
  }
  async function toggleFullscreen() {
    if (document.fullscreenElement) { document.exitFullscreen(); return; }
    if (!(await enterFullscreen())) notice("Vollbild ist hier leider nicht möglich.");
  }
  function showFullscreen() {
    const on = !!document.fullscreenElement;
    $("full").textContent = on ? "Vollbild aus" : "Vollbild";
    $("fullscreen").setAttribute("aria-pressed", on);
    $("exit-full").hidden = !on;
    root.classList.toggle("is-fullscreen", on);
    measureBar();
  }
  document.addEventListener("fullscreenchange", () => {
    showFullscreen();
    const on = !!document.fullscreenElement;
    if (!leaving && on !== settings.fullscreen) change({ fullscreen: on });
  });
  $("full").onclick = toggleFullscreen;
  $("fullscreen").onclick = toggleFullscreen;
  $("exit-full").onclick = () => { if (document.fullscreenElement) document.exitFullscreen(); };
  document.addEventListener("click", (e) => {
    if (!settings.fullscreen || !canFullscreen || document.fullscreenElement) return;
    // Links verlassen die Seite, und die Freigabe-Frage braucht das Antippen für sich.
    if (e.target.closest("a, #full, #fullscreen, #exit-full, #everywhere, #original, #go-back")) return;
    enterFullscreen();
  });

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
  window.addEventListener("pagehide", () => { leaving = true; if (synth) synth.cancel(); });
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
    showFull = !!article.preferFull && !!article.full;
    $("go-back").hidden = params.get("via") !== "link";
    render();
    measureBar();
  }
  start();
})();
