/**
 * popup.js — Logique de l'interface popup
 */

let watches = [];

const countBadge  = document.getElementById('count');
const statusBar   = document.getElementById('status-bar');
const statusText  = document.getElementById('status-text');
const watchList   = document.getElementById('watch-list');
const btnCollect  = document.getElementById('btn-collect');
const btnRapport  = document.getElementById('btn-rapport');
const btnExportCsv = document.getElementById('btn-export-csv');
const btnClear    = document.getElementById('btn-clear');

// --- Init ---
async function init() {
  await loadWatches();
  await checkCurrentPage();
}

async function loadWatches() {
  watches = await bgMsg({ action: 'getAll' }).then(r => r.watches);
  renderList();
  updateCount();
  updateExportButtons();
}

async function checkCurrentPage() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) return;

    const resp = await chrome.tabs.sendMessage(tab.id, { action: 'ping' });
    if (resp?.isProductPage) {
      statusBar.classList.add('on-product');
      statusText.textContent = 'Fiche produit — prête à collecter';
      btnCollect.disabled = false;
    } else if (resp?.isCatalogPage) {
      statusBar.classList.add('on-product');
      statusText.textContent = 'Catalogue — sélectionnez les montres sur la page';
      btnCollect.disabled = true;
    } else {
      statusText.textContent = 'Naviguez vers omegawatches.com';
      btnCollect.disabled = true;
    }
  } catch {
    statusText.textContent = 'Ouvrez une page omegawatches.com';
    btnCollect.disabled = true;
  }
}

// Polling de l'état de la queue (toutes les 800 ms quand active)
let queuePoller = null;

function startQueuePolling() {
  if (queuePoller) return;
  queuePoller = setInterval(async () => {
    const s = await bgMsg({ action: 'getQueueStatus' });
    const bar = document.getElementById('queue-bar');
    const txt = document.getElementById('queue-text');
    const prg = document.getElementById('queue-progress');
    if (s?.running || s?.total > 0) {
      bar.style.display = 'block';
      const pct = s.total ? Math.round((s.done / s.total) * 100) : 0;
      txt.textContent = s.running
        ? `Collecte en cours… ${s.done}/${s.total}`
        : `Collecte terminée — ${s.done} montre${s.done > 1 ? 's' : ''} (${s.errors?.length || 0} erreur${s.errors?.length > 1 ? 's' : ''})`;
      prg.style.width = pct + '%';
      if (!s.running) {
        stopQueuePolling();
        await loadWatches();
      }
    } else {
      bar.style.display = 'none';
    }
  }, 800);
}

function stopQueuePolling() {
  clearInterval(queuePoller);
  queuePoller = null;
}

function renderList() {
  watchList.innerHTML = '';
  watches.forEach((w, i) => {
    const ref  = w.technical?.['Référence']?.value || w.breadcrumb_title || '—';
    const name = [w.collection, w.subcollection].filter(Boolean).join(' · ') || w.title || '—';

    const item = document.createElement('div');
    item.className = 'watch-item';
    item.title = w.url;

    // Thumbnail
    if (w.image_url) {
      const img = document.createElement('img');
      img.className = 'watch-thumb';
      img.src = w.image_url;
      img.alt = ref;
      item.appendChild(img);
    } else {
      const ph = document.createElement('div');
      ph.className = 'watch-thumb-placeholder';
      ph.textContent = '⌚';
      item.appendChild(ph);
    }

    // Info
    const info = document.createElement('div');
    info.className = 'watch-info';
    info.innerHTML = `
      <div class="watch-ref">${escHtml(ref)}</div>
      <div class="watch-name">${escHtml(name)}</div>
    `;
    item.appendChild(info);

    // Bouton supprimer
    const rm = document.createElement('button');
    rm.className = 'watch-remove';
    rm.textContent = '×';
    rm.title = 'Supprimer';
    rm.addEventListener('click', e => {
      e.stopPropagation();
      removeWatch(i);
    });
    item.appendChild(rm);

    // Clic → ouvrir l'URL
    item.addEventListener('click', () => chrome.tabs.create({ url: w.url }));

    watchList.appendChild(item);
  });
}

function updateCount() {
  countBadge.textContent = watches.length;
}

function updateExportButtons() {
  const hasData = watches.length > 0;
  btnRapport.disabled   = !hasData;
  btnExportCsv.disabled = !hasData;
  btnClear.disabled     = !hasData;
}

// --- Actions ---
btnCollect.addEventListener('click', async () => {
  btnCollect.disabled = true;
  btnCollect.textContent = '…';
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    await chrome.tabs.sendMessage(tab.id, { action: 'collect' });
    await loadWatches();
  } finally {
    btnCollect.textContent = 'Collecter cette montre';
    await checkCurrentPage();
  }
});

btnRapport.addEventListener('click', () => {
  const html = buildRapportHtml(watches);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url  = URL.createObjectURL(blob);
  chrome.tabs.create({ url });
});

btnExportCsv.addEventListener('click', () => {
  downloadFile(buildCsv(watches), 'omega_watches.csv', 'text/csv;charset=utf-8;');
});

btnClear.addEventListener('click', async () => {
  if (!confirm(`Supprimer les ${watches.length} montres collectées ?`)) return;
  await bgMsg({ action: 'clear' });
  await loadWatches();
});

async function removeWatch(index) {
  await bgMsg({ action: 'remove', index });
  await loadWatches();
}

// --- Export helpers ---
function buildCsv(data) {
  if (!data.length) return '';

  // Collecter tous les codes techniques présents dans l'ensemble
  const techKeys = new Set();
  data.forEach(w => {
    Object.keys(w.technical || {}).forEach(k => techKeys.add(k));
  });

  const baseHeaders = ['collection', 'subcollection', 'breadcrumb_title', 'title', 'price', 'url', 'scraped_at'];
  const techHeaders = Array.from(techKeys);
  const allHeaders  = [...baseHeaders, ...techHeaders];

  const rows = data.map(w => {
    const base = baseHeaders.map(h => csvCell(w[h] || ''));
    const tech = techHeaders.map(h => csvCell(w.technical?.[h]?.value || ''));
    return [...base, ...tech].join(',');
  });

  return [allHeaders.map(csvCell).join(','), ...rows].join('\r\n');
}

function csvCell(val) {
  const s = String(val).replace(/"/g, '""');
  return /[,"\r\n]/.test(s) ? `"${s}"` : s;
}

function downloadFile(content, filename, type) {
  const blob = new Blob([content], { type });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ─── Génération du rapport HTML ──────────────────────────────────────────────

function buildRapportHtml(data) {
  if (!data.length) return '<p>Aucune donnée.</p>';

  // ── Helpers ──────────────────────────────────────────────────────────────

  function extractNum(str) {
    if (!str) return null;
    const s = String(str).replace(/[\s\u00a0\u2019\u2011']/g, '').replace(',', '.');
    const m = s.match(/\d+\.?\d*/);
    return m ? parseFloat(m[0]) : null;
  }

  function extractPrice(str) {
    if (!str) return null;
    const s = String(str).replace(/[\s\u00a0\u2019']/g, '').replace(',', '.');
    const m = s.match(/\d+\.?\d*/);
    return m ? parseFloat(m[0]) : null;
  }

  function getRef(w) {
    return w.technical?.['Référence']?.value || w.breadcrumb_title || '—';
  }

  function getLabel(w) {
    const sub = w.subcollection || '';
    return sub || w.collection || getRef(w);
  }

  // ── Classifier les clés ───────────────────────────────────────────────────

  const allKeys = [...new Set(data.flatMap(w => Object.keys(w.technical || {})))];
  const numRe   = /^\s*[\d\s,']+[,.]?\d*\s*(mm|bars?|g|h|heures?)?/i;

  function isNumKey(key) {
    const vals = data.map(w => w.technical?.[key]?.value).filter(Boolean);
    return vals.length > 0 && vals.filter(v => numRe.test(v)).length / vals.length >= 0.6;
  }

  const numKeys  = allKeys.filter(isNumKey);
  const textKeys = allKeys.filter(k => !isNumKey(k));

  // ── Stats par clé numérique ───────────────────────────────────────────────

  function statsFor(key) {
    const vals = data.map(w => extractNum(w.technical?.[key]?.value)).filter(v => v !== null);
    if (!vals.length) return null;
    const min  = Math.min(...vals);
    const max  = Math.max(...vals);
    const avg  = vals.reduce((a, b) => a + b, 0) / vals.length;
    const med  = [...vals].sort((a,b)=>a-b)[Math.floor(vals.length/2)];
    return { min, max, avg, med, vals };
  }

  const statsMap = {};
  numKeys.forEach(k => { statsMap[k] = statsFor(k); });

  // ── KPI cards ─────────────────────────────────────────────────────────────

  const prices   = data.map(w => extractPrice(w.price)).filter(v => v !== null);
  const avgPrice = prices.length ? prices.reduce((a,b)=>a+b,0)/prices.length : null;

  const KPI_KEYS = ['Diamètre du boîtier','Épaisseur','Réserve de marche','Étanchéité'];
  const kpiCards = KPI_KEYS.map(key => {
    const s = statsMap[key];
    if (!s) return '';
    const unit = key.includes('marche') ? 'h' : key.includes('Étanch') ? 'bars' : 'mm';
    return `<div class="kpi">
      <div class="kpi-label">${escHtml(key)}</div>
      <div class="kpi-val">${s.avg.toFixed(1)}<span class="kpi-unit"> ${unit}</span></div>
      <div class="kpi-range">${s.min} – ${s.max}</div>
    </div>`;
  }).join('');

  const priceCard = avgPrice !== null
    ? `<div class="kpi"><div class="kpi-label">Prix moyen</div>
       <div class="kpi-val">${Math.round(avgPrice).toLocaleString('fr-FR')}<span class="kpi-unit"> €</span></div>
       <div class="kpi-range">${Math.min(...prices).toLocaleString('fr-FR')} – ${Math.max(...prices).toLocaleString('fr-FR')}</div></div>`
    : '';

  // ── Tableau de comparaison avec mini-barres ────────────────────────────────

  const thWatches = data.map(w =>
    `<th><a href="${w.url}" target="_blank">${escHtml(getRef(w))}</a><br>
     <span class="sub">${escHtml(getLabel(w))}</span></th>`
  ).join('');

  const priceRow = `<tr class="meta"><th>Prix</th>${
    data.map(w => {
      const p = extractPrice(w.price);
      const pmax = prices.length ? Math.max(...prices) : 1;
      const pct  = p !== null ? Math.round(p / pmax * 100) : 0;
      return p !== null
        ? `<td class="price">${w.price}<div class="bar-wrap"><div class="bar-price" style="width:${pct}%"></div></div></td>`
        : `<td class="empty">—</td>`;
    }).join('')
  }</tr>`;

  const techRows = [...numKeys, ...textKeys].map(key => {
    const isNum = numKeys.includes(key);
    const s     = statsMap[key];
    const cells = data.map(w => {
      const raw = w.technical?.[key]?.value;
      if (!raw) return '<td class="empty">—</td>';
      if (!isNum) return `<td>${escHtml(raw)}</td>`;
      const n   = extractNum(raw);
      const pct = (s && s.max > s.min) ? Math.round((n - s.min) / (s.max - s.min) * 100) : 50;
      return `<td class="num">${n !== null ? n : raw}
        <div class="bar-wrap"><div class="bar-num" style="width:${pct}%"></div></div></td>`;
    }).join('');
    return `<tr class="${isNum ? 'num-row' : ''}">
      <th>${escHtml(key)}</th>${cells}</tr>`;
  }).join('');

  // ── Tableau stats détaillées ───────────────────────────────────────────────

  const statsRows = numKeys.map(key => {
    const s = statsMap[key];
    if (!s) return '';
    const écart = s.vals.length > 1
      ? Math.sqrt(s.vals.reduce((acc,v)=>acc+(v-s.avg)**2,0)/s.vals.length).toFixed(2)
      : '—';
    return `<tr>
      <td>${escHtml(key)}</td>
      <td>${s.avg.toFixed(2)}</td>
      <td>${s.med.toFixed(2)}</td>
      <td>${s.min}</td>
      <td>${s.max}</td>
      <td>${écart}</td>
    </tr>`;
  }).join('');

  // ── Graphiques SVG horizontaux ────────────────────────────────────────────

  function svgChart(key) {
    const s = statsMap[key];
    if (!s || data.length < 2) return '';
    const W = 420, barH = 28, gap = 8, pad = 160, rightPad = 60;
    const innerW = W - pad - rightPad;
    const totalH = data.length * (barH + gap) + 40;

    const bars = data.map((w, i) => {
      const n   = extractNum(w.technical?.[key]?.value);
      if (n === null) return '';
      const pct = s.max > s.min ? (n - s.min) / (s.max - s.min) : 0.5;
      const bw  = Math.max(4, Math.round(pct * innerW));
      const y   = i * (barH + gap) + 20;
      const lbl = escHtml(getLabel(w));
      return `<g>
        <text x="${pad - 8}" y="${y + barH/2 + 5}" text-anchor="end" class="bar-lbl">${lbl}</text>
        <rect x="${pad}" y="${y}" width="${bw}" height="${barH}" rx="4" class="bar-rect"/>
        <text x="${pad + bw + 6}" y="${y + barH/2 + 5}" class="bar-val">${n}</text>
      </g>`;
    }).join('');

    // Ligne moyenne
    const avgX = pad + Math.round((s.avg - s.min) / Math.max(s.max - s.min, 1) * innerW);

    return `<div class="chart-block">
      <div class="chart-title">${escHtml(key)}</div>
      <svg width="${W}" height="${totalH}" class="chart-svg">
        <line x1="${avgX}" y1="16" x2="${avgX}" y2="${totalH - 10}" class="avg-line"/>
        <text x="${avgX + 4}" y="14" class="avg-label">moy. ${s.avg.toFixed(1)}</text>
        ${bars}
      </svg>
    </div>`;
  }

  const chartsHtml = numKeys.map(svgChart).filter(Boolean).join('');

  // ── Répartitions ──────────────────────────────────────────────────────────

  function repartition(field, title) {
    const counts = {};
    data.forEach(w => {
      const v = (field === 'movement')
        ? w.technical?.['Type de mouvement']?.value
        : w[field];
      if (v) counts[v] = (counts[v] || 0) + 1;
    });
    const entries = Object.entries(counts).sort((a,b)=>b[1]-a[1]);
    if (!entries.length) return '';
    const max = entries[0][1];
    const rows = entries.map(([k,n]) => {
      const pct = Math.round(n / data.length * 100);
      const bw  = Math.round(n / max * 200);
      return `<tr>
        <td>${escHtml(k)}</td>
        <td><div class="rep-bar" style="width:${bw}px"></div></td>
        <td class="rep-n">${n}</td>
        <td class="rep-pct">${pct} %</td>
      </tr>`;
    }).join('');
    return `<div class="rep-block">
      <div class="chart-title">${escHtml(title)}</div>
      <table class="rep-table"><tbody>${rows}</tbody></table>
    </div>`;
  }

  const repartHtml = `<div class="rep-row">
    ${repartition('collection',   'Par collection')}
    ${repartition('subcollection','Par sous-collection')}
    ${repartition('movement',     'Type de mouvement')}
  </div>`;

  // ── CSS + HTML final ──────────────────────────────────────────────────────

  const now = new Date().toLocaleDateString('fr-FR', { day:'2-digit', month:'long', year:'numeric' });

  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8"/>
<title>Omega — Rapport</title>
<style>
:root{--bg:#0d0d1a;--surf:#14142b;--border:#2a2a4a;--gold:#d4af37;--cyan:#5bc8d8;--green:#4caf7d;--red:#e05c5c;--dim:#555;--text:#e0e0f0;}
*{box-sizing:border-box;margin:0;padding:0;}
body{background:var(--bg);color:var(--text);font-family:'Segoe UI',sans-serif;font-size:14px;padding:36px 40px;}
h1{color:var(--gold);font-size:24px;margin-bottom:4px;}
.subtitle{color:var(--dim);font-size:13px;margin-bottom:36px;}
h2{color:var(--cyan);font-size:12px;text-transform:uppercase;letter-spacing:2px;margin:44px 0 14px;padding-bottom:6px;border-bottom:1px solid var(--border);}

/* KPI */
.kpi-row{display:flex;gap:14px;flex-wrap:wrap;margin-bottom:8px;}
.kpi{background:var(--surf);border:1px solid var(--border);border-radius:10px;padding:16px 22px;min-width:160px;flex:1;}
.kpi-label{color:var(--dim);font-size:11px;text-transform:uppercase;letter-spacing:1px;margin-bottom:6px;}
.kpi-val{color:var(--gold);font-size:26px;font-weight:700;line-height:1;}
.kpi-unit{font-size:13px;font-weight:400;color:var(--dim);}
.kpi-range{color:var(--dim);font-size:11px;margin-top:4px;}

/* Tableau comparaison */
.wrap{overflow-x:auto;border-radius:10px;border:1px solid var(--border);}
table{border-collapse:collapse;width:100%;}
#cmp thead th{background:#1a1a3e;color:var(--cyan);padding:12px 16px;white-space:nowrap;position:sticky;top:0;font-size:12px;}
#cmp thead th:first-child{background:#12122a;color:var(--gold);position:sticky;left:0;z-index:2;min-width:190px;}
#cmp thead th a{color:var(--gold);text-decoration:none;}
#cmp thead th a:hover{text-decoration:underline;}
#cmp thead .sub{color:var(--dim);font-size:11px;font-weight:400;}
#cmp tbody tr th{background:var(--surf);font-weight:500;text-align:left;padding:8px 14px;white-space:nowrap;position:sticky;left:0;z-index:1;border-right:1px solid var(--border);font-size:13px;}
#cmp tbody tr td{padding:8px 14px;text-align:center;border-top:1px solid var(--border);font-size:13px;}
#cmp tbody tr:hover td,#cmp tbody tr:hover th{background:#1c1c38;}
#cmp .meta th{color:var(--dim);font-size:11px;}
#cmp .num-row th{color:var(--cyan);}
#cmp .num{color:#fff;font-variant-numeric:tabular-nums;}
#cmp .price{color:var(--green);font-weight:600;white-space:nowrap;}
#cmp .empty{color:var(--dim);}
.bar-wrap{height:3px;background:#1f1f3a;border-radius:2px;margin-top:4px;}
.bar-num{height:3px;background:var(--cyan);border-radius:2px;}
.bar-price{height:3px;background:var(--green);border-radius:2px;}

/* Stats détaillées */
#stats th{background:#1a1a3e;color:var(--cyan);padding:10px 18px;text-align:left;font-size:12px;}
#stats td{padding:9px 18px;border-top:1px solid var(--border);font-size:13px;}
#stats td:not(:first-child){text-align:right;font-variant-numeric:tabular-nums;color:#fff;}

/* Graphiques */
.charts-grid{display:flex;flex-wrap:wrap;gap:24px;}
.chart-block{background:var(--surf);border:1px solid var(--border);border-radius:10px;padding:18px 20px;}
.chart-title{color:var(--gold);font-size:12px;text-transform:uppercase;letter-spacing:1px;margin-bottom:12px;}
.chart-svg{display:block;}
.bar-lbl{fill:#aaa;font-size:12px;font-family:'Segoe UI',sans-serif;}
.bar-rect{fill:var(--cyan);opacity:0.85;}
.bar-rect:hover{opacity:1;}
.bar-val{fill:#fff;font-size:12px;font-family:'Segoe UI',sans-serif;}
.avg-line{stroke:var(--gold);stroke-width:1.5;stroke-dasharray:4 3;}
.avg-label{fill:var(--gold);font-size:11px;font-family:'Segoe UI',sans-serif;}

/* Répartitions */
.rep-row{display:flex;flex-wrap:wrap;gap:24px;}
.rep-block{background:var(--surf);border:1px solid var(--border);border-radius:10px;padding:18px 22px;min-width:240px;}
.rep-table{width:100%;border-collapse:collapse;}
.rep-table td{padding:5px 8px;font-size:13px;border-top:1px solid var(--border);}
.rep-table tr:first-child td{border-top:none;}
.rep-bar{height:8px;background:var(--cyan);border-radius:4px;opacity:0.8;}
.rep-n{color:#fff;text-align:right;font-variant-numeric:tabular-nums;width:30px;}
.rep-pct{color:var(--dim);text-align:right;width:46px;font-size:12px;}

/* Filtre */
.filter-bar{display:flex;gap:10px;align-items:center;margin-bottom:12px;}
#filter{background:var(--surf);border:1px solid var(--border);color:var(--text);padding:8px 14px;border-radius:6px;font-size:13px;width:280px;}
#filter:focus{outline:none;border-color:var(--gold);}
.sort-hint{color:var(--dim);font-size:12px;}
.hidden{display:none;}
</style>
</head>
<body>
<h1>Omega Watch Collector</h1>
<p class="subtitle">${data.length} montre${data.length>1?'s':''} &nbsp;·&nbsp; ${now}</p>

<h2>Résumé</h2>
<div class="kpi-row">${priceCard}${kpiCards}</div>

<h2>Comparaison</h2>
<div class="filter-bar">
  <input id="filter" type="text" placeholder="Filtrer les caractéristiques…" oninput="filterRows(this.value)"/>
  <span class="sort-hint">Clic sur entête pour trier</span>
</div>
<div class="wrap">
  <table id="cmp">
    <thead><tr><th>Caractéristique</th>${thWatches}</tr></thead>
    <tbody>${priceRow}${techRows}</tbody>
  </table>
</div>

<h2>Statistiques détaillées</h2>
<div class="wrap">
  <table id="stats">
    <thead><tr><th>Mesure</th><th>Moyenne</th><th>Médiane</th><th>Min</th><th>Max</th><th>Écart-type</th></tr></thead>
    <tbody>${statsRows}</tbody>
  </table>
</div>

<h2>Graphiques</h2>
<div class="charts-grid">${chartsHtml}</div>

<h2>Répartitions</h2>
${repartHtml}

<script>
// Filtre lignes
function filterRows(q){
  q=q.toLowerCase();
  document.querySelectorAll('#cmp tbody tr').forEach(tr=>{
    const l=tr.querySelector('th')?.textContent.toLowerCase()||'';
    tr.classList.toggle('hidden',q!==''&&!l.includes(q));
  });
}
// Tri colonnes (clic sur th de la ligne header de specs)
document.querySelectorAll('#cmp thead th:not(:first-child)').forEach((th,ci)=>{
  th.style.cursor='pointer';
  th.title='Trier par cette montre';
  let asc=true;
  th.addEventListener('click',()=>{
    const tbody=document.querySelector('#cmp tbody');
    const rows=[...tbody.querySelectorAll('tr')];
    rows.sort((a,b)=>{
      const av=a.querySelectorAll('td')[ci]?.textContent.trim()||'';
      const bv=b.querySelectorAll('td')[ci]?.textContent.trim()||'';
      const an=parseFloat(av),bn=parseFloat(bv);
      if(!isNaN(an)&&!isNaN(bn)) return asc?an-bn:bn-an;
      return asc?av.localeCompare(bv):bv.localeCompare(av);
    });
    rows.forEach(r=>tbody.appendChild(r));
    asc=!asc;
  });
});
</script>
</body></html>`;
}

// --- Util ---
function bgMsg(msg) {
  return new Promise(resolve => chrome.runtime.sendMessage(msg, resolve));
}

function escHtml(str) {
  return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

init();
startQueuePolling();
