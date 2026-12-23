// A stair partly on a CONCRETE flight (user request 2026-11-02, decisions: a slab with a smooth soffit, the wangi run up
// to the concrete, no balustrade on it, the concrete not in the takeoff). Docs: docs/architecture/CONCRETE_FLIGHT.md.
//
// From tread `concreteFromTread` (1-based, as the plan numbers them; null = the first winder / landing of the first turn)
// up to the exit the treads lie on a concrete flight cast on site: wooden cladding treads (and risers, when the stair
// has them) on its steps, no wangi and no structural posts there. Below it the stair is the usual wooden one; its wangi
// end with a plumb cut at the first concrete step (stringerSolver.js — the concrete treads give no bearings), the posts
// standing on the concrete part's lines are not made (postSolver.js), its treads are not recessed into a wanga
// (edgeOverrides.js applyHousingRecess / treadSolver.js nominalEdgesOf) and the balustrade stops on the wooden part
// (`woodOnlyRailingSections`).
//
// THE ONE RULE for "is this tread on concrete": `concreteRange` (planLayout.js marks the treads `onConcrete`).
//
// The concrete itself (`buildConcreteModel`): every concrete step a block under its tread — top at the tread's
// underside, from its riser's back face (the front edge moved back by the riser board's thickness) to the next one's —
// and one smooth soffit under them: on the line where step i begins it is step i−1's top less the slab's vertical
// thickness, on the line where it ends step i's top less it, between the two by the distance to each (a winder's soffit
// twists with it), never below the floor. Where the ceiling opening runs on past the last step, a piece up to the raw
// slab's top fills the gap to the slab's edge, its soffit rising to the slab's (none when the slab starts right behind
// the last step — it used to be a 250 mm block hanging below the slab, user report 2026-11-02). Optionally a WALL under
// the flight along its inner / outer edge (`concreteWallSide`), from the floor up to the soffit — carried on back along
// its line, under the concrete steps, to the nearest wall across it (user report 2026-11-02: under the first concrete
// winder it stopped short and the step hung over open space). With `concreteWallAbove` that wall stands the full height
// (the flight cast between walls) and the treads / risers on the concrete end at its face — shorter by its thickness
// (`concreteTreadRecessMm`, applied like the housing recess). The concrete part is the UPPER one (`concreteFromTread` to
// the exit) or the LOWER one (`concretePart: 'lower'`, from the floor to `concreteToTread`; the wooden flight above
// stands on its last step — stringerSolver.js `footZ`). Pure: no Three.js.

import { clipToConvex, polygonArea, pointInPolygon } from './polygonClip.js';
import { rawSlabTopZ, slabSoffitZ } from './floors.js';

export const CONCRETE_SLAB_THICKNESS_DEFAULT_MM = 150; // ASSUMPTION: a typical cast-in-place stair slab
const FAR_MM = 1e5; // the half-planes are quads this far along their line
export const CONCRETE_WALL_SIDES = ['none', 'inner', 'outer', 'both'];

const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a, b) => a.x * b.x + a.y * b.y;
const unit = (v) => {
  const l = Math.hypot(v.x, v.y);
  return l > 0 ? { x: v.x / l, y: v.y / l } : { x: 0, y: 0 };
};

/** Whether the project has a concrete part at all (only a stair on wangi can have one). */
export function hasConcretePart(config) {
  return !!config?.concreteEnabled && (config.stairConstruction || 'stringers') === 'stringers';
}

/**
 * THE RULE: which treads lie on concrete — `{from, to}` (0-based, inclusive) or null. Tread NUMBERS (1-based, as the
 * plan numbers them), clamped to the stair:
 * - upper part (default): from `concreteFromTread` (null = the first tread of the first turn, flight A + 1) to the exit;
 * - lower part (`concretePart: 'lower'`): from the floor to `concreteToTread` (null = the last tread of flight A).
 */
export function concreteRange(config, treadCount) {
  if (!hasConcretePart(config) || !(treadCount > 0)) return null;
  const legA = Number(config.treadsLegA) || 0;
  const clamp = (n) => Math.min(treadCount, Math.max(1, n));
  const numberOf = (v, fallback) => (Number.isFinite(Number(v)) && Number(v) >= 1 && v !== null && v !== '' ? Math.round(Number(v)) : fallback);
  if (config.concretePart === 'lower') return { from: 0, to: clamp(numberOf(config.concreteToTread, Math.max(1, legA))) - 1 };
  return { from: clamp(numberOf(config.concreteFromTread, legA + 1)) - 1, to: treadCount - 1 };
}

/** The 0-based index of the first tread on concrete, or null. */
export function concreteFromIndex(config, treadCount) {
  return concreteRange(config, treadCount)?.from ?? null;
}

/** The walls along the concrete part: the sides they stand on, their thickness, whether they rise above the flight. */
export function concreteWalls(config) {
  const side = CONCRETE_WALL_SIDES.includes(config?.concreteWallSide) ? config.concreteWallSide : 'none';
  const sides = side === 'both' ? ['inner', 'outer'] : side === 'none' ? [] : [side];
  const thickness = Number(config?.concreteWallThicknessMm) > 0 ? Number(config.concreteWallThicknessMm) : Number(config?.freeWallThicknessMm) > 0 ? Number(config.freeWallThicknessMm) : 120;
  // its height above the flight's nose line (a low wall the handrail stands on — user request 2026-11-02); 0 / null =
  // up to the floor above
  const h = Number(config?.concreteWallAboveHeightMm);
  return { sides, thickness, above: sides.length > 0 && !!config?.concreteWallAbove, aboveHeightMm: h > 0 ? h : null };
}

/** How far a tread on the concrete is cut back from each line: a wall standing above the flight there takes its
 *  thickness (user request 2026-11-02: "the treads only up to the wall"). {inner, outer} mm. A landing: none — no wall
 *  stands above a landing (it would close the way onto it — user report 2026-11-02), only under it. */
export function concreteTreadRecessMm(config, tread = null) {
  if (tread?.type === 'landing') return { inner: 0, outer: 0 };
  const { sides, thickness, above } = concreteWalls(config);
  return { inner: above && sides.includes('inner') ? thickness : 0, outer: above && sides.includes('outer') ? thickness : 0 };
}

/** The balustrade sections cut to the wooden part(s) (no balustrade on the concrete — user decision 2026-11-02). */
export function woodOnlyRailingSections(sections, range, lastIndex = Infinity) {
  if (!range || !Array.isArray(sections)) return sections;
  const out = [];
  for (const s of sections) {
    if (!s || !Number.isInteger(s.fromStep)) continue;
    const toStep = s.toStep === null || s.toStep === undefined ? Infinity : s.toStep;
    if (s.fromStep <= range.from - 1) out.push({ ...s, toStep: Math.min(toStep, range.from - 1) });
    if (toStep >= range.to + 1 && range.to + 1 <= lastIndex) out.push({ ...s, id: s.fromStep <= range.from - 1 ? `${s.id}-b` : s.id, fromStep: Math.max(s.fromStep, range.to + 1), toStep: s.toStep ?? null });
  }
  return out;
}

// The half-plane on the side of `towards` of the line through a-b, as a big convex quad (for clipToConvex).
function halfPlane(a, b, towards) {
  const d = unit(sub(b, a));
  let n = { x: -d.y, y: d.x };
  if (dot(sub(towards, a), n) < 0) n = { x: -n.x, y: -n.y };
  const A = { x: a.x - d.x * FAR_MM, y: a.y - d.y * FAR_MM };
  const B = { x: a.x + d.x * FAR_MM, y: a.y + d.y * FAR_MM };
  return [A, B, { x: B.x + n.x * FAR_MM, y: B.y + n.y * FAR_MM }, { x: A.x + n.x * FAR_MM, y: A.y + n.y * FAR_MM }];
}

// An edge [inner, outer] moved by `d` along its normal towards `towards` (a line: two points).
function shiftedEdge(edge, d, towards) {
  const [a, b] = edge;
  const dir = unit(sub(b, a));
  let n = { x: -dir.y, y: dir.x };
  if (dot(sub(towards, a), n) < 0) n = { x: -n.x, y: -n.y };
  return [
    { x: a.x + n.x * d, y: a.y + n.y * d },
    { x: b.x + n.x * d, y: b.y + n.y * d },
  ];
}

const centroid = (poly) => ({ x: poly.reduce((s, p) => s + p.x, 0) / poly.length, y: poly.reduce((s, p) => s + p.y, 0) / poly.length });

// The tread's footprint from line to line (its chains) — what the concrete fills and the walls stand on, before any
// recess cut the tread itself back; the outline when the chains do not make one (a landing's empty inner chain).
function fullFootprint(t) {
  if (t.innerChain?.length > 1 && t.outerChain?.length > 1) {
    const poly = [...t.innerChain, ...[...t.outerChain].reverse()].filter((p, i, all) => i === 0 || Math.hypot(p.x - all[i - 1].x, p.y - all[i - 1].y) > 1e-6);
    if (poly.length >= 3 && polygonArea(poly) > 1) return poly;
  }
  return t.outline;
}

// Signed distance of p from the line a-b, positive on the side of `towards`.
function sideDistance(p, [a, b], towards) {
  const d = unit(sub(b, a));
  let n = { x: -d.y, y: d.x };
  if (dot(sub(towards, a), n) < 0) n = { x: -n.x, y: -n.y };
  return dot(sub(p, a), n);
}

// The distance from p along the unit direction d to the nearest segment {a, b} it crosses (further than `minT`), or
// Infinity.
function rayToSegments(p, d, segments, minT = 1e-6) {
  let best = Infinity;
  for (const { a, b } of segments) {
    const e = sub(b, a);
    const den = d.x * e.y - d.y * e.x;
    if (Math.abs(den) < 1e-12) continue;
    const w = sub(a, p);
    const t = (w.x * e.y - w.y * e.x) / den;
    const u = (w.x * d.y - w.y * d.x) / den;
    if (t > minT && u >= -1e-9 && u <= 1 + 1e-9) best = Math.min(best, t);
  }
  return best;
}

// The distance from p along d to the boundary of `poly` (p inside it), or 0.
function rayToBoundary(p, d, poly) {
  const t = rayToSegments(p, d, poly.map((a, k) => ({ a, b: poly[(k + 1) % poly.length] })));
  return Number.isFinite(t) ? t : 0;
}

// The quad `w` wide on the side of `inside` along p → q (no run-on past the ends).
function strip(p, q, w, inside) {
  const d = unit(sub(q, p));
  let n = { x: -d.y, y: d.x };
  if (dot(sub(inside, p), n) < 0) n = { x: -n.x, y: -n.y };
  return [p, q, { x: q.x + n.x * w, y: q.y + n.y * w }, { x: p.x + n.x * w, y: p.y + n.y * w }];
}
// the wall handrail's defaults — the same as railingSolver.js (RAILING_WALL_RAIL_CLEARANCE_MM etc.; not imported:
// this module is read by planLayout.js, which the railing solver itself imports)
const WALL_RAIL_CLEARANCE_MM = 50;
const WALL_BRACKET_SPACING_MM = 1000;
const WALL_BRACKET_FROM_END_MM = 150;
// how far a wall carrying a handrail on brackets reaches above the rail's top (ASSUMPTION)
const WALL_ABOVE_RAIL_MM = 100;

/** How the handrail along the concrete flight's wall is mounted: 'wall' (brackets) | 'top' (on a low wall) | 'none'.
 *  (`true` — the first version's switch — was the rail on the low wall.) */
export function concreteWallHandrailMode(config) {
  const v = config?.concreteWallHandrail;
  if (v === true || v === 'top') return 'top';
  if (v === 'wall') return 'wall';
  return 'none';
}

// A 3D polyline with the points lying on a straight line between their neighbours left out (within 0.5 mm) — one
// handrail piece per straight stretch.
function straightPieces(points) {
  const out = [points[0]];
  for (let k = 1; k < points.length - 1; k++) {
    const a = out[out.length - 1];
    const b = points[k];
    const c = points[k + 1];
    const ab = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
    const ac = { x: c.x - a.x, y: c.y - a.y, z: c.z - a.z };
    const l = Math.hypot(ac.x, ac.y, ac.z);
    const cross = Math.hypot(ab.y * ac.z - ab.z * ac.y, ab.z * ac.x - ab.x * ac.z, ab.x * ac.y - ab.y * ac.x);
    if (!(l > 0) || cross / l > 0.5) out.push(b);
  }
  out.push(points[points.length - 1]);
  return out;
}

// how far back a wall under the flight is carried to find a wall across it (mm)
const WALL_REACH_MM = 20000;

// The strip `w` wide along a chain segment p-q on the side of `inside` (a convex quad, run on `w` past both ends so the
// pieces of a turning line overlap at its corners).
function band(p, q, w, inside) {
  const d = unit(sub(q, p));
  let n = { x: -d.y, y: d.x };
  if (dot(sub(inside, p), n) < 0) n = { x: -n.x, y: -n.y };
  const A = { x: p.x - d.x * w, y: p.y - d.y * w };
  const B = { x: q.x + d.x * w, y: q.y + d.y * w };
  return [A, B, { x: B.x + n.x * w, y: B.y + n.y * w }, { x: A.x + n.x * w, y: A.y + n.y * w }];
}

/**
 * `wallSegments`: the walls a wall under the flight may be carried back to (walls.js allWallSegments — `{a, b}` faces).
 * @param {{planLayout: Object, treadModels: Object[], openingOutline?: {x,y}[], wallSegments?: {a,b}[]}} models
 * @param {Object} config  the full config (riserHeight merged in)
 * @returns {null | {fromIndex:number, fromTreadNo:number, slabThicknessMm:number,
 *   blocks: {treadIndex:number|null, outline:{x,y}[], topZ:number, bottomZ:number[]}[],
 *   walls: {treadIndex:number, side:string, outline:{x,y}[], topZ:number[], bottomZ:number[]}[], volumeM3:number}}
 *   (a wall's top follows the soffit: one height per outline point)
 */
export function buildConcreteModel({ planLayout, treadModels, openingOutline = null, wallSegments = [] }, config) {
  const treads = planLayout?.treads || [];
  const range = concreteRange(config, treads.length);
  if (!range) return null;
  const fromIndex = range.from;
  const rise = Number(config.riserHeight) || 0;
  const tt = Number(config.treadThickness) || 0;
  const rt = config.hasRiserBoards && Number(config.riserBoardThickness) > 0 ? Number(config.riserBoardThickness) : 0;
  const slab = Number(config.concreteSlabThicknessMm) > 0 ? Number(config.concreteSlabThicknessMm) : CONCRETE_SLAB_THICKNESS_DEFAULT_MM;
  const going = Number(config.treadGoing) > 0 ? Number(config.treadGoing) : 1;
  // the slab's thickness measured plumb (square to the nominal pitch it is `slab`)
  const plumb = slab / Math.cos(Math.atan2(rise, going));
  const topZ = (i) => (i + 1) * rise - tt; // the concrete step's top = its tread's underside (treadSolver.js)

  const blocks = [];
  const walls = [];
  const soffitOf = new Map(); // tread index → its soffit height function
  // the handrail lying on a low wall above the flight (user request 2026-11-02): one run per side per stretch of the
  // wall — along its middle, at its top; broken where the wall is not low (a landing, reaching the floor above)
  const capRails = [];
  const railRun = { inner: null, outer: null };
  const closeRail = (side) => {
    const run = railRun[side];
    if (run && run.points.length >= 2) {
      const points = straightPieces(run.points);
      capRails.push({ ...run, points, ...(run.mount === 'wall' ? { brackets: wallBrackets(points) } : {}) });
    }
    railRun[side] = null;
  };
  const { sides: wallSides, thickness: wallThickness, above: wallAbove, aboveHeightMm } = concreteWalls(config);
  // the handrail along that wall (user requests 2026-11-02): 'wall' — on brackets off the wall's face, like a wall
  // handrail (railingSolver.js buildWallRail); 'top' — lying on a low wall; 'none'
  const railMount = concreteWallHandrailMode(config);
  const railWidth = Number(config.railingHandrailWidthMm) || 40;
  const railHeight = Number(config.railingHandrailHeightMm) || 60;
  const clearance = config.railingWallRailClearanceMm ?? WALL_RAIL_CLEARANCE_MM;
  // brackets along a run: every `railingWallBracketSpacingMm` (plan), the first and last WALL_BRACKET_FROM_END_MM in
  const wallBrackets = (points) => {
    const spacing = Math.max(200, Number(config.railingWallBracketSpacingMm) || WALL_BRACKET_SPACING_MM);
    const cum = [0];
    for (let k = 1; k < points.length; k++) cum.push(cum[k - 1] + Math.hypot(points[k].x - points[k - 1].x, points[k].y - points[k - 1].y));
    const total = cum[cum.length - 1];
    const usable = total - 2 * WALL_BRACKET_FROM_END_MM;
    const count = usable <= 0 ? 1 : Math.ceil(usable / spacing) + 1;
    const out = [];
    for (let j = 0; j < count; j++) {
      const s = count === 1 ? total / 2 : WALL_BRACKET_FROM_END_MM + (usable * j) / (count - 1);
      let k = 1;
      while (k < points.length - 1 && cum[k] < s) k++;
      const a = points[k - 1];
      const b = points[k];
      const f = cum[k] - cum[k - 1] > 0 ? (s - cum[k - 1]) / (cum[k] - cum[k - 1]) : 0;
      const at = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
      const reach = clearance + railWidth / 2;
      out.push({ position: at, z: a.z + (b.z - a.z) * f, wall: { x: at.x - a.n.x * reach, y: at.y - a.n.y * reach }, reachMm: reach });
    }
    return out;
  };
  const wallTop = rawSlabTopZ(config); // a wall above the flight: up to the floor above
  const last = treads.length - 1;
  for (let i = fromIndex; i <= range.to; i++) {
    const t = treads[i];
    if (!t.frontEdge?.length || !t.backEdge?.length || !(t.outline?.length >= 3)) continue;
    const foot = fullFootprint(t);
    const inside = centroid(foot);
    // where this step begins (behind its riser) and ends (behind the next riser; the last one: at the back edge — the
    // top riser stands behind it, riserSolver.js)
    const begin = shiftedEdge(t.frontEdge, rt, inside);
    const next = treads[i + 1];
    const endShift = i < last ? rt : 0;
    const beyond = { x: 2 * t.backEdge[0].x - inside.x, y: 2 * t.backEdge[0].y - inside.y };
    const end = shiftedEdge(t.backEdge, endShift, beyond);
    // how far along this step a point lies: 0 where it begins, 1 where it ends (by the distance to each line)
    const along = (p) => {
      const dF = Math.max(0, sideDistance(p, begin, inside));
      const dB = Math.max(0, sideDistance(p, end, inside));
      return dF + dB > 1e-6 ? dF / (dF + dB) : 0.5;
    };
    const soffitAt = (p) => Math.max(0, topZ(i - 1) + (topZ(i) - topZ(i - 1)) * along(p) - plumb);
    // a wall above the flight: up to the floor above, or its height above the nose line (this tread's top at its front,
    // the next one's at its back) — a low wall runs on parallel to the flight up to the exit, past the floor's level like
    // a balustrade (it was cut at the floor's level, so the top treads had no wall for the handrail to lie on)
    const aboveAt = (p) => (aboveHeightMm ? (i + 1 + along(p)) * rise + aboveHeightMm : wallTop);
    soffitOf.set(i, soffitAt);
    const pieces = [clipToConvex(foot, halfPlane(begin[0], begin[1], inside))];
    // the strip of the next tread up to the next riser's back face carries this step's top too
    if (next && endShift > 0 && next.outline?.length >= 3) {
      pieces.push(clipToConvex(fullFootprint(next), halfPlane(end[0], end[1], inside)));
    }
    for (const outline of pieces) {
      if (outline.length < 3 || polygonArea(outline) < 1) continue;
      blocks.push({ treadIndex: i, outline, topZ: topZ(i), bottomZ: outline.map(soffitAt) });
    }
    // the wall along the flight: on this tread's line(s), the wall's thickness into the stair, from the floor to the
    // soffit — or, standing above the flight too, to the floor above (the tread is then cut back to its face)
    for (const side of wallSides) {
      const chain = side === 'inner' ? t.innerChain : t.outerChain;
      for (let k = 1; k < (chain?.length || 0); k++) {
        if (Math.hypot(chain[k].x - chain[k - 1].x, chain[k].y - chain[k - 1].y) < 1) continue;
        const outline = clipToConvex(foot, band(chain[k - 1], chain[k], wallThickness, inside));
        if (outline.length < 3 || polygonArea(outline) < 1) continue;
        // (never above a landing: it would close the way onto it — only under it)
        const aboveHere = wallAbove && t.type !== 'landing';
        // (a handrail on brackets needs the wall behind it: at least up to the rail's top + WALL_ABOVE_RAIL_MM — at the top
        // treads a wall "up to the floor above" ended below a rail standing the balustrade's height over them)
        const railTop = (p) => (i + 1 + along(p)) * rise + (Number(config.railingHeightMm) || 900) + WALL_ABOVE_RAIL_MM;
        const tops = aboveHere ? outline.map((p) => (railMount === 'wall' ? Math.max(aboveAt(p), railTop(p)) : aboveAt(p))) : outline.map(soffitAt);
        if (Math.max(...tops) < 1) continue;
        walls.push({ treadIndex: i, side, outline, topZ: tops, bottomZ: outline.map(() => 0), ...(aboveHere ? { above: true } : {}) });
      }
      // its handrail: on the wall's top along its middle (a low wall), or on brackets off its face (its top the
      // balustrade's height above the nose line)
      const railHere = wallAbove && t.type !== 'landing' && (railMount === 'wall' || (railMount === 'top' && aboveHeightMm));
      if (!railHere) {
        closeRail(side);
        continue;
      }
      for (let k = 1; k < (chain?.length || 0); k++) {
        const p = chain[k - 1];
        const q = chain[k];
        if (Math.hypot(q.x - p.x, q.y - p.y) < 1) continue;
        const d = unit(sub(q, p));
        let n = { x: -d.y, y: d.x };
        if (dot(sub(inside, p), n) < 0) n = { x: -n.x, y: -n.y };
        const inset = railMount === 'wall' ? wallThickness + clearance + railWidth / 2 : wallThickness / 2;
        for (const c of [p, q]) {
          const at = { x: c.x + n.x * inset, y: c.y + n.y * inset };
          // (the rail's underside: on the wall's top, or the balustrade's height above the nose line less its own height)
          const z = railMount === 'wall' ? (i + 1 + along(at)) * rise + (Number(config.railingHeightMm) || 900) - railHeight : aboveAt(at);
          const run = railRun[side] || (railRun[side] = { side, mount: railMount, points: [] });
          const prev = run.points[run.points.length - 1];
          if (!prev || Math.hypot(at.x - prev.x, at.y - prev.y) > 1) run.points.push({ ...at, z, n });
        }
      }
    }
  }
  for (const side of ['inner', 'outer']) closeRail(side);
  // ...carried on along its line wherever that line breaks off — back from where the concrete begins, and through a
  // landing that has no line on that side (a U's big landing between flights A and C: user report 2026-11-02, "the wall
  // under the landing to its end") — to the nearest wall across it: under every concrete step it passes, up to that
  // step's soffit (never above: there the stair is walked on)
  const lineOf = (t, side) => {
    const c = (side === 'inner' ? t?.innerChain : t?.outerChain) || [];
    return c.filter((q, j) => j === 0 || Math.hypot(q.x - c[j - 1].x, q.y - c[j - 1].y) >= 1);
  };
  const carry = (side, p0, dir, inside) => {
    if (!(wallSegments?.length > 0)) return;
    const reach = rayToSegments(p0, dir, wallSegments, 1);
    if (!(reach > 1 && reach < WALL_REACH_MM)) return;
    const band0 = strip(p0, { x: p0.x + dir.x * reach, y: p0.y + dir.y * reach }, wallThickness, inside);
    for (let i = fromIndex; i <= range.to; i++) {
      const soffitAt = soffitOf.get(i);
      if (!soffitAt) continue;
      const outline = clipToConvex(fullFootprint(treads[i]), band0);
      if (outline.length < 3 || polygonArea(outline) < 1) continue;
      const tops = outline.map(soffitAt);
      if (Math.max(...tops) < 1) continue;
      walls.push({ treadIndex: i, side, outline, topZ: tops, bottomZ: outline.map(() => 0), toWall: true });
    }
  };
  for (const side of wallSides) {
    for (let i = fromIndex; i <= range.to; i++) {
      const line = lineOf(treads[i], side);
      if (line.length < 2) continue;
      const inside = centroid(fullFootprint(treads[i]));
      // back: at the concrete's start, or after a tread with no line on this side
      if (i === fromIndex || lineOf(treads[i - 1], side).length < 2) carry(side, line[0], unit(sub(line[0], line[1])), inside);
      // on: before a concrete tread with no line on this side
      const next = treads[i + 1];
      if (i < range.to && next?.onConcrete && lineOf(next, side).length < 2) carry(side, line[line.length - 1], unit(sub(line[line.length - 1], line[line.length - 2])), inside);
    }
  }

  // past the last step, where the ceiling opening runs on: a piece at the floor up to the slab's edge, its soffit rising
  // to the slab's (none when the slab starts right behind the last step — the flight ends against its edge)
  const lastTread = range.to === last ? treads[last] : null;
  if (lastTread?.backEdge?.length === 2 && lastTread.outline?.length >= 3 && openingOutline?.length >= 3) {
    const inside = centroid(lastTread.outline);
    const beyond = { x: 2 * lastTread.backEdge[0].x - inside.x, y: 2 * lastTread.backEdge[0].y - inside.y };
    const a = shiftedEdge(lastTread.backEdge, rt, beyond);
    const out = unit(sub(a[0], shiftedEdge(lastTread.backEdge, rt - 1, beyond)[0]));
    const mid = { x: (a[0].x + a[1].x) / 2, y: (a[0].y + a[1].y) / 2 };
    const probe = { x: mid.x + out.x, y: mid.y + out.y };
    const depth = pointInPolygon(probe, openingOutline) ? rayToBoundary(mid, out, openingOutline) : 0;
    if (depth > 1) {
      const b = shiftedEdge(lastTread.backEdge, rt + depth, beyond);
      const outline = [a[0], a[1], b[1], b[0]];
      const from = Math.max(0, topZ(last) - plumb);
      const to = Math.max(from, slabSoffitZ(config));
      const top = rawSlabTopZ(config);
      if (top > from) blocks.push({ treadIndex: null, outline, topZ: top, bottomZ: [from, from, to, to] });
    }
  }

  // the volume (m³, information only): each block's area × its mean height
  const mean = (z) => (Array.isArray(z) ? z.reduce((x, v) => x + v, 0) / z.length : z);
  const volumeM3 = [...blocks, ...walls].reduce((s, b) => s + polygonArea(b.outline) * (mean(b.topZ) - mean(b.bottomZ)), 0) / 1e9;
  return { fromIndex, fromTreadNo: fromIndex + 1, toIndex: range.to, toTreadNo: range.to + 1, part: range.from === 0 && range.to < last ? 'lower' : 'upper', slabThicknessMm: slab, blocks, walls, volumeM3,
    capRails: capRails.map((r) => ({ ...r, widthMm: Number(config.railingHandrailWidthMm) || 40, heightMm: Number(config.railingHandrailHeightMm) || 60, shape: ['round', 'omega'].includes(config.railingHandrailShape) ? config.railingHandrailShape : 'rect' })) };
}
