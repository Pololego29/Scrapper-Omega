/**
 * content.js — Injecté sur chaque page omegawatches.com
 */

// ─── Détection du type de page ────────────────────────────────────────────

function isProductPage() {
  return document.querySelector('.technical-data-value') !== null;
}

function isCatalogPage() {
  return !isProductPage() && getCatalogCards().length > 0;
}

/** Retourne tous les éléments <a> pointant vers une fiche produit. */
function getCatalogCards() {
  return Array.from(
    document.querySelectorAll('a[href*="/watch-omega"]')
  ).filter(a => {
    // Garder uniquement les liens "cartes" — pas les liens dans les menus
    const rect = a.getBoundingClientRect();
    return rect.width > 60 && rect.height > 60;
  });
}

// ─── Extraction des données (fiche produit) ───────────────────────────────

function extractWatchData() {
  const data = {};

  const collection    = document.querySelector('.product.attribute.collection');
  const subcollection = document.querySelector('.product.attribute.subcollection');
  if (collection)    data.collection    = collection.textContent.trim();
  if (subcollection) data.subcollection = subcollection.textContent.trim();

  const breadcrumb = document.querySelector('.h1.breadcrumbs-item-text');
  if (breadcrumb) data.breadcrumb_title = breadcrumb.textContent.trim();

  const h1 = document.querySelector('h1, .page-title');
  if (h1) data.title = h1.textContent.trim();

  // Données techniques — uniquement les nœuds texte directs des <dt>
  const technicalData = {};
  document.querySelectorAll('.ow-collapsible__content dl').forEach(dl => {
    const dts = dl.querySelectorAll('dt');
    const dds = dl.querySelectorAll('dd');
    dts.forEach((dt, i) => {
      if (!dds[i]) return;
      let key = '';
      dt.childNodes.forEach(node => {
        if (node.nodeType === 3) key += node.textContent;
      });
      key = key.trim();
      const value = dds[i].textContent.trim();
      const code  = dds[i].getAttribute('data-code') || null;
      if (key) technicalData[key] = { value, code };
    });
  });
  data.technical = technicalData;

  const price = document.querySelector('.price, [data-price-type="finalPrice"] .price');
  if (price) data.price = price.textContent.trim();

  const img = document.querySelector('.product-media-gallery img, .gallery-placeholder img');
  if (img) data.image_url = img.src || img.getAttribute('data-src') || null;

  data.url        = window.location.href;
  data.scraped_at = new Date().toISOString();
  return data;
}

// ─── Mode catalogue : sélection visuelle ─────────────────────────────────

const SELECTED_ATTR = 'data-omega-selected';
let catalogBar = null;

function initCatalogMode() {
  injectCatalogStyles();

  // Observer les nouvelles cartes (pagination infinite scroll)
  const observer = new MutationObserver(() => decorateCards());
  observer.observe(document.body, { childList: true, subtree: true });
  decorateCards();

  // Bandeau flottant
  catalogBar = document.createElement('div');
  catalogBar.id = 'omega-catalog-bar';
  catalogBar.innerHTML = `
    <span id="omega-catalog-count">0 montre sélectionnée</span>
    <button id="omega-catalog-all">Tout sélectionner</button>
    <button id="omega-catalog-clear">Désélectionner</button>
    <button id="omega-catalog-collect" disabled>Collecter la sélection</button>
  `;
  document.body.appendChild(catalogBar);

  document.getElementById('omega-catalog-all').addEventListener('click', () => {
    // Sélectionner toutes les cartes visibles sur la page courante
    getCatalogCards().forEach(card => {
      const wrapper = card.closest('li, article, .product-item, [class*="product"]') || card;
      if (!wrapper.hasAttribute(SELECTED_ATTR)) {
        wrapper.setAttribute(SELECTED_ATTR, card.href);
      }
    });
    updateCatalogBar();
  });

  document.getElementById('omega-catalog-clear').addEventListener('click', () => {
    document.querySelectorAll(`[${SELECTED_ATTR}]`).forEach(el => el.removeAttribute(SELECTED_ATTR));
    updateCatalogBar();
  });

  document.getElementById('omega-catalog-collect').addEventListener('click', () => {
    const urls = getSelectedUrls();
    if (!urls.length) return;
    chrome.runtime.sendMessage({ action: 'collectQueue', urls });
    // Feedback visuel
    document.getElementById('omega-catalog-collect').textContent = 'Envoyé…';
    setTimeout(() => {
      document.getElementById('omega-catalog-collect').textContent = 'Collecter la sélection';
    }, 2000);
  });
}

function decorateCards() {
  getCatalogCards().forEach(card => {
    if (card.dataset.omegaDecorated) return;
    card.dataset.omegaDecorated = '1';

    // Overlay de sélection sur la carte parente
    const wrapper = card.closest('li, article, .product-item, [class*="product"]') || card;
    wrapper.style.position = 'relative';

    const badge = document.createElement('div');
    badge.className = 'omega-select-badge';
    badge.innerHTML = '✓';
    badge.title = 'Sélectionner pour la collecte';
    wrapper.appendChild(badge);

    badge.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      const isSelected = wrapper.hasAttribute(SELECTED_ATTR);
      if (isSelected) {
        wrapper.removeAttribute(SELECTED_ATTR);
      } else {
        wrapper.setAttribute(SELECTED_ATTR, card.href);
      }
      updateCatalogBar();
    });
  });
}

function getSelectedUrls() {
  return Array.from(document.querySelectorAll(`[${SELECTED_ATTR}]`))
    .map(el => el.getAttribute(SELECTED_ATTR))
    .filter(Boolean);
}

function updateCatalogBar() {
  const n = getSelectedUrls().length;
  document.getElementById('omega-catalog-count').textContent =
    n === 0 ? 'Aucune sélection' :
    n === 1 ? '1 montre sélectionnée' :
    `${n} montres sélectionnées`;
  document.getElementById('omega-catalog-collect').disabled = n === 0;
}

function injectCatalogStyles() {
  const s = document.createElement('style');
  s.textContent = `
    .omega-select-badge {
      position: absolute;
      top: 8px; right: 8px;
      width: 28px; height: 28px;
      border-radius: 50%;
      background: rgba(20,20,40,0.75);
      border: 2px solid #555;
      color: transparent;
      font-size: 15px;
      font-weight: bold;
      display: flex; align-items: center; justify-content: center;
      cursor: pointer;
      z-index: 100;
      transition: background 0.15s, border-color 0.15s, color 0.15s;
      user-select: none;
    }
    .omega-select-badge:hover {
      border-color: #d4af37;
      color: #d4af37;
    }
    [data-omega-selected] .omega-select-badge,
    [data-omega-selected] > .omega-select-badge {
      background: #d4af37;
      border-color: #d4af37;
      color: #0d0d1a;
    }
    [data-omega-selected] {
      outline: 2px solid #d4af37;
      outline-offset: 2px;
    }
    #omega-catalog-bar {
      position: fixed;
      bottom: 24px; left: 50%; transform: translateX(-50%);
      z-index: 999999;
      background: #14142b;
      border: 1px solid #d4af37;
      border-radius: 40px;
      padding: 10px 20px;
      display: flex; align-items: center; gap: 12px;
      box-shadow: 0 8px 32px rgba(0,0,0,0.5);
      font-family: 'Segoe UI', sans-serif;
      font-size: 13px;
      color: #e0e0f0;
    }
    #omega-catalog-count { color: #d4af37; font-weight: 600; white-space: nowrap; }
    #omega-catalog-bar button {
      border: none; border-radius: 20px;
      padding: 6px 14px; font-size: 12px; font-weight: 600;
      cursor: pointer; transition: opacity 0.2s;
    }
    #omega-catalog-bar button:hover { opacity: 0.8; }
    #omega-catalog-bar button:disabled { opacity: 0.35; cursor: default; }
    #omega-catalog-all     { background: #2a2a4a; color: #5bc8d8; }
    #omega-catalog-clear   { background: #2a2a4a; color: #aaa; }
    #omega-catalog-collect { background: #d4af37; color: #0d0d1a; }
  `;
  document.head.appendChild(s);
}

// ─── Toast ────────────────────────────────────────────────────────────────

function showToast(message, isError = false) {
  const existing = document.getElementById('omega-collector-toast');
  if (existing) existing.remove();
  const toast = document.createElement('div');
  toast.id = 'omega-collector-toast';
  toast.textContent = message;
  Object.assign(toast.style, {
    position: 'fixed', bottom: '24px', right: '24px', zIndex: '999999',
    background: isError ? '#c0392b' : '#1a1a2e', color: '#fff',
    padding: '12px 20px', borderRadius: '8px', fontSize: '14px',
    fontFamily: 'sans-serif', boxShadow: '0 4px 16px rgba(0,0,0,0.3)',
    transition: 'opacity 0.4s', opacity: '1',
  });
  document.body.appendChild(toast);
  setTimeout(() => { toast.style.opacity = '0'; setTimeout(() => toast.remove(), 400); }, 3000);
}

// ─── Initialisation ───────────────────────────────────────────────────────

if (isCatalogPage()) {
  initCatalogMode();
}

// ─── Messages depuis le popup / background ───────────────────────────────

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {

  if (message.action === 'ping') {
    sendResponse({ isProductPage: isProductPage(), isCatalogPage: isCatalogPage() });
    return;
  }

  if (message.action === 'collect') {
    if (!isProductPage()) {
      showToast('Pas une fiche produit Omega.', true);
      sendResponse({ success: false, reason: 'not_product_page' });
      return;
    }
    const watchData = extractWatchData();
    chrome.runtime.sendMessage({ action: 'save', data: watchData }, resp => {
      if (resp?.success) {
        const ref = watchData.technical['Référence']?.value || watchData.breadcrumb_title || 'Montre';
        showToast(`Collectée : ${ref}`);
        sendResponse({ success: true, data: watchData });
      } else {
        showToast('Erreur lors de la sauvegarde.', true);
        sendResponse({ success: false });
      }
    });
    return true;
  }

  // Appelé par le background pour l'auto-collecte depuis la queue
  if (message.action === 'autoCollect') {
    if (!isProductPage()) {
      sendResponse({ success: false, reason: 'not_product_page' });
      return;
    }
    const watchData = extractWatchData();
    chrome.runtime.sendMessage({ action: 'save', data: watchData }, resp => {
      sendResponse({ success: !!resp?.success, data: watchData });
    });
    return true;
  }
});
