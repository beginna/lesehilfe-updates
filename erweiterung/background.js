// Öffnet die Leseansicht für einen Tab. Alle Daten bleiben auf dem Gerät.
const ALL_SITES = { origins: ["http://*/*", "https://*/*"] };
const KEEP_ARTICLES = 12;
const opening = new Set(); // Tabs, deren verlinkte Seite gerade gelesen wird

// Das Symbol schaltet um: Leseansicht an, beim nächsten Klick zurück zur normalen Webseite.
chrome.action.onClicked.addListener((tab) => {
  if ((tab.url || "").startsWith(chrome.runtime.getURL("reader.html"))) {
    chrome.runtime.sendMessage({ type: "show-original", tabId: tab.id }).catch((e) => console.warn(e));
  } else openReader(tab.id);
});

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (sender.id !== chrome.runtime.id || !sender.tab) return;
  if (msg.type === "read-this-page") openReader(sender.tab.id);
  if (msg.type === "follow-link") followLink(sender.tab.id, msg.url, msg.index, msg.home);
  if (msg.type === "older-paper") openOlderPaper(sender.tab.id, msg.url, msg.shown, msg.home).catch((e) => console.warn(e));
  if (msg.type === "everywhere-changed") syncPageButton();
});

chrome.runtime.onInstalled.addListener(syncPageButton);
chrome.runtime.onStartup.addListener(syncPageButton);
chrome.permissions.onAdded.addListener(syncPageButton);
chrome.permissions.onRemoved.addListener(syncPageButton);

// Links aus der Leseansicht: Seite laden, danach wieder in Großschrift zeigen.
// index ist die Artikelliste einer Zeitungsausgabe. Sie wandert mit, damit man weiterblättern kann.
// home ist die Stelle im Verlauf, an der die Auswahl der Ausgaben liegt. Dorthin führt die Zurück-Taste.
async function followLink(tabId, url, index = null, home = null) {
  if (!/^https?:/i.test(url)) return;
  if (await chrome.permissions.contains({ origins: [hostPattern(url)] })) {
    await chrome.storage.session.set({ ["pending-" + tabId]: { index, home } });
  }
  await chrome.tabs.update(tabId, { url });
}

// Firefox kennt in solchen Mustern keine Portnummer, deshalb hostname statt origin.
function hostPattern(url) {
  const { protocol, hostname } = new URL(url);
  return protocol + "//" + hostname + "/*";
}

// Schon beim Adresswechsel starten: Die Skripte warten nur auf den Text der Seite, nicht auf Werbung und Bilder.
chrome.tabs.onUpdated.addListener(async (tabId, info, tab) => {
  if ((info.status !== "complete" && !info.url) || !/^https?:/i.test(tab.url || "")) return;
  const key = "pending-" + tabId;
  const pending = (await chrome.storage.session.get(key))[key];
  if (!pending || opening.has(tabId)) return;
  opening.add(tabId);
  try {
    await chrome.storage.session.remove(key);
    await openReader(tabId, true, pending.index, pending.home);
  } finally {
    opening.delete(tabId);
  }
});

chrome.tabs.onRemoved.addListener((tabId) => chrome.storage.session.remove("pending-" + tabId));

async function readPage(tabId, viaLink) {
  try {
    await chrome.scripting.executeScript({ target: { tabId }, func: (v) => { globalThis.lesehilfeViaLink = v; }, args: [viaLink] });
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      files: ["lib/Readability.js", "lib/Readability-readerable.js", "autor.js", "epaper.js", "orf.js", "wiki.js", "extract.js"],
    });
    return results[0].result;
  } catch (e) {
    console.warn("Seite nicht lesbar:", e);
    return null;
  }
}

// Ältere Ausgaben haben keine erkennbare Adresse. Deshalb drückt die Lesehilfe auf der Seite den Pfeil "Vorheriger Tag".
async function openOlderPaper(tabId, url, shown, home) {
  const { origin } = new URL(url);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const end = Date.now() + 25000;
  let day = "";
  await chrome.tabs.update(tabId, { url });
  while (Date.now() < end && !(day && day < shown)) {
    await wait(300);
    const tab = await chrome.tabs.get(tabId);
    if (/^https?:/.test(tab.url || "") && new URL(tab.url).origin !== origin) return; // inzwischen woanders
    // Wechselt die Seite, bricht das Skript ab. Der nächste Durchlauf liest dann die neue Seite.
    const run = chrome.scripting.executeScript({ target: { tabId }, func: pressPreviousDay, args: [shown] }).then((r) => r[0].result, () => "");
    day = await Promise.race([run, wait(9000)]) || "";
  }
  await openReader(tabId, "older", null, home, !(day && day < shown));
}
// Läuft in der Webseite. Gibt den Tag der gezeigten Ausgabe zurück.
async function pressPreviousDay(shown) {
  const day = () => {
    const link = document.querySelector('#mainEditions a[href*="-epa-"]');
    return link ? (link.href.match(/-(\d{4}-\d\d-\d\d)-epa-/) || [])[1] || "" : "";
  };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const button = document.querySelector("#epaper-prev-day");
  for (let i = 0; i < 30 && (!button || button.disabled || !day()); i++) {
    if (day() && day() < shown) return day();
    await wait(100);
  }
  const before = day();
  if (!button || button.disabled || !before || before < shown) return before;
  button.click();
  for (let i = 0; i < 25 && day() === before; i++) await wait(200);
  return day();
}

async function openReader(tabId, viaLink = false, index = null, home = null, failed = false) {
  const page = chrome.runtime.getURL("reader.html");
  let article = await readPage(tabId, viaLink);
  if (!article && viaLink) {
    // Die Seite hat während des Ladens noch einmal gewechselt.
    await new Promise((r) => setTimeout(r, 700));
    article = await readPage(tabId, viaLink);
  }
  if (index && article && !article.index) {
    const item = index.sections.flatMap((s) => s.items).find((i) => i.id === index.current);
    if (!article.article && item && item.paperUrl) {
      // Keine lesbare Artikelseite: den Artikel stattdessen im Fenster der Zeitung öffnen und dort lesen.
      await followLink(tabId, item.paperUrl, index);
      return;
    }
    article.index = index;
  } else if (index && article && index.spread) {
    // Der Artikel kommt aus dem Fenster der Zeitung. Die Ansicht nach Seiten bleibt.
    const { spread, double, lastPage } = index;
    Object.assign(article.index, { spread, double, lastPage });
  }
  if (!article) {
    // Browser-eigene Seiten, PDFs und Add-on-Shops dürfen Erweiterungen nicht lesen.
    // Ist die Leseansicht selbst offen, gibt es nichts zu tun.
    const tab = await chrome.tabs.get(tabId);
    if (!(tab.url || "").startsWith(page)) await chrome.tabs.create({ url: page + "?fehler=1" });
    return;
  }
  if (home !== null) article.home = home;
  if (failed && article.index) article.index.failed = true;
  const id = "article-" + Date.now() + "-" + tabId;
  await pruneArticles();
  await chrome.storage.session.set({ [id]: article });
  const query = new URLSearchParams({ id, url: article.url });
  if (viaLink) query.set("via", "link");
  await chrome.tabs.update(tabId, { url: page + "?" + query });
}

async function pruneArticles() {
  const all = await chrome.storage.session.get(null);
  const ids = Object.keys(all).filter((k) => k.startsWith("article-")).sort();
  await chrome.storage.session.remove(ids.slice(0, Math.max(0, ids.length - KEEP_ARTICLES + 1)));
}

// Großer Knopf "Groß lesen" auf jeder Seite, nur nach ausdrücklicher Freigabe.
let syncing = Promise.resolve();
function syncPageButton() {
  syncing = syncing.then(async () => {
    const wanted = await chrome.permissions.contains(ALL_SITES);
    const have = (await chrome.scripting.getRegisteredContentScripts({ ids: ["page-button"] })).length > 0;
    if (wanted && !have) {
      await chrome.scripting.registerContentScripts([
        { id: "page-button", js: ["page-button.js"], matches: ALL_SITES.origins, runAt: "document_idle" },
      ]);
    } else if (!wanted && have) {
      await chrome.scripting.unregisterContentScripts({ ids: ["page-button"] });
    }
  }).catch((e) => console.warn(e));
  return syncing;
}
