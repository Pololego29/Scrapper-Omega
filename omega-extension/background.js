/**
 * background.js — Service worker
 * Gère le stockage des montres et la collecte automatique depuis la queue.
 */

const STORAGE_KEY = 'omega_watches';
const QUEUE_KEY   = 'omega_queue';   // URLs en attente de collecte

// ─── Messages entrants ────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.action === 'save') {
    saveWatch(message.data).then(result => sendResponse(result));
    return true;
  }
  if (message.action === 'getAll') {
    getAllWatches().then(watches => sendResponse({ watches }));
    return true;
  }
  if (message.action === 'clear') {
    chrome.storage.local.remove(STORAGE_KEY, () => sendResponse({ success: true }));
    return true;
  }
  if (message.action === 'remove') {
    removeWatch(message.index).then(result => sendResponse(result));
    return true;
  }
  if (message.action === 'collectQueue') {
    startQueue(message.urls).then(() => sendResponse({ success: true }));
    return true;
  }
  if (message.action === 'getQueueStatus') {
    getQueueStatus().then(status => sendResponse(status));
    return true;
  }
});

// ─── Collecte séquentielle depuis une liste d'URLs ────────────────────────

/**
 * Ouvre chaque URL une par une dans un onglet en arrière-plan,
 * attend le chargement complet, déclenche autoCollect, puis ferme l'onglet.
 */
const CONCURRENCY = 8; // requêtes fetch simultanées (pas d'onglets à ouvrir)

async function startQueue(urls) {
  await setQueueStatus({ total: urls.length, done: 0, running: true, errors: [] });

  let done = 0;
  const errors = [];

  for (let i = 0; i < urls.length; i += CONCURRENCY) {
    const batch   = urls.slice(i, i + CONCURRENCY);
    const results = await Promise.allSettled(batch.map(url => collectFromUrl(url)));

    results.forEach((r, j) => {
      if (r.status === 'rejected') errors.push({ url: batch[j], error: String(r.reason) });
      done++;
    });
    await setQueueStatus({ total: urls.length, done, running: done < urls.length, errors });
  }

  await setQueueStatus({ total: urls.length, done, running: false, errors });
}

/**
 * Collecte une montre via fetch() pur — aucun onglet ouvert.
 * Les pages Omega sont SSR : toutes les données techniques sont dans le HTML initial.
 * Fallback automatique sur l'ouverture d'onglet si fetch échoue (ex: anti-bot).
 */
async function collectFromUrl(url) {
  try {
    const resp = await fetch(url, {
      credentials: 'include',
      headers: { 'Accept': 'text/html', 'Accept-Language': 'fr-FR,fr;q=0.9' }
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const html = await resp.text();
    const data = parseWatchHtml(html, url);
    // Vérification minimale : on doit avoir au moins une donnée technique
    if (Object.keys(data.technical).length === 0) throw new Error('no_technical_data');
    await saveWatch(data);
    return data;
  } catch (err) {
    // Fallback : ouvrir un onglet en arrière-plan
    return collectFromUrlTab(url);
  }
}

/** Parser le HTML brut d'une fiche produit Omega. */
function parseWatchHtml(html, url) {
  function decodeEntities(s) {
    return s
      .replace(/&amp;/g,  '&').replace(/&lt;/g,   '<').replace(/&gt;/g,   '>')
      .replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&nbsp;/g, ' ')
      .replace(/&#(\d+);/g,    (_, n) => String.fromCharCode(Number(n)))
      .replace(/&#x([\da-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
  }
  function stripTags(s) { return s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); }
  function clean(s)      { return decodeEntities(stripTags(s)); }
  function matchFirst(re, g = 1) { const m = html.match(re); return m ? clean(m[g]) : null; }

  const data = {};

  data.collection      = matchFirst(/class="product attribute collection[^"]*"[^>]*>([\s\S]*?)<\/span>/);
  data.subcollection   = matchFirst(/class="product attribute subcollection[^"]*"[^>]*>([\s\S]*?)<\/span>/);
  data.breadcrumb_title = matchFirst(/class="h1 breadcrumbs-item-text"[^>]*>([\s\S]*?)<\/span>/);
  data.title           = matchFirst(/<h1[^>]*>([\s\S]*?)<\/h1>/);
  // 1. data-price-amount (Magento) — attribut numérique direct, sans ambiguïté
  const priceAmountM = html.match(/data-price-type="finalPrice"[^>]*data-price-amount="([\d.]+)"/);
  if (priceAmountM) {
    // Formater à la française et ajouter la devise si trouvée
    const amount = parseFloat(priceAmountM[1]);
    const currencyM = html.match(/data-price-type="finalPrice"[^>]*data-price-currency="([^"]+)"/);
    const currency  = currencyM ? currencyM[1] : '€';
    data.price = amount.toLocaleString('fr-FR') + '\u00a0' + currency;
  } else {
    // 2. JSON-LD structured data (fiable, indépendant du markup)
    let priceFromLd = null;
    for (const m of html.matchAll(/<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
      try {
        const obj = JSON.parse(m[1]);
        const offers = obj.offers ?? obj['@graph']?.find?.(n => n.offers)?.offers;
        if (offers?.price) { priceFromLd = `${offers.price} ${offers.priceCurrency ?? '€'}`; break; }
      } catch (_) {}
    }
    data.price = priceFromLd;
  }

  const imgM = html.match(/class="[^"]*(?:product-media-gallery|gallery-placeholder)[^"]*"[\s\S]{0,600}?<img[^>]+src="([^"]+)"/);
  data.image_url = imgM ? imgM[1] : null;

  // Données techniques : paires <dt>…</dt> <dd data-code="…">…</dd>
  // On prend uniquement le texte AVANT le premier tag enfant du <dt>
  // pour éviter le bruit des boutons (ex: "Open Case Measurement Modal")
  const technical = {};
  const pairRe = /<dt[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]+data-code="([^"]*)"[^>]*>([\s\S]*?)<\/dd>/g;
  let m;
  while ((m = pairRe.exec(html)) !== null) {
    const key   = decodeEntities(m[1].split('<')[0]).trim(); // texte avant tout tag enfant
    const code  = m[2];
    const value = clean(m[3]);
    if (key && value) technical[key] = { value, code };
  }
  data.technical  = technical;
  data.url        = url;
  data.scraped_at = new Date().toISOString();
  return data;
}

/** Fallback : collecte via un onglet en arrière-plan (si fetch bloqué). */
function collectFromUrlTab(url) {
  return new Promise((resolve, reject) => {
    let tabId = null;
    const timer = setTimeout(() => {
      if (tabId) chrome.tabs.remove(tabId).catch(() => {});
      reject(new Error('timeout'));
    }, 20_000);

    chrome.tabs.create({ url, active: false }, tab => {
      tabId = tab.id;
      const onUpdated = (id, info) => {
        if (id !== tabId || info.status !== 'complete') return;
        chrome.tabs.onUpdated.removeListener(onUpdated);
        setTimeout(() => {
          chrome.tabs.sendMessage(tabId, { action: 'autoCollect' }, resp => {
            clearTimeout(timer);
            chrome.tabs.remove(tabId).catch(() => {});
            if (resp?.success) resolve(resp.data);
            else reject(new Error(resp?.reason || 'collect_failed'));
          });
        }, 800);
      };
      chrome.tabs.onUpdated.addListener(onUpdated);
    });
  });
}

// ─── Stockage des montres ─────────────────────────────────────────────────

async function getAllWatches() {
  return new Promise(resolve => {
    chrome.storage.local.get(STORAGE_KEY, r => resolve(r[STORAGE_KEY] || []));
  });
}

async function saveWatch(data) {
  const watches = await getAllWatches();
  const idx = watches.findIndex(w => w.url === data.url);
  if (idx !== -1) watches[idx] = data;
  else watches.push(data);
  return new Promise(resolve => {
    chrome.storage.local.set({ [STORAGE_KEY]: watches }, () => {
      resolve({ success: true, total: watches.length });
    });
  });
}

async function removeWatch(index) {
  const watches = await getAllWatches();
  if (index >= 0 && index < watches.length) watches.splice(index, 1);
  return new Promise(resolve => {
    chrome.storage.local.set({ [STORAGE_KEY]: watches }, () => resolve({ success: true }));
  });
}

// ─── État de la queue ─────────────────────────────────────────────────────

async function getQueueStatus() {
  return new Promise(resolve => {
    chrome.storage.local.get(QUEUE_KEY, r => resolve(r[QUEUE_KEY] || { running: false }));
  });
}

async function setQueueStatus(status) {
  return new Promise(resolve => {
    chrome.storage.local.set({ [QUEUE_KEY]: status }, resolve);
  });
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
