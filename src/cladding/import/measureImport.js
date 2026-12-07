// „Rozpoznaj z wyceny” — the sheet read by import/measureText.js laid onto the module's config (user request
// 2026-12-07): the stair rebuilt from the elements to order, so it can be shown in 3D and priced, and then compared
// with the sheet line by line. Pure.
//
// The rules (each assumption is reported in `notes`):
//   - the steps' sizes are FINISHED elements (`measured: 'finished'`): a group's going = the tread's depth, its width =
//     the tread's length — the concrete behind them the module derives (buildCladdingStair.js concreteFromFinished);
//   - the rise from the riser boards: a board stands from the concrete of the step below up into the groove of the
//     tread above (claddingModel.js: its height = the rise + the groove), so rise = its height − the groove; the riser
//     groups go to the step groups in order (a winder zone takes the rise of the group before it); „wznios …” in the
//     description wins, else „wysokość …” divided over the rises;
//   - the tread's type: P = open (and nosed) on the right, a wall on the left; L the other way; CZ = between walls; PL
//     = open on both sides; a winder zone's outer side walled where the flights beside it are;
//   - the balustrade on the open sides, its posts / handrail / balusters as listed, the balusters per tread and the
//     posts added between the ends so the counts come near the sheet's; a sentence „balustrada na 1 biegu: harfa …”
//     puts it on that flight's open side(s) (or the side named) with that infill, „poręcz na ścianie z prawej” a wall
//     handrail on that walled side (user report 2026-12-07);
//   - „listwa schodowa 11x70 - po lewej stronie przy ścianie”: the skirting on that side's walls (every flight, or the
//     one named), 11 thick, 70 high; a narrow strip (≤ 100) laid stepped unless the sheet says „skośna”.

import { sanitizeCladdingConfig } from '../schema.js';
import { buildCladdingStair } from '../buildCladdingStair.js';

const BLACK = '#1a1a1a';
const COLOR_HEX = { black: BLACK, white: '#f4f4f2', anthracite: '#3a3d42', grey: '#8d9096', walnut: '#5a3d24' };
const sides = (type) => ({ P: { wall: ['left'], open: ['right'] }, L: { wall: ['right'], open: ['left'] }, CZ: { wall: ['left', 'right'], open: [] }, PL: { wall: [], open: ['left', 'right'] } })[type] || { wall: [], open: [] };
const outerOf = (turn) => (turn === 'left' || turn === 'u-left' ? 'right' : 'left');

/**
 * @param {ReturnType<import('./measureText.js').parseMeasureText>} parsed
 * @param {object} base  the module's current config (its settings kept where the sheet says nothing)
 * @returns {{error?: string, config?: object, appearance?: object|null, notes?: string[], sheet?: object}}
 */
export function importMeasure(parsed, base) {
  const notes = [];
  const items = parsed.items.map((x) => ({ ...x }));
  if (!items.some((x) => x.kind === 'steps')) return { error: 'Nie znaleziono stopni — potrzebna co najmniej jedna linia z wymiarami „grubość x głębokość x długość” pod nagłówkiem stopni.' };
  const h = parsed.header;
  // winders named only in the description: after the first group of steps
  if (h.winders && !items.some((x) => x.kind === 'winders')) {
    items.splice(items.findIndex((x) => x.kind === 'steps') + 1, 0, { kind: 'winders', count: h.winders, templates: false });
    notes.push(`Zabiegi (${h.winders}) tylko w opisie — wstawione po pierwszej grupie stopni prostych.`);
  }
  const turn = h.turn || (items.some((x) => x.kind === 'winders' || x.kind === 'landing') ? 'right' : null);
  if (!h.turn && turn) notes.push('Kierunek skrętu nie podany — przyjęto w prawo (90°).');
  const firstSteps = items.find((x) => x.kind === 'steps');
  const groove = items.some((x) => x.kind === 'steps' && x.groove);
  const riserBoards = h.risers ?? parsed.risers.length > 0;
  const overlap = riserBoards && groove ? base.riserTopOverlapMm || 10 : 0;
  // the rises: from the riser groups in order (height − the groove), else the description
  const riserRises = parsed.risers.map((r) => r.heightMm - overlap);
  const elementsCount = items.reduce((n, x) => n + (x.kind === 'landing' ? 1 : x.count), 0);
  const fromTotal = h.totalRiseMm ? Math.round((h.totalRiseMm / (elementsCount + 1)) * 10) / 10 : null;
  if (h.riseMm) notes.push(`Wznios z opisu: ${h.riseMm} mm na każdym stopniu.`);
  else if (riserRises.length) notes.push(`Wznios z podstopnic: wysokość podstopnicy${overlap ? ` − wpust ${overlap} mm` : ''} (${parsed.risers.map((r, k) => `${r.heightMm} → ${riserRises[k]}`).join(', ')} mm), grupy podstopnic po kolei do grup stopni.`);
  else if (fromTotal) notes.push(`Wznios z wysokości ${h.totalRiseMm} mm: ${fromTotal} mm (${elementsCount + 1} wzniosów).`);
  else notes.push('Brak podstopnic i wysokości — przyjęto wznios 180 mm. Wpisz w opisie „wysokość …” albo „wznios …”.');

  const sequence = [];
  const wallSpans = []; // {flight, side, from, to} element indices
  const railing = {};
  const flightSides = {}; // {[flight]: {open: Set, wall: Set}} — from the steps' types
  const groupOfItem = [];
  let flight = 0;
  let index = 0;
  let stepsSeen = 0;
  let lastRise = null;
  const riseFor = (k) => h.riseMm ?? riserRises[Math.min(k, riserRises.length - 1)] ?? fromTotal ?? 180;
  items.forEach((x, k) => {
    groupOfItem[k] = sequence.length;
    if (x.kind === 'steps') {
      const rise = riseFor(stepsSeen++);
      lastRise = rise;
      sequence.push({ kind: 'steps', count: x.count, riseMm: rise, goingMm: x.depthMm, widthMm: x.lengthMm, measured: 'finished' });
      const s = sides(x.type);
      for (const side of s.wall) wallSpans.push({ flight, side, from: index, to: index + x.count - 1 });
      for (const side of s.open) (railing[flight] ||= {})[side] = true;
      const fs = (flightSides[flight] ||= { open: new Set(), wall: new Set() });
      s.open.forEach((x2) => fs.open.add(x2));
      s.wall.forEach((x2) => fs.wall.add(x2));
      if (!x.type) notes.push(`Stopnie ${x.thicknessMm}×${x.depthMm}×${x.lengthMm}: bez typu (P / L / CZ / PL) — przyjęto bez ścian.`);
      index += x.count;
    } else if (x.kind === 'winders') {
      const zoneTurn = turn || 'right';
      sequence.push({ kind: 'winders', count: x.count, riseMm: lastRise ?? riseFor(0), turn: zoneTurn, spaceAMm: null, spaceBMm: null, walklineOffsetMm: null, edges: [], ...(zoneTurn.startsWith('u-') ? { depthMm: null, gapMm: 0 } : {}) });
      x.flight = flight;
      x.from = index;
      x.to = index + x.count - 1;
      index += x.count;
      flight += 1;
    } else {
      const landingTurn = turn && !items.some((y) => y.kind === 'winders') ? turn : 'none';
      sequence.push({ kind: 'landing', riseMm: lastRise ?? riseFor(0), depthMm: x.depthMm ?? null, turn: landingTurn, gapMm: 0, measured: 'finished' });
      index += 1;
      if (landingTurn !== 'none') flight += 1;
    }
  });
  // a winder zone's outer side walled where the flights beside it are (the incoming one's / the return one's side)
  items.forEach((x, k) => {
    if (x.kind !== 'winders') return;
    const side = outerOf(turn || 'right');
    const before = items[k - 1];
    const after = items[k + 1];
    if (before?.kind === 'steps' && sides(before.type).wall.includes(side)) wallSpans.push({ flight: x.flight, side, from: x.from, to: x.to });
    if (after?.kind === 'steps' && sides(after.type).wall.includes(side)) wallSpans.push({ flight: x.flight + 1, side, from: x.from, to: x.to });
  });
  const wallList = wallSpans.map((w, k) => ({ id: `w-sheet-${k + 1}`, flight: w.flight, side: w.side, type: 'full', from: w.from, to: w.to }));

  // the balustrade: the sentences naming a flight (its open sides, or the side named; its infill), else every open side
  // when the sheet lists its elements
  const named = parsed.railings || [];
  const infillSides = {};
  const flights = Object.keys(flightSides).map(Number);
  let railingSides = {};
  if (named.length) {
    for (const r of named) {
      for (const f of r.flight !== null ? [r.flight] : flights) {
        const fs = flightSides[f];
        const ss = r.side ? [r.side] : fs ? [...fs.open] : [];
        if (!ss.length) notes.push(`Balustrada na biegu ${f + 1}: bieg nie ma otwartego boku (P / L / PL) — podaj stronę („z lewej / z prawej”).`);
        for (const side of ss) {
          (railingSides[f] ||= {})[side] = true;
          if (r.infill) (infillSides[f] ||= {})[side] = r.infill;
          if (fs?.wall.has(side)) notes.push(`Balustrada na biegu ${f + 1} ${side === 'left' ? 'z lewej' : 'z prawej'}: po tej stronie jest ściana (typ stopni) — sprawdź.`);
        }
      }
    }
  } else if (parsed.posts || parsed.handrail || parsed.balusters) railingSides = railing;
  const hasRailing = Object.keys(railingSides).length > 0;
  if ((parsed.posts || parsed.handrail || parsed.balusters) && !hasRailing) notes.push('Balustrada na kartce, ale żaden stopień nie ma otwartego boku (P / L / PL) — nie została ustawiona na planie.');
  // the wall handrails: on the walled side named (or every walled side of that flight)
  const wallRails = {};
  for (const w of parsed.wallRails || []) {
    for (const f of w.flight !== null ? [w.flight] : flights) {
      const fs = flightSides[f];
      const ss = w.side ? [w.side] : fs ? [...fs.wall] : [];
      if (!ss.length) notes.push(`Poręcz przyścienna na biegu ${f + 1}: bieg nie ma ściany — podaj stronę.`);
      for (const side of ss) {
        (wallRails[f] ||= {})[side] = true;
        if (!fs?.wall.has(side)) notes.push(`Poręcz przyścienna na biegu ${f + 1} ${side === 'left' ? 'z lewej' : 'z prawej'}: po tej stronie nie ma ściany (typ stopni) — poręcz przyścienna stoi tylko przy ścianie.`);
      }
    }
  }
  // the skirting boards: on the walled sides named (every flight, or the one named)
  const sk = parsed.skirting || [];
  let skirting = {};
  if (sk.length) {
    const sides = {};
    const allFlights = [...new Set([...flights, ...items.filter((x) => x.kind === 'winders').flatMap((x) => [x.flight, x.flight + 1])])];
    for (const x of sk) {
      for (const f of x.flight !== null ? [x.flight] : allFlights) for (const side of x.side ? [x.side] : ['left', 'right']) (sides[f] ||= {})[side] = true;
      if (x.side && !Object.values(flightSides).some((fs) => fs.wall.has(x.side))) notes.push(`Listwa ${x.side === 'left' ? 'po lewej' : 'po prawej'}: po tej stronie żaden bieg nie ma ściany (typ stopni) — listwa stoi tylko przy ścianie.`);
    }
    const first = sk.find((x) => x.thicknessMm) || {};
    const style = sk.find((x) => x.style)?.style ?? (first.heightMm && first.heightMm <= 100 ? 'stepped' : base.skirtingStyle);
    if (!sk.some((x) => x.style) && style === 'stepped') notes.push(`Listwa ${first.thicknessMm}×${first.heightMm}: wąska — przyjęto schodkową (kawałki poziome i pionowe); napisz „skośna”, jeśli ma iść ukośnie nad noskami.`);
    skirting = { skirtingEnabled: true, skirtingSides: sides, skirtingStyle: style, ...(first.thicknessMm ? { skirtingThicknessMm: first.thicknessMm } : {}), ...(first.heightMm ? { skirtingHeightMm: first.heightMm } : {}) };
  }
  const b = parsed.balusters;
  const patch = {
    ...skirting,
    sequence,
    stepOverrides: {},
    exitRiseMm: null,
    treadThicknessMm: firstSteps.thicknessMm,
    sideNosingLeft: true,
    sideNosingRight: true,
    riserBoards,
    ...(parsed.risers[0] ? { riserThicknessMm: parsed.risers[0].thicknessMm } : {}),
    riserMount: 'behind',
    riserTopOverlapMm: overlap,
    ...(firstSteps.profile ? { edgeProfile: firstSteps.profile.kind, ...(firstSteps.profile.sizeMm !== null ? { edgeProfileMm: firstSteps.profile.sizeMm } : {}) } : {}),
    wallList,
    walls: {},
    exitNosing: parsed.exitNosing ? true : base.exitNosing,
    railingSides,
    railingInfillSides: infillSides,
    wallRails,
    wallRailEdits: {},
    railingRangeSides: {},
    railingEndEdits: {},
    railingPostEdits: {},
    railingPostOverrides: {},
    ...(parsed.posts?.sizeMm ? { postSizeMm: parsed.posts.sizeMm } : {}),
    ...(parsed.handrail?.widthMm ? { handrailWidthMm: parsed.handrail.widthMm, handrailHeightMm: parsed.handrail.heightMm ?? base.handrailHeightMm } : {}),
    ...(b ? { railingInfill: 'balusters', balusterShape: b.shape, ...(b.sizeMm ? { balusterSizeMm: b.sizeMm } : {}) } : {}),
    // the order prints the winders „wg szablonów” when the sheet says so
    ...(items.some((x) => x.kind === 'winders') ? { orderWindersFromTemplates: items.some((x) => x.kind === 'winders' && x.templates) || base.orderWindersFromTemplates } : {}),
  };
  let config = sanitizeCladdingConfig({ ...base, ...patch });

  // the balustrade fitted to the sheet's counts: balusters per tread, posts added evenly between the ends
  if (hasRailing) {
    let built = buildCladdingStair(config);
    const sections = built.balustrade.sections.filter((s) => s.kind === 'stairs');
    const treads = sections.reduce((n, s) => n + (s.treadCount || 0), 0);
    if (b?.count && treads) {
      const per = Math.max(1, Math.min(6, Math.round(b.count / treads)));
      config = sanitizeCladdingConfig({ ...config, balustersPerTread: per });
      notes.push(`Tralki: ${b.count} na ${treads} stopni balustrady — ${per} na stopień.`);
      built = buildCladdingStair(config);
    }
    const modelPosts = built.balustrade.sections.reduce((n, s) => n + s.posts.length, 0);
    const extra = (parsed.posts?.count ?? 0) - modelPosts;
    if (extra > 0) {
      // (the longest section takes them, evenly between its end posts)
      const s = [...built.balustrade.sections].sort((a, c) => c.s1 - c.s0 - (a.s1 - a.s0))[0];
      const added = Array.from({ length: extra }, (_, j) => ({ id: `sheet-${j + 1}`, s: Math.round(s.s0 + ((s.s1 - s.s0) * (j + 1)) / (extra + 1)) }));
      config = sanitizeCladdingConfig({ ...config, railingPostEdits: { ...config.railingPostEdits, [s.id]: { added, removed: [] } } });
      notes.push(`Słupy: ${parsed.posts.count} na kartce — ${extra} dodane między słupami końcowymi (do przesunięcia na planie, tryb „▮ Słupy”).`);
    }
  }
  // the colours the sheet names (presentation only)
  const appearance = {};
  if (parsed.riserInfo.color && COLOR_HEX[parsed.riserInfo.color]) Object.assign(appearance, { riser: COLOR_HEX[parsed.riserInfo.color], riserFinish: 'solid' });
  if (b?.color && COLOR_HEX[b.color]) Object.assign(appearance, { baluster: COLOR_HEX[b.color], balusterFinish: 'solid' });
  else if (b?.metal) Object.assign(appearance, { baluster: '#b9bdc1', balusterFinish: 'solid' });
  return { config, appearance: Object.keys(appearance).length ? appearance : null, notes, sheet: { parsed, items, groupOfItem } };
}

const r0 = (v) => Math.round(v);
const dims = (t) => `${r0(t.thicknessMm)}×${r0(t.depthMm)}×${r0(t.lengthMm)}`;

/**
 * The sheet against the model: {label, sheet, model, ok}[] — what the workshop would order from each.
 * @param {object} sheet  importMeasure(...).sheet
 * @param {object} built  buildCladdingStair(config)
 */
export function compareWithSheet(sheet, built) {
  const rows = [];
  const add = (label, a, b, ok) => rows.push({ label, sheet: a, model: b, ok });
  const groupOf = new Map(built.concrete.elements.map((e) => [e.index, e.groupIndex]));
  const treads = built.cladding.treads.filter((t) => t.kind !== 'landing');
  sheet.items.forEach((x, k) => {
    const g = sheet.groupOfItem[k];
    const mine = treads.filter((t) => groupOf.get(t.index) === g);
    if (x.kind === 'steps') {
      const sizes = [...new Set(mine.map(dims))];
      const want = `${x.thicknessMm}×${x.depthMm}×${x.lengthMm}`;
      const types = [...new Set(mine.map((t) => t.sideType))];
      add(`Stopnie proste ${want}`, `${x.count} szt.${x.type ? ` — ${x.type}` : ''}`, `${mine.length} szt. — ${sizes.join(', ')}${types.length ? ` — ${types.join(', ')}` : ''}`, mine.length === x.count && sizes.length === 1 && sizes[0] === want && (!x.type || (types.length === 1 && types[0] === x.type)));
    } else if (x.kind === 'winders') add('Stopnie zabiegowe', `${x.count} szt.`, `${mine.length} szt.`, mine.length === x.count);
  });
  const p = sheet.parsed;
  if (p.risers.length) {
    // (the sheet lists the straight steps' risers; the winders' come from the templates — counted apart)
    const want = p.risers.reduce((n, r) => n + r.count, 0);
    const kindOf = new Map(built.concrete.elements.map((e) => [e.index, e.kind]));
    const risers = built.cladding.risers.filter((r) => r.heightMm > 0);
    const winderRisers = new Set(risers.filter((r) => kindOf.get(r.index) === 'winder').map((r) => r.index)).size;
    const have = risers.filter((r) => kindOf.get(r.index) !== 'winder').length;
    add('Podstopnice', `${want} szt. (${p.risers.map((r) => `${r.count} × ${r.heightMm}`).join(', ')})`, `${have} szt.${winderRisers ? ` + ${winderRisers} pod zabiegami` : ''}`, want === have);
  }
  if (p.exitNosing?.lengthMm) {
    const have = (built.cladding.exitNosing || []).reduce((n, x) => n + x.lengthMm, 0);
    add('Nosek na wyjściu', `${p.exitNosing.lengthMm} mm`, have ? `${r0(have)} mm` : 'brak', Math.abs(have - p.exitNosing.lengthMm) <= 20);
  }
  const sections = built.balustrade?.sections || [];
  if (p.posts) {
    const have = sections.reduce((n, s) => n + s.posts.length, 0);
    add('Słupy', `${p.posts.count} szt.`, `${have} szt.`, have === p.posts.count);
  }
  if (p.handrail?.lengthMm) {
    const have = sections.reduce((n, s) => n + (s.lengthMm || 0), 0);
    add('Poręcz', `${p.handrail.lengthMm * (p.handrail.count || 1)} mm`, `${r0(have)} mm`, Math.abs(have - p.handrail.lengthMm * (p.handrail.count || 1)) <= 100);
  }
  if (p.skirting?.length) {
    const have = (built.finish?.skirting || []).reduce((n, x) => n + (x.lengthMm || 0), 0);
    const want = p.skirting.reduce((n, x) => n + (x.lengthM || 0), 0);
    const where = [...new Set((built.finish?.skirting || []).map((x) => `bieg ${x.key.flight + 1} ${x.key.side === 'left' ? 'L' : 'P'}`))].join(', ');
    add('Listwa przyścienna', `${p.skirting.map((x) => `${x.thicknessMm ?? '?'}×${x.heightMm ?? '?'}${x.side ? (x.side === 'left' ? ' po lewej' : ' po prawej') : ''}`).join(', ')}${want ? `, ${want} mb` : ''}`, have ? `${(have / 1000).toFixed(2).replace('.', ',')} mb (${where})` : 'brak', have > 0 && (!want || Math.abs(have / 1000 - want) <= 0.5));
  }
  if (p.balusters?.count) {
    const have = sections.reduce((n, s) => n + s.balusters.length + (s.metalBalusters?.length || 0), 0);
    add('Tralki', `${p.balusters.count} szt.`, `${have} szt.`, have === p.balusters.count);
  }
  return rows;
}
