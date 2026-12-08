// The price list of the module "Schody na beton" (stages 4 / 6 — docs/architecture/CONCRETE_CLADDING_MODULE.md):
// THE SAME material price list as the self-supporting takeoff (user, 2026-11-04: "cennik elementów powinien odnosić się
// do tego co jest już w schodach samonośnych") — the general list by material id (balusters, handrail, glass, fittings,
// LED, brackets…, takeoff/pricing.js) and the board pricing (DREWEX boards, species, the post table by section,
// takeoff/boardPricing.js), read / saved as the same „cały cennik” file — plus what only this module has: the labour of
// every installed element (user: "montaż każdego elementu ma swoją cenę") and a few materials per m² / mb (floor boards,
// OSB, skirting). 0 = not priced yet (flagged on the quote). Pure data.

import { DEFAULT_PRICE_LIST } from '../../takeoff/pricing.js';
import { createDefaultBoardPricing, sanitizeBoardPricing } from '../../takeoff/boardPricing.js';

export const LABOUR_UNITS = Object.freeze({ PIECE: 'szt', AREA: 'm2', LENGTH: 'mb', LUMP: 'ryczałt' });
export const UNIT_LABELS = Object.freeze({ szt: 'szt.', m2: 'm²', mb: 'mb', 'ryczałt': 'ryczałt' });

// (the user's list, 2026-11-04; the future elements — skirting, balustrade, finishing — already listed so their rates
// can be set before stage 5 draws them)
export const DEFAULT_LABOUR = Object.freeze([
  { id: 'tread-straight', label: 'Montaż stopnia prostego (bez podstopnicy)', unit: 'szt', rate: 0 },
  { id: 'tread-straight-riser', label: 'Montaż stopnia prostego z podstopnicą', unit: 'szt', rate: 0 },
  { id: 'tread-winder', label: 'Montaż stopnia zabiegowego (bez podstopnicy)', unit: 'szt', rate: 0 },
  { id: 'tread-winder-riser', label: 'Montaż stopnia zabiegowego z podstopnicą', unit: 'szt', rate: 0 },
  { id: 'tread-starter', label: 'Montaż stopnia zapraszającego (z podstopnicą giętą)', unit: 'szt', rate: 0 },
  { id: 'edge-profile', label: 'Profilowanie krawędzi stopni', unit: 'mb', rate: 0 },
  { id: 'landing-half', label: 'Montaż półpodestu', unit: 'szt', rate: 0 },
  { id: 'landing-wood', label: 'Montaż podestu z drewna', unit: 'szt', rate: 0 },
  { id: 'landing-floorboard', label: 'Montaż podestu z deski podłogowej (OSB + deska + nosek)', unit: 'm2', rate: 0 },
  { id: 'nosing', label: 'Montaż noska (antresola / podest)', unit: 'szt', rate: 0 },
  { id: 'skirting', label: 'Montaż listwy schodowej', unit: 'mb', rate: 0 },
  { id: 'skirting-stepped', label: 'Listwa schodkowa — element (cięcie 45°, wycięcie pod nosek, montaż)', unit: 'szt', rate: 0 },
  { id: 'cover-stringer', label: 'Montaż wangi obiciowej', unit: 'mb', rate: 0 },
  { id: 'post', label: 'Montaż słupa', unit: 'szt', rate: 0 },
  { id: 'railing-stairs', label: 'Montaż balustrady na schodach (za stopień)', unit: 'szt', rate: 0 },
  { id: 'wall-rail', label: 'Montaż poręczy przyściennej', unit: 'mb', rate: 0 },
  { id: 'railing-antresola', label: 'Montaż balustrady na antresoli', unit: 'mb', rate: 0 },
  { id: 'railing-harp', label: 'Montaż harfy (za rurkę / tralkę)', unit: 'szt', rate: 0 },
  { id: 'led', label: 'Montaż oświetlenia LED (profil + taśma)', unit: 'mb', rate: 0 },
  { id: 'measure', label: 'Pomiar', unit: 'ryczałt', rate: 0 },
  { id: 'transport', label: 'Transport', unit: 'ryczałt', rate: 0 },
]);

export function createDefaultQuoteSettings() {
  return {
    labour: DEFAULT_LABOUR.map((r) => ({ ...r })),
    // the lump-sum items on this quote (pomiar, transport): on / off
    lumps: { measure: true, transport: true },
    // materials outside the board price list (PLN per m², 0 = not priced yet)
    floorboardPerM2: 0,
    osbPerM2: 0,
    // the module's own materials per unit (stage 5)
    skirtingPerMb: 0,
    // (user request 2026-11-05) the loose tongue of a carpet riser per mb (top + bottom of every riser); "kanały i
    // obróbka krawędzi" — an option, a price per tread
    looseTonguePerMb: 15,
    edgeChannels: false,
    edgeChannelsPerTread: 25,
    // the harp (user request 2026-11-18): the metal tube / the wooden baluster per mb, a side bracket per piece, the
    // ceiling's mounting strip per mb (0 = not priced yet)
    harpTubePerMb: 0,
    harpBalusterPerMb: 0,
    harpBracketPerPiece: 0,
    harpStripPerMb: 0,
    // a harp of square tubes with loops (user request 2026-12-08): the tube per mb, a loop extra per piece
    harpLoopTubePerMb: 0,
    harpLoopPerPiece: 0,
    // metal balusters with a loop (user request 2026-11-23): per piece, a straight one and one with a loop
    metalBalusterPerPiece: 0,
    metalLoopBalusterPerPiece: 0,
    // the NOSINGS' own price list (user request 2026-12-08 — „jak słupki balustrady”): by the nosing's depth (the
    // smallest row ≥ it), per piece or per mb of its length; empty = the board price list as before
    nosingPrices: [],
    // the SHARED material list (as the self-supporting takeoff settings): by material id, and the board pricing
    priceList: DEFAULT_PRICE_LIST.map((p) => ({ ...p })),
    wasteFactors: {},
    // VAT: 8 % for a service with installation (residential), 23 % for material only (as the DREWEX calculator)
    withInstallation: true,
    // the board pricing (takeoff/boardPricing.js shape: boards, species, posts by section, LED supplies)
    boardPricing: createDefaultBoardPricing(),
    // extra elements of THIS job, outside the model and the price list (user request 2026-12-08: an MDF piece that is
    // neither in the price list nor in the 3D) — typed by hand: name, quantity, unit, material and installation price
    // per unit; priced as their own group, listed in the offer's notes as not shown in the visualisation
    extraElements: [],
  };
}

export const EXTRA_ELEMENT_UNITS = Object.freeze(['szt.', 'mb', 'm²', 'kpl']);

/** The job's extra elements (a row being typed — no name / price yet — is kept; only a priced one is quoted). */
export function sanitizeExtraElements(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((r) => r && typeof r === 'object')
    .map((r, k) => ({
      id: typeof r.id === 'string' && r.id ? r.id : `extra-${k}`,
      name: typeof r.name === 'string' ? r.name : '',
      qty: Math.max(0, num(r.qty, 1)),
      unit: EXTRA_ELEMENT_UNITS.includes(r.unit) ? r.unit : 'szt.',
      materialPrice: Math.max(0, num(r.materialPrice, 0)),
      labourPrice: Math.max(0, num(r.labourPrice, 0)),
    }));
}

const num = (v, d) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : d);

// the shared list: every known material with the file's price; a project from before stage 6 carried the handrail /
// baluster prices of its own — taken over
function mergePriceList(s) {
  const own = new Map((Array.isArray(s.priceList) ? s.priceList : []).filter((p) => p && typeof p.materialId === 'string').map((p) => [p.materialId, p]));
  const legacy = { 'railing-handrail': s.handrailPerMb, 'railing-baluster': s.balusterPerPiece };
  return DEFAULT_PRICE_LIST.map((p) => {
    const price = Number(own.get(p.materialId)?.price);
    const old = Number(legacy[p.materialId]);
    return { ...p, price: Number.isFinite(price) && price >= 0 ? price : Number.isFinite(old) && old > 0 ? old : p.price };
  });
}

/** A material's price from the shared list (0 = not priced). */
export const priceOf = (settings, materialId) => Number(settings.priceList?.find((p) => p.materialId === materialId)?.price) || 0;

export function sanitizeQuoteSettings(raw) {
  const d = createDefaultQuoteSettings();
  const s = raw && typeof raw === 'object' ? raw : {};
  const own = new Map((Array.isArray(s.labour) ? s.labour : []).filter((r) => r && typeof r.id === 'string').map((r) => [r.id, r]));
  return {
    // every known item (with its rate from the file), then the user's own extra items
    labour: [
      ...d.labour.map((r) => ({ ...r, rate: Math.max(0, num(own.get(r.id)?.rate, r.rate)) })),
      ...[...own.values()].filter((r) => !d.labour.some((x) => x.id === r.id) && r.id.startsWith('own-')).map((r) => ({ id: r.id, label: String(r.label || 'Pozycja'), unit: Object.values(LABOUR_UNITS).includes(r.unit) ? r.unit : 'szt', rate: Math.max(0, num(r.rate, 0)), qty: Math.max(0, num(r.qty, 1)) })),
    ],
    lumps: { measure: s.lumps?.measure !== false, transport: s.lumps?.transport !== false },
    floorboardPerM2: Math.max(0, num(s.floorboardPerM2, 0)),
    osbPerM2: Math.max(0, num(s.osbPerM2, 0)),
    skirtingPerMb: Math.max(0, num(s.skirtingPerMb, 0)),
    looseTonguePerMb: Math.max(0, num(s.looseTonguePerMb, 15)),
    edgeChannels: !!s.edgeChannels,
    edgeChannelsPerTread: Math.max(0, num(s.edgeChannelsPerTread, 25)),
    harpTubePerMb: Math.max(0, num(s.harpTubePerMb, 0)),
    harpBalusterPerMb: Math.max(0, num(s.harpBalusterPerMb, 0)),
    harpBracketPerPiece: Math.max(0, num(s.harpBracketPerPiece, 0)),
    harpStripPerMb: Math.max(0, num(s.harpStripPerMb, 0)),
    harpLoopTubePerMb: Math.max(0, num(s.harpLoopTubePerMb, 0)),
    harpLoopPerPiece: Math.max(0, num(s.harpLoopPerPiece, 0)),
    metalBalusterPerPiece: Math.max(0, num(s.metalBalusterPerPiece, 0)),
    metalLoopBalusterPerPiece: Math.max(0, num(s.metalLoopBalusterPerPiece, 0)),
    nosingPrices: sanitizeNosingPrices(s.nosingPrices),
    priceList: mergePriceList(s),
    wasteFactors: s.wasteFactors && typeof s.wasteFactors === 'object' ? { ...s.wasteFactors } : {},
    withInstallation: s.withInstallation !== false,
    boardPricing: s.boardPricing && typeof s.boardPricing === 'object' ? sanitizeBoardPricing(s.boardPricing) : createDefaultBoardPricing(),
    extraElements: sanitizeExtraElements(s.extraElements),
  };
}

// --- the module's own prices in the whole price list file (user report 2026-11-07: „Zapisz cały cennik” lost the labour
// rates — the shared file, takeoff/priceListFile.js, carries only the price list / waste / board pricing). Saved as
// its own block `cladding` beside them (the self-supporting side reads the file and ignores it): the labour rates
// (every item's rate, the user's own items whole), the lump-sum switches, the per-m² / per-mb prices. Not the job's
// choices (installation on / off, edge channels on / off).
const PRICE_KEYS = ['floorboardPerM2', 'osbPerM2', 'skirtingPerMb', 'looseTonguePerMb', 'edgeChannelsPerTread', 'harpTubePerMb', 'harpBalusterPerMb', 'harpBracketPerPiece', 'harpStripPerMb', 'harpLoopTubePerMb', 'harpLoopPerPiece', 'metalBalusterPerPiece', 'metalLoopBalusterPerPiece'];

/** The nosings' price rows: {depthMm > 0, price ≥ 0, unit 'szt' | 'mb'}. */
export function sanitizeNosingPrices(value) {
  return (Array.isArray(value) ? value : [])
    .filter((r) => r && Number(r.depthMm) > 0)
    .map((r) => ({ depthMm: Number(r.depthMm), price: Math.max(0, num(r.price, 0)), unit: r.unit === 'mb' ? 'mb' : 'szt' }));
}

/** The module's prices as the file block. */
export function claddingPricesOf(settings) {
  return {
    labour: (settings.labour || []).map(({ id, label, unit, rate, qty }) => ({ id, label, unit, rate, ...(id.startsWith('own-') ? { qty } : {}) })),
    lumps: { ...(settings.lumps || {}) },
    ...Object.fromEntries(PRICE_KEYS.map((k) => [k, settings[k]])),
    nosingPrices: (settings.nosingPrices || []).map((r) => ({ ...r })),
  };
}

/** The settings with a file's module block applied (sanitized; the job's own choices kept). */
export function applyCladdingPrices(settings, block) {
  if (!block || typeof block !== 'object') return settings;
  return sanitizeQuoteSettings({
    ...settings,
    ...(Array.isArray(block.labour) ? { labour: block.labour } : {}),
    ...(block.lumps && typeof block.lumps === 'object' ? { lumps: block.lumps } : {}),
    ...Object.fromEntries(PRICE_KEYS.filter((k) => Number.isFinite(Number(block[k]))).map((k) => [k, Number(block[k])])),
    ...(Array.isArray(block.nosingPrices) ? { nosingPrices: block.nosingPrices } : {}),
  });
}
