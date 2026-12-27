// Großer Knopf am Seitenrand, damit niemand das kleine Browsermenü suchen muss.
(() => {
  if (window.top !== window || document.contentType !== "text/html") return;
  const host = document.createElement("div");
  // Stil direkt am Element, damit strenge Seitenregeln (CSP) ihn nicht blockieren.
  const set = (el, styles) => {
    for (const [k, v] of Object.entries(styles)) el.style.setProperty(k, v, "important");
  };
  set(host, { all: "initial", position: "fixed", right: "16px", bottom: "16px", "z-index": "2147483647" });
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Groß lesen";
  set(button, {
    font: "bold 28px/1.2 sans-serif", color: "#ffeb3b", background: "#000", border: "4px solid #ffeb3b",
    "border-radius": "16px", padding: "18px 26px", "min-height": "72px", cursor: "pointer",
  });
  button.addEventListener("click", (e) => {
    if (e.isTrusted) chrome.runtime.sendMessage({ type: "read-this-page" });
  });
  host.attachShadow({ mode: "closed" }).append(button);
  document.documentElement.append(host);
})();
