// Öffnet die Leseansicht für einen Tab. Alle Daten bleiben auf dem Gerät.
const ALL_SITES = { origins: ["http://*/*", "https://*/*"] };
const KEEP_ARTICLES = 12;

// Das Symbol schaltet um: Leseansicht an, beim nächsten Klick zurück zur normalen Webseite.
chrome.action.onClicked.addListener((tab) => {
  if ((tab.url || "").startsWith(chrome.runtime.getURL("reader.html"))) {
    chrome.runtime.sendMessage({ type: "show-original", tabId: tab.id }).catch((e) => console.warn(e));
  } else openReader(tab.id);
});

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (sender.id !== chrome.runtime.id || !sender.tab) return;
  if (msg.type === "read-this-page") openReader(sender.tab.id);
  if (msg.type === "follow-link") followLink(sender.tab.id, msg.url);
  if (msg.type === "everywhere-changed") syncPageButton();
});

chrome.runtime.onInstalled.addListener(syncPageButton);
chrome.runtime.onStartup.addListener(syncPageButton);
chrome.permissions.onAdded.addListener(syncPageButton);
chrome.permissions.onRemoved.addListener(syncPageButton);

// Links aus der Leseansicht: Seite laden, danach wieder in Großschrift zeigen.
async function followLink(tabId, url) {
  if (!/^https?:/i.test(url)) return;
  if (await chrome.permissions.contains(ALL_SITES)) {
    await chrome.storage.session.set({ ["pending-" + tabId]: true });
  }
  await chrome.tabs.update(tabId, { url });
}

chrome.tabs.onUpdated.addListener(async (tabId, info, tab) => {
  if (info.status !== "complete" || !/^https?:/i.test(tab.url || "")) return;
  const key = "pending-" + tabId;
  if (!(await chrome.storage.session.get(key))[key]) return;
  await chrome.storage.session.remove(key);
  openReader(tabId, true);
});

chrome.tabs.onRemoved.addListener((tabId) => chrome.storage.session.remove("pending-" + tabId));

async function openReader(tabId, viaLink = false) {
  const page = chrome.runtime.getURL("reader.html");
  let article;
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      files: ["lib/Readability.js", "lib/Readability-readerable.js", "extract.js"],
    });
    article = results[0].result;
  } catch (e) {
    console.warn("Seite nicht lesbar:", e);
  }
  if (!article) {
    // Browser-eigene Seiten, PDFs und Add-on-Shops dürfen Erweiterungen nicht lesen.
    // Ist die Leseansicht selbst offen, gibt es nichts zu tun.
    const tab = await chrome.tabs.get(tabId);
    if (!(tab.url || "").startsWith(page)) await chrome.tabs.create({ url: page + "?fehler=1" });
    return;
  }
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
