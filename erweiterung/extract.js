// Läuft in der Webseite. Der Wert des letzten Ausdrucks geht an background.js.
(() => {
  // Ganze Seite ohne Unsichtbares, Menüs und schwebende Banner.
  function fullPage() {
    const clone = document.body.cloneNode(true);
    const live = document.body.querySelectorAll("*");
    const copy = clone.querySelectorAll("*");
    const drop = [];
    live.forEach((el, i) => {
      const style = getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || style.position === "fixed") drop.push(copy[i]);
    });
    drop.forEach((el) => el.remove());
    clone.querySelectorAll("nav, footer, script, style, noscript, template, [role=navigation]").forEach((el) => el.remove());
    return clone.innerHTML;
  }

  let main = null;
  let isArticle = false;
  try {
    isArticle = isProbablyReaderable(document);
    main = new Readability(document.cloneNode(true)).parse();
  } catch (e) {
    console.warn("Lesehilfe:", e);
  }
  if (!main || (main.textContent || "").trim().length < 200) main = null;

  return {
    url: location.href,
    base: document.baseURI,
    title: (main && main.title) || document.title || location.hostname,
    lang: document.documentElement.lang || "de",
    article: main ? main.content : "",
    full: fullPage(),
    preferFull: !main || !isArticle,
  };
})();
