// DETEX Pricing Tool — lookup, quote builder, discount calculator.
// Data comes from data.js (DETEX_DATA, DETEX_META), generated from 8-2026-Excel-Price-List.xlsx.

const STORAGE_QUOTE = 'detex_quote_v1';
const STORAGE_DISCOUNT = 'detex_discount_pct_v1';

const state = {
  discountPct: 65, // % off list -> default net multiplier 0.35, current standing default
  discountLabel: '65', // how the discount is written: a single % ("65") or a chain ("50-10")
  quote: [], // { part, desc, cat, uoi, listPrice, qty, discountPct, note }
};

function loadState() {
  try {
    const d = localStorage.getItem(STORAGE_DISCOUNT);
    const parsed = d !== null ? parseDiscount(d) : null;
    if (parsed) setDiscount(parsed);
  } catch (e) {}
  // Quotes intentionally do NOT persist across page loads — every visit starts with an empty
  // quote so stale line items from an earlier session can never linger. Clean up any quote
  // data a prior version of this app may have left in localStorage.
  try { localStorage.removeItem(STORAGE_QUOTE); } catch (e) {}
}

function saveQuote() {
  // No-op by design — see loadState(). Kept as a named function since it's called throughout
  // the quote-editing code paths; state.quote itself is still the in-memory source of truth
  // for the current page session.
}
function saveDiscount() {
  try { localStorage.setItem(STORAGE_DISCOUNT, state.discountLabel); } catch (e) {}
}

// Everything shown is rounded to two decimals: percentages and dollar amounts. Net unit prices are rounded
// to the cent BEFORE multiplying by quantity, so what's displayed always adds up (no 5.4999999999999% off).
function r2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}
function multiplierFromPct(pct) {
  return Math.max(0, (100 - r2(pct)) / 100);
}
function pctFromMultiplier(mult) {
  return r2(Math.max(0, (1 - mult) * 100));
}
// A discount can be typed as a single percentage ("65") or as a chain ("50-10": 50% off, then 10% off
// what's left = net multiplier .45). Returns { pct: effective % off, label } or null if not readable.
function parseDiscount(text) {
  const t = String(text).replace(/[%\s]/g, '');
  if (!/^(\d+(\.\d*)?|\.\d+)(-(\d+(\.\d*)?|\.\d+))*$/.test(t)) return null;
  const parts = t.split('-').map(Number);
  if (parts.some(p => p > 100)) return null;
  const pct = parts.length === 1 ? r2(parts[0])
    : r2((1 - parts.reduce((m, p) => m * (1 - p / 100), 1)) * 100);
  return { pct, label: parts.map(r2).join('-') };
}
// Typing a net multiplier writes the discount as "50 then the rest" when it is below .50 (.45 -> 50-10,
// .35 -> 50-30); .50 and above is a single percentage (.60 -> 40).
function discountFromMultiplier(mult) {
  const pct = pctFromMultiplier(mult);
  const m = multiplierFromPct(pct);
  const label = m > 0 && m < 0.5 ? `50-${r2((1 - 2 * m) * 100)}` : String(pct);
  return { pct, label };
}
function setDiscount(d) {
  state.discountPct = d.pct;
  state.discountLabel = d.label;
}
function offText(label) {
  return label.includes('-') ? `${label} off` : `${label}% off`;
}
function lineDiscountLabel(l) {
  return l.discountLabel || String(r2(l.discountPct));
}
function netUnitPrice(list, pct) {
  return r2(list * multiplierFromPct(pct));
}
// Net multiplier for display: two decimals (.35), or up to four when the discount needs them (0.9475 -> .9475).
function fmtMult(mult) {
  let t = mult.toFixed(4).replace(/0+$/, '');
  const dec = (t.split('.')[1] || '').length;
  return dec < 2 ? mult.toFixed(2) : t;
}
function money(n) {
  return (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// ---------- Tabs ----------
function initTabs() {
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(btn.dataset.panel).classList.add('active');
      if (btn.dataset.panel === 'panel-quote') renderQuote();
      if (btn.dataset.panel === 'panel-sku') document.getElementById('skuInput').focus();
    });
  });
}

// ---------- Lookup ----------
function populateCategoryFilter() {
  const sel = document.getElementById('catFilter');
  const cats = Array.from(new Set(DETEX_DATA.map(r => r.cat))).sort();
  cats.forEach(c => {
    const opt = document.createElement('option');
    opt.value = c;
    opt.textContent = c + ' (' + DETEX_DATA.filter(r => r.cat === c).length + ')';
    sel.appendChild(opt);
  });
}

// Every list of parts shows the "(std.)" ones at the top; the rest keep their order.
function stdFirst(records) {
  const rank = r => (/\(std\.?\)/i.test(r.part) ? 0 : 1);
  return records.slice().sort((a, b) => rank(a) - rank(b));
}

function searchRecords(query, cat) {
  const q = query.trim().toLowerCase();
  let results = DETEX_DATA;
  if (cat) results = results.filter(r => r.cat === cat);
  if (q) {
    results = results.filter(r =>
      r.part.toLowerCase().includes(q) ||
      r.desc.toLowerCase().includes(q) ||
      r.fam.toLowerCase().includes(q)
    );
  }
  return stdFirst(results);
}

function renderResults() {
  const query = document.getElementById('searchInput').value;
  const cat = document.getElementById('catFilter').value;
  const container = document.getElementById('results');
  const meta = document.getElementById('resultsMeta');

  if (!query.trim() && !cat) {
    container.innerHTML = '';
    meta.textContent = `Type a part number, keyword, or description to search ${DETEX_DATA.length.toLocaleString()} priced items — or pick a category.`;
    return;
  }

  const results = searchRecords(query, cat).slice(0, 250);
  meta.textContent = `${results.length.toLocaleString()} result${results.length === 1 ? '' : 's'} shown${results.length === 250 ? ' (showing first 250 — refine your search)' : ''}`;

  if (results.length === 0) {
    container.innerHTML = '<div class="empty-state">No matches in the current price list. Check the spelling, or this SKU may not exist in the current catalog — do not assume a price.</div>';
    return;
  }

  container.innerHTML = results.map(r => catalogCardHtml(r, DETEX_DATA.indexOf(r), 'qty')).join('');
}

// One catalog row as a card with qty + Add to Quote. `prefix` keeps the qty input ids unique per tab.
function catalogCardHtml(r, idx, prefix) {
  const net = netUnitPrice(r.price, state.discountPct);
  return `
    <div class="card">
      <div class="card-head">
        <span class="part-no">${escapeHtml(r.part)}</span>
        <span class="cat-pill">${escapeHtml(r.cat)}</span>
      </div>
      <div class="card-body">
        <div class="desc">
          ${escapeHtml(r.desc || '(no description)')}
          <div class="fam-line">${escapeHtml(r.fam)} · ${escapeHtml(r.uoi)}${r.warr ? ' · ' + escapeHtml(r.warr) : ''}</div>
          ${r.info ? `<div class="info-line">${escapeHtml(r.info)}</div>` : ''}
          ${r.note ? `<div class="note-flag">⚠ ${escapeHtml(r.note)}</div>` : ''}
        </div>
        <div class="price-block">
          <div class="list-price">${money(r.price)}</div>
          <div class="net-price">net ${money(net)} @ ${offText(state.discountLabel)}</div>
        </div>
        <div class="add-controls">
          <input type="number" class="qty-input" min="1" value="1" id="${prefix}-${idx}">
          <button class="btn" onclick="addToQuote(${idx}, '${prefix}')">Add to Quote</button>
        </div>
      </div>
    </div>
  `;
}

// Catalog part-number matching for the Device Builder: case-insensitive, ignoring the catalog's
// trailing "*" footnote marks and "(std.)" tags.
function catalogKey(part) {
  return String(part).toUpperCase().replace(/\s*\(STD\.\)\s*$/, '').replace(/[\s*]+$/, '').trim();
}
let _catalogIndex = null;
function catalogIndex() {
  if (!_catalogIndex) {
    _catalogIndex = new Map();
    DETEX_DATA.forEach(r => {
      const names = [r.part];
      // EasyKits carry two numbers ("EDx10EDx1S-1 / 107800-3"); either one, or both, finds the kit.
      if (r.cat === 'EASYKITS' && r.part.includes('/')) names.push(...r.part.split('/'), r.part.replace(/\s*\/\s*/, '/'));
      names.forEach(name => {
        const k = catalogKey(name.trim());
        if (!_catalogIndex.has(k)) _catalogIndex.set(k, []);
        _catalogIndex.get(k).push(r);
      });
    });
  }
  return _catalogIndex;
}
function findCatalogExact(q) {
  return stdFirst(catalogIndex().get(catalogKey(q)) || []);
}
function findCatalogNear(q, limit) {
  const key = catalogKey(q);
  const starts = [], contains = [];
  catalogIndex().forEach((recs, k) => {
    if (k.startsWith(key)) starts.push([k, recs]);
    else if (k.includes(key)) contains.push([k, recs]);
  });
  const byLen = (x, y) => x[0].length - y[0].length || x[0].localeCompare(y[0]);
  return stdFirst([...new Set(starts.sort(byLen).concat(contains.sort(byLen)).flatMap(x => x[1]))]).slice(0, limit || 25);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

window.addToQuote = function (idx, prefix) {
  const r = DETEX_DATA[idx];
  const qtyInput = document.getElementById(`${prefix || 'qty'}-${idx}`);
  const qty = Math.max(1, parseInt(qtyInput.value, 10) || 1);
  const existing = state.quote.find(l => l.part === r.part && l.cat === r.cat);
  if (existing) {
    existing.qty += qty;
  } else {
    state.quote.push({
      part: r.part,
      desc: r.desc,
      cat: r.cat,
      uoi: r.uoi,
      listPrice: r.price,
      qty: qty,
      discountPct: state.discountPct,
      discountLabel: state.discountLabel,
      note: r.note || null,
      info: r.info || null,
    });
  }
  saveQuote();
  showToast(`Added ${qty} × ${r.part} to quote`);
};

function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => t.classList.remove('show'), 1800);
}

// ---------- SKU Builder ----------
function renderSkuResult() {
  const raw = document.getElementById('skuInput').value;
  const container = document.getElementById('skuResult');
  if (!raw.trim()) { container.innerHTML = ''; return; }

  const typed = raw.trim().toUpperCase();
  const exact = findCatalogExact(typed);
  if (exact.length) {
    container.innerHTML = `<div class="results-meta">Catalog part number ${escapeHtml(typed)} — priced straight from the price list.</div>`
      + exact.map(r => catalogCardHtml(r, DETEX_DATA.indexOf(r), 'skuqty')).join('');
    return;
  }

  const result = buildAssembledSku(raw);
  if (result.error) {
    const near = typed.length >= 3 ? findCatalogNear(typed) : [];
    if (near.length) {
      container.innerHTML = `<div class="results-meta">No exact catalog match for ${escapeHtml(typed)} and it isn't a buildable device string — closest catalog part numbers:</div>`
        + near.map(r => catalogCardHtml(r, DETEX_DATA.indexOf(r), 'skuqty')).join('');
      return;
    }
    container.innerHTML = `<div class="card"><div class="card-body"><div class="note-flag">⚠ ${escapeHtml(result.error)}</div></div></div>`;
    return;
  }

  const mult = multiplierFromPct(state.discountPct);
  const net = netUnitPrice(result.total, state.discountPct);

  const rows = result.lines.map(l => `
    <tr>
      <td>${escapeHtml(l.label)}${l.info ? `<div class="info-line">${escapeHtml(l.info)}</div>` : ''}${l.note ? `<div class="note-flag">⚠ ${escapeHtml(l.note)}</div>` : ''}</td>
      <td class="num">${money(l.price)}</td>
      <td class="fam-line">${l.page ? 'p.' + l.page : 'flat catalog'}</td>
    </tr>
  `).join('');

  const warnings = result.unresolved.length
    ? `<div class="note-flag" style="flex-direction:column; align-items:flex-start;">⚠ ${result.unresolved.map(escapeHtml).join('<br>⚠ ')}</div>`
    : '';

  container.innerHTML = `
    <div class="card">
      <div class="card-head">
        <span class="part-no">${escapeHtml(result.partNumber)}</span>
        <span class="cat-pill">${escapeHtml(result.seriesLabel)}</span>
      </div>
      <div class="card-body" style="display:block;">
        <table class="quote-table" style="margin-bottom:12px;">
          <thead><tr><th>Component</th><th>Price</th><th>Source</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
        ${warnings}
        <div style="display:flex; justify-content:flex-end; gap:24px; margin-top:12px; align-items:center;">
          <div class="price-block">
            <div class="list-price">${money(result.total)}</div>
            <div class="net-price">net ${money(net)} @ ${offText(state.discountLabel)}</div>
          </div>
          <button class="btn" id="skuAddToQuote">Add to Quote</button>
        </div>
      </div>
    </div>
  `;

  document.getElementById('skuAddToQuote').addEventListener('click', () => {
    state.quote.push({
      part: result.partNumber,
      desc: result.lines.map(l => l.label).join('; '),
      breakdown: result.lines.map(l => ({ label: l.label, price: l.price, info: l.info || null })),
      cat: `DEVICE BUILDER — ${result.seriesLabel}`,
      uoi: 'EA.',
      listPrice: result.total,
      qty: 1,
      discountPct: state.discountPct,
      discountLabel: state.discountLabel,
      note: result.unresolved.length ? `Unresolved items were not priced: ${result.unresolved.join(' ')}` : null,
    });
    saveQuote();
    showToast('Added assembled SKU to quote');
  });
}

function initSkuBuilder() {
  document.getElementById('skuPriceBtn').addEventListener('click', renderSkuResult);
  document.getElementById('skuInput').addEventListener('keydown', e => {
    if (e.key === 'Enter') renderSkuResult();
  });
}

// ---------- Discount bar (shared: drives default % for new lookups & quote lines) ----------
function initDiscountBar() {
  const pctInput = document.getElementById('discountPctInput');
  const multInput = document.getElementById('discountMultInput');

  pctInput.value = state.discountLabel;
  multInput.value = fmtMult(multiplierFromPct(state.discountPct));

  // Leaving the field with something unreadable (e.g. "50-") puts the discount in effect back.
  pctInput.addEventListener('change', () => {
    if (!parseDiscount(pctInput.value)) pctInput.value = state.discountLabel;
  });

  pctInput.addEventListener('input', () => {
    const parsed = parseDiscount(pctInput.value);
    if (!parsed) return;
    setDiscount(parsed);
    multInput.value = fmtMult(multiplierFromPct(state.discountPct));
    saveDiscount();
    renderResults();
    renderSkuResult();
  });

  multInput.addEventListener('input', () => {
    const v = parseFloat(multInput.value);
    if (isNaN(v)) return;
    setDiscount(discountFromMultiplier(v));
    pctInput.value = state.discountLabel;
    saveDiscount();
    renderResults();
    renderSkuResult();
  });

  document.getElementById('applyDiscountAll').addEventListener('click', () => {
    state.quote.forEach(l => { l.discountPct = state.discountPct; l.discountLabel = state.discountLabel; });
    saveQuote();
    renderQuote();
    showToast(`Applied ${offText(state.discountLabel)} to all quote lines`);
  });
}

// ---------- Quote builder ----------
function renderQuoteDesc(l) {
  if (!l.breakdown || l.breakdown.length === 0) {
    return escapeHtml(l.desc) + (l.info ? `<div class="info-line">${escapeHtml(l.info)}</div>` : '');
  }
  return `<div class="qb-breakdown">${l.breakdown.map(b => `
    <div class="qb-breakdown-item">
      <div class="qb-breakdown-row"><span>${escapeHtml(b.label)}</span><span class="num">${money(b.price)}</span></div>
      ${b.info ? `<div class="info-line">${escapeHtml(b.info)}</div>` : ''}
    </div>
  `).join('')}</div>`;
}

function renderQuote() {
  const tbody = document.getElementById('quoteBody');
  const wrap = document.getElementById('quoteTableWrap');
  const emptyMsg = document.getElementById('quoteEmpty');

  if (state.quote.length === 0) {
    wrap.style.display = 'none';
    emptyMsg.style.display = 'block';
    document.getElementById('quoteTotals').style.display = 'none';
    updateEmailPreview();
    return;
  }
  wrap.style.display = '';
  emptyMsg.style.display = 'none';
  document.getElementById('quoteTotals').style.display = 'flex';

  let listTotal = 0, netTotal = 0;

  tbody.innerHTML = state.quote.map((l, i) => {
    const mult = multiplierFromPct(l.discountPct);
    const netUnit = netUnitPrice(l.listPrice, l.discountPct);
    const extList = r2(l.listPrice * l.qty);
    const extNet = r2(netUnit * l.qty);
    listTotal += extList;
    netTotal += extNet;
    return `
      <tr>
        <td>${i + 1}</td>
        <td><input type="number" class="qb-qty" min="1" value="${l.qty}" onchange="updateQuoteLine(${i}, 'qty', this.value)"></td>
        <td>
          <div class="part-no">${escapeHtml(l.part)}</div>
          <div class="fam-line">${escapeHtml(l.cat)}</div>
        </td>
        <td style="max-width:320px;">${renderQuoteDesc(l)}${l.note ? `<div class="note-flag">⚠ ${escapeHtml(l.note)}</div>` : ''}</td>
        <td class="num">${money(l.listPrice)}</td>
        <td><input type="text" class="qb-disc" value="${lineDiscountLabel(l)}" onchange="updateQuoteLine(${i}, 'discountPct', this.value)">${lineDiscountLabel(l).includes('-') ? '' : '%'}</td>
        <td class="num">${money(netUnit)}</td>
        <td class="num">${money(extNet)}</td>
        <td><button class="btn danger small" onclick="removeQuoteLine(${i})">✕</button></td>
      </tr>
    `;
  }).join('');

  document.getElementById('totListVal').textContent = money(r2(listTotal));
  document.getElementById('totNetVal').textContent = money(r2(netTotal));

  updateEmailPreview();
}

// Plain-text email helpers: long electrified-function paragraphs are wrapped with a hanging indent so
// they line up under the component they belong to instead of running back to the left margin.
const EMAIL_WIDTH = 78;
function wrapEmail(text, firstPrefix, nextPrefix) {
  const words = String(text).trim().split(/\s+/);
  const out = [];
  let cur = firstPrefix;
  let empty = true;
  words.forEach(w => {
    if (!empty && (cur + ' ' + w).length > EMAIL_WIDTH) {
      out.push(cur);
      cur = nextPrefix + w;
    } else {
      cur += (empty ? '' : ' ') + w;
    }
    empty = false;
  });
  out.push(cur);
  return out;
}

// One priced component: "- title: $price", then any long detail broken at its "; " items, then info.
function emailComponentLines(b) {
  const out = [];
  const label = String(b.label);
  const priceStr = money(b.price);
  const cut = label.indexOf(' - ');
  const title = cut > 0 && label.length > 70 ? label.slice(0, cut) : label;
  const detail = cut > 0 && label.length > 70 ? label.slice(cut + 3) : '';
  const titleLines = wrapEmail(title + ': ' + priceStr, '   - ', '     ');
  out.push(...titleLines);
  if (detail) {
    detail.split(/;\s*/).filter(Boolean).forEach((seg, i) => {
      out.push(...wrapEmail(seg, i === 0 ? '     ' : '     * ', i === 0 ? '     ' : '       '));
    });
  }
  if (b.info) out.push(...wrapEmail(b.info, '     ', '     '));
  return out;
}

function buildEmailText() {
  if (state.quote.length === 0) return '';
  const lines = [];
  lines.push('DETEX Pricing');
  lines.push('Prepared ' + new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }));
  lines.push('');

  let listTotal = 0, netTotal = 0;
  state.quote.forEach((l, i) => {
    const mult = multiplierFromPct(l.discountPct);
    const netUnit = netUnitPrice(l.listPrice, l.discountPct);
    const extNet = r2(netUnit * l.qty);
    listTotal += r2(l.listPrice * l.qty);
    netTotal += extNet;
    lines.push(`Line ${i + 1}: ${l.part}`);
    if (l.breakdown && l.breakdown.length) {
      l.breakdown.forEach(b => lines.push(...emailComponentLines(b)));
    } else if (l.desc) {
      lines.push(...wrapEmail(l.desc, '   ', '   '));
      if (l.info) lines.push(...wrapEmail(l.info, '   ', '   '));
    }
    lines.push(`   List: ${money(l.listPrice)}`);
    const multStr = fmtMult(mult).replace(/^0\./, '.');
    lines.push(`   Qty ${l.qty} x ${money(netUnit)} = ${money(extNet)}  (net @ ${multStr})`);
    lines.push('');
  });

  lines.push('----------------------------------------');
  lines.push(`List Total:  ${money(r2(listTotal))}`);
  lines.push(`Net Total:   ${money(r2(netTotal))}`);

  return lines.join('\n');
}

// Formatted quote document (8.5 x 11). The same markup is the on-screen preview, the printed page and
// the rich "Copy for Email" clipboard content, so every style is inline: email programs drop stylesheets.
const DOC_NAVY = '#14213d';
function quoteDocHtml() {
  if (state.quote.length === 0) return '';
  const mults = state.quote.map(l => fmtMult(multiplierFromPct(l.discountPct)).replace(/^0\./, '.'));
  const sameMult = mults.every(m => m === mults[0]);
  const prepared = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

  const cell = 'padding:2px 4px;vertical-align:top;text-align:left;';
  const num = cell + 'text-align:right;white-space:nowrap;';
  const head = `background-color:${DOC_NAVY};color:#ffffff;padding:4px;font-size:8pt;white-space:nowrap;font-weight:bold;`;
  const lineCell = (base, extra) => `${base}border-top:1px solid #9aa3b2;background-color:#eef1f6;padding-top:4px;padding-bottom:4px;font-weight:bold;${extra || ''}`;

  let listTotal = 0, netTotal = 0;
  const bodies = state.quote.map((l, i) => {
    const netUnit = netUnitPrice(l.listPrice, l.discountPct);
    const extNet = r2(netUnit * l.qty);
    listTotal += r2(l.listPrice * l.qty);
    netTotal += extNet;

    let rows = `<tr>
      <td style="${lineCell(cell)}">${i + 1}</td>
      <td style="${lineCell(cell, 'word-break:break-word;')}">${escapeHtml(l.part)}</td>
      <td style="${lineCell(num)}">${l.qty}</td>
      <td style="${lineCell(num)}">${money(l.listPrice)}</td>
      <td style="${lineCell(num)}">${money(netUnit)}${sameMult ? '' : `<br><span style="font-weight:normal;font-size:7pt;">@ ${mults[i]}</span>`}</td>
      <td style="${lineCell(num)}">${money(extNet)}</td>
    </tr>`;

    const compRow = (inner, price) => `<tr>
      <td style="${cell}"></td>
      <td style="${cell}padding-left:10px;">${inner}</td>
      <td style="${num}"></td>
      <td style="${num}">${price}</td>
      <td style="${num}"></td>
      <td style="${num}"></td>
    </tr>`;

    if (l.breakdown && l.breakdown.length) {
      rows += l.breakdown.map(b => {
        const label = String(b.label);
        const cut = label.indexOf(' - ');
        const long = cut > 0 && label.length > 70;
        const title = long ? label.slice(0, cut) : label;
        const parts = long ? label.slice(cut + 3).split(/;\s*/).filter(Boolean) : [];
        const small = 'font-size:7pt;line-height:1.3;color:#444444;';
        let inner = escapeHtml(title);
        if (parts.length) {
          inner += `<div style="${small}">${escapeHtml(parts[0])}</div>`;
          if (parts.length > 1) {
            inner += `<ul style="${small}margin:2px 0;padding-left:12px;">${parts.slice(1).map(p => `<li style="margin:0;">${escapeHtml(p)}</li>`).join('')}</ul>`;
          }
        }
        if (b.info) inner += `<div style="font-size:7pt;line-height:1.3;font-style:italic;">${escapeHtml(b.info)}</div>`;
        return compRow(inner, money(b.price));
      }).join('');
    } else if (l.desc) {
      rows += compRow(escapeHtml(l.desc) + (l.info ? `<div style="font-size:7pt;line-height:1.3;font-style:italic;">${escapeHtml(l.info)}</div>` : ''), '');
    }
    return `<tbody style="page-break-inside:avoid;break-inside:avoid;">${rows}</tbody>`;
  }).join('');

  const totalCell = (extra) => `${num}padding-top:3px;padding-bottom:3px;${extra || ''}`;
  const netRule = `border-top:2px solid ${DOC_NAVY};font-weight:bold;font-size:10pt;`;
  const totals = `<tbody style="page-break-inside:avoid;break-inside:avoid;">
    <tr><td colspan="2" style="${cell}border-top:1px solid #9aa3b2;"></td>
      <td colspan="3" style="${totalCell('text-align:left;border-top:1px solid #9aa3b2;')}">List Total</td>
      <td style="${totalCell('border-top:1px solid #9aa3b2;')}">${money(r2(listTotal))}</td></tr>
    <tr><td colspan="2" style="${cell}"></td>
      <td colspan="3" style="${totalCell('text-align:left;' + netRule)}">Net Total</td>
      <td style="${totalCell(netRule)}">${money(r2(netTotal))}</td></tr>
  </tbody>`;

  const meta = [`Prepared ${prepared}`, `List prices effective ${escapeHtml(DETEX_META.effectiveDate)}`];
  if (sameMult) meta.push(`Net multiplier ${mults[0]}`);

  return `<div style="font-family:Arial,Helvetica,sans-serif;color:#111111;max-width:600px;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;width:100%;">
      <tr>
        <td style="vertical-align:bottom;padding:0 0 5px 0;border-bottom:3px solid ${DOC_NAVY};font-size:13pt;font-weight:bold;color:${DOC_NAVY};">DETEX Pricing</td>
        <td style="vertical-align:bottom;text-align:right;padding:0 0 5px 0;border-bottom:3px solid ${DOC_NAVY};font-size:7pt;line-height:1.4;">${meta.join('<br>')}</td>
      </tr>
    </table>
    <table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;width:100%;margin-top:8px;font-size:8pt;">
      <thead><tr>
        <th style="${head}text-align:left;width:26px;" width="26">Line</th>
        <th style="${head}text-align:left;">Part / Description</th>
        <th style="${head}text-align:right;width:24px;" width="24">Qty</th>
        <th style="${head}text-align:right;width:60px;" width="60">List</th>
        <th style="${head}text-align:right;width:60px;" width="60">Net Each</th>
        <th style="${head}text-align:right;width:64px;" width="64">Ext. Net</th>
      </tr></thead>
      ${bodies}
      ${totals}
    </table>
  </div>`;
}

function updateEmailPreview() {
  const box = document.getElementById('emailPreviewBox');
  const wrap = document.getElementById('emailPreviewWrap');
  const html = quoteDocHtml();
  box.innerHTML = html;
  wrap.style.display = html ? '' : 'none';
  document.body.classList.toggle('has-quote', !!html);
}

window.updateQuoteLine = function (i, field, value) {
  if (field === 'discountPct') {
    const parsed = parseDiscount(value);
    if (parsed) {
      state.quote[i].discountPct = parsed.pct;
      state.quote[i].discountLabel = parsed.label;
      saveQuote();
    }
    renderQuote(); // an unreadable entry just redraws the discount in effect
    return;
  }
  const v = parseFloat(value);
  if (isNaN(v) || v < 0) return;
  state.quote[i][field] = v;
  saveQuote();
  renderQuote();
};

window.removeQuoteLine = function (i) {
  state.quote.splice(i, 1);
  saveQuote();
  renderQuote();
};

function initQuoteActions() {
  document.getElementById('clearQuoteBtn').addEventListener('click', () => {
    if (state.quote.length === 0) return;
    if (!confirm('Clear all lines from the current quote?')) return;
    state.quote = [];
    saveQuote();
    renderQuote();
  });

  document.getElementById('printQuoteBtn').addEventListener('click', () => window.print());

  document.getElementById('emailQuoteBtn').addEventListener('click', copyQuoteForEmail);
}

// Puts both a formatted (HTML) and a plain-text version on the clipboard; the email program picks.
function copyQuoteForEmail() {
  if (state.quote.length === 0) return;
  const done = () => showToast('Quote copied — paste into your email');
  const fallback = () => {
    // Copying a selection of the rendered preview keeps its formatting.
    const range = document.createRange();
    range.selectNodeContents(document.getElementById('emailPreviewBox'));
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    const ok = document.execCommand('copy');
    sel.removeAllRanges();
    showToast(ok ? 'Quote copied — paste into your email' : 'Copy failed — select the preview and copy it manually');
  };
  if (window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) {
    const item = new ClipboardItem({
      'text/html': new Blob([quoteDocHtml()], { type: 'text/html' }),
      'text/plain': new Blob([buildEmailText()], { type: 'text/plain' }),
    });
    navigator.clipboard.write([item]).then(done).catch(fallback);
  } else {
    fallback();
  }
}

// ---------- Init ----------
document.addEventListener('DOMContentLoaded', () => {
  loadState();
  document.getElementById('sourceLine').textContent =
    `Source: ${DETEX_META.sourceFile} — ${DETEX_META.recordCount.toLocaleString()} priced items — Effective ${DETEX_META.effectiveDate}. Cross-checked against ${DETEX_META.pdfCrossRef} where flagged.`;
  document.getElementById('correctionsList').innerHTML = DETEX_META.corrections.map(c => `<li>${escapeHtml(c)}</li>`).join('');

  populateCategoryFilter();
  initTabs();
  initDiscountBar();
  initQuoteActions();
  initSkuBuilder();

  document.getElementById('searchInput').addEventListener('input', renderResults);
  document.getElementById('catFilter').addEventListener('change', renderResults);

  renderResults();
  renderQuote();
});
