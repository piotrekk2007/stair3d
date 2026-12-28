// The measured concrete stair (module "Schody na beton", docs/architecture/CONCRETE_CLADDING_MODULE.md): the
// sequence of step groups, landings and winder zones → every concrete element as a plan polygon with its edges named
// (front / back / left / right walking up) and its top height. Pure, no Three.js; independent of the self-supporting
// planLayout.js (user decision 2026-11-04).
//
// Plan frame: mm, the first step's front edge starts at the origin, walking up = +y at the start; z = up from the RAW
// floor. A flight has a frame {o, f, r}: f = walking direction, r = its right (f turned 90° clockwise), o = a point on
// its ANCHOR line — the outer side of the stair (the side away from the turn: a right turn keeps the left line
// straight, a left turn the right line), so steps of different measured widths keep the wall side in one line. A
// step spans u ∈ [0, w] (anchor left) or [−w, 0] (anchor right) across, v ∈ [v0, v0 + going] along f.
//
// A WINDER ZONE (stage 2, user decisions 2026-11-04) turns the stair 90° like an L landing, split into `count`
// winders. In the zone's own coordinates x runs across from the OUTER line (0) to the inner one (W, the incoming
// width), y along the incoming flight from the zone's start: the outer (wall) corner O = (0, A), the dusza corner
// C = (W, A − Wn), the exit flight leaving along +x, its outer line y = A, the zone ending at x = B. A = `spaceAMm`
// (zone start → wall corner along the incoming wall), B = `spaceBMm` (wall corner → zone end along the exit wall).
// Every edge between two winders is given by two numbers measured on site FROM THE CORNERS (user, 2026-11-04): on the
// wall, signed from the wall corner (negative = on the incoming wall, positive = on the exit wall), and at the dusza,
// signed from the dusza corner the same way. Unmeasured ones are generated: the dusza ends spread evenly along the
// dusza line, the edge through its walkline point (equal goings on a walkline `walklineOffsetMm` from the dusza: a
// straight, a quarter arc round C, a straight) carried on to the wall.
//
// A 180° WINDER ZONE (user request 2026-12-03 — a U with 5 winders turning back): turn 'u-left' / 'u-right' — the stair
// turns back like a U landing, split into `count` winders. Zone coordinates as above, the return flight beside the
// incoming one past the gap G (`gapMm`, between their inner lines — 0 = the dusza a point): the wall runs up the
// incoming side (x = 0) to its first corner O1 = (0, A), across the END WALL to O2 = (Wt, A) (Wt = W + G + Wn), down the
// return side to the zone end (Wt, A − B); the dusza runs up x = W to C1 = (W, A − M) (M = `depthMm`, the depth from the
// dusza to the end wall), across to C2 = (W + G, A − M), down x = W + G. A = from the zone start to O1, B = from O2 to
// the zone end. An edge's two numbers are positions ALONG the wall / the dusza line from the zone start (the panel shows
// them from the nearest corner); unmeasured ones generated as in a 90° zone, on a walkline with two quarter arcs.
//
// THE DIVISION (user request 2026-12-28 — `zoneSplit`): W and Wn above are the zone's OWN split of the stairwell, by
// default the two flights' widths; the point the winders turn round may be given on its own — `divisionMm` = its
// distance from the incoming flight's wall (W), in a 90° zone also `divisionDepthMm` from the wall ahead (Wn), in a 180°
// one `wellWidthMm` = the stairwell wall to wall (Wt): an unset gap is then what the flights leave, Wn the rest. The
// flights keep their own widths; one that does not fit the split is reported (claddingModel.js, CLAD-WINDER-SPLIT).

const rotCW = (v) => ({ x: v.y, y: -v.x });
const neg = (v) => ({ x: -v.x, y: -v.y });
/** A point of a flight's frame (u across, v along) in plan. */
export const planPoint = (frame, u, v) => ({ x: frame.o.x + frame.r.x * u + frame.f.x * v, y: frame.o.y + frame.r.y * u + frame.f.y * v });
const dot = (a, b) => a.x * b.x + a.y * b.y;
const signedArea = (pts) => pts.reduce((s, p, k) => s + p.x * pts[(k + 1) % pts.length].y - pts[(k + 1) % pts.length].x * p.y, 0) / 2;
const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

export const WINDER_TURNS = Object.freeze(['left', 'right', 'u-left', 'u-right']);
/** Is this winder turn a 180° one? */
export const isHalfTurn = (turn) => turn === 'u-left' || turn === 'u-right';
// default reach of a winder zone past the corner square on each side when no straight step gives a going, per winder
// beyond the first (ASSUMPTION — a starting point the user overwrites with the measured A / B)
const ZONE_EXTENSION_PER_WINDER_MM = 125;
const ARC_CHORDS = 16;

/** The steps, landings and winders one by one (groups expanded, a step's own override applied), in walking order. */
export function expandSequence(config) {
  const out = [];
  (config.sequence || []).forEach((g, groupIndex) => {
    if (g.kind === 'steps') {
      for (let k = 0; k < g.count; k++) out.push({ kind: 'step', groupIndex, riseMm: g.riseMm, goingMm: g.goingMm, widthMm: g.widthMm });
    } else if (g.kind === 'landing') {
      out.push({ kind: 'landing', groupIndex, riseMm: g.riseMm, depthMm: g.depthMm, turn: g.turn, gapMm: g.gapMm || 0, finish: g.finish === 'floorboard' ? 'floorboard' : 'wood' });
    } else if (g.kind === 'winders') {
      for (let k = 0; k < g.count; k++) out.push({ kind: 'winder', groupIndex, k, riseMm: g.riseMm, turn: g.turn });
    }
  });
  return out.map((e, i) => {
    const o = config.stepOverrides?.[i] || {};
    const own = {};
    if (o.riseMm !== undefined) own.riseMm = o.riseMm;
    if (o.goingMm !== undefined && e.kind === 'step') own.goingMm = o.goingMm;
    if (o.widthMm !== undefined && e.kind === 'step') own.widthMm = o.widthMm;
    // (a group measured as finished elements: its concrete sizes derived — buildCladdingStair.js concreteFromFinished)
    const derived = config.derivedConcrete?.[i] || {};
    return { ...e, index: i, ...own, ...derived, overridden: Object.keys(o).length > 0, measured: config.sequence?.[e.groupIndex]?.measured === 'finished' ? 'finished' : 'concrete' };
  });
}

const turnOf = (e) => (e.kind === 'landing' && e.turn !== 'none') || e.kind === 'winder' ? e.turn : null;
// the outer side for a turn: away from it
const anchorFor = (turn) => (turn === 'left' || turn === 'u-left' ? 'right' : 'left');

/**
 * @returns {{elements, zones, flights, exit: {topZ, rawSlabTopZ, riseMm}, bounds}}
 *  element: {index, kind, groupIndex, flight, frame, outline (CCW), edges [{a, b, role: front|back|left|right|
 *  front-covered}], riseMm, goingMm, widthMm, topZ, bottomZ (prev top), turn, exitSide, walkGoingMm?, zone?, k?}
 */
export function buildConcreteModel(config) {
  const items = expandSequence(config);
  const elements = [];
  const zones = [];
  let anchor = anchorFor(items.map(turnOf).find(Boolean) ?? 'none');
  let frame = { o: { x: 0, y: 0 }, f: { x: 0, y: 1 }, r: rotCW({ x: 0, y: 1 }) };
  let flight = 0;
  let v = 0;
  let z = 0;
  let lastWidth = items.find((e) => e.kind === 'step')?.widthMm ?? 1000;
  let lastGoing = items.find((e) => e.kind === 'step')?.goingMm ?? null;
  const across = (w) => (anchor === 'left' ? [0, w] : [-w, 0]);
  const nextWidth = (i) => items.slice(i + 1).find((e) => e.kind === 'step')?.widthMm ?? lastWidth;
  let i = 0;
  while (i < items.length) {
    const item = items[i];
    if (item.kind === 'step') {
      const bottomZ = z;
      z += item.riseMm;
      const [u0, u1] = across(item.widthMm);
      elements.push(rectElement(item, { flight, frame, u0, u1, v0: v, v1: v + item.goingMm, topZ: z, bottomZ }));
      v += item.goingMm;
      lastWidth = item.widthMm;
      lastGoing = item.goingMm;
      i += 1;
      continue;
    }
    if (item.kind === 'winder') {
      // the whole zone at once
      const group = config.sequence[item.groupIndex];
      const run = items.slice(i, i + group.count);
      const W = lastWidth;
      const Wn = nextWidth(i + run.length - 1);
      const [a0, a1] = across(W);
      const sign = item.turn === 'left' || item.turn === 'u-left' ? -1 : 1;
      const uOut = sign > 0 ? a0 : a1;
      const zoneOf = isHalfTurn(item.turn) ? halfTurnZone : winderZone;
      const zone = zoneOf({ group, frame, uOut, sign, v0: v, W, Wn, going: lastGoing, groupIndex: item.groupIndex, legalOffsetMm: config.winderLegalOffsetMm ?? 400 });
      zones.push(zone);
      run.forEach((w, k) => {
        const bottomZ = z;
        z += w.riseMm;
        const geo = zone.winders[k];
        elements.push({ index: w.index, kind: 'winder', groupIndex: w.groupIndex, k, zone: zones.length - 1, flight, frame, outline: geo.outline, edges: geo.edges, riseMm: w.riseMm, goingMm: zone.walkGoingsMm[k], walkGoingMm: zone.walkGoingsMm[k], widthMm: W, topZ: z, bottomZ, turn: w.turn, exitSide: null, overridden: !!w.overridden });
      });
      // a 180° zone with the flights set apart: the gap between them (as a U landing's — its wall, sideWallsModel.js;
      // user request 2026-12-03), on the zone's first winder: in the incoming frame from the inner line across the gap,
      // up to the dusza line by the end wall; the return flight starts at the zone's end (`vReturn`)
      if (zone.halfTurn && zone.gapMm > 0) {
        elements[elements.length - run.length].gap = { side: sign > 0 ? 'right' : 'left', uFrom: sign > 0 ? uOut + zone.mapping.W : uOut - zone.mapping.W - zone.gapMm, widthMm: zone.gapMm, v0: v + zone.A - zone.depthMm, vReturn: v + zone.A - zone.B, flightIn: flight, flightOut: flight + 1, groupIndex: item.groupIndex };
      }
      frame = zone.exitFrame;
      // (a 90° right turn walks on along r with its outer line on its left; a 180° right turn walks back with the far
      // wall on its left — the same side either way)
      anchor = sign > 0 ? 'left' : 'right';
      flight += 1;
      v = 0;
      i += run.length;
      continue;
    }
    // a landing: a rectangle in the incoming flight's frame; for a turn the next flight starts at its far side
    const bottomZ = z;
    z += item.riseMm;
    const W = lastWidth;
    const Wn = nextWidth(i);
    const G = item.turn === 'u-left' || item.turn === 'u-right' ? item.gapMm : 0;
    const depth = item.depthMm ?? (item.turn === 'none' ? W : item.turn === 'left' || item.turn === 'right' ? Wn : Math.max(W, Wn));
    const [a0, a1] = across(W);
    let u0 = a0;
    let u1 = a1;
    // a U landing: the front line is covered by the return flight's first riser beyond the incoming flight + the gap
    let coveredFrom = null;
    if (item.turn === 'u-right') {
      u1 = a1 + G + Wn;
      coveredFrom = { side: 'right', u: a1 + G };
    }
    if (item.turn === 'u-left') {
      u0 = a0 - G - Wn;
      coveredFrom = { side: 'left', u: a0 - G };
    }
    elements.push(rectElement({ ...item, goingMm: depth, widthMm: u1 - u0 }, { flight, frame, u0, u1, v0: v, v1: v + depth, topZ: z, bottomZ, exitSide: item.turn === 'left' || item.turn === 'right' ? item.turn : null, coveredFrom }));
    // a U landing's gap between the two flights (the incoming one's inner line … the return one's): in this frame
    if (G > 0) elements[elements.length - 1].gap = { side: item.turn === 'u-right' ? 'right' : 'left', uFrom: item.turn === 'u-right' ? a1 : a0 - G, widthMm: G, v0: v, flightIn: flight, flightOut: flight + 1, groupIndex: item.groupIndex };
    i += 1;
    if (item.turn === 'none') {
      v += depth;
      continue;
    }
    let o;
    let f;
    let nextAnchor;
    if (item.turn === 'right') {
      // walking +r; its left (outer) line is the landing's back edge
      o = planPoint(frame, a1, v + depth);
      f = frame.r;
      nextAnchor = 'left';
    } else if (item.turn === 'left') {
      // walking −r; its right (outer) line is the landing's back edge
      o = planPoint(frame, a0, v + depth);
      f = neg(frame.r);
      nextAnchor = 'right';
    } else if (item.turn === 'u-right') {
      // back down beside the incoming flight, on its right: the return flight's left (outer) line is the landing's far
      // right side, starting at the landing's front line
      o = planPoint(frame, u1, v);
      f = neg(frame.f);
      nextAnchor = 'left';
    } else {
      o = planPoint(frame, u0, v);
      f = neg(frame.f);
      nextAnchor = 'right';
    }
    frame = { o, f, r: rotCW(f) };
    anchor = nextAnchor;
    flight += 1;
    v = 0;
  }
  const lastTop = z;
  const exitRiseMm = config.exitRiseMm ?? items.filter((e) => e.kind !== 'landing').at(-1)?.riseMm ?? 180;
  const pts = elements.flatMap((e) => e.outline);
  const bounds = pts.length
    ? { minX: Math.min(...pts.map((p) => p.x)), maxX: Math.max(...pts.map((p) => p.x)), minY: Math.min(...pts.map((p) => p.y)), maxY: Math.max(...pts.map((p) => p.y)) }
    : { minX: 0, maxX: 1000, minY: 0, maxY: 1000 };
  return { elements, zones, flights: flight + 1, exit: { topZ: lastTop, riseMm: exitRiseMm, rawSlabTopZ: lastTop + exitRiseMm }, bounds };
}

// A rectangle u0..u1 × v0..v1 of a frame: CCW (the frames are right-handed), edges front, right, back, left.
function rectElement(item, { flight, frame, u0, u1, v0, v1, topZ, bottomZ, exitSide = null, coveredFrom = null }) {
  const A = planPoint(frame, u0, v0);
  const B = planPoint(frame, u1, v0);
  const C = planPoint(frame, u1, v1);
  const D = planPoint(frame, u0, v1);
  let front = [{ a: A, b: B, role: 'front' }];
  if (coveredFrom) {
    const X = planPoint(frame, coveredFrom.u, v0);
    front = coveredFrom.side === 'right' ? [{ a: A, b: X, role: 'front' }, { a: X, b: B, role: 'front-covered' }] : [{ a: A, b: X, role: 'front-covered' }, { a: X, b: B, role: 'front' }];
  }
  const edges = [...front, { a: B, b: C, role: 'right' }, { a: C, b: D, role: 'back' }, { a: D, b: A, role: 'left' }];
  return {
    index: item.index,
    kind: item.kind,
    groupIndex: item.groupIndex,
    flight,
    frame,
    u0,
    u1,
    v0,
    v1,
    outline: edges.map((e) => e.a),
    edges,
    riseMm: item.riseMm,
    goingMm: item.goingMm,
    widthMm: item.widthMm,
    topZ,
    bottomZ,
    turn: item.turn ?? null,
    exitSide,
    finish: item.finish ?? null,
    overridden: !!item.overridden,
  };
}

// --- the winder zone ------------------------------------------------------------------------------------------

// the least the division leaves on either side of it
const MIN_SPLIT_MM = 100;
/** A zone's split of the stairwell between the two flights: {W — the division point from the incoming flight's wall, Wn —
 *  the exit flight's place, G — the gap between the flights (180° only), Wt — wall to wall (180° only)}. Unset sizes come
 *  from the flights' widths. */
export function zoneSplit(group, flightW, flightWn) {
  if (!isHalfTurn(group.turn)) return { W: group.divisionMm ?? flightW, Wn: group.divisionDepthMm ?? flightWn, G: 0, Wt: null };
  let W = group.divisionMm ?? flightW;
  const well = group.wellWidthMm ?? null;
  if (well === null) {
    const gap = Math.max(0, group.gapMm || 0);
    return { W, Wn: flightWn, G: gap, Wt: W + gap + flightWn };
  }
  W = Math.min(W, well - MIN_SPLIT_MM);
  const G = clamp(group.gapMm ?? well - W - flightWn, 0, well - W - MIN_SPLIT_MM);
  return { W, Wn: well - W - G, G, Wt: well };
}

/** The zone's sizes as used: A, B (each at least the corner square), the walkline's distance from the dusza. Unmeasured
 *  A / B reach past the corner square equally on both sides, so that the winders get the straight steps' `going` on the
 *  walkline (its length = count × going: 2·ext + a quarter arc of radius d). */
export function zoneSizes(group, flightW, flightWn, going = null) {
  const { W, Wn } = zoneSplit(group, flightW, flightWn);
  const d = Math.min(W, Wn, Math.max(50, group.walklineOffsetMm ?? Math.min(W, Wn) / 2));
  // (the quarter arc as drawn — ARC_CHORDS chords — so the goings come out exact)
  const arc = 2 * d * Math.sin(Math.PI / 4 / ARC_CHORDS) * ARC_CHORDS;
  const ext = going > 0 ? Math.max(0, (group.count * going - arc) / 2) : ZONE_EXTENSION_PER_WINDER_MM * Math.max(0, group.count - 1);
  const A = Math.max(Wn, group.spaceAMm ?? Wn + ext);
  const B = Math.max(W, group.spaceBMm ?? W + ext);
  return { A, B, d, W, Wn };
}

// a signed corner distance → the zone's (x, y): the wall line / the dusza line
const outerAt = (s, { A }) => (s < 0 ? { x: 0, y: A + s } : { x: s, y: A });
const innerAt = (s, { A, W, Wn }) => (s < 0 ? { x: W, y: A - Wn + s } : { x: W + s, y: A - Wn });

// the line `d` from the dusza through the zone (zone coordinates): a straight, a quarter arc round C, a straight
function lineFromDusza({ A, B, W, Wn }, d) {
  const C = { x: W, y: A - Wn };
  const pts = [{ x: W - d, y: 0 }, { x: W - d, y: C.y }];
  for (let j = 1; j <= ARC_CHORDS; j++) {
    const t = Math.PI - (Math.PI / 2) * (j / ARC_CHORDS);
    pts.push({ x: C.x + d * Math.cos(t), y: C.y + d * Math.sin(t) });
  }
  pts.push({ x: B, y: C.y + d });
  return pts;
}

// every winder's going along a line: where its two edges cross it
function goingsOn(line, edges, dims) {
  const cum = cumulative(line);
  const at = edges.map((e) => walklineCrossing(line, cum, outerAt(e.outerMm, dims), innerAt(e.innerMm, dims)));
  return edges.slice(0, -1).map((_, k) => (at[k] !== null && at[k + 1] !== null ? at[k + 1] - at[k] : null));
}

function winderZone({ group, frame, uOut, sign, v0, W: flightW, Wn: flightWn, going = null, groupIndex, legalOffsetMm = 400 }) {
  const { A, B, d, W, Wn } = zoneSizes(group, flightW, flightWn, going);
  const dims = { A, B, W, Wn };
  const toPlan = (p) => planPoint(frame, uOut + sign * p.x, v0 + p.y);
  const n = group.count;
  // the walkline (zone coordinates): straight at x = W − d, a quarter arc round C, straight at y = A − Wn + d
  const C = { x: W, y: A - Wn };
  const walk = lineFromDusza(dims, d);
  const walkCum = cumulative(walk);
  const walkLen = walkCum.at(-1);
  const innerLen = A - Wn + (B - W);
  const innerMin = -(A - Wn);
  // edges 0..n: 0 = the zone's start (across the incoming flight), n = its end (across the exit flight)
  const edges = [];
  for (let k = 0; k <= n; k++) {
    if (k === 0 || k === n) {
      const s = k === 0 ? { outerMm: -A, innerMm: innerMin } : { outerMm: B, innerMm: B - W };
      edges.push({ ...s, measuredOuter: false, measuredInner: false, boundary: true });
      continue;
    }
    const own = group.edges?.[k - 1] || {};
    const innerMm = Number.isFinite(own.innerMm) ? clamp(own.innerMm, innerMin, B - W) : innerMin + (innerLen * k) / n;
    let outerMm = Number.isFinite(own.outerMm) ? clamp(own.outerMm, -A, B) : null;
    if (outerMm === null) {
      const p = innerAt(innerMm, dims);
      const q = pointAt(walk, walkCum, (walkLen * k) / n);
      outerMm = hitOuter(p, q, dims) ?? (-A + ((A + B) * k) / n);
    }
    edges.push({ outerMm, innerMm, measuredOuter: Number.isFinite(own.outerMm), measuredInner: Number.isFinite(own.innerMm), boundary: false });
  }
  // the winders between them
  const leftIsOuter = sign > 0;
  const winders = [];
  for (let k = 0; k < n; k++) {
    const e0 = edges[k];
    const e1 = edges[k + 1];
    const o0 = outerAt(e0.outerMm, dims);
    const o1 = outerAt(e1.outerMm, dims);
    const i0 = innerAt(e0.innerMm, dims);
    const i1 = innerAt(e1.innerMm, dims);
    const innerPts = [i0, ...(e0.innerMm < 0 && e1.innerMm > 0 ? [C] : []), i1];
    const outerPts = [o1, ...(e0.outerMm < 0 && e1.outerMm > 0 ? [{ x: 0, y: A }] : []), o0];
    const inSide = leftIsOuter ? 'right' : 'left';
    const outSide = leftIsOuter ? 'left' : 'right';
    const raw = [];
    raw.push({ a: o0, b: i0, role: 'front' });
    for (let j = 0; j < innerPts.length - 1; j++) raw.push({ a: innerPts[j], b: innerPts[j + 1], role: inSide });
    raw.push({ a: i1, b: o1, role: 'back' });
    for (let j = 0; j < outerPts.length - 1; j++) raw.push({ a: outerPts[j], b: outerPts[j + 1], role: outSide });
    let es = raw.filter((e) => dist(e.a, e.b) > 1e-6).map((e) => ({ a: toPlan(e.a), b: toPlan(e.b), role: e.role }));
    if (signedArea(es.map((e) => e.a)) < 0) es = es.reverse().map((e) => ({ a: e.b, b: e.a, role: e.role }));
    winders.push({ outline: es.map((e) => e.a), edges: es });
  }
  // the goings on the walkline and on the line 0.4 m from the dusza (PL-LEGAL-C-01), the width at the dusza
  const walkGoingsMm = goingsOn(walk, edges, dims);
  const legalD = Math.min(W, Wn, legalOffsetMm);
  const legalGoingsMm = goingsOn(lineFromDusza(dims, legalD), edges, dims);
  const duszaWidthsMm = edges.slice(0, -1).map((e, k) => edges[k + 1].innerMm - e.innerMm);
  // the order of the edges: each one further on along both lines (a dusza end may repeat — a triangle at the corner)
  const orderOk = edges.every((e, k) => k === 0 || (e.outerMm > edges[k - 1].outerMm + 1e-6 && e.innerMm >= edges[k - 1].innerMm - 1e-6));
  const exitFrame = { o: planPoint(frame, uOut + sign * B, v0 + A), f: sign > 0 ? frame.r : neg(frame.r) };
  exitFrame.r = rotCW(exitFrame.f);
  return {
    groupIndex,
    turn: group.turn,
    count: n,
    A,
    B,
    walklineOffsetMm: d,
    flightWidthsMm: [flightW, flightWn],
    mapping: { frame, uOut, sign, v0, W, Wn },
    wallCorner: toPlan({ x: 0, y: A }),
    duszaCorner: toPlan(C),
    outerPath: [toPlan({ x: 0, y: 0 }), toPlan({ x: 0, y: A }), toPlan({ x: B, y: A })],
    innerPath: [toPlan({ x: W, y: 0 }), toPlan(C), toPlan({ x: B, y: C.y })],
    walkline: walk.map(toPlan),
    edges: edges.map((e) => ({ ...e, outer: toPlan(outerAt(e.outerMm, dims)), inner: toPlan(innerAt(e.innerMm, dims)) })),
    winders,
    walkGoingsMm,
    legalOffsetMm: legalD,
    legalGoingsMm,
    duszaWidthsMm,
    orderOk,
    exitFrame,
  };
}

/** A plan point → the signed corner distance of the nearest point on the zone's wall line ('outer') or dusza line
 *  ('inner') — what dragging an edge end on the plan writes (a 180° zone: the position along the line). */
export function signedOnZoneLine(zone, which, p) {
  const { frame, uOut, sign, v0, W, Wn } = zone.mapping;
  const rel = { x: p.x - frame.o.x, y: p.y - frame.o.y };
  const x = (dot(rel, frame.r) - uOut) * sign;
  const y = dot(rel, frame.f) - v0;
  if (zone.halfTurn) return nearestOnPath(which === 'outer' ? zone.mapping.outerLine : zone.mapping.innerLine, { x, y });
  const { A, B } = zone;
  if (which === 'outer') {
    const a = { s: clamp(y, 0, A) - A, d: Math.hypot(x, y - clamp(y, 0, A)) };
    const b = { s: clamp(x, 0, B), d: Math.hypot(x - clamp(x, 0, B), y - A) };
    return a.d <= b.d ? a.s : b.s;
  }
  const cy = A - Wn;
  const a = { s: clamp(y, 0, cy) - cy, d: Math.hypot(x - W, y - clamp(y, 0, cy)) };
  const b = { s: clamp(x, W, B) - W, d: Math.hypot(x - clamp(x, W, B), y - cy) };
  return a.d <= b.d ? a.s : b.s;
}

// --- the 180° zone ---------------------------------------------------------------------------------------------

/** A 180° zone's sizes as used: A, B (each at least the depth M), M, the gap G, the walkline's distance from the dusza.
 *  Unmeasured A / B reach past the turning part equally on both sides so that the winders get `going` on the walkline
 *  (its length = count × going: 2·ext + G + two quarter arcs of radius d). */
export function halfTurnSizes(group, flightW, flightWn, going = null) {
  const { W, Wn, G, Wt } = zoneSplit(group, flightW, flightWn);
  // (the division unmeasured: as far from the end wall as from the side one — never outside the given stairwell depth)
  const M = Math.max(100, group.depthMm ?? Math.min(W, group.spaceAMm ?? W, group.spaceBMm ?? W));
  const d = Math.min(W, Wn, M, Math.max(50, group.walklineOffsetMm ?? Math.min(W, Wn) / 2));
  const arc = 2 * d * Math.sin(Math.PI / 4 / ARC_CHORDS) * ARC_CHORDS;
  const ext = going > 0 ? Math.max(0, (group.count * going - G - 2 * arc) / 2) : (ZONE_EXTENSION_PER_WINDER_MM * Math.max(0, group.count - 1)) / 2;
  const A = Math.max(M, group.spaceAMm ?? M + ext);
  const B = Math.max(M, group.spaceBMm ?? M + ext);
  return { A, B, M, G, d, W, Wn, Wt };
}

// the wall line, the dusza line and a line `d` from the dusza through a 180° zone (zone coordinates)
function halfTurnLines({ A, B, M, G, W, Wn }) {
  const Wt = W + G + Wn;
  const outer = [{ x: 0, y: 0 }, { x: 0, y: A }, { x: Wt, y: A }, { x: Wt, y: A - B }];
  const inner = [{ x: W, y: 0 }, { x: W, y: A - M }, { x: W + G, y: A - M }, { x: W + G, y: A - B }];
  return { outer, inner, Wt };
}
function halfTurnWalkline({ A, B, M, G, W }, d) {
  const c1 = { x: W, y: A - M };
  const c2 = { x: W + G, y: A - M };
  const pts = [{ x: W - d, y: 0 }, { x: W - d, y: c1.y }];
  for (let j = 1; j <= ARC_CHORDS; j++) {
    const t = Math.PI - (Math.PI / 2) * (j / ARC_CHORDS);
    pts.push({ x: c1.x + d * Math.cos(t), y: c1.y + d * Math.sin(t) });
  }
  if (G > 1e-9) pts.push({ x: c2.x, y: c2.y + d });
  for (let j = 1; j <= ARC_CHORDS; j++) {
    const t = Math.PI / 2 - (Math.PI / 2) * (j / ARC_CHORDS);
    pts.push({ x: c2.x + d * Math.cos(t), y: c2.y + d * Math.sin(t) });
  }
  pts.push({ x: c2.x + d, y: A - B });
  return pts;
}

// a polyline as a path: its length to every corner, the point at a position, the segment a position lies on
function asPath(pts) {
  return { pts, cum: cumulative(pts) };
}
const pathLength = (path) => path.cum.at(-1);
function pathAt(path, s) {
  return pointAt(path.pts, path.cum, clamp(s, 0, pathLength(path)));
}
// the segment index (0 = the first) a stretch s0 … s1 of the path lies on (by its middle)
function segmentOf(path, s0, s1) {
  const m = (s0 + s1) / 2;
  for (let k = 1; k < path.cum.length; k++) if (m <= path.cum[k] + 1e-9) return k - 1;
  return path.cum.length - 2;
}
// the corners of a path strictly between two positions, in order
function cornersBetween(path, s0, s1) {
  const out = [];
  for (let k = 1; k < path.pts.length - 1; k++) if (path.cum[k] > s0 + 1e-6 && path.cum[k] < s1 - 1e-6) out.push({ p: path.pts[k], s: path.cum[k] });
  return out;
}
/** The position along a path of its nearest point to p. */
export function nearestOnPath(path, p) {
  let best = { d: Infinity, s: 0 };
  for (let k = 1; k < path.pts.length; k++) {
    const a = path.pts[k - 1];
    const b = path.pts[k];
    const len = path.cum[k] - path.cum[k - 1];
    const t = len > 1e-12 ? clamp(((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (len * len), 0, 1) : 0;
    const q = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    const d = dist(p, q);
    if (d < best.d - 1e-9) best = { d, s: path.cum[k - 1] + t * len };
  }
  return best.s;
}
// the ray from p through q carried on to the path: the position of the nearest crossing past q's side, or null
function hitPath(p, q, path) {
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  if (Math.hypot(dx, dy) < 1e-9) return null;
  let best = null;
  for (let k = 1; k < path.pts.length; k++) {
    const a = path.pts[k - 1];
    const b = path.pts[k];
    const sx = b.x - a.x;
    const sy = b.y - a.y;
    const den = dx * sy - dy * sx;
    if (Math.abs(den) < 1e-12) continue;
    const t = ((a.x - p.x) * sy - (a.y - p.y) * sx) / den;
    const u = ((a.x - p.x) * dy - (a.y - p.y) * dx) / den;
    if (t > 1e-9 && u >= -1e-6 && u <= 1 + 1e-6 && (!best || t < best.t)) best = { t, s: path.cum[k - 1] + clamp(u, 0, 1) * (path.cum[k] - path.cum[k - 1]) };
  }
  return best ? best.s : null;
}
// every winder's going along a line: where its edges (wall point → dusza point) cross it
function goingsAlong(line, ends) {
  const cum = cumulative(line);
  const at = ends.map(({ o, i }) => walklineCrossing(line, cum, o, i));
  return ends.slice(0, -1).map((_, k) => (at[k] !== null && at[k + 1] !== null ? at[k + 1] - at[k] : null));
}

function halfTurnZone({ group, frame, uOut, sign, v0, W: flightW, Wn: flightWn, going = null, groupIndex, legalOffsetMm = 400 }) {
  const { A, B, M, G, d, W, Wn } = halfTurnSizes(group, flightW, flightWn, going);
  const dims = { A, B, M, G, W, Wn };
  const { outer: outerPts, inner: innerPts, Wt } = halfTurnLines(dims);
  const outer = asPath(outerPts);
  const inner = asPath(innerPts);
  const toPlan = (p) => planPoint(frame, uOut + sign * p.x, v0 + p.y);
  const n = group.count;
  const walk = halfTurnWalkline(dims, d);
  const walkCum = cumulative(walk);
  const walkLen = walkCum.at(-1);
  const outerLen = pathLength(outer);
  const innerLen = pathLength(inner);
  // edges 0..n: 0 = the zone's start (across the incoming flight), n = its end (across the return flight)
  const edges = [];
  for (let k = 0; k <= n; k++) {
    if (k === 0 || k === n) {
      edges.push({ outerMm: k === 0 ? 0 : outerLen, innerMm: k === 0 ? 0 : innerLen, measuredOuter: false, measuredInner: false, boundary: true });
      continue;
    }
    const own = group.edges?.[k - 1] || {};
    const innerMm = Number.isFinite(own.innerMm) ? clamp(own.innerMm, 0, innerLen) : (innerLen * k) / n;
    let outerMm = Number.isFinite(own.outerMm) ? clamp(own.outerMm, 0, outerLen) : null;
    if (outerMm === null) outerMm = hitPath(pathAt(inner, innerMm), pointAt(walk, walkCum, (walkLen * k) / n), outer) ?? (outerLen * k) / n;
    edges.push({ outerMm, innerMm, measuredOuter: Number.isFinite(own.outerMm), measuredInner: Number.isFinite(own.innerMm), boundary: false });
  }
  // the winders: front (wall → dusza), the dusza side round its corners, back, the wall side round its corners — every
  // side piece tagged with its segment (0 the incoming side, 1 the end wall / the dusza between the flights, 2 the
  // return side) and its line, so the walls / skirting / balustrade know whose side it is (surroundingsModel.js)
  const inSide = sign > 0 ? 'right' : 'left';
  const outSide = sign > 0 ? 'left' : 'right';
  const winders = edges.slice(0, -1).map((e0, k) => {
    const e1 = edges[k + 1];
    const iPts = [{ p: pathAt(inner, e0.innerMm), s: e0.innerMm }, ...cornersBetween(inner, e0.innerMm, e1.innerMm), { p: pathAt(inner, e1.innerMm), s: e1.innerMm }];
    const oPts = [{ p: pathAt(outer, e0.outerMm), s: e0.outerMm }, ...cornersBetween(outer, e0.outerMm, e1.outerMm), { p: pathAt(outer, e1.outerMm), s: e1.outerMm }];
    const raw = [{ a: oPts[0].p, b: iPts[0].p, role: 'front' }];
    for (let j = 0; j < iPts.length - 1; j++) raw.push({ a: iPts[j].p, b: iPts[j + 1].p, role: inSide, line: 'inner', segment: segmentOf(inner, iPts[j].s, iPts[j + 1].s) });
    raw.push({ a: iPts.at(-1).p, b: oPts.at(-1).p, role: 'back' });
    for (let j = oPts.length - 1; j > 0; j--) raw.push({ a: oPts[j].p, b: oPts[j - 1].p, role: outSide, line: 'outer', segment: segmentOf(outer, oPts[j - 1].s, oPts[j].s) });
    let es = raw.filter((e) => dist(e.a, e.b) > 1e-6).map((e) => ({ ...e, a: toPlan(e.a), b: toPlan(e.b) }));
    if (signedArea(es.map((e) => e.a)) < 0) es = es.reverse().map((e) => ({ ...e, a: e.b, b: e.a }));
    return { outline: es.map((e) => e.a), edges: es };
  });
  const ends = edges.map((e) => ({ o: pathAt(outer, e.outerMm), i: pathAt(inner, e.innerMm) }));
  const walkGoingsMm = goingsAlong(walk, ends);
  const legalD = Math.min(W, Wn, M, legalOffsetMm);
  const legalGoingsMm = goingsAlong(halfTurnWalkline(dims, legalD), ends);
  const duszaWidthsMm = edges.slice(0, -1).map((e, k) => edges[k + 1].innerMm - e.innerMm);
  const orderOk = edges.every((e, k) => k === 0 || (e.outerMm > edges[k - 1].outerMm + 1e-6 && e.innerMm >= edges[k - 1].innerMm - 1e-6));
  // the return flight: walking back (−f), its outer line the zone's far wall
  const exitFrame = { o: toPlan({ x: Wt, y: A - B }), f: neg(frame.f) };
  exitFrame.r = rotCW(exitFrame.f);
  return {
    groupIndex,
    turn: group.turn,
    halfTurn: true,
    count: n,
    A,
    B,
    depthMm: M,
    gapMm: G,
    wellWidthMm: Wt,
    flightWidthsMm: [flightW, flightWn],
    walklineOffsetMm: d,
    // the corners along the lines (from the zone start) — the panel shows an edge's position from the nearest one
    outerCornersMm: [outer.cum[1], outer.cum[2]],
    innerCornersMm: [inner.cum[1], inner.cum[2]],
    mapping: { frame, uOut, sign, v0, W, Wn, outerLine: outer, innerLine: inner },
    wallCorner: toPlan(outerPts[1]),
    duszaCorner: toPlan(innerPts[1]),
    corners: [outerPts[1], outerPts[2], innerPts[1], innerPts[2]].map(toPlan),
    outerPath: outerPts.map(toPlan),
    innerPath: innerPts.map(toPlan),
    walkline: walk.map(toPlan),
    edges: edges.map((e, k) => ({ ...e, outer: toPlan(ends[k].o), inner: toPlan(ends[k].i) })),
    winders,
    walkGoingsMm,
    legalOffsetMm: legalD,
    legalGoingsMm,
    duszaWidthsMm,
    orderOk,
    exitFrame,
  };
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
function cumulative(pts) {
  const c = [0];
  for (let k = 1; k < pts.length; k++) c.push(c[k - 1] + dist(pts[k - 1], pts[k]));
  return c;
}
function pointAt(pts, cum, s) {
  for (let k = 1; k < pts.length; k++) {
    if (s <= cum[k] || k === pts.length - 1) {
      const len = cum[k] - cum[k - 1] || 1;
      const t = clamp((s - cum[k - 1]) / len, 0, 1);
      return { x: pts[k - 1].x + (pts[k].x - pts[k - 1].x) * t, y: pts[k - 1].y + (pts[k].y - pts[k - 1].y) * t };
    }
  }
  return pts.at(-1);
}
// the line from the dusza point p through the walkline point q, carried on to the wall line → its signed distance
function hitOuter(p, q, { A, B }) {
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  if (Math.hypot(dx, dy) < 1e-9) return null;
  let best = null;
  // the incoming wall x = 0, y ∈ [0, A]
  if (Math.abs(dx) > 1e-12) {
    const t = -p.x / dx;
    const y = p.y + t * dy;
    if (t > 0 && y >= -1e-6 && y <= A + 1e-6) best = { t, s: y - A };
  }
  // the exit wall y = A, x ∈ [0, B]
  if (Math.abs(dy) > 1e-12) {
    const t = (A - p.y) / dy;
    const x = p.x + t * dx;
    if (t > 0 && x >= -1e-6 && x <= B + 1e-6 && (!best || t < best.t)) best = { t, s: x };
  }
  return best ? clamp(best.s, -A, B) : null;
}
// where the edge (wall point o → dusza point i) crosses the walkline: the distance along it, or null
function walklineCrossing(walk, cum, o, i) {
  for (let k = 1; k < walk.length; k++) {
    const a = walk[k - 1];
    const b = walk[k];
    const r = { x: b.x - a.x, y: b.y - a.y };
    const s = { x: i.x - o.x, y: i.y - o.y };
    const den = r.x * s.y - r.y * s.x;
    if (Math.abs(den) < 1e-12) continue;
    const qp = { x: o.x - a.x, y: o.y - a.y };
    const t = (qp.x * s.y - qp.y * s.x) / den;
    const u = (qp.x * r.y - qp.y * r.x) / den;
    if (t >= -1e-9 && t <= 1 + 1e-9 && u >= -1e-9 && u <= 1 + 1e-9) return cum[k - 1] + t * (cum[k] - cum[k - 1]);
  }
  return null;
}
