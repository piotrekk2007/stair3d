// OFFER MODEL — the price offer for the client, as plain data (no DOM). Built from what the takeoff already priced
// (ui/takeoffView.js summarizeByCategory: material cost per category) plus the offer settings. Nothing here prices a
// material or reads geometry — it only arranges numbers already computed, the way the company presents them
// (user decisions 2026-09-28):
//
//  * CNC + projekt: a lump sum (net) that is NEVER shown to the client as its own line — it is spread over the
//    material lines in proportion to their cost ("materiał wraz z przygotowaniem");
//  * the material is ONE line ("Schody — materiał wraz z przygotowaniem"), unless the seller ticks categories to show
//    separately (e.g. risers) — such a line carries its own share of the CNC + projekt sum;
//  * the manual extra items (Kosztorys → "Pozycje dodatkowe", e.g. white lacquer on the stringers) are separate lines;
//  * discount (RABAT, user decisions 2026-10-14): a percentage of the MATERIAL only — the takeoff's priced material
//    plus the manual extra items of the Kosztorys; never of the CNC + projekt sum (even though it is shown inside the
//    material lines) nor of the installation. INTERNAL: no line of its own — every material line loses the discount on
//    its own material part (not on its CNC + projekt share), every extra item on its price; the client sees only the
//    lower amounts;
//  * installation: a manual net amount, its own line; plus the seller's own installation rows (user request 2026-11-24:
//    "installing the structure is one thing, the balustrade on the antresola another") — name, quantity, unit, net
//    unit price, each its own installation line, never discounted;
//  * material / installation adjustments (user request 2026-12-07, as the concrete module's offer): ± % of the material
//    (the takeoff's priced material and the manual extra items — not the CNC + projekt sum) and ± % of the installation
//    (the amount and the own rows), INTERNAL like the discount — inside the lines' prices, applied BEFORE the discount;
//  * net, VAT (rate chosen per project), gross.
//
// Company data (name, address, NIP, …) is a COMPANY setting — kept in the browser like the presentation logo, not in
// the project; the offer settings (client, number, amounts) are PROJECT data, saved in the project file.

import { BLONDEL_RANGE_MM } from '../config/schema.js';
import { concreteRange } from '../geometry/concreteStair.js';
import { isHalfTurnU, halfTurnWinderCount } from '../geometry/winderArc.js';
import { glassType } from '../geometry/railingGlass.js';
import { round2 } from '../util/format.js';
import { sideShort } from '../util/sideNames.js';

export const OFFER_VAT_RATES = Object.freeze([23, 8, 0]);
// the offer's printed style (user decision 2026-11-06): the classic one (offerDocument.js, unchanged) or the modern one
// (offerDocumentModern.js — two A4 sheets: the offer, the technical data)
export const OFFER_STYLES = Object.freeze({ classic: 'klasyczny', modern: 'nowoczesny' });
export const DEFAULT_LEAD_TIME = '3–5 tygodni';
export const DEFAULT_LEAD_TIME_NOTE = 'gotowe schody na miejscu';
// the units of an installation row (the seller's own — offer settings `installationItems`)
export const INSTALLATION_UNITS = Object.freeze(['kpl', 'szt', 'mb', 'm²']);
const MAIN_LINE_LABEL = 'Schody — materiał wraz z przygotowaniem';

export function createDefaultOfferSettings() {
  return {
    cncProjectCostNet: 0,
    installationCostNet: 0,
    installationItems: [], // [{name, qty, unit, price}] — own installation rows, each its own line (net)
    discountPct: 0, // % rabatu na materiał (z kosztorysu i pozycje dodatkowe) — nie na CNC + projekt ani montaż
    materialAdjustPct: 0, // ± % of the material (takeoff + extra items), before the discount
    labourAdjustPct: 0, // ± % of the installation (amount + own rows)
    vatRatePct: 23,
    separateCategories: [],
    client: { name: '', address: '', phone: '', email: '' },
    offerNumber: '',
    validityDays: 30,
    // the offer's opening paragraph, printed at its start (both styles) — typed or written by the AI (user request
    // 2026-11-26, offer/aiOfferText.js)
    intro: '',
    notes: '',
    showComfort: true,
    // the modern style's own data (optional in the project file — an older project prints the classic offer)
    offerStyle: 'classic',
    offerTitle: '',
    offerSubtitle: '',
    offerEyebrow: '',
    leadTime: DEFAULT_LEAD_TIME,
    leadTimeNote: DEFAULT_LEAD_TIME_NOTE,
    deliveryIncluded: true,
    showContactQr: false,
    includeLinkedFloor: false,
  };
}

const num = (v, def = 0) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : def);
const str = (v) => (typeof v === 'string' ? v : '');
// the adjustments' range (the same as the concrete module's — cladding/quote/claddingOffer.js)
export const ADJUST_MIN_PCT = -50;
export const ADJUST_MAX_PCT = 100;
const adjustPct = (v) => (Number.isFinite(Number(v)) ? Math.min(ADJUST_MAX_PCT, Math.max(ADJUST_MIN_PCT, Number(v))) : 0);

export function sanitizeOfferSettings(value) {
  const d = createDefaultOfferSettings();
  if (!value || typeof value !== 'object') return d;
  return {
    cncProjectCostNet: num(value.cncProjectCostNet),
    installationCostNet: num(value.installationCostNet),
    installationItems: sanitizeInstallationItems(value.installationItems),
    discountPct: Math.min(100, num(value.discountPct)),
    materialAdjustPct: adjustPct(value.materialAdjustPct),
    labourAdjustPct: adjustPct(value.labourAdjustPct),
    vatRatePct: OFFER_VAT_RATES.includes(Number(value.vatRatePct)) ? Number(value.vatRatePct) : d.vatRatePct,
    separateCategories: Array.isArray(value.separateCategories) ? value.separateCategories.filter((c) => typeof c === 'string') : [],
    client: { name: str(value.client?.name), address: str(value.client?.address), phone: str(value.client?.phone), email: str(value.client?.email) },
    offerNumber: str(value.offerNumber),
    validityDays: Math.round(num(value.validityDays, d.validityDays)) || d.validityDays,
    intro: str(value.intro),
    notes: str(value.notes),
    showComfort: value.showComfort !== false,
    ...sanitizeOfferStyleFields(value),
  };
}

/**
 * The seller's own installation rows. A row being typed (no name, no amount yet) is kept — the form edits these
 * settings live; buildOffer prints only a row with a quantity and a price.
 */
export function sanitizeInstallationItems(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((r) => r && typeof r === 'object')
    .map((r) => ({
      name: typeof r.name === 'string' ? r.name : '',
      qty: num(r.qty, 1),
      unit: INSTALLATION_UNITS.includes(r.unit) ? r.unit : 'kpl',
      price: num(r.price),
    }));
}

/** The modern style's fields (shared with the concrete module's offer — cladding/quote/claddingOffer.js). */
export function sanitizeOfferStyleFields(value) {
  const v = value && typeof value === 'object' ? value : {};
  return {
    offerStyle: Object.keys(OFFER_STYLES).includes(v.offerStyle) ? v.offerStyle : 'classic',
    offerTitle: str(v.offerTitle),
    offerSubtitle: str(v.offerSubtitle),
    // the line above the title ('' = automatic: „Schody drewniane [z montażem]”) — user request 2026-11-13
    offerEyebrow: str(v.offerEyebrow),
    leadTime: typeof v.leadTime === 'string' ? v.leadTime : DEFAULT_LEAD_TIME,
    leadTimeNote: typeof v.leadTimeNote === 'string' ? v.leadTimeNote : DEFAULT_LEAD_TIME_NOTE,
    deliveryIncluded: v.deliveryIncluded !== false,
    // stage 2 (2026-11-06): the contact QR beside „Dostawa” (offer/contactCard.js) — switched on by hand
    showContactQr: v.showContactQr === true,
    // the linked floor (geometry/referenceStair.js) counted into this offer — user request 2026-11-07
    includeLinkedFloor: v.includeLinkedFloor === true,
  };
}

export function createDefaultCompany() {
  return { name: '', address: '', nip: '', phone: '', email: '', www: '' };
}

// optional company fields (the modern offer, user decision 2026-11-06): the offer's handler ("opiekun oferty") and
// the opening hours (several lines) — kept only when given, so the older company data stays as it was
export const OPTIONAL_COMPANY_FIELDS = Object.freeze(['contactName', 'contactPhone', 'contactEmail', 'hours']);

export function sanitizeCompany(value) {
  const d = createDefaultCompany();
  if (!value || typeof value !== 'object') return d;
  const out = Object.fromEntries(Object.keys(d).map((k) => [k, str(value[k])]));
  for (const k of OPTIONAL_COMPANY_FIELDS) if (typeof value[k] === 'string') out[k] = value[k];
  return out;
}

/** Material categories the seller may show separately (priced, from the model — not the manual rows). */
export function separableCategories(summary) {
  return (summary?.lines || []).filter((l) => !l.manual && l.cost > 0).map((l) => l.label);
}

/**
 * @param {{summary: {lines: Array}, manualItems?: Array<{name, qty, unit, price}>, settings: Object, blocked?: boolean}} input
 * @returns {{lines: Array<{label, detail?, qty?, unit?, unitNet?, net, kind}>, totals: {net, vat, gross, vatRatePct},
 *   materialNet: number, cncProjectNet: number, discountBaseNet: number, discountNet: number,
 *   adjust: {materialFrom, materialTo, labourFrom, labourTo}, warnings: string[]}}
 *   (materialNet = the takeoff's material as priced; the adjustments and the discount are inside the lines)
 */
export function buildOffer({ summary, manualItems = [], settings, blocked = false }) {
  const s = sanitizeOfferSettings(settings);
  const warnings = [];
  if (blocked) warnings.push('Kosztorys jest zablokowany przez błędy walidacji — brak ceny materiału. Rozwiąż błędy albo dodaj wyjątki w zakładce Walidacja.');
  const material = (summary?.lines || []).filter((l) => !l.manual);
  const unpriced = material.reduce((n, l) => n + (l.unpriced || 0), 0);
  if (unpriced > 0) warnings.push(`${unpriced} poz. kosztorysu nie ma ceny (np. łączniki) — nie są wliczone w ofertę.`);
  const priced = material.filter((l) => l.cost > 0);
  const materialNet = round2(priced.reduce((sum, l) => sum + l.cost, 0));
  const cnc = round2(s.cncProjectCostNet);
  const share = (cost) => (materialNet > 0 ? (cnc * cost) / materialNet : 0);

  const keep = 1 - s.discountPct / 100; // what the discount leaves of a material amount
  const km = 1 + s.materialAdjustPct / 100; // the material adjustment (before the discount)
  const kl = 1 + s.labourAdjustPct / 100; // the installation adjustment
  const materialAdj = round2(materialNet * km);
  const lines = [];
  const separate = priced.filter((l) => s.separateCategories.includes(l.label));
  const rest = priced.filter((l) => !s.separateCategories.includes(l.label));
  const restNet = rest.reduce((sum, l) => sum + l.cost * km * keep + share(l.cost), 0) + (materialNet > 0 ? 0 : cnc);
  if (rest.length > 0 || restNet > 0) {
    lines.push({ kind: 'material', label: MAIN_LINE_LABEL, detail: rest.length ? `w tym: ${rest.map((l) => l.label.replace(' (z modelu)', '').toLowerCase()).join(', ')}` : '', net: round2(restNet) });
  }
  for (const l of separate) lines.push({ kind: 'material', label: `${l.label.replace(' (z modelu)', '')} — materiał wraz z przygotowaniem`, net: round2(l.cost * km * keep + share(l.cost)) });
  // rounding each share must not change the total: the difference goes to the first material line
  const materialLines = lines.filter((l) => l.kind === 'material');
  const materialDiscount = round2(materialAdj * (1 - keep));
  if (materialLines.length) {
    const diff = round2(materialAdj - materialDiscount + cnc - materialLines.reduce((sum, l) => sum + l.net, 0));
    materialLines[0].net = round2(materialLines[0].net + diff);
  }
  const extraRows = (manualItems || []).filter((r) => r.qty > 0 && r.price > 0);
  for (const r of extraRows) {
    const unitNet = round2(r.price * km * keep);
    lines.push({ kind: 'extra', label: r.name, qty: r.qty, unit: r.unit, unitNet, net: round2(r.qty * unitNet) });
  }
  // the discount, for the seller only: the material (without its CNC + projekt share) and the extra items before it
  const extrasRaw = extraRows.reduce((sum, r) => sum + round2(r.qty * r.price), 0);
  const extrasBefore = extraRows.reduce((sum, r) => sum + round2(r.qty * r.price * km), 0);
  const extrasAfter = lines.filter((l) => l.kind === 'extra').reduce((sum, l) => sum + l.net, 0);
  const discountBaseNet = round2(materialAdj + extrasBefore);
  const discountNet = round2(materialDiscount + extrasBefore - extrasAfter);
  let labourRaw = 0;
  if (s.installationCostNet > 0) {
    labourRaw += s.installationCostNet;
    lines.push({ kind: 'installation', label: 'Montaż', net: round2(s.installationCostNet * kl) });
  }
  for (const r of s.installationItems) {
    if (!(r.qty > 0) || !(r.price > 0)) continue;
    labourRaw += r.qty * r.price;
    const unitNet = round2(r.price * kl);
    lines.push({ kind: 'installation', label: r.name.trim() || 'Montaż', qty: r.qty, unit: r.unit, unitNet, net: round2(r.qty * unitNet) });
  }
  const adjust = { materialFrom: round2(materialNet + extrasRaw), materialTo: round2(materialAdj + extrasBefore), labourFrom: round2(labourRaw), labourTo: round2(labourRaw * kl) };

  const net = round2(lines.reduce((sum, l) => sum + l.net, 0));
  const vat = round2((net * s.vatRatePct) / 100);
  return { lines, totals: { net, vat, gross: round2(net + vat), vatRatePct: s.vatRatePct }, materialNet, cncProjectNet: cnc, discountBaseNet, discountNet, adjust, warnings };
}

const RAILING_INFILL_LABELS = {
  balusters: () => 'tak (tralki)',
  'glass-side': (c) => `szkło ${glassType(c).label} na rotulach, poręcz na szkle`,
  'glass-posts': (c) => `szkło ${glassType(c).label} między słupkami`,
};
const TYPE_LABELS = { straight: 'Proste (jednobiegowe)', L: 'Zabiegowe / kątowe L', U: 'Zabiegowe / kątowe U' };
const CONSTRUCTION = { closed: 'wpuszczana', cut: 'nakładana' };
// the concrete part's treads in words (geometry/concreteStair.js concreteRange)
export function concreteRangeText({ from, to }, treadCount) {
  if (from === 0 && to < treadCount - 1) return `od posadzki do stopnia nr ${to + 1}`;
  return to >= treadCount - 1 ? `od stopnia nr ${from + 1} do wyjścia` : `stopnie nr ${from + 1}–${to + 1}`;
}

/**
 * The stair's basic data and comfort for the offer — read off the config and deriveStairData(); the limits quoted are
 * the catalogue's own rules (src/rules/sets/plWarunkiTechniczne.js), with their source.
 */
export function stairFacts(config, derived, extras = {}) {
  const h = derived.riserHeight;
  const g = config.treadGoing;
  const blondel = 2 * h + g;
  const pitchDeg = (Math.atan2(h, g) * 180) / Math.PI;
  const turn = config.stairType === 'straight' ? '' : `, skręt w ${config.turnDirection === 'left' ? 'lewo' : 'prawo'}`;
  const rows = [
    ['Rodzaj schodów', `${TYPE_LABELS[config.stairType] || config.stairType}${turn}`],
    ['Wysokość do pokonania', `${Math.round(config.totalRise)} mm`],
    ['Liczba stopni', `${derived.numTreads} (wzniosów: ${derived.numRisers})`],
    ['Wysokość stopnia (wznios)', `${h.toFixed(1)} mm`],
    ['Głębokość stopnia (na linii biegu)', `${Math.round(g)} mm`],
    ['Szerokość biegu', `${Math.round(config.stairWidth)} mm`],
    ['Kąt nachylenia', `${pitchDeg.toFixed(1)}°`],
    config.stairType !== 'straight'
      ? ['Stopnie zabiegowe', isHalfTurnU(config) ? `${halfTurnWinderCount(config)} w jednej klatce zabiegowej 180°` : `${config.windersPerTurn} na zakręcie`]
      : null,
    ['Grubość stopnia / nosek', `${config.treadThickness} mm / ${config.nosing} mm`],
    ['Podstopnie', config.hasRiserBoards ? `tak (${config.riserBoardThickness} mm)` : 'nie (schody otwarte)'],
    config.stairConstruction === 'cantilever'
      ? ['Konstrukcja', 'schody wspornikowe — stopnie drewniane nasuwane na profile stalowe w ścianie']
      : config.stairConstruction === 'metal-profile'
        ? ['Konstrukcja', `metalowa — stopnie drewniane na ${Number(config.metalBeamCount) >= 2 ? 'dwóch belkach stalowych' : 'centralnej belce stalowej'}`]
        : config.stairConstruction === 'metal-flat'
          ? ['Konstrukcja', 'metalowa — stopnie drewniane na dwóch płaskownikach stalowych wycinanych w zęby']
          : ['Wangi', `${sideShort('outer', config)} ${CONSTRUCTION[config.stringerConstructionTypeOuter] || '-'}, ${sideShort('inner', config)} ${CONSTRUCTION[config.stringerConstructionTypeInner] || '-'}`],
    // a part on a concrete flight (concreteStair.js)
    concreteRange(config, derived.numTreads)
      ? ['Bieg betonowy', `${concreteRangeText(concreteRange(config, derived.numTreads), derived.numTreads)} — stopnie drewniane na betonie`]
      : null,
    ['Balustrada', !config.railingEnabled ? 'nie' : `${RAILING_INFILL_LABELS[config.railingInfill]?.(config) || 'tak (tralki)'}${config.railingStyle === 'socha' ? ' — typ Socha (słupy z podstawą, frezami i czapką, poręcz profilowana)' : config.railingHandrailShape === 'omega' ? ' — poręcz o profilu omega' : ''}`],
    extras.material ? ['Drewno', extras.material] : null,
  ].filter(Boolean);
  const comfort = [
    { label: 'Wzór Blondela 2h + s', value: `${Math.round(blondel)} mm`, requirement: `${BLONDEL_RANGE_MM.min}–${BLONDEL_RANGE_MM.max} mm`, ok: blondel >= BLONDEL_RANGE_MM.min && blondel <= BLONDEL_RANGE_MM.max, source: 'WT § 69 ust. 4' },
    { label: 'Wysokość stopnia', value: `${h.toFixed(1)} mm`, requirement: 'do 190 mm (dom jednorodzinny)', ok: h <= 190, source: 'WT § 68' },
    { label: 'Szerokość biegu', value: `${Math.round(config.stairWidth)} mm`, requirement: 'min. 800 mm (dom jednorodzinny)', ok: config.stairWidth >= 800, source: 'WT § 68' },
    { label: 'Kąt nachylenia', value: `${pitchDeg.toFixed(1)}°`, requirement: 'do 36°', ok: pitchDeg <= 36, source: 'WT § 69' },
  ];
  return { rows, comfort, blondel, pitchDeg };
}

/**
 * What the self-supporting stair does NOT have — the AI render's „never add it” list (offer/aiRender.js AI_ABSENT keys;
 * user report 2026-11-06: the model added an unreal balustrade to a stair without one).
 * @param {Object} config  the full config
 * @param {{sections?: Array}} [railingModel]  the built balustrade (stair sections, `kind: 'opening'`, wall handrails)
 */
export function stairAiAbsent(config, railingModel) {
  const sections = railingModel?.sections || [];
  const out = [];
  const stairRail = sections.some((s) => s.kind !== 'opening' && s.mount !== 'wall' && (s.runs || []).some((r) => !r.wallRail));
  const wallRail = sections.some((s) => s.mount === 'wall' || (s.runs || []).some((r) => r.wallRail));
  if (!stairRail) out.push('stairRailing');
  if (!sections.some((s) => s.kind === 'opening')) out.push('openingRailing');
  if (!wallRail) out.push('wallHandrail');
  const metal = config.stairConstruction === 'metal-profile' || config.stairConstruction === 'metal-flat';
  if (!config.hasRiserBoards || metal) out.push('risers');
  if (!config.ledTreadEnabled && !config.ledStringerEnabled && !config.ledHandrailEnabled) out.push('led');
  if (config.stairConstruction === 'cantilever') out.push('stringers');
  else if (metal) out.push('woodStringers');
  return out;
}

/**
 * Two takeoff summaries as one (the linked floor counted into the offer — user decisions 2026-11-07: this project's
 * prices, ALL the items in one list): the categories of the same name summed (count, cost, unpriced), the order kept
 * (this floor's first, the other's new ones after).
 */
export function mergeSummaries(a, b) {
  const byLabel = new Map();
  for (const l of [...(a?.lines || []), ...(b?.lines || [])]) {
    const m = byLabel.get(l.label);
    if (!m) byLabel.set(l.label, { ...l });
    else Object.assign(m, { count: (m.count || 0) + (l.count || 0), cost: round2((m.cost || 0) + (l.cost || 0)), unpriced: (m.unpriced || 0) + (l.unpriced || 0) });
  }
  const lines = [...byLabel.values()];
  return { lines, total: round2(lines.reduce((s, l) => s + (l.cost || 0), 0)), unpricedCount: lines.reduce((s, l) => s + (l.unpriced || 0), 0) };
}

/**
 * An offer with another floor's lines (a concrete floor's — cladding/floorOffer.js) added: the ± % adjustments and the
 * discount of this offer applied to them, lines of the same label / unit / kind merged, put before the installation; the totals again at this
 * offer's VAT.
 */
export function appendOfferLines(offer, extra, settings) {
  const s = sanitizeOfferSettings(settings);
  const keep = 1 - s.discountPct / 100;
  // (this offer's ± % adjustments too: a line's `labourNet` part as installation, the rest as material)
  const km = 1 + s.materialAdjustPct / 100;
  const kl = 1 + s.labourAdjustPct / 100;
  const lines = offer.lines.filter((l) => l.kind !== 'installation').map((l) => ({ ...l }));
  for (const x of extra || []) {
    const labour = Math.min(x.net, Math.max(0, x.labourNet || 0));
    const net = round2(((x.net - labour) * km + labour * kl) * keep);
    if (!(net > 0)) continue;
    const same = lines.find((l) => l.label === x.label && (l.unit || '') === (x.unit || '') && l.kind === (x.kind || 'extra'));
    if (same) {
      same.net = round2(same.net + net);
      if (same.qty != null && x.qty != null) same.qty += x.qty;
      if (same.qty) same.unitNet = round2(same.net / same.qty);
    } else lines.push({ kind: x.kind || 'extra', label: x.label, detail: x.detail || '', qty: x.qty ?? null, unit: x.unit || '', unitNet: x.qty ? round2(net / x.qty) : null, net });
  }
  lines.push(...offer.lines.filter((l) => l.kind === 'installation'));
  const net = round2(lines.reduce((sum, l) => sum + l.net, 0));
  const vat = round2((net * s.vatRatePct) / 100);
  return { ...offer, lines, totals: { net, vat, gross: round2(net + vat), vatRatePct: s.vatRatePct } };
}

/** Offer number suggestion: OF/YYYY/MMDD-HHMM. */
export function suggestOfferNumber(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `OF/${date.getFullYear()}/${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}`;
}
