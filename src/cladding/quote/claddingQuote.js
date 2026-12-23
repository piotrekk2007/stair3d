// The quotation of the module "Schody na beton" (stage 4 — docs/architecture/CONCRETE_CLADDING_MODULE.md): one line
// per installed element, each with its MATERIAL (the board price list — the same DREWEX table as the self-supporting
// takeoff, read through takeoff/boardPricing.js — or a price per m²) and its LABOUR (the module's labour list,
// quote/labour.js), then the totals and VAT (8 % with installation, 23 % material only). Pure. A missing price is never
// invented: the line says what is missing and counts in `unpriced`.

import { createDefaultBoardPricing, lookupBoardPricePerMb } from '../../takeoff/boardPricing.js';
import { riserOn } from '../claddingModel.js';
import { LOOP_COLORS } from '../schema.js';
import { UNIT_LABELS, priceOf } from './labour.js';

const round2 = (n) => Math.round(n * 100) / 100;
const area = (o) => Math.abs(o.reduce((s, p, k) => s + p.x * o[(k + 1) % o.length].y - o[(k + 1) % o.length].x * p.y, 0) / 2);
// the board round an outline: along `grain` × across it
function blankOf(outline, grain) {
  const n = { x: -grain.y, y: grain.x };
  const us = outline.map((p) => p.x * grain.x + p.y * grain.y);
  const vs = outline.map((p) => p.x * n.x + p.y * n.y);
  return { lengthMm: Math.max(...us) - Math.min(...us), depthMm: Math.max(...vs) - Math.min(...vs) };
}

// the posts from the post table (the smallest section >= the post's; per piece, or per mb of its height)
function postsMaterial(posts, pricing) {
  if (!posts.length) return null;
  const rows = [...(pricing.postPrices || [])].sort((a, b) => a.sectionMm - b.sectionMm);
  let total = 0;
  for (const p of posts) {
    const row = rows.find((r) => r.sectionMm >= p.size - 1e-6);
    if (!row || !(row.price > 0)) return { value: null, note: `brak ceny słupa ${Math.round(p.size)} × ${Math.round(p.size)} mm w cenniku słupów` };
    total += row.unit === 'mb' ? (row.price * (p.topZ - p.bottomZ)) / 1000 : row.price;
  }
  return { value: round2(total), note: 'cennik słupów (wg przekroju)' };
}

// a nosing (the exit's, a landing's, the opening's trim): from the nosings' own table when it has rows (user request
// 2026-12-08 — „jak słupki”: the smallest depth ≥ the nosing's, per piece or per mb of its length), else the boards'
function nosingMaterial(blank, settings, board) {
  const rows = [...(settings.nosingPrices || [])].sort((a, b) => a.depthMm - b.depthMm);
  if (!rows.length) return board(blank);
  const row = rows.find((r) => r.depthMm >= blank.depthMm - 0.5);
  if (!row || !(row.price > 0)) return { value: null, note: `brak ceny noska ${Math.round(blank.depthMm)} mm głębokości w cenniku nosków` };
  const value = row.unit === 'mb' ? (row.price * blank.lengthMm) / 1000 : row.price;
  return { value: round2(value), note: `cennik nosków: do ${Math.round(row.depthMm)} mm, ${round2(row.price)} zł/${row.unit === 'mb' ? 'mb' : 'szt.'}` };
}

/**
 * @param {object} built     buildCladdingStair's result
 * @param {object} settings  quote/labour.js sanitizeQuoteSettings
 * @returns {{lines, totals: {materialNet, labourNet, net, vatPct, vat, gross}, unpriced: number}}
 */
export function buildCladdingQuote(built, settings) {
  const { config, concrete, cladding } = built;
  // (the omega handrail — geometry/omegaHandrail.js: priced per mb as any handrail, named in the line)
  const omegaDims = (rail) => (rail.handrailProfile?.kind === 'omega' ? `, omega ${Math.round(config.handrailWidthMm)} × ${Math.round(config.handrailHeightMm)} mm` : '');
  const pricing = settings.boardPricing || createDefaultBoardPricing();
  const rate = new Map(settings.labour.map((r) => [r.id, r]));
  const lines = [];
  const board = ({ lengthMm, depthMm, thicknessMm }) => {
    const r = lookupBoardPricePerMb(pricing.table, { species: pricing.species, cls: pricing.cls, thicknessMm, depthMm, lengthMm });
    return r.ok ? { value: round2((r.pricePerMb * lengthMm) / 1000), note: `${pricing.species} ${pricing.cls}, ${round2(r.pricePerMb)} zł/mb` } : { value: null, note: r.reason };
  };
  const labour = (id, qty = 1) => {
    const r = rate.get(id);
    if (!r) return null;
    return { id, label: r.label, qty, unit: r.unit, value: r.rate > 0 ? round2(r.rate * qty) : null, note: r.rate > 0 ? `${round2(r.rate)} zł/${UNIT_LABELS[r.unit]}` : 'brak stawki robocizny' };
  };
  const byIndex = new Map(concrete.elements.map((e) => [e.index, e]));
  const dims = (b, t) => `${Math.round(b.lengthMm)} × ${Math.round(b.depthMm)} × ${Math.round(t)} mm`;

  for (const t of cladding.treads) {
    const e = byIndex.get(t.index);
    const no = t.index + 1;
    if (t.kind === 'landing') {
      const half = e.turn === 'left' || e.turn === 'right';
      if (t.parts) {
        // a floor-board landing: the nosing piece (a board), the boards and the OSB per m², the labour per m²
        const m2 = area(t.outline) / 1e6;
        const nb = t.parts.nosing ? blankOf(t.parts.nosing.outline, t.grain) : null;
        const floorM2 = t.parts.boards ? area(t.parts.boards.outline) / 1e6 : 0;
        lines.push({ id: `${t.id}`, group: 'Podesty', name: `${half ? 'Półpodest' : 'Podest'} ${no} — deska podłogowa na OSB`, qty: round2(m2), unit: 'm²', dims: `${round2(m2)} m²`, material: null, labour: labour('landing-floorboard', round2(m2)) });
        if (nb) lines.push({ id: `${t.id}-nosing`, group: 'Podesty', name: `Nosek podestu ${no}`, qty: 1, unit: 'szt.', dims: dims(nb, config.osbThicknessMm + config.floorboardThicknessMm), material: nosingMaterial({ ...nb, thicknessMm: config.osbThicknessMm + config.floorboardThicknessMm }, settings, board), labour: null });
        lines.push({ id: `${t.id}-boards`, group: 'Podesty', name: `Deska podłogowa — podest ${no}`, qty: round2(floorM2), unit: 'm²', dims: `${round2(floorM2)} m²`, material: settings.floorboardPerM2 > 0 ? { value: round2(round2(floorM2) * settings.floorboardPerM2), note: `${round2(settings.floorboardPerM2)} zł/m²` } : { value: null, note: 'brak ceny deski za m²' }, labour: null });
        lines.push({ id: `${t.id}-osb`, group: 'Podesty', name: `Płyta OSB ${config.osbThicknessMm} mm — podest ${no}`, qty: round2(floorM2), unit: 'm²', dims: `${round2(floorM2)} m²`, material: settings.osbPerM2 > 0 ? { value: round2(round2(floorM2) * settings.osbPerM2), note: `${round2(settings.osbPerM2)} zł/m²` } : { value: null, note: 'brak ceny OSB za m²' }, labour: null });
        continue;
      }
      lines.push({ id: t.id, group: 'Podesty', name: `${half ? 'Półpodest' : 'Podest'} ${no} (drewno)`, qty: 1, unit: 'szt.', dims: dims(t, t.thicknessMm), material: board({ lengthMm: t.lengthMm, depthMm: t.depthMm, thicknessMm: t.thicknessMm }), labour: labour(half ? 'landing-half' : 'landing-wood') });
      continue;
    }
    const winder = t.kind === 'winder';
    const withRiser = riserOn(e, config);
    const labourId = t.starter ? 'tread-starter' : `${winder ? 'tread-winder' : 'tread-straight'}${withRiser ? '-riser' : ''}`;
    lines.push({ id: t.id, group: t.starter ? 'Stopnie zapraszające' : winder ? 'Stopnie zabiegowe' : 'Stopnie proste', name: `${t.starter ? 'Stopień zapraszający' : winder ? 'Stopień zabiegowy' : 'Stopień'} ${no} ${t.sideType}`, qty: 1, unit: 'szt.', dims: dims(t, t.thicknessMm), material: board({ lengthMm: t.lengthMm, depthMm: t.depthMm, thicknessMm: t.thicknessMm }), labour: labour(labourId) });
  }
  // the risers: their material (their fitting is in the tread's labour "z podstopnicą")
  for (const r of cladding.risers) {
    if (!(r.heightMm > 0)) continue;
    const blank = { lengthMm: r.lengthMm, depthMm: r.heightMm, thicknessMm: r.thicknessMm };
    lines.push({ id: r.id, group: 'Podstopnice', name: r.id.startsWith('riser-top') ? 'Podstopnica pod antresolą' : `Podstopnica ${r.bent ? 'gięta ' : ''}${r.index + 1}`, qty: 1, unit: 'szt.', dims: dims(blank, r.thicknessMm), material: board(blank), labour: null });
  }
  // carpet risers: the loose tongue top and bottom of each, per mb (an element of the tread, priced on its own)
  const tongueMm = cladding.risers.reduce((s, r) => s + (r.heightMm > 0 ? (r.tongues || 0) * r.lengthMm : 0), 0);
  if (tongueMm > 0) {
    const mb = round2(tongueMm / 1000);
    lines.push({ id: 'loose-tongue', group: 'Podstopnice', name: 'Obce pióro — podstopnice dywanowe (góra i dół)', qty: mb, unit: 'mb', dims: `${cladding.risers.filter((r) => r.tongues > 0 && r.heightMm > 0).length} podstopnic × 2`, material: settings.looseTonguePerMb > 0 ? { value: round2(mb * settings.looseTonguePerMb), note: `${round2(settings.looseTonguePerMb)} zł/mb` } : { value: null, note: 'brak ceny obcego pióra' }, labour: null });
  }
  // the opening's trim („fajka”): a board per edge (its blank: along the edge × nose + board, the nose's thickness)
  for (const t of built.openingTrim?.pieces || []) {
    const blank = { lengthMm: t.lengthMm, depthMm: t.depthMm, thicknessMm: t.thicknessMm };
    lines.push({ id: t.id, group: 'Noski', name: `Fajka — obróbka otworu, krawędź ${t.edge + 1}`, qty: 1, unit: 'szt.', dims: dims(blank, t.thicknessMm), material: nosingMaterial(blank, settings, board), labour: labour('nosing') });
  }
  for (const n of cladding.exitNosing || []) {
    const blank = { lengthMm: n.lengthMm, depthMm: n.depthMm, thicknessMm: n.thicknessMm };
    lines.push({ id: n.id, group: 'Noski', name: 'Nosek antresoli', qty: 1, unit: 'szt.', dims: dims(blank, n.thicknessMm), material: nosingMaterial(blank, settings, board), labour: labour('nosing') });
  }
  // "kanały i obróbka krawędzi" (an option): a price per tread (the landings not counted)
  if (settings.edgeChannels) {
    const n = cladding.treads.filter((t) => t.kind !== 'landing').length;
    lines.push({ id: 'edge-channels', group: 'Profilowanie', name: 'Kanały i obróbka krawędzi', qty: n, unit: 'szt.', dims: `${n} stopni`, material: { value: round2(n * settings.edgeChannelsPerTread), note: `${round2(settings.edgeChannelsPerTread)} zł/stopień` }, labour: null });
  }
  // the treads' milled edges (per mb of every profiled edge)
  const profiled = cladding.treads.reduce((s, t) => s + (t.profiledLengthMm || 0), 0);
  if (profiled > 0) {
    const mb = round2(profiled / 1000);
    const kinds = [...new Set(cladding.treads.filter((t) => t.profiledLengthMm > 0).map((t) => t.profile.kind))];
    lines.push({ id: 'edge-profile', group: 'Profilowanie', name: `Profilowanie krawędzi (${kinds.map((k) => ({ chamfer: 'fazka', round: `zaokrąglenie R${config.edgeProfileMm}`, bullnose: 'półwałek' })[k]).join(', ')})`, qty: mb, unit: 'mb', dims: '', material: null, labour: labour('edge-profile', mb) });
  }
  // stage 5: skirting boards (per mb), cover stringers (a board from the price list), the balustrade
  const perUnit = (price, qty, what) => (price > 0 ? { value: round2(price * qty), note: `${round2(price)} zł/${what}` } : { value: null, note: `brak ceny (${what})` });
  for (const b of built.finish?.skirting || []) {
    const mb = round2(b.lengthMm / 1000);
    if (b.parts) {
      // stepped: the pieces' lengths per mb, the labour per piece (each cut at 45°, the vertical ones notched)
      const h = b.parts.filter((p) => p.part === 'horizontal').length;
      const v = b.parts.length - h;
      lines.push({ id: b.id, group: 'Listwy i wangi', name: `Listwa przyścienna schodkowa — bieg ${b.key.flight + 1}, ${b.key.side === 'left' ? 'lewa' : 'prawa'} (${h} poziomych + ${v} pionowych, łączone na 45°)`, qty: mb, unit: 'mb', dims: `${b.parts.length} el. × ${Math.round(b.depthMm)} × ${Math.round(b.thicknessMm)} mm`, material: perUnit(settings.skirtingPerMb, mb, 'mb'), labour: labour('skirting-stepped', b.parts.length) });
      continue;
    }
    lines.push({ id: b.id, group: 'Listwy i wangi', name: `Listwa przyścienna — bieg ${b.key.flight + 1}, ${b.key.side === 'left' ? 'lewa' : 'prawa'} (${b.style === 'stepped' ? 'schodkowa' : 'pochyła'})`, qty: mb, unit: 'mb', dims: `${Math.round(b.lengthMm)} × ${Math.round(b.depthMm)} × ${Math.round(b.thicknessMm)} mm`, material: perUnit(settings.skirtingPerMb, mb, 'mb'), labour: labour('skirting', mb) });
  }
  for (const b of built.finish?.coverStringers || []) {
    const mb = round2(b.lengthMm / 1000);
    lines.push({ id: b.id, group: 'Listwy i wangi', name: `Wanga obiciowa — bieg ${b.key.flight + 1}, ${b.key.side === 'left' ? 'lewa' : 'prawa'}`, qty: 1, unit: 'szt.', dims: `${Math.round(b.lengthMm)} × ${Math.round(b.depthMm)} × ${Math.round(b.thicknessMm)} mm`, material: board({ lengthMm: b.lengthMm, depthMm: b.depthMm, thicknessMm: b.thicknessMm }), labour: labour('cover-stringer', mb) });
  }
  for (const s of built.balustrade?.sections || []) {
    const where = s.kind === 'antresola' ? 'antresola' : `bieg ${s.key.flight + 1}, ${s.key.side === 'left' ? 'lewa' : 'prawa'}`;
    const mb = round2(s.lengthMm / 1000);
    // the harp (user request 2026-11-18): the rods per mb (a metal tube / a wooden baluster), a bracket per rod on the
    // side, the ceiling's mounting strip per mb — the module's own prices; the fitting per rod
    if (s.harp) {
      const h = s.harp;
      const rodMb = round2(h.rodsLengthMm / 1000);
      const wood = h.material === 'wood';
      // square tubes with loops (user request 2026-12-08): the tube per mb (its developed length), each loop an extra
      if (h.material === 'metal-loop') {
        const tube = `${Math.round(h.sizeMm)} × ${Math.round(h.sizeMm)} mm, ${LOOP_COLORS[config.loopColor]}`;
        lines.push({ id: `${s.id}-harp`, group: 'Balustrada', name: `Harfa — rurki kwadratowe ${tube} (${h.rods.length} szt., ${h.loops} z oczkiem${h.mount === 'side' ? ', na boku' : ''}) — ${where}`, qty: rodMb, unit: 'mb', dims: `${h.rods.length} × do ${Math.round(Math.max(0, ...h.rods.map((r) => r.lengthMm)))} mm rurki`, material: perUnit(settings.harpLoopTubePerMb, rodMb, 'mb'), labour: labour('railing-harp', h.rods.length) });
        if (h.loops) lines.push({ id: `${s.id}-harp-loops`, group: 'Balustrada', name: `Oczka harfy ${Math.round(config.loopWidthMm)} × ${Math.round(config.loopHeightMm)} mm — ${where}`, qty: h.loops, unit: 'szt.', dims: '', material: perUnit(settings.harpLoopPerPiece, h.loops, 'szt.'), labour: null });
      }
      const size = wood ? `${h.shape === 'round' ? 'Ø' : ''}${Math.round(h.sizeMm)}${h.shape === 'round' ? '' : ` × ${Math.round(h.sizeMm)}`} mm` : `Ø ${Math.round(h.sizeMm)} mm`;
      if (h.material !== 'metal-loop') lines.push({ id: `${s.id}-harp`, group: 'Balustrada', name: `Harfa — ${wood ? 'tralki drewniane' : 'rurki metalowe'} ${size} (${h.rods.length} szt.${h.mount === 'side' ? ', na boku' : ''}) — ${where}`, qty: rodMb, unit: 'mb', dims: `${h.rods.length} × do ${Math.round(Math.max(0, ...h.rods.map((r) => r.lengthMm)))} mm`, material: perUnit(wood ? settings.harpBalusterPerMb : settings.harpTubePerMb, rodMb, 'mb'), labour: labour('railing-harp', h.rods.length) });
      if (h.brackets.length) lines.push({ id: `${s.id}-harp-brackets`, group: 'Balustrada', name: `Uchwyty harfy (na boku) — ${where}`, qty: h.brackets.length, unit: 'szt.', dims: '', material: perUnit(settings.harpBracketPerPiece, h.brackets.length, 'szt.'), labour: null });
      if (h.strips.length) {
        const sMb = round2(h.stripLengthMm / 1000);
        lines.push({ id: `${s.id}-harp-strip`, group: 'Balustrada', name: `Listwa montażowa harfy na suficie ${Math.round(config.harpStripThicknessMm)} × ${Math.round(config.harpStripWidthMm)} mm — ${where}`, qty: sMb, unit: 'mb', dims: h.strips.map((x) => `${Math.round(x.lengthMm)} mm`).join(', '), material: perUnit(settings.harpStripPerMb, sMb, 'mb'), labour: null });
      }
      continue;
    }
    // (the shared price list: the handrail per mb, a baluster per piece — takeoff/pricing.js; a post from the post
    // table by its section, per piece or per mb of its height — takeoff/boardPricing.js postPrices)
    // (the Socha balustrade — user request 2026-11-24: its handrail and its posts each their own price)
    const sochaRail = s.handrailProfile?.kind === 'socha';
    lines.push({ id: `${s.id}-handrail`, group: 'Balustrada', name: `Poręcz${sochaRail ? ' Socha' : ''} — ${where}`, qty: mb, unit: 'mb', dims: `${Math.round(s.lengthMm)} mm${sochaRail ? `, ${Math.round(config.handrailWidthMm)}/${Math.round(s.handrailProfile.bottomWidthMm)} × ${Math.round(config.handrailHeightMm)} mm` : omegaDims(s)}`, material: perUnit(priceOf(settings, sochaRail ? 'railing-handrail-socha' : 'railing-handrail'), mb, 'mb'), labour: s.kind === 'antresola' ? labour('railing-antresola', mb) : labour('railing-stairs', s.treadCount) });
    if (s.balusters.length) lines.push({ id: `${s.id}-balusters`, group: 'Balustrada', name: `Tralki — ${where}`, qty: s.balusters.length, unit: 'szt.', dims: `${Math.round(Math.max(...s.balusters.map((b) => b.topZ - b.bottomZ)))} mm (najdłuższa)`, material: perUnit(priceOf(settings, 'railing-baluster'), s.balusters.length, 'szt.'), labour: null });
    // metal balusters with a loop (user request 2026-11-23): per piece, two prices — the module's own
    if (s.metalBalusters?.length) {
      const tube = `rurka ${Math.round(config.loopTubeMm)} × ${Math.round(config.loopTubeMm)} mm, ${LOOP_COLORS[config.loopColor]}`;
      const longest = (list) => `do ${Math.round(Math.max(...list.map((x) => x.lengthMm)))} mm rurki`;
      const plain = s.metalBalusters.filter((x) => !x.loop);
      const loops = s.metalBalusters.filter((x) => x.loop);
      if (plain.length) lines.push({ id: `${s.id}-metal-balusters`, group: 'Balustrada', name: `Tralki metalowe proste (${tube}) — ${where}`, qty: plain.length, unit: 'szt.', dims: longest(plain), material: perUnit(settings.metalBalusterPerPiece, plain.length, 'szt.'), labour: null });
      if (loops.length) lines.push({ id: `${s.id}-metal-loop-balusters`, group: 'Balustrada', name: `Tralki metalowe z oczkiem ${Math.round(config.loopWidthMm)} × ${Math.round(config.loopHeightMm)} mm (${tube}) — ${where}`, qty: loops.length, unit: 'szt.', dims: longest(loops), material: perUnit(settings.metalLoopBalusterPerPiece, loops.length, 'szt.'), labour: null });
    }
    // glass: the panes per m² of the rectangles they are cut from, the fixings (rotules / clamps) per piece
    if (s.panes?.length) {
      const m2 = round2(s.panes.reduce((sum, p) => sum + p.blankAreaM2, 0));
      lines.push({ id: `${s.id}-glass`, group: 'Balustrada', name: `Szkło — ${where} (${s.panes.length} tafli)`, qty: m2, unit: 'm²', dims: s.panes.map((p) => `${Math.round(p.widthMm)}×${Math.round(p.heightMm)}`).join(', '), material: perUnit(priceOf(settings, 'railing-glass'), m2, 'm²'), labour: null });
      lines.push({ id: `${s.id}-glass-fixings`, group: 'Balustrada', name: `${s.infill === 'glass-side' ? 'Rotule' : 'Uchwyty szkła'} — ${where}`, qty: s.fixings, unit: 'szt.', dims: '', material: perUnit(priceOf(settings, 'railing-glass-fixing'), s.fixings, 'szt.'), labour: null });
    }
    const sochaPosts = s.posts.filter((p) => p.style === 'socha');
    if (sochaPosts.length) lines.push({ id: `${s.id}-posts-socha`, group: 'Balustrada', name: `Słupy Socha — ${where}`, qty: sochaPosts.length, unit: 'szt.', dims: [...new Set(sochaPosts.map((p) => Math.round(p.size)))].map((z) => `${z} × ${z} mm`).join(', '), material: perUnit(priceOf(settings, 'railing-post-socha'), sochaPosts.length, 'szt.'), labour: labour('post', sochaPosts.length) });
    const plainPosts = s.posts.filter((p) => p.style !== 'socha');
    // (decorative posts — user request 2026-12-03: only when ticked, at their own price per piece typed for the job;
    // else plain posts from the post table by their section)
    if (plainPosts.length) {
      const dims = [...new Set(plainPosts.map((p) => Math.round(p.size)))].map((z) => `${plainPosts.filter((p) => Math.round(p.size) === z).length} × ${z} × ${z} mm`).join(', ');
      const deco = config.postDecorative === true;
      const capName = { flat: 'płaska', pyramid: 'piramidka', ball: 'kula', round: 'zaoblona (toczona)', none: 'bez czapki' }[plainPosts[0]?.cap] || '—';
      const name = deco ? `Słupy ozdobne — ${where} (czapka: ${capName}, frezy: ${plainPosts[0]?.grooves ?? 0})` : `Słupy — ${where}`;
      const material = deco ? perUnit(config.postDecorativePriceNet, plainPosts.length, 'szt.') : postsMaterial(plainPosts, pricing);
      lines.push({ id: `${s.id}-posts`, group: 'Balustrada', name, qty: plainPosts.length, unit: 'szt.', dims, material, labour: labour('post', plainPosts.length) });
    }
  }
  // the wall handrail: the handrail per mb, the brackets per piece (the shared list), its fitting per mb
  for (const w of built.balustrade?.wallRails || []) {
    const where = `bieg ${w.key.flight + 1}, ${w.key.side === 'left' ? 'lewa' : 'prawa'}`;
    const mb = round2(w.lengthMm / 1000);
    lines.push({ id: `${w.id}-handrail`, group: 'Balustrada', name: `Poręcz przyścienna — ${where}${config.wallRailReturn ? ' (końce do ściany)' : ''}`, qty: mb, unit: 'mb', dims: `${Math.round(w.lengthMm)} mm${omegaDims(w)}`, material: perUnit(priceOf(settings, 'railing-handrail'), mb, 'mb'), labour: labour('wall-rail', mb) });
    lines.push({ id: `${w.id}-brackets`, group: 'Balustrada', name: `Uchwyty poręczy przyściennej — ${where}`, qty: w.brackets.length, unit: 'szt.', dims: `co maks. ${config.wallRailBracketSpacingMm} mm`, material: perUnit(priceOf(settings, 'railing-wall-bracket'), w.brackets.length, 'szt.'), labour: null });
  }
  // the LED lighting: the strip and its profile per mb (the shared list), the power supply from the table by power
  // (the smallest priced one that is enough, else n × the largest — as takeoff/boardPricing.js), the fitting per mb
  const led = built.led;
  if (led?.strips?.length) {
    const mb = round2(led.totals.all / 1000);
    const places = [['tread', 'pod noskami'], ['skirting', 'w listwach'], ['handrail', 'pod poręczą']].filter(([k]) => led.totals[k] > 0).map(([, l]) => l).join(', ');
    lines.push({ id: 'led-strip', group: 'Oświetlenie LED', name: `Taśma LED (${places})`, qty: mb, unit: 'mb', dims: `${led.strips.length} odc.`, material: perUnit(priceOf(settings, 'led-strip'), mb, 'mb'), labour: labour('led', mb) });
    lines.push({ id: 'led-profile', group: 'Oświetlenie LED', name: `Profil aluminiowy LED ${led.profile.widthMm} × ${led.profile.depthMm} mm`, qty: mb, unit: 'mb', dims: '', material: perUnit(priceOf(settings, 'led-profile'), mb, 'mb'), labour: null });
    const rows = [...(pricing.ledSupplyPrices || [])].filter((r) => r.price > 0 && r.powerW > 0).sort((a, b) => a.powerW - b.powerW);
    const pick = rows.find((r) => r.powerW >= led.supplyW - 1e-6) || rows[rows.length - 1];
    const count = !pick ? 1 : pick.powerW >= led.supplyW - 1e-6 ? 1 : Math.ceil(led.supplyW / pick.powerW);
    lines.push({ id: 'led-supply', group: 'Oświetlenie LED', name: pick ? `Zasilacz LED ${pick.powerW} W${count > 1 ? ` × ${count}` : ''}` : `Zasilacz LED ≥ ${Math.ceil(led.supplyW)} W`, qty: count, unit: 'szt.', dims: `${Math.round(led.powerW)} W + zapas = ${Math.ceil(led.supplyW)} W`, material: pick ? { value: round2(pick.price * count), note: 'cennik zasilaczy wg mocy' } : { value: null, note: 'brak cen zasilaczy (cennik → zasilacze LED)' }, labour: null });
  }
  // the job's extra elements (outside the model — labour.js extraElements): material and installation per unit, typed
  for (const x of settings.extraElements || []) {
    if (!(x.qty > 0) || !(x.materialPrice > 0 || x.labourPrice > 0)) continue;
    const per = (price) => (price > 0 ? { value: round2(price * x.qty), note: `${round2(price)} zł/${x.unit} — cena ręczna` } : null);
    const name = x.name.trim() || 'Element dodatkowy';
    lines.push({ id: `extra:${x.id}`, group: 'Elementy dodatkowe', name, qty: x.qty, unit: x.unit, dims: 'poza modelem — niewidoczny na wizualizacji', material: per(x.materialPrice), labour: x.labourPrice > 0 ? { id: `extra:${x.id}`, label: `Montaż — ${name}`, qty: x.qty, unit: x.unit, ...per(x.labourPrice) } : null, extraElement: true });
  }
  // lump sums and the user's own extra lines
  for (const id of ['measure', 'transport']) {
    if (settings.lumps?.[id] === false) continue;
    const l = labour(id);
    if (l) lines.push({ id: `lump-${id}`, group: 'Usługi', name: l.label, qty: 1, unit: 'ryczałt', dims: '', material: null, labour: l });
  }
  for (const r of settings.labour.filter((x) => x.id.startsWith('own-'))) {
    const l = labour(r.id, r.qty ?? 1);
    lines.push({ id: r.id, group: 'Pozycje własne', name: r.label, qty: r.qty ?? 1, unit: UNIT_LABELS[r.unit] || r.unit, dims: '', material: null, labour: l });
  }
  // one block per group (walking order within it)
  const GROUPS = ['Stopnie zapraszające', 'Stopnie proste', 'Stopnie zabiegowe', 'Podesty', 'Podstopnice', 'Noski', 'Profilowanie', 'Listwy i wangi', 'Balustrada', 'Oświetlenie LED', 'Elementy dodatkowe', 'Usługi', 'Pozycje własne'];
  lines.sort((x, y) => GROUPS.indexOf(x.group) - GROUPS.indexOf(y.group));
  for (const l of lines) l.total = round2((l.material?.value ?? 0) + (l.labour?.value ?? 0));
  const materialNet = round2(lines.reduce((s, l) => s + (l.material?.value ?? 0), 0));
  const labourNet = round2(lines.reduce((s, l) => s + (l.labour?.value ?? 0), 0));
  const net = round2(materialNet + labourNet);
  const vatPct = settings.withInstallation ? 8 : 23;
  const vat = round2((net * vatPct) / 100);
  const unpriced = lines.filter((l) => (l.material && l.material.value === null) || (l.labour && l.labour.value === null)).length;
  return { lines, totals: { materialNet, labourNet, net, vatPct, vat, gross: round2(net + vat) }, unpriced };
}
