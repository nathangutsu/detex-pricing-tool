// SKU Builder — decomposes an assembled DETEX device+trim+options string and prices each
// component against SERIES_RULES (rules.js) and the flat catalog (DETEX_DATA, data.js).
// Covers Advantex 10, 20, 21, 27, 30, 40, 50, 51, 60-63, 70, 71, 80-83, 87 and Value Series V40, V50, V51
// (rules.js). Dummy devices (00/05, 01/04), the narrow-stile Value variants and FSB levers are not built here.

const GLOBAL_OPTION_INFO = {}; // code -> { label, page } across all series, for "not available on this series" messages
Object.keys(SERIES_RULES).forEach(sk => {
  const r = SERIES_RULES[sk];
  Object.keys(r.options).forEach(code => {
    if (!GLOBAL_OPTION_INFO[code]) GLOBAL_OPTION_INFO[code] = r.options[code];
  });
});
// Also register the well-known series-specific codes that some series simply omit,
// so we can explain *why* rather than just saying "unrecognized".
['W','H','FH','AM','SLR','96','120'].forEach(c => {
  if (!GLOBAL_OPTION_INFO[c]) GLOBAL_OPTION_INFO[c] = { label: c, page: null };
});

// Electrified FUNCTIONS (EA, EE, ER EX, ...) exist as flat rows in DETEX_DATA (cat 'ADVANTEX' or
// 'VALUE SERIES') with per-code eligibility spelled out in their own descriptions. Their prices are
// looked up live from DETEX_DATA so a data.js regeneration stays authoritative automatically; only
// the eligibility subsets and cross-requirement notes below were read off those descriptions.
// Each function's own OPTIONS and ACCESSORIES (conduit kits, keystop, silent arming, controllers,
// ...) live in ELECTRIFIED_OPTIONS (electrified.js, transcribed from the PDF's per-function pages).
const ELECTRIFIED_COMPOUND_CODES = ['EE ER EX', 'ER EX W', 'EB W', 'EEX W', 'EX W', 'EXV W', 'ER EX'];

// catGroup -> { CODE -> [ { host, kind: 'option'|'accessory', code, label, price, page, controller? } ] }
const ELEC_OPTION_INDEX = {};
// The catalog marks footnotes with asterisks in the part number ("84-800**"). Show clean part numbers and
// spell out the footnote that matters (PDF pp.66-68) as a plain note. On 84-800/85-800 the mark has no
// wording of its own; their descriptions already carry the standard defaults.
const COVER_LOCK_NOTE = 'Cover lock and keys sold separately.';
const COVER_LOCK_PARTS = new Set(['10-800', '11-800', '30-800', '40-800', '41-800', '80-800', '81-800', '82-800', '83-800']);
// Controllers the spreadsheet marks discontinued (the PDF still lists them). They still price; they're labeled.
const DISCONTINUED_CONTROLLERS = new Set(['81-800', '82-800', '83-800']);
const DISCONTINUED_TEXT = 'discontinued effective August 17, 2026; see PS82';
// The replacement for those three (spreadsheet; PDF p.66). Priced only when typed into a string.
const PS82_CODES = new Set(['PS82', 'PS82XLT']);
function partInfo(code) {
  const base = String(code).split('x')[0]; // 81-800x220 and 81-800xM12 are discontinued with their base unit
  return [
    COVER_LOCK_PARTS.has(code) ? COVER_LOCK_NOTE : '',
    DISCONTINUED_CONTROLLERS.has(base) ? DISCONTINUED_TEXT.charAt(0).toUpperCase() + DISCONTINUED_TEXT.slice(1) + '.' : '',
  ].filter(Boolean).join(' ');
}
DETEX_DATA.forEach(r => {
  if (r.part.includes('*')) r.part = r.part.replace(/[\s*]+$/, '');
  if (r.part === '41-800') r.desc = r.desc.replace('**', '');
  const info = partInfo(r.part);
  if (info) r.info = info;
});

const ELEC_DASHED_CODES = new Set(); // multi-piece codes typed with dashes, e.g. PT-5, EWH8-626, 81-800
Object.keys(ELECTRIFIED_OPTIONS).forEach(g => {
  const idx = {};
  Object.keys(ELECTRIFIED_OPTIONS[g]).forEach(host => {
    const h = ELECTRIFIED_OPTIONS[g][host];
    ['options', 'accessories'].forEach(kind => {
      Object.keys(h[kind]).forEach(code => {
        const key = code.toUpperCase();
        (idx[key] = idx[key] || []).push(Object.assign({ host, kind: kind === 'options' ? 'option' : 'accessory', code }, h[kind][code]));
        if (key.includes('-')) ELEC_DASHED_CODES.add(key);
      });
    });
  });
  ELEC_OPTION_INDEX[g] = idx;
});

// trim code -> series that offer it, so a trim typed for the wrong series gets a useful message
const TRIM_OFFERED = {};
Object.keys(SERIES_RULES).forEach(sk => {
  const r = SERIES_RULES[sk];
  Object.keys(Object.assign({}, r.pulls, r.levers)).forEach(code => {
    (TRIM_OFFERED[code.toUpperCase()] = TRIM_OFFERED[code.toUpperCase()] || []).push(sk);
  });
});

// Options that only apply to specific device series (per the option's own catalog line).
const OPTION_SERIES_RESTRICT = { 'LBM': ['V40'] };

// Functions the PDF lists as "Available on ... non-weatherized devices" (page numbers come from ELECTRIFIED_OPTIONS).
// Pairing one with a weatherized (W) device gets flagged, not blocked.
const ELEC_NON_WEATHERIZED = {
  'ADVANTEX': new Set(['EA', 'ER EX', 'EI', 'ED', 'EE', 'EEX', 'EE ER EX', 'ES', 'EX', 'LX', 'LXV', 'EXV']),
  'VALUE SERIES': new Set(['EA', 'EB', 'ED', 'ER EX', 'ES', 'EE', 'EEX', 'EI', 'EX', 'EXV']),
};

// Eligible Advantex series per electrified function, from the "Available on ..." line on each function page
// (PDF pp.35-41; where the spreadsheet's own description differs, the PDF page wins).
const ADV_ALL = ['10','20','21','27','30','40','50','51','60','61','62','63','70','71','80','81','82','83','87'];
const ADV_W = ['10','20','21','40','50','51'];
const ADV_LX = ['10','40','60','61','62','63','70','71','80','81','82','83'];

const ELECTRIFIED_ELIGIBILITY = {
  ADVANTEX: {
    'EA':      { series: ADV_ALL, info: 'EA alarm can be hardwired with 12V AC/DC through 24V AC/DC (PDF p.35).' },
    'EB W':    { series: ADV_W, requiresDeviceW: true },
    'ER EX':   { series: ADV_ALL, needsController: true },
    'ER EX W': { series: ADV_W, info: 'If mounting outside, NEMA enclosure required (PDF p.36).', requiresDeviceW: true, needsController: true },
    'EI':      { series: ['10','30','40'], needsController: true },
    'ED':      { series: ADV_ALL, warn: 'A 24V power supply or logic controller is required for ED but not included. Most applications with ED require a power switch — see PDF p.105 (note on p.37).' },
    'EE':      { series: ADV_ALL, info: 'Detex power supply required and included with the standard EE package; it can power the devices on a pair of doors — add PS0 (Less Power Supply, subtracts $225) to the second door\'s EE (PDF p.38: "specify 10 EE PS0 for second door").' },
    'EEX':     { series: ['10','20','30','40','50'], info: 'Non-weatherized devices, 36" and longer, only (PDF p.38).', needsController: true },
    'EEX W':   { series: ['10','20','40','50'], requiresDeviceW: true, needsController: true },
    'EE ER EX': { series: ADV_ALL, needsController: true, info: 'For options such as silent arming, arming times, set grant times, keystop (armed when key removed), rearm using key only, and access-control-only bypasses (RKO), see the power supply controllers on PDF pp.66-67.' },
    'ES':      { series: ['10','30','40'], warn: 'A logic controller is required but not included in the standard package (PDF p.39 — its wording says "EI", which looks like a typo for ES).' },
    'EX':      { series: ADV_ALL },
    'EX W':    { series: ADV_W, requiresDeviceW: true },
    'EXV':     { series: ADV_ALL },
    'EXV W':   { series: ADV_W, requiresDeviceW: true },
    'LX':      { series: ADV_LX },
    'LXV':     { series: ADV_LX },
  },
  'VALUE SERIES': {
    'EA':      { series: ['V40','V50','V51'] },
    'EB':      { series: ['V40','V50','V51'] },
    'EB W':    { series: ['V40','V50','V51'], requiresDeviceW: true },
    'ED':      { series: ['V40','V50','V51'], warn: 'A 24V power supply or logic controller is required for ED but not included. Most applications with ED require a power switch — see PDF p.105 (note on p.57).' },
    'ER EX':   { series: ['V40','V50','V51'], needsController: true },
    'ER EX W': { series: ['V40','V50','V51'], info: 'If mounting outside, NEMA enclosure required (PDF p.58).', requiresDeviceW: true, needsController: true },
    'ES':      { series: ['V40'], warn: 'A logic controller is required for ES but not included in the standard package (PDF p.58).' },
    'EE':      { series: ['V40','V50','V51'], info: 'Detex power supply required and included with the standard EE package; it can power both devices on a pair of doors — add PS0 (Less Power Supply, subtracts $225) to the second door\'s EE (PDF p.59: "specify V40 EExPS0 for second door").' },
    'EEX':     { series: ['V40','V50','V51'], info: 'Non-weatherized devices, 36" and longer, only (PDF p.59).', needsController: true },
    'EEX W':   { series: ['V40','V50','V51'], requiresDeviceW: true, needsController: true },
    'EI':      { series: ['V40','V50','V51'], needsController: true },
    'EX':      { series: ['V40','V50','V51'] },
    'EX W':    { series: ['V40','V50','V51'], requiresDeviceW: true },
    'EXV':     { series: ['V40','V50','V51'] },
    'EXV W':   { series: ['V40','V50','V51'], requiresDeviceW: true },
  },
};

function mergeCompoundTokens(tokens) {
  const out = [];
  let i = 0;
  while (i < tokens.length) {
    let matched = null;
    for (let span = 3; span >= 2; span--) {
      if (i + span > tokens.length) continue;
      const slice = tokens.slice(i, i + span);
      const spaced = slice.join(' ').toUpperCase();
      if (ELECTRIFIED_COMPOUND_CODES.includes(spaced)) { matched = { span, joined: spaced }; break; }
      const dashed = slice.join('-').toUpperCase();
      if (ELEC_DASHED_CODES.has(dashed)) { matched = { span, joined: dashed }; break; }
    }
    // "EE ER" without the EX is the price list's own short form of EE ER EX (PDF pp.34, 39).
    if (!matched && String(tokens[i]).toUpperCase() === 'EE' && String(tokens[i + 1]).toUpperCase() === 'ER') {
      matched = { span: 2, joined: 'EE ER EX' };
    }
    if (matched) { out.push(matched.joined); i += matched.span; }
    else { out.push(tokens[i]); i += 1; }
  }
  return out;
}

// Several real codes contain a literal "X" (EX, EXV, LX, LXV) that collides with "x" used as a
// delimiter elsewhere (V40x08BN). "-" is unambiguous (no code contains a dash), so split on "-"
// first; only split a piece further on "x" if the whole piece doesn't already match something
// known for this series — that keeps EX/EXV/LX/LXV intact while still supporting pure-x input.
function isKnownWholeToken(piece, seriesKey, rules, trimKeysUpper, catGroup) {
  const upper = piece.toUpperCase();
  if (ALL_FINISHES.has(piece)) return true;
  if (PS82_CODES.has(upper)) return true;
  if (piece === '36' || piece === '48' || piece === '60') return true;
  if (piece === '96' || piece === '120') return true;
  if (HANDING_CODES.has(upper)) return true;
  if (DOGGING_CODES.has(upper)) return true;
  if (CYLINDER_CODES[upper]) return true;
  if (rules.options[upper] !== undefined) return true;
  if (trimKeysUpper[upper]) return true;
  if (ELECTRIFIED_ELIGIBILITY[catGroup] && ELECTRIFIED_ELIGIBILITY[catGroup][upper]) return true;
  if (ELEC_OPTION_INDEX[catGroup] && ELEC_OPTION_INDEX[catGroup][upper]) return true;
  return false;
}

// Bid requests also run the trim and the alarm/option codes together with no delimiter (V4003ANEB =
// V40 + 03AN + EB). Split such a piece into known codes only when the split is unambiguous: the
// segmentation with the fewest tokens must be unique, otherwise leave the piece alone so it gets flagged.
function segmentRunTogether(piece, seriesKey, rules, trimKeysUpper, catGroup) {
  const cands = new Set();
  Object.keys(trimKeysUpper).forEach(k => cands.add(k));
  Object.keys(rules.options).forEach(k => cands.add(k.toUpperCase()));
  const elig = ELECTRIFIED_ELIGIBILITY[catGroup] || {};
  Object.keys(elig).forEach(k => { if (!/[\s-]/.test(k) && elig[k].series.includes(seriesKey)) cands.add(k.toUpperCase()); });
  Object.keys(ELEC_OPTION_INDEX[catGroup] || {}).forEach(k => { if (!/[\s-]/.test(k)) cands.add(k); });
  ALL_FINISHES.forEach(f => cands.add(String(f)));
  ['36', '48', '60', '96', '120', 'S', 'T', 'U', 'LS', 'KN'].forEach(k => cands.add(k));
  HANDING_CODES.forEach(k => cands.add(k));
  DOGGING_CODES.forEach(k => cands.add(k));
  Object.keys(CYLINDER_CODES).forEach(k => cands.add(k.toUpperCase()));
  const up = piece.toUpperCase();
  const memo = new Map();
  // best(i) -> { n: fewest tokens for up.slice(i), count: how many segmentations reach that n, seg: one of them }
  function best(i) {
    if (i === up.length) return { n: 0, count: 1, seg: [] };
    if (memo.has(i)) return memo.get(i);
    let res = null;
    for (let j = i + 1; j <= up.length; j++) {
      const tok = up.slice(i, j);
      if (!cands.has(tok)) continue;
      const sub = best(j);
      if (!sub) continue;
      const n = sub.n + 1;
      if (!res || n < res.n) res = { n, count: sub.count, seg: [tok].concat(sub.seg) };
      else if (n === res.n) res.count += sub.count;
    }
    memo.set(i, res);
    return res;
  }
  const r = best(0);
  return r && r.count === 1 && r.seg.length > 1 ? r.seg : null;
}

function smartSplitRest(afterSeriesStr, seriesKey, rules, trimKeysUpper, catGroup) {
  const dashPieces = afterSeriesStr.split(/-+/).map(s => s.trim()).filter(Boolean);
  const out = [];
  const known = p => isKnownWholeToken(p, seriesKey, rules, trimKeysUpper, catGroup);
  dashPieces.forEach(piece => {
    if (known(piece)) { out.push(piece); return; }
    const seg = segmentRunTogether(piece, seriesKey, rules, trimKeysUpper, catGroup);
    if (seg) { out.push(...seg); return; }
    if (!/x/i.test(piece)) { out.push(piece); return; }
    // Split at every "x", re-joining where the X belongs to a code (EX, EXV, LX, EUxDM, RCxBG). Anything
    // still unknown stays as its own token, so only that code is flagged and the rest still price.
    const atoms = piece.split(/x/i).map(s => s.trim());
    let i = 0;
    while (i < atoms.length) {
      let j = Math.min(atoms.length, i + 3);
      while (j > i + 1 && !known(atoms.slice(i, j).join('X'))) j--;
      const code = atoms.slice(i, j).join('X');
      if (code) {
        const run = known(code) ? null : segmentRunTogether(code, seriesKey, rules, trimKeysUpper, catGroup);
        out.push(...(run || [code]));
      }
      i = j;
    }
  });
  return out;
}

function findElectrifiedOption(catGroup, code) {
  const upper = code.toUpperCase();
  return DETEX_DATA.find(r => r.cat === catGroup && r.part.toUpperCase() === upper) || null;
}

// Width adders come straight from the PDF option lists: 48" is +$50 on every device page, and the
// 10 Series alone offers 60" (+$353, in 628/693/695 only). The spreadsheet's own width rows are NOT
// used: for the 20/21 and 60/61/62/63 Series they are scrambled (e.g. a 48" device cheaper than the 36").
function widthAdder(seriesKey, width, finish) {
  if (width === '36') return { add: 0 };
  if (width === '48') return { add: 50 };
  if (width === '60' && seriesKey === '10' && ['628', '693', '695'].includes(finish)) return { add: 353 };
  return null;
}

// When the string names no trim finish (or names one the trim isn't priced in) the trim's own standard
// finish is used: the row the price list tags "(std.)".
const TRIM_FINISH_ORDER = ['626', '630', '689', '628', '693', '695', '606', '612', '605', '611', '625', '629', '711'];
function pickTrimPrice(trimEntry, requestedFinish) {
  if (requestedFinish && trimEntry.finishes[requestedFinish] != null) {
    return { price: trimEntry.finishes[requestedFinish], finish: requestedFinish, mixed: false };
  }
  const fallbackFinish = (trimEntry.std && trimEntry.finishes[trimEntry.std] != null)
    ? trimEntry.std
    : TRIM_FINISH_ORDER.find(f => trimEntry.finishes[f] != null);
  if (fallbackFinish) {
    return { price: trimEntry.finishes[fallbackFinish], finish: fallbackFinish, mixed: true };
  }
  return null;
}

// SN1 sex nut kits are priced per set, and each device page says how many sets it needs: [with trim, device only].
// (PDF pp.12-21 Advantex, 46-48 Value; narrow-stile Value variants match their base series.)
// 40 and V40 are always quoted at 2 sets, even with trim (which needs only 1) — user's decision.
const SN1_SETS = {
  '10': [1, 3], '20': [3, 5], '21': [2, 4], '27': [1, 3], '30': [1, 3], '40': [2, 2], '50': [3, 4], '51': [2, 3],
  '60': [1, 2], '61': [1, 2], '62': [1, 2], '63': [1, 2],
  '70': [1, 3], '71': [1, 3], '80': [1, 3], '81': [1, 3], '82': [1, 3], '83': [1, 3], '87': [1, 3],
  'V40': [2, 2], 'V50': [3, 4], 'V51': [2, 3],
};

function buildAssembledSku(raw) {
  // Typed case never matters; everything echoed back is capitals. People naturally write door widths
  // with an inch mark (48", 48”, 48″) even though the SKU token is just the number — strip those so
  // "48"" tokenizes the same as "48" instead of failing to match any width/option/trim code.
  let input = (raw || '').trim().toUpperCase().replace(/["'’”″]/g, '').replace(/\s+/g, '-')
    .replace(/-X(?=-|$)/g, '-').replace(/-{2,}/g, '-'); // a lone "x" between spaces/dashes is just a delimiter (V4003AN x EB x 48)
  const typedInput = input;
  if (!input) return { error: 'Enter a SKU string, e.g. V40x08BNx36xLDxWxIC7' };

  // Value Series narrow-stile variants (V40xNS, V50xNS, V51xNS, PDF pp.46-48): same options and trims as the
  // standard device, but their own base price. "NS" is stripped here and the base price/label swapped below.
  let narrowStile = false;
  input = input.replace(/^(FH|F|H)?(V(?:40|50|51))[-X]?NS/, (all, pre, ser) => { narrowStile = true; return (pre || '') + ser; });

  if (/^ECL-/.test(input)) {
    const ecl = buildEclSku(input);
    if (ecl) return ecl;
  }

  // Series prefix never contains "x" (10/20/40/60/V40/V50/V51), so the blanket split is safe
  // for extracting just the first token.
  let seriesToken = input.split(/[-x]+/i)[0];
  // Bid requests string things together: a fire-rated 10 Series with a 03C trim is "F1003C" — an optional
  // F / FH / H prefix (PDF p.11: add prefix "F" for fire exit hardware, "H" for Florida Hurricane), then the
  // series, then the trim code with no delimiter (PDF p.12: "specify exit device followed by trim, ex. 1008D").
  if (!Object.keys(SERIES_RULES).some(k => k.toUpperCase() === seriesToken)) {
    const m = seriesToken.match(/^(FH|F|H)?(V\d\d|\d\d)([A-Z0-9]*)$/);
    const sKey = m && Object.keys(SERIES_RULES).find(k => k.toUpperCase() === m[2]);
    if (sKey && (m[1] || m[3])) {
      const remainder = input.slice(seriesToken.length);
      input = `${sKey}${m[3] ? '-' + m[3] : ''}${m[1] ? '-' + m[1] : ''}${remainder}`;
      seriesToken = sKey;
    }
  }
  const seriesKey = Object.keys(SERIES_RULES).find(k => k.toUpperCase() === seriesToken.toUpperCase());
  if (!seriesKey) {
    return {
      error: `Series "${seriesToken}" isn't recognized, or isn't supported yet by the Device Builder. The Device Builder covers exit devices ${Object.keys(SERIES_RULES).join(', ')} and the exit control locks ${Object.keys(ECL_RULES.models).join(', ')}. Try the Lookup tab if this is meant to be a single flat part number instead.`
    };
  }
  const rules = SERIES_RULES[seriesKey];
  const catGroup = (seriesKey === 'V40' || seriesKey === 'V50' || seriesKey === 'V51') ? 'VALUE SERIES' : 'ADVANTEX';

  const trimTable = Object.assign({}, rules.pulls, rules.levers);
  const trimKeysUpper = {};
  Object.keys(trimTable).forEach(k => { trimKeysUpper[k.toUpperCase()] = k; });

  const afterSeries = input.slice(seriesToken.length).replace(/^[-x]+/i, '');
  const rest = mergeCompoundTokens(smartSplitRest(afterSeries, seriesKey, rules, trimKeysUpper, catGroup));
  // The Advantex catalog only sells the battery alarm as the weatherized "EB W" (PDF p.35: no plain EB), so a
  // bare "EB" on an Advantex device can only mean EB W (the weatherized conduit kits FC3EC1W etc. hang off it).
  let ebAliased = false;
  if (catGroup === 'ADVANTEX') {
    rest.forEach((t, i) => { if (t.toUpperCase() === 'EB') { rest[i] = 'EB W'; ebAliased = true; } });
  }

  let trimCode = null;
  rest.forEach(tok => {
    if (!trimCode && trimKeysUpper[tok.toUpperCase()]) trimCode = trimKeysUpper[tok.toUpperCase()];
  });

  const trimEntryPre = trimCode ? trimTable[trimCode] : null;
  const leverTrim = !!(trimEntryPre && trimEntryPre.lever);
  let deviceFinishToken = null, trimFinishToken = null, widthToken = null, cylinderToken = null;
  let deviceWAdded = false, fireRated = false;
  const nonWFnLines = [];
  const lines = [];
  const unresolved = [];

  // Electrified functions (eligible on this series) present in the string. Each function's options and
  // accessories are only valid alongside the function that offers them, so options bind to these.
  const restUpper = rest.map(t => t.toUpperCase());
  const restSet = new Set(restUpper);
  const presentHosts = restUpper.filter((t, i) => {
    const e = ELECTRIFIED_ELIGIBILITY[catGroup][t];
    return e && e.series.includes(seriesKey) && restUpper.indexOf(t) === i;
  });

  rest.forEach(tok => {
    const upper = tok.toUpperCase();
    if (trimCode && upper === trimCode.toUpperCase()) return;

    if (ALL_FINISHES.has(tok)) {
      if (deviceFinishToken === null) deviceFinishToken = tok;
      else trimFinishToken = tok;
      return;
    }
    if (tok === '36' || tok === '48' || tok === '60') {
      widthToken = tok;
      return;
    }
    if (tok === '96' || tok === '120') {
      if (rules.heights && rules.heights[tok] !== undefined) {
        lines.push({ label: `${tok}" height adder`, price: rules.heights[tok], page: rules.devicePage });
      } else {
        unresolved.push(`${tok}" height option isn't offered for ${rules.label} (no height adder listed on p.${rules.devicePage} beyond the standard range).`);
      }
      return;
    }
    if (HANDING_CODES.has(upper)) {
      lines.push({ label: `${upper} — shipping handing (no charge)`, price: 0, page: rules.devicePage });
      return;
    }
    if (DOGGING_CODES.has(upper)) {
      const o = rules.options[upper];
      lines.push({ label: `${upper} — ${o ? o.label : 'dogging option'} (no charge)`, price: 0, page: rules.devicePage });
      return;
    }
    if (CYLINDER_CODES[upper]) {
      cylinderToken = upper;
      return;
    }
    if (rules.options[upper] !== undefined) {
      if (upper === 'W') {
        if (deviceWAdded) return; // already priced via an electrified *_W option's auto-add
        deviceWAdded = true;
      }
      const o = rules.options[upper];
      if (upper === 'T' && leverTrim) {
        unresolved.push(`"${tok}" is priced as the Tornado Rated device option on ${rules.label}, so lever style T can't be specified in the same string.`);
      }
      const optLine = { label: `${upper} — ${o.label}`, price: o.price, page: o.page };
      if (upper === 'SN1' && SN1_SETS[seriesKey]) {
        const sets = SN1_SETS[seriesKey][trimCode ? 0 : 1];
        // The 60-63 Series device-only requirement is one long set plus one short set.
        const mix = /^6[0-3]$/.test(seriesKey) ? (sets === 2 ? ', 1 long + 1 short' : ', long') : '';
        optLine.label = `SN1 — Sex Nuts/Throughbolts (${sets} set${sets > 1 ? 's' : ''}${mix} x $${o.price})`;
        optLine.price = sets * o.price;
      }
      if (upper === 'F' || upper === 'FH') {
        optLine.info = 'Fire Rated devices come Less Dogging (LD) only (PDF p.35).';
        fireRated = true;
      }
      lines.push(optLine);
      return;
    }
    if (upper === 'S' || upper === 'T' || upper === 'U') {
      if (!leverTrim) {
        unresolved.push(`"${tok}" is a lever style and only applies with a lever trim. Not priced.`);
        return;
      }
      lines.push({ label: `${upper} lever style (no charge)`, price: 0, page: trimEntryPre.page });
      return;
    }
    if (upper === 'LS' || upper === 'KN') {
      const lo = rules.leverOptions && rules.leverOptions[upper];
      if (!leverTrim || !lo) {
        unresolved.push(`"${tok}" (${upper === 'LS' ? 'lever switch' : 'knurling'}) ${leverTrim ? `isn't offered on ${rules.label} lever trims` : 'applies to lever trims only'}. Not priced.`);
        return;
      }
      lines.push({ label: `${upper} — ${lo.label} (${trimCode})`, price: lo.price, page: lo.page });
      return;
    }
    const elig = ELECTRIFIED_ELIGIBILITY[catGroup] && ELECTRIFIED_ELIGIBILITY[catGroup][upper];
    if (elig) {
      if (!elig.series.includes(seriesKey)) {
        unresolved.push(`"${tok}" (electrified option) isn't available on ${rules.label} — eligible series: ${elig.series.join(', ')}. Not priced.`);
        return;
      }
      const rec = findElectrifiedOption(catGroup, upper);
      if (!rec) {
        unresolved.push(`"${tok}" should be available on ${rules.label} per catalog notes, but no priced row was found in the current data — possible data gap. Not priced.`);
        return;
      }
      let price = rec.price;
      let label = `${upper} — ${rec.desc}`;
      let page = null;
      // A function that the catalog also lists as an option of another function in this string
      // (EX under ED, LX under EA/ER EX/ED/EE/...) is priced at that in-context option price.
      const ctx = (ELEC_OPTION_INDEX[catGroup][upper] || []).find(e =>
        e.kind === 'option' && e.host.toUpperCase() !== upper && presentHosts.includes(e.host.toUpperCase()));
      if (ctx) {
        price = ctx.price;
        label = `${upper} — ${ctx.label} (option of ${ctx.host})`;
        page = ctx.page;
      }
      let note = elig.warn;
      if (elig.needsController) {
        const hostData = ELECTRIFIED_OPTIONS[catGroup][upper];
        const ctrls = hostData ? Object.keys(hostData.accessories).filter(c => hostData.accessories[c].controller) : [];
        const hasPs82 = ctrls.some(c => DISCONTINUED_CONTROLLERS.has(c)) && [...PS82_CODES].some(c => restSet.has(c));
        if (ctrls.length && !hasPs82 && !ctrls.some(c => restSet.has(c.toUpperCase()))) {
          const listing = ctrls.map(c => `${c} ($${hostData.accessories[c].price.toLocaleString()})`).join(' / ');
          const ended = ctrls.filter(c => DISCONTINUED_CONTROLLERS.has(c));
          const endedMsg = ended.length ? `${ended.join(', ')} ${DISCONTINUED_TEXT}.` : '';
          note = [note, `Controller not included — options: ${listing}. Add one to this string to price it.`, endedMsg].filter(Boolean).join(' ');
        }
      }
      const fnLine = { label, price, page, note, info: elig.info };
      if (ebAliased && upper === 'EB W') {
        fnLine.info = [fnLine.info, 'Advantex offers the battery-powered alarm only as the weatherized EB W (PDF p.35), so "EB" was priced as EB W.'].filter(Boolean).join(' ');
      }
      lines.push(fnLine);
      if (ELEC_NON_WEATHERIZED[catGroup].has(upper)) nonWFnLines.push({ line: fnLine, code: upper });
      if (elig.requiresDeviceW && !deviceWAdded && rules.options['W']) {
        deviceWAdded = true;
        lines.push({
          label: `W — ${rules.options['W'].label} (device, required with ${upper})`,
          price: rules.options['W'].price,
          page: rules.options['W'].page,
        });
      }
      return;
    }
    if (PS82_CODES.has(upper)) {
      const rec = DETEX_DATA.find(r => r.part.toUpperCase() === upper);
      const less = upper.endsWith('LT') ? ', less transformer' : '';
      lines.push({ label: `${rec.part} — Controller and power supply, 2A${less} (replaces 81-800, 82-800, 83-800)`, price: rec.price, page: 66 });
      return;
    }
    const optEntries = ELEC_OPTION_INDEX[catGroup] && ELEC_OPTION_INDEX[catGroup][upper];
    if (optEntries) {
      if (OPTION_SERIES_RESTRICT[upper] && !OPTION_SERIES_RESTRICT[upper].includes(seriesKey)) {
        unresolved.push(`"${tok}" is only available on ${OPTION_SERIES_RESTRICT[upper].join('/')} per the catalog, not ${rules.label}. Not priced.`);
        return;
      }
      const hits = optEntries.filter(e => presentHosts.includes(e.host.toUpperCase()));
      if (hits.length === 0) {
        const offered = [...new Set(optEntries.map(e => e.host))].join(', ');
        unresolved.push(`"${tok}" is an electrified ${optEntries[0].kind} offered under ${offered} — none of those functions are in this string, so it wasn't priced.`);
        return;
      }
      const e = hits[0];
      if (hits.some(h => h.price !== e.price)) {
        unresolved.push(`"${tok}" is priced differently depending on the function (${hits.map(h => `${h.host} $${h.price}`).join(' vs ')}) — priced under ${e.host}; confirm that's the one you meant.`);
      }
      const optLine = {
        label: `${e.code} — ${e.label} (${e.kind} of ${e.host})${e.price === 0 ? ' (no charge)' : ''}`,
        price: e.price,
        page: e.page,
      };
      if (e.pdfPrintedPrice !== undefined) {
        optLine.note = `PDF p.${e.page} prints $${e.pdfPrintedPrice} for ${e.code} under ${e.host}, but the same part number is $${e.price} on the other pages and in the price list — priced at $${e.price}. Confirm.`;
      }
      if (partInfo(e.code)) optLine.info = partInfo(e.code);
      lines.push(optLine);
      return;
    }
    if (GLOBAL_OPTION_INFO[upper]) {
      const g = GLOBAL_OPTION_INFO[upper];
      unresolved.push(`"${tok}" (${g.label}) isn't available on ${rules.label} — see p.${rules.devicePage} options list. Not priced.`);
      return;
    }
    if (TRIM_OFFERED[upper]) {
      unresolved.push(`"${tok}" is a trim for ${TRIM_OFFERED[upper].join(', ')} — it isn't offered with ${rules.label}. Not priced.`);
      return;
    }
    unresolved.push(`"${tok}" didn't match a known finish, width, option, or trim code for ${rules.label}. Not priced — verify manually.`);
  });

  if (deviceWAdded) {
    nonWFnLines.forEach(({ line, code }) => {
      const msg = `${code} is listed for non-weatherized devices only (PDF p.${ELECTRIFIED_OPTIONS[catGroup][code].page}), but this device is weatherized (W) — verify before quoting.`;
      line.note = [line.note, msg].filter(Boolean).join(' ');
    });
  }

  const width = widthToken || '36';
  // 60" (10 Series only) isn't made in the usual 630 default, so it defaults to 628 (the catalog's "std." at 60").
  const finish = deviceFinishToken || (seriesKey === '10' && width === '60' ? '628' : DEVICE_FINISH_DEFAULT[seriesKey]);
  const finishAssumed = !deviceFinishToken;
  const widthAssumed = !widthToken;

  const widthListed = rules.widths.includes(parseInt(width, 10));
  if (!widthListed) {
    unresolved.push(`${width}" width isn't listed for ${rules.label} (available widths: ${rules.widths.join('", ')}").`);
  }

  const deviceLines = [];
  const baseKey = narrowStile ? seriesKey + 'xNS' : seriesKey;
  const baseTable = DEVICE_BASE[baseKey];
  const devLabel = narrowStile ? rules.label.replace(seriesKey, seriesKey + 'xNS') : rules.label;
  const basePrice = baseTable ? baseTable.prices[finish] : undefined;
  const adder = widthAdder(seriesKey, width, finish);
  if (basePrice === undefined) {
    unresolved.push(`No ${finish} finish price for ${devLabel} on p.${rules.devicePage} — check the finish against the device page. Device not priced.`);
  } else if (!adder) {
    if (widthListed) unresolved.push(`${width}" width isn't offered for ${devLabel} in ${finish} finish (p.${baseTable.page}). Device not priced.`);
  } else {
    const finishNote = finishAssumed ? ' (default, not specified)' : '';
    if (adder.add === 0) {
      deviceLines.push({
        label: `${devLabel} device, ${finish}${finishNote}, ${width}"${widthAssumed ? ' (standard, not specified)' : ''}`,
        price: basePrice,
        page: baseTable.page,
      });
    } else {
      deviceLines.push({ label: `${devLabel} device, ${finish}${finishNote}, 36" base`, price: basePrice, page: baseTable.page });
      deviceLines.push({ label: `${width}" door width adder`, price: adder.add, page: baseTable.page });
    }
  }

  if (trimCode) {
    const trimEntry = trimTable[trimCode];
    const requestedTrimFinish = trimFinishToken || deviceFinishToken || null;
    const picked = pickTrimPrice(trimEntry, requestedTrimFinish);
    if (!picked) {
      unresolved.push(`Trim "${trimCode}" has no priced finish at all in the current catalog — flag as a possible data gap.`);
    } else {
      const line = {
        label: `${trimCode} trim — ${trimEntry.fn} (${picked.finish})`,
        price: picked.price,
        page: trimEntry.page,
      };
      if (picked.mixed && requestedTrimFinish && picked.finish !== requestedTrimFinish) {
        line.note = `Mixed finish: ${trimCode} is only priced in ${picked.finish} — no ${requestedTrimFinish} price exists for this trim (p.${trimEntry.page}).`;
      }
      deviceLines.push(line);
    }

    if (trimEntry.cyl) {
      if (cylinderToken) {
        const cylInfo = CYLINDER_CODES[cylinderToken];
        const cylLine = {
          label: `${cylinderToken} — ${cylInfo.label}, factory installed`,
          price: CYLINDER_INSTALLED_PRICE,
          page: CYLINDER_PAGE,
        };
        if (cylInfo.type !== trimEntry.cyl) {
          cylLine.note = `${trimCode} requires a ${trimEntry.cyl} cylinder, but ${cylinderToken} is a ${cylInfo.type} cylinder. Same $${CYLINDER_INSTALLED_PRICE} installed price either way, but the part number should likely be a ${trimEntry.cyl} cylinder code instead.`;
        }
        deviceLines.push(cylLine);
      } else {
        unresolved.push(`${trimCode} requires a ${trimEntry.cyl} cylinder (p.${CYLINDER_PAGE}) — none specified in this SKU, so no cylinder cost is included.`);
      }
    } else if (cylinderToken) {
      const cylInfo = CYLINDER_CODES[cylinderToken];
      deviceLines.push({
        label: `${cylinderToken} — ${cylInfo.label}, factory installed`,
        price: CYLINDER_INSTALLED_PRICE,
        page: CYLINDER_PAGE,
      });
    }
  } else if (cylinderToken) {
    const cylInfo = CYLINDER_CODES[cylinderToken];
    deviceLines.push({
      label: `${cylinderToken} — ${cylInfo.label}, factory installed`,
      price: CYLINDER_INSTALLED_PRICE,
      page: CYLINDER_PAGE,
    });
  }

  if (fireRated && restSet.has('CD')) {
    unresolved.push('Fire Rated devices come Less Dogging (LD) only (PDF p.35), so CD (cylinder dogging) can\'t be combined with F/FH. Not priced as CD — verify.');
  }

  const allLines = deviceLines.concat(lines);
  const total = allLines.reduce((s, l) => s + (l.price || 0), 0);

  return {
    partNumber: typedInput, seriesKey, seriesLabel: devLabel, lines: allLines, unresolved, total,
    finish, width, trimCode,
  };
}


// ====================================================================================================
// Exit control locks: ECL-230D, ECL-230D-PH, ECL-600 and the ECL-230X family (SP, TD, TB, TDB, and -W).
// Data: ecl.js (PDF pp.85-94, generated by tools/gen_ecl.py). Base price = the spreadsheet row (live).
// ====================================================================================================
const ECL_MODEL_KEYS = Object.keys(ECL_RULES.models).sort((a, b) => b.length - a.length);
const ECL_ACC_INDEX = {};   // upper-case code -> accessory entry (also reachable without the "ECL-" prefix)
Object.keys(ECL_RULES.accessories).forEach(code => {
  const key = code.toUpperCase();
  ECL_ACC_INDEX[key] = Object.assign({ code }, ECL_RULES.accessories[code]);
  if (key.startsWith('ECL-') && !ECL_ACC_INDEX[key.slice(4)]) ECL_ACC_INDEX[key.slice(4)] = ECL_ACC_INDEX[key];
});
const ECL_DASHED = new Set(['VRA-143B', 'VRA-143C', 'VRA-143D']);
Object.keys(ECL_ACC_INDEX).forEach(k => { if (k.includes('-')) ECL_DASHED.add(k); });
Object.keys(ECL_RULES.families).forEach(f => Object.keys(ECL_RULES.families[f]).forEach(k => { if (k.includes('-')) ECL_DASHED.add(k.toUpperCase()); }));

function mergeDashedTokens(tokens, dashedSet) {
  const out = [];
  let i = 0;
  while (i < tokens.length) {
    let matched = null;
    for (let span = 3; span >= 2 && !matched; span--) {
      if (i + span > tokens.length) continue;
      const joined = tokens.slice(i, i + span).join('-').toUpperCase();
      if (dashedSet.has(joined)) matched = { span, joined };
    }
    if (matched) { out.push(matched.joined); i += matched.span; }
    else { out.push(tokens[i].toUpperCase()); i += 1; }
  }
  return out;
}

function buildEclSku(input) {
  const model = ECL_MODEL_KEYS.find(m => input === m || input.startsWith(m + '-'));
  if (!model) return null;
  const mdef = ECL_RULES.models[model];
  const famOpts = ECL_RULES.families[mdef.family] || null;   // ECL-230X options; null for 230D/600
  const baseRec = DETEX_DATA.find(r => r.part === model && r.cat === 'EXIT CONTROL LOCKS');
  const lines = [];
  const unresolved = [];
  if (!baseRec) {
    return { partNumber: input, seriesKey: model, seriesLabel: `Exit Control Lock ${model}`, lines, total: 0,
      unresolved: [`${model} has no priced row in the current data — do not assume a price.`] };
  }
  lines.push({ label: `${model} — ${mdef.label}`, price: baseRec.price, page: mdef.page });

  const rest = input.slice(model.length).replace(/^-+/, '');
  const tokens = mergeDashedTokens(rest ? rest.split(/-+/).filter(Boolean) : [], ECL_DASHED);

  let black = false, hurricane = false, sn1 = false, heightToken = null, cylinder = false, needsCyl = null;
  const dxLines = [];
  let vraType = null;
  const cyl = ECL_RULES.cylinder;
  const otherFamilyHas = code => Object.keys(ECL_RULES.families).some(f => ECL_RULES.families[f][code]);

  tokens.forEach(t => {
    if (t === '36' || t === '48') return;   // 36"-48" is the standard door width
    if (t === 'BLK' || t === 'BK') { black = true; return; }
    if (cyl.codes[t]) {
      cylinder = true;
      lines.push({ label: `${t} — ${cyl.codes[t]}, factory installed`, price: cyl.price, page: cyl.page });
      return;
    }
    if (t === 'MC65' || t === 'IC7') {
      unresolved.push(`"${t}" is a mortise cylinder; ECL locks take rim cylinders (RC65 or IC7R, PDF p.95). Not priced.`);
      return;
    }
    const vm = t.match(/^VRA-143([BCD])$/);
    if (vm) {
      if (model !== 'ECL-230D') unresolved.push(`"${t}" vertical rod assemblies are for the ECL-230D only (PDF p.88), not ${model}. Not priced.`);
      else vraType = vm[1];
      return;
    }
    if (famOpts) {
      const o = famOpts[t];
      if (o) {
        if (t === 'H') { hurricane = true; lines.push({ label: `H — ${o.label}`, price: o.price, page: o.page }); return; }
        if (t === 'SN1') { sn1 = o; return; }
        if (o.onlyModels && !o.onlyModels.includes(model)) {
          unresolved.push(`"${t}" (${o.label}) is TB only per the catalog (PDF p.${o.page}), not ${model}. Not priced.`);
          return;
        }
        if (o.black !== undefined) { dxLines.push({ t, o }); return; }
        if (t === '84' || t === '96' || t === '120') heightToken = t;
        if (o.standardNoCharge) {
          lines.push({ label: `${t} — ${o.label} (standard on ${model.includes('TB') ? 'TB' : 'this model'}, no charge)`, price: 0, page: o.page });
          return;
        }
        lines.push({ label: `${t} — ${o.label}${o.price === 0 ? ' (no charge)' : ''}`, price: o.price, page: o.page });
        return;
      }
      const tr = ECL_RULES.xTrims[t];
      if (tr) {
        if (t === '03T' || t === '03PP') needsCyl = t;
        lines.push({ label: `${t} — ${tr.label}`, price: tr.price, page: tr.page });
        return;
      }
    }
    const acc = ECL_ACC_INDEX[t];
    if (acc) {
      if (!acc.models.includes(model)) {
        if (acc.code === 'ECL-498K' && model === 'ECL-600') {
          unresolved.push(`"${t}" (Outside Pull and Warning Sign) is not for use on fire rated doors, and the ECL-600 is fire rated (PDF p.86). Not priced.`);
        } else {
          unresolved.push(`"${t}" (${acc.label}) isn't offered with ${model} — it fits ${acc.models.join(', ')} (PDF p.${acc.page}). Not priced.`);
        }
        return;
      }
      lines.push({ label: `${acc.code} — ${acc.label}`, price: acc.price, page: acc.page });
      return;
    }
    if (model === 'ECL-230D' && (t === '84' || t === '96' || t === '120')) { heightToken = t; return; }
    if (!famOpts && (t === '84' || t === '96' || t === '120')) {
      unresolved.push(`"${t}" is a door height and only applies to vertical rod assemblies (VRA-143) on the ${model}. Not priced.`);
      return;
    }
    if (!famOpts && otherFamilyHas(t)) {
      unresolved.push(`"${t}" is an ECL-230X option; it isn't offered with ${model}. Not priced.`);
      return;
    }
    if (famOpts && otherFamilyHas(t)) {
      unresolved.push(`"${t}" isn't offered with ${model} (PDF p.${mdef.page}). Not priced.`);
      return;
    }
    unresolved.push(`"${t}" didn't match an option, trim, or accessory for ${model}. Not priced — verify manually.`);
  });

  dxLines.forEach(({ t, o }) => {
    lines.push({
      label: `${t} — ${o.label}${black ? ' (black)' : ' (gray)'}`,
      price: black ? o.black : o.price,
      page: 92,
    });
  });
  if (sn1) {
    lines.push(hurricane
      ? { label: `SN1 — Sex Nut Kits (${sn1.kits} required) — included with Hurricane Rated, no charge`, price: 0, page: sn1.page }
      : { label: `SN1 — Sex Nut Kits (${sn1.kits} kits required x $${sn1.price})`, price: sn1.kits * sn1.price, page: sn1.page });
  }
  if (black) lines.push({ label: 'BLK — Black finish (lock body: no additional charge)', price: 0, page: mdef.page });
  if (vraType) {
    const tier = heightToken || '84';
    const price = ECL_RULES.vra[vraType][tier];
    if (price === undefined) {
      unresolved.push(`VRA-143${vraType} isn't offered for a ${tier}" door height (PDF p.88: type ${vraType} goes up to ${Object.keys(ECL_RULES.vra[vraType]).join('/')}"). Not priced.`);
    } else {
      const tierLabel = tier === '84' ? 'standard 84"' : (tier === '96' ? 'special height over 84" to 96"' : 'over 96" to 120"');
      lines.push({ label: `VRA-143${vraType} — Vertical Rod Assembly, installation type ${vraType}, ${tierLabel}`, price, page: 88 });
    }
  } else if (model === 'ECL-230D' && heightToken) {
    unresolved.push(`"${heightToken}" is a door height for vertical rod assemblies; no VRA-143 is in this string. Not priced.`);
  }

  if (!cylinder) {
    if (!famOpts) {
      unresolved.push(`${model} ships less its rim cylinder (required, PDF p.94) — none specified, so no cylinder cost is included. Add RC65 or IC7R ($${cyl.price} installed).`);
    } else if (needsCyl) {
      unresolved.push(`${needsCyl} has outside key control and needs a rim cylinder — none specified, so no cylinder cost is included. Add RC65 or IC7R ($${cyl.price} installed).`);
    }
  }

  const total = lines.reduce((s, l) => s + (l.price || 0), 0);
  return { partNumber: input, seriesKey: model, seriesLabel: `Exit Control Lock ${model}`, lines, unresolved, total };
}
