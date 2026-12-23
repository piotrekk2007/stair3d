// The balustrade of the module "Schody na beton" (stage 5, extended 2026-11-05 — docs/architecture/
// CONCRETE_CLADDING_MODULE.md): its own solver (the self-supporting railingSolver.js stays untouched — the isolation
// rule). A SECTION is a line along the stair (an open side chosen per flight — `railingSides`) or round the ceiling
// opening on the floor above (the antresola — `railingAntresola`, per edge `railingAntresolaEdges`, never the exit
// edge), described by its straight plan pieces, its ground (the treads / the floor) and its handrail top
// (`railingHeightMm` over the noses, level over a landing / `railingAntresolaHeightMm` over the floor). On it:
//   - POSTS (decorative): at the ends (stairs) / at every corner and end (antresola), between them where glass panes
//     need it, the user's own (`railingPostEdits[section].added`, s along the line) less the removed ones (`.removed`,
//     by id) — none of their own with glass on the concrete's side;
//   - the INFILL (`railingInfill`): `balusters` (square / round — `balusterShape`; per tread on the stairs, evenly
//     ≤ `railingMaxClearMm` elsewhere), `glass-posts` (one pane per span between posts, clamps on the posts) or
//     `glass-side` (panes on the concrete's / slab's side face on point fixings, the handrail on the glass);
//   - the HANDRAIL from end to end.
// A WALL HANDRAIL (`wallRails`, on a walled side) is no section: a handrail on brackets off the wall (`wallRails[]`).
// Glass sizes ASSUMPTION / DO WERYFIKACJI (as the self-supporting railingGlass.js numbers). Pure.

import { buildSideRuns, runPoint, runOutward } from './sideRuns.js';
import { createDiagnostic } from '../diagnostics/diagnostic.js';
import { railingInfillOf, railingRangesOf } from './schema.js';
import { exitEdgeTest } from './openingEdges.js';

const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

export const RAILING_INFILLS = Object.freeze({ balusters: 'tralki', 'glass-posts': 'szkło między słupami', 'glass-side': 'szkło na boku betonu (rotule)', harp: 'harfa (od stopni do sufitu)', 'metal-loop': 'tralki metalowe z oczkiem' });

// The HARP (user request 2026-11-18 — „harfa”, as the self-supporting rods from the ceiling): rods from the treads (or
// beside the stair's side on a bracket each) up to the ceiling — under the slab its soffit, in the opening the upper
// floor's ceiling (`harpCeilingAboveFloorMm` over its finished floor); the antresola's from the floor to that ceiling.
// Metal tubes (`harpMaterial: 'tube'`, Ø `harpTubeDiameterMm`) or wooden balusters (`'wood'`, `balusterShape` /
// `balusterSizeMm`) — both priced per mb; evenly along the line, the clear gap ≤ `harpMaxClearMm`; no posts, no
// handrail (user decision); optionally a mounting strip `harpStripThicknessMm` × `harpStripWidthMm` on the ceiling the
// rods reach (priced per mb). Sizes ASSUMPTION / DO WERYFIKACJI. Or square tubes with LOOPS as the 'metal-loop' infill
// (`'metal-loop'`, user request 2026-12-08): `loopTubeMm`, every second rod along the line with a loop `loopWidthMm` ×
// `loopHeightMm` centred `harpLoopCentreMm` above the tread / the floor (so the loops follow the pitch) — metalBaluster.
const isHarp = (config) => config.railingInfill === 'harp';
// a plan point inside a polygon (ray casting)
function insidePolygon(poly, p) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
const harpSide = (config) => isHarp(config) && config.harpMount === 'side';
/** The harp's rod size (mm): the tube's diameter or the wooden baluster's section. */
export const harpRodSizeMm = (config) => (config.harpMaterial === 'wood' ? config.balusterSizeMm : config.harpMaterial === 'metal-loop' ? config.loopTubeMm : config.harpTubeDiameterMm);
// a side-mounted infill's line off the stair's side face / the slab's edge (glass on the side, a harp on the side)
const sideOffsetMm = (config) => (config.railingInfill === 'glass-side' ? config.glassStandoffMm + config.glassThicknessMm / 2 : config.harpSideStandoffMm + harpRodSizeMm(config) / 2);
export const GLASS_TINTS = Object.freeze({ clear: { label: 'bezbarwne', color: 0xcfe7e2, opacity: 0.3 }, optiwhite: { label: 'optiwhite', color: 0xf2f7f7, opacity: 0.22 }, grey: { label: 'grafit', color: 0x4b5258, opacity: 0.5 }, bronze: { label: 'brąz', color: 0x8a6a46, opacity: 0.45 } });

// a polyline of {s, z} → z at s (clamped to its ends)
function zAt(line, s) {
  if (s <= line[0].s) return line[0].z;
  for (let k = 1; k < line.length; k++) {
    if (s <= line[k].s) {
      const t = (s - line[k - 1].s) / (line[k].s - line[k - 1].s || 1);
      return line[k - 1].z + (line[k].z - line[k - 1].z) * t;
    }
  }
  return line[line.length - 1].z;
}

// --- the sections' lines ---------------------------------------------------------------------------------------

// a side's handrail top along s: `H` over every nose (a tread's front), level over a landing
function topOver(pieces, H) {
  const top = [];
  for (const p of pieces) {
    top.push({ s: p.s0, z: p.top + H });
    if (p.flat) top.push({ s: p.s1, z: p.top + H });
  }
  top.push({ s: pieces[pieces.length - 1].s1, z: pieces[pieces.length - 1].top + H });
  return top;
}

/**
 * The last post on the floor (`railingEndOnFloorSides`): its centre past the exit edge (mm) — `railingEndOnFloorMm`, or
 * the middle of the antresola nosing on the slab (`exitNosingDepthMm` / 2), at least half the post (never over the
 * opening).
 */
export function endPostOnFloorMm(config) {
  const own = config.railingEndOnFloorMm;
  return Math.max(config.postSizeMm / 2, own > 0 ? own : config.exitNosingDepthMm / 2);
}

// a stair side: one straight piece along the flight (s = the run's s), the ground = the tread under s. `onFloor`
// (the last flight's side ending at the exit — user request 2026-11-18, „ostatni słup na podłodze”): the line runs on
// past the exit edge onto the floor above, its end post's centre `postMm` past it, standing on the floor (on the
// antresola nosing); the handrail's pitch goes on to the exit edge (the floor's „nose”) and level to that post.
function stairLine(run, config, onFloor = null) {
  const { pieces } = run;
  const top = topOver(pieces, config.railingHeightMm);
  const s0 = pieces[0].s0;
  const sExit = pieces[pieces.length - 1].s1;
  const s1 = onFloor ? sExit + onFloor.postMm + config.postSizeMm / 2 : sExit;
  if (onFloor) {
    top[top.length - 1] = { s: sExit, z: onFloor.floorZ + config.railingHeightMm };
    top.push({ s: s1, z: onFloor.floorZ + config.railingHeightMm });
  }
  const glassSide = config.railingInfill === 'glass-side';
  // the line: on the treads `railingInsetMm` in from their ends, or (glass / a harp on the side) outside the concrete face
  const off = glassSide || harpSide(config) ? sideOffsetMm(config) : -config.railingInsetMm;
  const piece = (s) => pieces.find((p) => s >= p.s0 - 1e-6 && s <= p.s1 + 1e-6) ?? (s < s0 ? pieces[0] : pieces[pieces.length - 1]);
  return {
    id: `railing-${run.id}`,
    kind: 'stairs',
    key: run.key,
    s0,
    s1,
    at: (s) => runPoint(run, s, off),
    dirAt: () => run.frame.f,
    corners: [],
    top,
    groundAt: (s) => (onFloor && s > sExit + 1e-6 ? onFloor.floorZ : piece(s).top),
    // glass on the side: fixed to the concrete's side face under the treads (on the floor: the raw slab's top)
    baseAt: (s) => (onFloor && s > sExit + 1e-6 ? onFloor.slabZ : piece(s).concreteTop),
    // (ending on the floor: the stretch past the exit edge — no balusters per tread there, evenly as on a landing)
    ...(onFloor ? { exitS: sExit, endOnFloor: true } : {}),
    // towards the side face from the line (a side-mounted harp's brackets)
    faceDirAt: () => {
      const o = runOutward(run);
      return { x: -o.x, y: -o.y };
    },
    treads: pieces.filter((p) => !p.flat),
    flats: [...pieces.filter((p) => p.flat), ...(onFloor ? [{ s0: sExit, s1, top: onFloor.floorZ, flat: true }] : [])],
    outward: runOutward(run),
  };
}

// the antresola: the free edges of the opening, `antresolaSetbackMm` back onto the slab (glass on the side: at the edge)
function antresolaLines(built, config) {
  const opening = built.slab?.opening;
  if (!opening?.length) return [];
  // (the exit: on the last back edge's line AND over it — openingEdges.js; a U's edge over the lower flight is free,
  // user report 2026-11-18)
  const onExit = exitEdgeTest(built);
  const n = opening.length;
  const free = (k) => !onExit(opening[k], opening[(k + 1) % n]) && config.railingAntresolaEdges?.[k] !== false;
  // chains of consecutive free edges (a closed loop when every edge is free)
  const chains = [];
  const allFree = [...Array(n).keys()].every(free);
  if (allFree) chains.push([...Array(n).keys()]);
  else {
    const start = [...Array(n).keys()].find((k) => !free(k));
    let cur = null;
    for (let j = 1; j <= n; j++) {
      const k = (start + j) % n;
      if (free(k)) (cur ||= []).push(k);
      else if (cur) {
        chains.push(cur);
        cur = null;
      }
    }
    if (cur) chains.push(cur);
  }
  const floorZ = built.concrete.exit.rawSlabTopZ + config.floorFinishTopMm;
  const glassSide = config.railingInfill === 'glass-side';
  const d = glassSide || harpSide(config) ? -sideOffsetMm(config) : config.antresolaSetbackMm;
  const top = floorZ + config.railingAntresolaHeightMm;
  return chains.map((edges) => {
    const closed = edges.length === n;
    // each edge moved onto the slab (out of the CCW opening: the edge turned clockwise), corners meeting
    const lines = edges.map((k) => {
      const a = opening[k];
      const b = opening[(k + 1) % n];
      const l = dist(a, b) || 1;
      const nrm = { x: (b.y - a.y) / l, y: -(b.x - a.x) / l };
      return { a: { x: a.x + nrm.x * d, y: a.y + nrm.y * d }, b: { x: b.x + nrm.x * d, y: b.y + nrm.y * d }, nrm };
    });
    const path = closed ? [] : [lines[0].a];
    for (let k = closed ? 0 : 1; k < lines.length; k++) {
      const prev = lines[(k - 1 + lines.length) % lines.length];
      path.push(crossing(prev, lines[k]) ?? lines[k].a);
    }
    if (closed) path.push(path[0]);
    else path.push(lines[lines.length - 1].b);
    const cum = [0];
    for (let k = 1; k < path.length; k++) cum.push(cum[k - 1] + dist(path[k - 1], path[k]));
    const segAt = (s) => {
      for (let k = 1; k < path.length; k++) if (s <= cum[k] + 1e-6) return k;
      return path.length - 1;
    };
    return {
      id: `railing-antresola-e${edges[0]}`,
      kind: 'antresola',
      key: null,
      s0: 0,
      s1: cum[cum.length - 1],
      at: (s) => {
        const k = segAt(s);
        return lerp(path[k - 1], path[k], (s - cum[k - 1]) / (cum[k] - cum[k - 1] || 1));
      },
      dirAt: (s) => {
        const k = segAt(s);
        const l = dist(path[k - 1], path[k]) || 1;
        return { x: (path[k].x - path[k - 1].x) / l, y: (path[k].y - path[k - 1].y) / l };
      },
      // corners = the path's inner vertices (a closed loop: every vertex but the repeated end)
      corners: cum.slice(1, -1),
      cornerVertices: path.slice(1, -1),
      top: [{ s: 0, z: top }, { s: cum[cum.length - 1], z: top }],
      groundAt: () => floorZ,
      baseAt: () => built.concrete.exit.rawSlabTopZ,
      treads: [],
      flats: [{ s0: 0, s1: cum[cum.length - 1], top: floorZ }],
      // glass on the slab's edge hangs into the opening (the edge's outward normal reversed)
      outwardAt: (s) => {
        const t = (() => {
          const k = segAt(s);
          const l = dist(path[k - 1], path[k]) || 1;
          return { x: (path[k].x - path[k - 1].x) / l, y: (path[k].y - path[k - 1].y) / l };
        })();
        return { x: -t.y, y: t.x };
      },
      // towards the slab's edge face from the line (into the slab: the CCW path's right-hand side)
      faceDirAt: (s) => {
        const k = segAt(s);
        const l = dist(path[k - 1], path[k]) || 1;
        return { x: (path[k].y - path[k - 1].y) / l, y: -(path[k].x - path[k - 1].x) / l };
      },
      closed,
      floorZ,
    };
  });
}

// --- the harp --------------------------------------------------------------------------------------------------

// the rods' spots along a line: evenly, the clear gap ≤ harpMaxClearMm; an open line's outer rods `harpEndMm` (+ half
// the rod) in from its ends, a closed loop round without a repeated one
function harpSpots(line, d, config) {
  const L = line.s1 - line.s0;
  const pitch = config.harpMaxClearMm + d;
  if (!(L > 0)) return [];
  if (line.closed) {
    const n = Math.max(3, Math.ceil(L / pitch - 1e-9));
    return Array.from({ length: n }, (_, k) => line.s0 + (L * k) / n);
  }
  const e = Math.min(config.harpEndMm + d / 2, L / 2);
  const span = L - 2 * e;
  const gaps = Math.max(0, Math.ceil(span / pitch - 1e-9));
  if (!gaps) return [line.s0 + L / 2];
  return Array.from({ length: gaps + 1 }, (_, k) => line.s0 + e + (span * k) / gaps);
}

/**
 * The harp on one line: its rods (plan spot, bottom / top z, which ceiling), a bracket per rod when on the side, the
 * mounting strips on the ceilings (one piece per run of rods under the same ceiling). `ceiling` = {soffitZ, upperZ,
 * inOpening(p)}.
 */
function harpOf(line, config, ceiling) {
  const d = harpRodSizeMm(config);
  const side = harpSide(config);
  const strip = config.harpStrip ? config.harpStripThicknessMm : 0;
  const rods = harpSpots(line, d, config).map((s) => {
    const at = line.at(s);
    // the antresola's rods stand on the floor above: always up to its ceiling
    const upper = line.kind === 'antresola' || ceiling.inOpening(at);
    const ceilingZ = upper ? ceiling.upperZ : ceiling.soffitZ;
    const bottomZ = side ? line.baseAt(s) - config.harpSideBelowMm : line.groundAt(s);
    const topZ = ceilingZ - strip;
    return { s, at, bottomZ, topZ, lengthMm: Math.max(0, topZ - bottomZ), ceiling: upper ? 'upper' : 'soffit', ceilingZ };
  });
  // square tubes with loops: every second rod along the line with its loop (its centre over the tread / the floor)
  if (config.harpMaterial === 'metal-loop') {
    rods.forEach((r, k) => {
      const m = metalBaluster({ at: r.at, bottomZ: r.bottomZ, topZ: r.topZ, size: d }, line.dirAt(r.s), k % 2 === 1, config, { centreZ: line.groundAt(r.s) + config.harpLoopCentreMm });
      Object.assign(r, { dir: m.dir, parts: m.parts, loop: m.loop, lengthMm: r.lengthMm > 0 ? m.lengthMm : 0 });
    });
  }
  const brackets = side
    ? rods.map((r) => {
        const f = line.faceDirAt(r.s);
        const reach = config.harpSideStandoffMm + d / 2;
        return { at: r.at, face: { x: r.at.x + f.x * reach, y: r.at.y + f.y * reach }, z: r.bottomZ + config.harpSideBelowMm / 2, reachMm: reach };
      })
    : [];
  // the strips: consecutive rods under the same ceiling, from the first one − 50 mm to the last one + 50 mm along the line
  const strips = [];
  if (config.harpStrip && rods.length) {
    const over = 50;
    let group = [rods[0]];
    const flush = () => {
      const a = Math.max(line.s0, group[0].s - d / 2 - over);
      const b = Math.min(line.s1, group[group.length - 1].s + d / 2 + over);
      const ss = [a, ...(line.corners || []).filter((s) => s > a + 1e-6 && s < b - 1e-6), b];
      const z = group[0].ceilingZ;
      const points = ss.map((s) => ({ ...line.at(s), z }));
      let lengthMm = 0;
      for (let k = 1; k < points.length; k++) lengthMm += dist(points[k - 1], points[k]);
      strips.push({ points, z, thicknessMm: config.harpStripThicknessMm, widthMm: config.harpStripWidthMm, lengthMm, ceiling: group[0].ceiling });
    };
    for (const r of rods.slice(1)) {
      if (r.ceiling === group[0].ceiling) group.push(r);
      else {
        flush();
        group = [r];
      }
    }
    flush();
  }
  return {
    material: ['wood', 'metal-loop'].includes(config.harpMaterial) ? config.harpMaterial : 'tube',
    mount: side ? 'side' : 'top',
    sizeMm: d,
    shape: config.harpMaterial === 'wood' ? config.balusterShape : config.harpMaterial === 'metal-loop' ? 'square' : 'round',
    loops: rods.filter((r) => r.loop).length,
    rods,
    brackets,
    strips,
    rodsLengthMm: rods.reduce((n, r) => n + r.lengthMm, 0),
    stripLengthMm: strips.reduce((n, s) => n + s.lengthMm, 0),
  };
}

function crossing(l1, l2) {
  const r = { x: l1.b.x - l1.a.x, y: l1.b.y - l1.a.y };
  const s = { x: l2.b.x - l2.a.x, y: l2.b.y - l2.a.y };
  const den = r.x * s.y - r.y * s.x;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((l2.a.x - l1.a.x) * s.y - (l2.a.y - l1.a.y) * s.x) / den;
  return { x: l1.a.x + r.x * t, y: l1.a.y + r.y * t };
}

// --- posts, infill, handrail on a line -------------------------------------------------------------------------

// a pane's clamps: at its start (if a post stands at the stretch's start) and its end; each {s (the pane's edge),
// postFaceS (the post's face), z}
function paneClamps(pa, pb, a0, b0, posts, zsAt, config) {
  const out = [];
  const m = Math.max(1, Math.round(config.glassClampsPerSide));
  for (const [s, at, dir] of [
    [pa, a0, 1],
    [pb, b0, -1],
  ]) {
    const post = posts.find((p) => Math.abs(p.s - at) < 1e-6);
    if (!post) continue;
    // (the post's own size — a post edited thicker)
    const face = at + (dir * (post.size ?? config.postSizeMm)) / 2;
    const { lo, hi } = zsAt(s);
    for (let k = 0; k < m; k++) out.push({ s, postFaceS: face, z: lo + ((hi - lo) * (k + 1)) / (m + 1) });
  }
  return out;
}

/**
 * A metal baluster of the 'metal-loop' infill (user request 2026-11-23): a square tube `loopTubeMm` from the tread (the
 * floor) up under the handrail; with `loop` an elongated loop — a stadium, two straights joined by half circles, its
 * outer size `loopWidthMm` along the line × `loopHeightMm` (ASSUMPTION, the user's picture) — in the middle of its
 * height, in the balustrade's plane — or centred at `centreZ` (a harp's rod: over the tread, kept LOOP_MIN_STRAIGHT_MM off
 * its ends). One too short for its loop stays straight. `parts` = centre lines (plan x / y + z) for the renderer,
 * `lengthMm` = the tube's developed length.
 */
export function metalBaluster(b, dir, loop, config, { centreZ = null } = {}) {
  const t = b.size;
  const len = b.topZ - b.bottomZ;
  const W = config.loopWidthMm;
  const H = Math.min(config.loopHeightMm, len - 2 * LOOP_MIN_STRAIGHT_MM);
  const base = { ...b, dir, metal: true, loop: null, parts: [{ points: [{ ...b.at, z: b.bottomZ }, { ...b.at, z: b.topZ }], closed: false }], lengthMm: len };
  if (!loop || W <= t || H < W) return base;
  const R = (W - t) / 2;
  const ch = H - t;
  const zc = centreZ === null ? (b.bottomZ + b.topZ) / 2 : Math.min(Math.max(centreZ, b.bottomZ + LOOP_MIN_STRAIGHT_MM + H / 2), b.topZ - LOOP_MIN_STRAIGHT_MM - H / 2);
  const z0 = zc - ch / 2;
  const z1 = zc + ch / 2;
  const p = (u, z) => ({ x: b.at.x + dir.x * u, y: b.at.y + dir.y * u, z });
  // (from the left straight's foot round the bottom, up the right straight, round the top, back down the left)
  const ring = [];
  for (let k = 0; k <= LOOP_ARC_POINTS; k++) {
    const a = Math.PI + (Math.PI * k) / LOOP_ARC_POINTS;
    ring.push(p(R * Math.cos(a), z0 + R + R * Math.sin(a)));
  }
  for (let k = 0; k <= LOOP_ARC_POINTS; k++) {
    const a = (Math.PI * k) / LOOP_ARC_POINTS;
    ring.push(p(R * Math.cos(a), z1 - R + R * Math.sin(a)));
  }
  const parts = [
    { points: [{ ...b.at, z: b.bottomZ }, { ...b.at, z: z0 }], closed: false },
    { points: ring, closed: true },
    { points: [{ ...b.at, z: z1 }, { ...b.at, z: b.topZ }], closed: false },
  ];
  const lengthMm = z0 - b.bottomZ + (b.topZ - z1) + 2 * Math.PI * R + 2 * (ch - 2 * R);
  return { ...base, loop: { widthMm: W, heightMm: H, centreZ: zc }, parts, lengthMm };
}
// the straight tube left at least below and above a loop; the points of each half circle (the renderer's chords)
const LOOP_MIN_STRAIGHT_MM = 60;
const LOOP_ARC_POINTS = 10;

// what the plan needs to drag a section's ends: their points, the line as far as they may go (`axis`, with its corners),
// the ends as laid out, the step edges to snap to
function endsOf(line) {
  if (line.closed || !line.limits) return {};
  const { lo, hi } = line.limits;
  const axisS = [lo, ...(line.cornersAll || []).filter((s) => s > lo && s < hi), hi];
  return {
    ends: { start: line.at(line.s0), end: line.at(line.s1) },
    axis: axisS.map((s) => ({ s, ...line.at(s) })),
    base: line.base,
    snaps: line.snaps || [],
  };
}

function section(line, config, ceiling) {
  // a harp: only its rods (no posts, no handrail — user decision 2026-11-18)
  if (isHarp(config)) {
    const harp = harpOf(line, config, ceiling);
    const ss = [line.s0, ...(line.corners || []).filter((s) => s > line.s0 && s < line.s1), line.s1];
    return { id: line.id, kind: line.kind, key: line.key, infill: 'harp', s0: line.s0, s1: line.s1, path: ss.map((s) => ({ s, ...line.at(s) })), handrail: [], plumb: { start: false, end: false }, posts: [], removedPosts: [], balusters: [], metalBalusters: [], panes: [], fixings: 0, treadCount: line.treads.length, lengthMm: 0, harp, ...endsOf(line) };
  }
  const edits = config.railingPostEdits?.[line.id] || {};
  const removed = new Set(edits.removed || []);
  const size = config.postSizeMm;
  // a post's own edits (user request 2026-11-23, as the self-supporting Inspektor): its section, its height over the
  // handrail (0 = flush with the handrail's top), its cap — `railingPostOverrides[post id]`
  const own = (id) => config.railingPostOverrides?.[id] || {};
  // the handrail running INTO an end post, mitred (user request 2026-11-23, the user's picture: „poręcz przechodzi w słup”)
  // — a flight's first / last post: `postHandrailJoint` none | start | both the default, a post's own `mitre` over it; such
  // a post takes the handrail's width unless it has its own size
  const mitreEnd = (id) => (line.kind !== 'stairs' ? null : id === `${line.id}:start` ? 'start' : id === `${line.id}:end` ? 'end' : null);
  const mitred = (id) => {
    const end = mitreEnd(id);
    if (!end) return false;
    const o = own(id).mitre;
    return o ?? (config.postHandrailJoint === 'both' || (config.postHandrailJoint === 'start' && end === 'start'));
  };
  const sizeOfId = (id) => own(id).sizeMm ?? (mitred(id) ? config.handrailWidthMm : size);
  const sizeOf = (p) => (p ? sizeOfId(p.id) : size);
  const postAt = (s) => posts.find((p) => Math.abs(p.s - s) < 1e-6);
  const glassSide = config.railingInfill === 'glass-side';
  const glassPosts = config.railingInfill === 'glass-posts';
  // the posts' spots: ends + corners (none of their own for glass on the side), the user's
  const spots = [];
  if (!glassSide) {
    // (an end post's outer face at the line's end, whatever its own size)
    if (line.kind === 'stairs') spots.push({ id: `${line.id}:start`, s: line.s0 + sizeOfId(`${line.id}:start`) / 2 }, { id: `${line.id}:end`, s: line.s1 - sizeOfId(`${line.id}:end`) / 2 });
    else {
      if (!line.closed) spots.push({ id: `${line.id}:start`, s: line.s0 }, { id: `${line.id}:end`, s: line.s1 });
      line.corners.forEach((s, k) => spots.push({ id: `${line.id}:c${k}`, s }));
    }
  }
  for (const m of edits.added || []) if (Number.isFinite(m.s) && m.s >= line.s0 && m.s <= line.s1) spots.push({ id: `${line.id}:m-${m.id}`, s: m.s, manual: true });
  let posts = spots.filter((p) => !removed.has(p.id)).sort((a, b) => a.s - b.s);
  // glass between posts: a post wherever a span is wider than a pane allows
  if (glassPosts) {
    const out = [];
    const stops = [line.s0, ...posts.map((p) => p.s), line.s1];
    posts.forEach((p) => out.push(p));
    for (let k = 1; k < stops.length; k++) {
      const span = stops[k] - stops[k - 1];
      const parts = Math.ceil(span / (config.glassMaxWidthMm + size));
      for (let j = 1; j < parts; j++) {
        const id = `${line.id}:g${k}-${j}`;
        if (!removed.has(id)) out.push({ id, s: stops[k - 1] + (span * j) / parts });
      }
    }
    posts = out.sort((a, b) => a.s - b.s);
  }
  const topAt = (s) => zAt(line.top, s);
  const postModels = posts.map((p) => {
    const o = own(p.id);
    // (its type — user request 2026-11-24: Socha = the plinth, the flutes and the stepped cap, sochaStyle.js)
    const style = o.style ?? (config.railingStyle === 'socha' ? 'socha' : 'standard');
    return { id: p.id, s: p.s, manual: !!p.manual, edited: Object.keys(o).length > 0, at: line.at(p.s), bottomZ: line.groundAt(p.s), topZ: topAt(p.s) + (o.aboveMm ?? config.postAboveHandrailMm), aboveMm: o.aboveMm ?? config.postAboveHandrailMm, size: sizeOf(p), cap: o.cap ?? config.postCap, capHeightMm: config.postCapHeightMm, grooves: config.postGrooves, style, ...(style === 'socha' ? { socha: { baseHeightMm: config.sochaBaseHeightMm, baseExtraMm: config.sochaBaseExtraMm } } : {}) };
  });
  const clear = (s, w) => posts.every((p) => Math.abs(s - p.s) > (sizeOf(p) + w) / 2 + 1);
  // the infill
  const balusters = [];
  const panes = [];
  let fixings = 0;
  let metalBalusters = [];
  const metalLoop = config.railingInfill === 'metal-loop';
  if (config.railingInfill === 'balusters' || metalLoop) {
    const w = metalLoop ? config.loopTubeMm : config.balusterSizeMm;
    const at = (s) => ({ s, at: line.at(s), bottomZ: line.groundAt(s), topZ: topAt(s) - config.handrailHeightMm, size: w, shape: metalLoop ? 'square' : config.balusterShape });
    for (const p of line.treads) {
      const n = config.balustersPerTread;
      for (let j = 0; j < n; j++) {
        const s = p.s0 + ((j + 0.5) * (p.s1 - p.s0)) / n;
        if (s > line.s0 && s < line.s1 && clear(s, w)) balusters.push(at(s));
      }
    }
    // a landing / the antresola: evenly between the stops (posts, the piece's ends) ≤ the clear gap
    for (const f of line.flats) {
      const stops = [f.s0, ...posts.map((p) => p.s).filter((s) => s > f.s0 && s < f.s1), f.s1];
      for (let k = 1; k < stops.length; k++) {
        const a = stops[k - 1] + (postAt(stops[k - 1]) ? sizeOf(postAt(stops[k - 1])) / 2 : 0);
        const b = stops[k] - (postAt(stops[k]) ? sizeOf(postAt(stops[k])) / 2 : 0);
        const count = Math.max(0, Math.ceil((b - a) / (config.railingMaxClearMm + w)) - 1);
        for (let j = 1; j <= count; j++) balusters.push(at(a + ((b - a) * j) / (count + 1)));
      }
    }
    // metal balusters with a loop (user request 2026-11-23): the same places, a square tube, every second one along the
    // line with an elongated loop in its middle — kept apart from the wooden `balusters` (not joinery, own prices)
    if (metalLoop) {
      metalBalusters = balusters.sort((p, q) => p.s - q.s).map((b, k) => metalBaluster(b, line.dirAt(b.s), k % 2 === 1, config));
      balusters.length = 0;
    }
  } else {
    // glass: panes along the line, each a polygon in its own vertical plane (straight pieces only — a pane never turns
    // a corner)
    const cuts = [line.s0, ...(glassSide ? [] : posts.map((p) => p.s)), ...line.corners, line.s1].sort((a, b) => a - b).filter((s, k, all) => k === 0 || s - all[k - 1] > 1);
    for (let k = 1; k < cuts.length; k++) {
      let a = cuts[k - 1];
      let b = cuts[k];
      if (!glassSide) {
        if (postAt(a)) a += sizeOf(postAt(a)) / 2;
        if (postAt(b)) b -= sizeOf(postAt(b)) / 2;
        a += config.glassGapMm;
        b -= config.glassGapMm;
      }
      // glass on the side: the stretch split into equal panes ≤ the pane width, a gap between them
      const parts = glassSide ? Math.max(1, Math.ceil((b - a) / config.glassMaxWidthMm)) : 1;
      // (the stretch's own ends before the gaps: where its posts' faces are)
      const a0 = cuts[k - 1];
      const b0 = cuts[k];
      for (let j = 0; j < parts; j++) {
        const pa = a + ((b - a) * j) / parts + (glassSide && j > 0 ? config.glassGapMm / 2 : 0);
        const pb = a + ((b - a) * (j + 1)) / parts - (glassSide && j < parts - 1 ? config.glassGapMm / 2 : 0);
        if (pb - pa < 50) continue;
        // the pane's top under the handrail, its bottom over the noses (between posts) or down the concrete's side
        const ss = [pa, ...line.top.map((q) => q.s).filter((s) => s > pa && s < pb), pb];
        const topLine = ss.map((s) => ({ s, z: topAt(s) - config.handrailHeightMm - (glassSide ? 0 : config.glassTopGapMm) }));
        const bottomLine = ss.map((s) => ({ s, z: glassSide ? line.baseAt(s) - config.glassOverlapMm : topAt(s) - (line.kind === 'stairs' ? config.railingHeightMm : config.railingAntresolaHeightMm) + config.glassBottomGapMm }));
        const mid = (pa + pb) / 2;
        const dir = line.dirAt(mid);
        // the plane: through the line at s = 0 of this pane's straight piece
        const origin = { x: line.at(pa).x - dir.x * pa, y: line.at(pa).y - dir.y * pa };
        const nrm = { x: -dir.y, y: dir.x };
        const zs = [...topLine, ...bottomLine].map((q) => q.z);
        panes.push({
          polygon: [...bottomLine, ...[...topLine].reverse()],
          origin: { x: origin.x - nrm.x * (config.glassThicknessMm / 2), y: origin.y - nrm.y * (config.glassThicknessMm / 2) },
          dir,
          normal: nrm,
          thicknessMm: config.glassThicknessMm,
          widthMm: pb - pa,
          heightMm: Math.max(...zs) - Math.min(...zs),
          // the rectangle it is cut from (priced per m²)
          blankAreaM2: ((pb - pa) * (Math.max(...zs) - Math.min(...zs))) / 1e6,
          // glass between posts: the metal CLAMPS holding it (user request 2026-11-05, as the self-supporting
          // railingGlass.js clamps): always on the post — at both edges of the pane where a post stands, each from the
          // post's face over the pane's edge, `glassClampsPerSide` spread evenly over the pane's height there
          clamps: glassSide ? [] : paneClamps(pa, pb, a0, b0, posts.map((p) => ({ ...p, size: sizeOf(p) })), (s) => ({ lo: zAt(bottomLine, s), hi: zAt(topLine, s) }), config),
        });
        fixings += glassSide ? config.glassFixingsPerPane : panes[panes.length - 1].clamps.length;
      }
    }
  }
  // the handrail: at its top, its centre line half its height lower; on the glass with glass on the side. It stops AT an
  // end post — its face towards the run (user report 2026-11-13: it ran on through the post to its far face, and its
  // square end stuck out past it on the pitch; the renderer cuts that end plumb, `plumb`)
  const startPost = line.closed ? null : posts.find((p) => p.s - line.s0 <= sizeOf(p) + 1e-6);
  const endPost = line.closed ? null : [...posts].reverse().find((p) => line.s1 - p.s <= sizeOf(p) + 1e-6);
  // (a mitred end post: the handrail runs on to its OUTER face, both cut along one mitre — below)
  const mitreStart = startPost && mitred(startPost.id) ? startPost : null;
  const mitreEndPost = endPost && endPost !== startPost && mitred(endPost.id) ? endPost : null;
  let h0 = startPost ? startPost.s + ((mitreStart ? -1 : 1) * sizeOf(startPost)) / 2 : line.s0;
  let h1 = endPost && endPost !== startPost ? endPost.s - ((mitreEndPost ? -1 : 1) * sizeOf(endPost)) / 2 : line.s1;
  if (h1 - h0 < 1) [h0, h1] = [line.s0, line.s1];
  const stops = (a, b) => [a, ...line.top.map((q) => q.s).filter((s) => s > a && s < b), ...line.corners.filter((s) => s > a && s < b), b].sort((x, y) => x - y).filter((s, k, all) => k === 0 || s - all[k - 1] > 1e-6);
  const ss = stops(line.s0, line.s1);
  const handrail = stops(h0, h1).map((s) => ({ ...line.at(s), z: topAt(s) - config.handrailHeightMm / 2 }));
  // the mitre: through the handrail's top edge on the post's outer face and its bottom edge on the post's inner face,
  // across the line — the handrail's end and the post's top both cut along it (the renderer's `cuts`)
  const cuts = { start: null, end: null };
  const mitreAt = (post, end) => {
    if (!post || handrail.length < 2) return;
    const [c0, c1] = end === 'start' ? [handrail[0], handrail[1]] : [handrail[handrail.length - 1], handrail[handrail.length - 2]];
    const d = sizeOf(post);
    const sgn = end === 'start' ? 1 : -1;
    const run = Math.hypot(c1.x - c0.x, c1.y - c0.y);
    if (run < 1e-6) return;
    const tan = (c1.z - c0.z) / run; // rising away from this end (> 0 at the start, < 0 at the top end)
    const halfV = config.handrailHeightMm / 2 / Math.cos(Math.atan(tan));
    const sOuter = end === 'start' ? h0 : h1;
    const sInner = sOuter + sgn * d;
    const outer = { ...line.at(sOuter), z: c0.z + halfV };
    const inner = { ...line.at(sInner), z: c0.z + d * tan - halfV };
    const dir = line.dirAt(post.s);
    const across = { x: -dir.y, y: dir.x, z: 0 };
    const e = { x: inner.x - outer.x, y: inner.y - outer.y, z: inner.z - outer.z };
    // (the plane's normal = e × across, turned towards the handrail)
    let n = { x: e.y * across.z - e.z * across.y, y: e.z * across.x - e.x * across.z, z: e.x * across.y - e.y * across.x };
    if ((c1.x - c0.x) * n.x + (c1.y - c0.y) * n.y + (c1.z - c0.z) * n.z < 0) n = { x: -n.x, y: -n.y, z: -n.z };
    cuts[end] = { point: outer, normal: n };
    // the post: its side outline in the line's plane (s from its outer face), the top along the mitre
    const m = postModels.find((p) => p.id === post.id);
    const bottom = m.bottomZ;
    const polygon = end === 'start'
      ? [{ s: 0, z: bottom }, { s: d, z: bottom }, { s: d, z: inner.z }, { s: 0, z: outer.z }]
      : [{ s: -d, z: bottom }, { s: 0, z: bottom }, { s: 0, z: outer.z }, { s: -d, z: inner.z }];
    const at = line.at(sOuter);
    const nrm = { x: -dir.y, y: dir.x };
    Object.assign(m, { topZ: outer.z, aboveMm: 0, cap: 'none', grooves: 0, mitre: { end, polygon, dir, normal: nrm, origin: { x: at.x - (nrm.x * d) / 2, y: at.y - (nrm.y * d) / 2 }, thicknessMm: d } });
  };
  mitreAt(mitreStart, 'start');
  mitreAt(mitreEndPost, 'end');
  let length = 0;
  for (let k = 1; k < handrail.length; k++) length += Math.hypot(handrail[k].x - handrail[k - 1].x, handrail[k].y - handrail[k - 1].y, handrail[k].z - handrail[k - 1].z);
  return {
    id: line.id,
    kind: line.kind,
    key: line.key,
    infill: config.railingInfill,
    s0: line.s0,
    s1: line.s1,
    // the plan line for the editor (posts added / removed by s along it)
    path: ss.map((s) => ({ s, ...line.at(s) })),
    ...endsOf(line),
    handrail,
    // the handrail's ends at a post: cut plumb (flush with the post's face)
    plumb: { start: !mitreStart && h0 > line.s0 + 1e-6, end: !mitreEndPost && h1 < line.s1 - 1e-6 },
    // ...or mitred into a post (a plane: a point + its normal, plan x / y + z)
    cuts,
    // the handrail's section: the Socha balustrade's stepped profile (sochaStyle.js), the omega
    // (omegaHandrail.js) or a plain rectangle
    handrailProfile: config.railingStyle === 'socha' ? { kind: 'socha', bottomWidthMm: config.sochaBottomWidthMm, topHeightMm: config.sochaTopHeightMm } : plainHandrailProfile(config),
    posts: postModels,
    removedPosts: spots.filter((p) => removed.has(p.id)).map((p) => ({ id: p.id, s: p.s, at: line.at(p.s) })),
    balusters,
    metalBalusters,
    panes,
    fixings,
    treadCount: line.treads.length,
    lengthMm: length,
  };
}

// --- the wall handrail (user request 2026-11-05) ----------------------------------------------------------------

// a handrail's section outside the Socha profile: the omega (geometry/omegaHandrail.js, user request 2026-12-23) or a
// plain rectangle; a wall handrail beside a Socha balustrade stays plain
const plainHandrailProfile = (config) => ({ kind: config.handrailShape === 'omega' && config.railingStyle !== 'socha' ? 'omega' : 'rect' });

/**
 * A handrail on brackets along a walled side (`wallRails[flight][side]`): its top `wallRailHeightMm` over the noses
 * (level over a landing), its axis `wallRailClearanceMm` + half its width off the wall's face (= the concrete's side
 * edge), over the side's whole length; optionally returned into the wall at both ends (`wallRailReturn`). Brackets
 * evenly ≤ `wallRailBracketSpacingMm` apart, the outer ones `wallRailBracketEndMm` in from the ends (at least two).
 * A wall "above the steps" lower than the handrail (+ 50 mm for the bracket) carries none — WARNING CLAD-WALL-RAIL-LOW.
 */
/** A walled run's wall handrail edits (`wallRailEdits[run.id]`, user request 2026-11-13) with the defaults. */
export function wallRailEditOf(config, run) {
  const e = config.wallRailEdits?.[run.id] || {};
  return {
    on: typeof e.on === 'boolean' ? e.on : !!config.wallRails?.[run.key.flight]?.[run.key.side],
    fromMm: e.fromMm || 0,
    toMm: e.toMm || 0,
    heightMm: e.heightMm ?? config.wallRailHeightMm,
    return: typeof e.return === 'boolean' ? e.return : !!config.wallRailReturn,
  };
}

/** A walled run's name for the lists: „bieg 1 P, stopnie 3–9” (numbers as on the plan, a landing „P10”). */
export function wallRunLabel(run) {
  const nums = run.pieces.map((p) => `${p.flat ? 'P' : ''}${p.element.index + 1}`);
  const range = nums.length > 1 ? `${nums[0]}–${nums.at(-1)}` : nums[0] || '';
  const what = run.pieces.every((p) => p.flat) ? 'podest' : run.pieces.length > 1 ? 'stopnie' : 'stopień';
  return `bieg ${run.key.flight + 1} ${run.key.side === 'left' ? 'L' : 'P'}${range ? `, ${what} ${range}` : ''}`;
}

/** The least length of a wall handrail cut back by hand (mm). */
export const WALL_RAIL_MIN_MM = 200;

function wallRail(run, config) {
  const { pieces } = run;
  const id = `wall-rail-${run.id}`;
  const edit = wallRailEditOf(config, run);
  const top = topOver(pieces, edit.heightMm);
  const off = -(config.wallRailClearanceMm + config.handrailWidthMm / 2);
  // the run's own extent and the rail's — cut back from either end by hand (dragged on the plan, mode „▮ Słupy”)
  const runS0 = pieces[0].s0;
  const runS1 = pieces[pieces.length - 1].s1;
  const len = runS1 - runS0;
  const from = Math.max(0, Math.min(edit.fromMm, len - WALL_RAIL_MIN_MM));
  const to = Math.max(0, Math.min(edit.toMm, len - WALL_RAIL_MIN_MM - from));
  const s0 = runS0 + from;
  const s1 = runS1 - to;
  const zc = (s) => zAt(top, s) - config.handrailHeightMm / 2;
  const ss = [s0, ...top.map((q) => q.s).filter((s) => s > s0 + 1e-6 && s < s1 - 1e-6), s1];
  let handrail = ss.map((s) => ({ ...runPoint(run, s, off), z: zc(s) }));
  if (edit.return) handrail = [{ ...runPoint(run, s0, 0), z: zc(s0) }, ...handrail, { ...runPoint(run, s1, 0), z: zc(s1) }];
  const a = s0 + config.wallRailBracketEndMm;
  const b = s1 - config.wallRailBracketEndMm;
  const count = Math.max(2, Math.ceil((b - a) / config.wallRailBracketSpacingMm - 1e-9) + 1);
  const spots = b - a <= 1 ? [(s0 + s1) / 2] : Array.from({ length: count }, (_, k) => a + ((b - a) * k) / (count - 1));
  const brackets = spots.map((s) => ({ s, wall: runPoint(run, s, 0), rail: runPoint(run, s, off), z: zc(s) - config.handrailHeightMm / 2 }));
  let lengthMm = 0;
  for (let k = 1; k < handrail.length; k++) lengthMm += Math.hypot(handrail[k].x - handrail[k - 1].x, handrail[k].y - handrail[k - 1].y, handrail[k].z - handrail[k - 1].z);
  const treadCount = pieces.filter((p) => !p.flat && p.s1 > s0 + 1 && p.s0 < s1 - 1).length;
  return { id, runId: run.id, label: wallRunLabel(run), kind: 'wall', key: run.key, handrail, handrailProfile: plainHandrailProfile(config), brackets, lengthMm, treadCount, outward: runOutward(run), s0, s1, runS0, runS1, fromMm: from, toMm: to, heightMm: edit.heightMm, return: edit.return, ends: { start: runPoint(run, s0, off), end: runPoint(run, s1, off) } };
}

// --- the handrail cut back / lengthened at its ends ---------------------------------------------------------------
//
// User request 2026-12-03 (as the self-supporting module's moved ends): on the plan („▮ Słupy”) a section's end is
// dragged along its line — `railingEndEdits[section id] = {fromMm, toMm}`: how much shorter at its start / end (mm; a
// negative number = longer), within the whole flight side (onto the steps before / past its range, on to the exit) or
// the antresola's line (a closed loop has no ends). The end post moves with the end.
export const RAILING_MIN_SECTION_MM = 200;
const clampS = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
/** A section's own end edits, numbers (0 = as laid out). */
export function railingEndEditOf(config, id) {
  const e = config.railingEndEdits?.[id] || {};
  return { fromMm: Number(e.fromMm) || 0, toMm: Number(e.toMm) || 0 };
}
// the line's window [s0, s1] with what lies outside it dropped (the treads, the landings' flats and the corners only
// inside it); `limits` = how far the ends may go, `base` = the ends as laid out (what the edits count from)
function trimmedLine(line, s0, s1, base, limits) {
  return {
    ...line,
    s0,
    s1,
    base,
    limits,
    cornersAll: line.corners || [],
    corners: (line.corners || []).filter((s) => s > s0 + 1e-6 && s < s1 - 1e-6),
    treads: (line.treads || []).filter((p) => p.s1 > s0 + 1 && p.s0 < s1 - 1),
    flats: (line.flats || []).map((f) => ({ ...f, s0: Math.max(f.s0, s0), s1: Math.min(f.s1, s1) })).filter((f) => f.s1 - f.s0 > 1),
  };
}
function endWindow(base, edit, limits) {
  let s0 = clampS(base.s0 + edit.fromMm, limits.lo, limits.hi);
  let s1 = clampS(base.s1 - edit.toMm, limits.lo, limits.hi);
  if (s1 - s0 < RAILING_MIN_SECTION_MM) {
    if (edit.toMm !== 0) s1 = Math.min(limits.hi, s0 + RAILING_MIN_SECTION_MM);
    else s0 = Math.max(limits.lo, s1 - RAILING_MIN_SECTION_MM);
  }
  return { s0, s1 };
}

/** @returns {{sections: object[], wallRails: object[], diagnostics: object[]}} */
export function buildBalustrade(built, config) {
  const lines = [];
  const wallRails = [];
  const wallRailSpots = [];
  const diagnostics = [];
  // each section its own infill (user request 2026-11-18 — schema.js railingInfillOf): the line and the section read
  // `railingInfill` off their own copy of the config
  const withInfill = (infill) => (infill === config.railingInfill ? config : { ...config, railingInfill: infill });
  for (const run of buildSideRuns(built.concrete, config)) {
    if (!run.pieces.length) continue;
    // a U landing's back edge (sideRuns.js `end`) shares the incoming flight's side key, but a handrail / balustrade
    // set for that flight's side is not meant for it (user report 2026-11-06: a wall handrail appeared along the end
    // wall) — only the skirting and the cover stringer follow it there
    if (run.end) continue;
    if (run.walled) {
      const edit = wallRailEditOf(config, run);
      if (!edit.on) {
        // (a walled stretch without one: offered on the plan — a click puts one there)
        const off = -(config.wallRailClearanceMm + config.handrailWidthMm / 2);
        wallRailSpots.push({ runId: run.id, label: wallRunLabel(run), key: run.key, a: runPoint(run, run.pieces[0].s0, off), b: runPoint(run, run.pieces.at(-1).s1, off) });
        continue;
      }
      const w = run.wall;
      const need = edit.heightMm + 50;
      if ((w?.type === 'low' || w?.type === 'above') && w.heightAboveMm > 0 && w.heightAboveMm < need) {
        diagnostics.push(createDiagnostic({ ruleId: 'CLAD-WALL-RAIL-LOW', severity: 'WARNING', elementType: 'railing', elementId: `wall-rail-${run.id}`, parameter: 'heightAboveMm', value: w.heightAboveMm, expected: `>= ${need}`, unit: 'mm', message: `Bieg ${run.key.flight + 1}, strona ${run.key.side === 'left' ? 'lewa' : 'prawa'}: ściana ma tylko ${w.heightAboveMm} mm nad noskami — poręcz przyścienna (${edit.heightMm} mm + uchwyt) się na niej nie zmieści. Podnieś ścianę albo daj balustradę.` }));
        continue;
      }
      wallRails.push(wallRail(run, config));
      continue;
    }
    if (!config.railingSides?.[run.key.flight]?.[run.key.side]) continue;
    const cfg = withInfill(railingInfillOf(config, run.key));
    // only the steps of the side's ranges (user requests 2026-11-18 — a harp on steps 1–6 only — and 2026-11-23 — a
    // straight flight with a landing: 1–9, then 11 to the end): numbers as on the plan, one section per range (the
    // first keeps the side's id, so its post edits stay)
    railingRangesOf(config, run.key).forEach(({ from, to }, k) => {
      const pieces = run.pieces.filter((p) => (from === null || p.element.index + 1 >= from) && (to === null || p.element.index + 1 <= to));
      if (!pieces.length) return;
      // the last flight's side reaching the exit: optionally on past it, its last post on the floor above (user request
      // 2026-11-18 — as built in reality, the newel on the antresola nosing)
      const lastOf = (ps) => ps[ps.length - 1].element === built.concrete.elements.at(-1) && !ps[ps.length - 1].flat;
      const floorOf = (ps) => (lastOf(ps) && config.railingEndOnFloorSides?.[run.key.flight]?.[run.key.side] ? { postMm: endPostOnFloorMm(config), floorZ: built.concrete.exit.rawSlabTopZ + config.floorFinishTopMm, slabZ: built.concrete.exit.rawSlabTopZ } : null);
      const lineOf = (ps) => stairLine(ps.length === run.pieces.length ? run : { ...run, pieces: ps }, cfg, floorOf(ps));
      const laid = lineOf(pieces);
      const id = k === 0 ? laid.id : `${laid.id}-r${k + 1}`;
      // (the ends dragged on the plan: within the whole side — the line rebuilt over the pieces it then covers)
      const all = lineOf(run.pieces);
      const limits = { lo: all.s0, hi: all.s1 };
      const base = { s0: laid.s0, s1: laid.s1 };
      const edit = railingEndEditOf(config, id);
      const win = endWindow(base, edit, limits);
      const covers = run.pieces.filter((p) => p.s1 > win.s0 + 1e-6 && p.s0 < win.s1 - 1e-6);
      const line = win.s0 < base.s0 - 1e-6 || win.s1 > base.s1 + 1e-6 ? lineOf(covers.length ? covers : pieces) : laid;
      lines.push({ ...trimmedLine(line, win.s0, win.s1, base, limits), id, cfg, snaps: run.pieces.flatMap((p) => [p.s0, p.s1]) });
    });
  }
  if (config.railingAntresola) {
    const cfg = withInfill(railingInfillOf(config, 'antresola'));
    lines.push(
      ...antresolaLines(built, cfg).map((l) => {
        if (l.closed) return { ...l, cfg };
        const base = { s0: l.s0, s1: l.s1 };
        const win = endWindow(base, railingEndEditOf(config, l.id), { lo: l.s0, hi: l.s1 });
        return { ...trimmedLine(l, win.s0, win.s1, base, { lo: l.s0, hi: l.s1 }), cfg, snaps: [0, ...l.corners, l.s1] };
      })
    );
  }
  // the ceilings a harp reaches: the slab's soffit, in its opening the upper floor's ceiling
  const rawTop = built.concrete.exit.rawSlabTopZ;
  const opening = built.slab?.opening || [];
  const ceiling = {
    soffitZ: built.slab?.bottomZ ?? rawTop - config.slabThicknessMm,
    upperZ: (built.slab?.finishTopZ ?? rawTop + config.floorFinishTopMm) + config.harpCeilingAboveFloorMm,
    inOpening: (p) => opening.length >= 3 && insidePolygon(opening, p),
  };
  return { sections: lines.map((l) => section(l, l.cfg || config, ceiling)), wallRails, wallRailSpots, diagnostics };
}

/** The nearest point of a section's line to a plan point → its s (for adding a post on the plan). */
export function sNearest(section, p) {
  let best = null;
  for (let k = 1; k < section.path.length; k++) {
    const a = section.path[k - 1];
    const b = section.path[k];
    const l2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / l2));
    const q = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    if (!best || d < best.d) best = { d, s: a.s + (b.s - a.s) * t };
  }
  return best;
}
