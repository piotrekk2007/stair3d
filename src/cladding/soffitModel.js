// The concrete's UNDERSIDE („Schody na beton”, user request 2026-12-29: „przy zabiegach płyta robi się ząbkowana, a w
// większości przypadków od spodu beton jest gładki”) — one smooth surface under the whole stair, the ONE place of the
// rule; read by the 3D, the walls under / above the flight, the cover stringers and the linked floor's headroom. Pure.
//
// - A flight of steps: one straight plane per run of steps, parallel to the line through the back corners the steps
//   stand in (the tread below at every riser), the slab's thickness (square to the pitch) under the lowest of them — so
//   steps measured a few mm uneven do not make the underside uneven.
// - A winder zone: twisted. At every edge between two winders the slab's plumb thickness under the lower one; between
//   two edges in proportion to the distance to each (a ruled surface — level along every ray between the two edges), so
//   the neighbours meet at one height; at the zone's ends the flights' own heights.
// - A landing: level, the slab's thickness under it. A flight coming up to it runs on under it until it meets that
//   level (the fold: `wedges`); a flight leaving it starts level and folds where its plane comes out of the landing's.
// - Never below the raw floor (z = 0).

import { dropSlits } from './claddingModel.js';

const EPS = 1e-6;
// a winder's underside drawn in slices of at most this turn (the drawing's fineness only)
const SLICE_DEG = 4;
const SLOPE_MM = 4;

const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const along = (frame, p) => (p.x - frame.o.x) * frame.f.x + (p.y - frame.o.y) * frame.f.y;
const across = (frame, p) => (p.x - frame.o.x) * frame.r.x + (p.y - frame.o.y) * frame.r.y;
const framePoint = (frame, u, v) => ({ x: frame.o.x + frame.r.x * u + frame.f.x * v, y: frame.o.y + frame.r.y * u + frame.f.y * v });
const longest = (edges) => edges.reduce((best, e) => (!best || dist(e.a, e.b) > dist(best.a, best.b) ? e : best), null);

// a CCW polygon's edge → how far inside of its line a point lies
function inward(edge) {
  const l = dist(edge.a, edge.b) || 1;
  const n = { x: -(edge.b.y - edge.a.y) / l, y: (edge.b.x - edge.a.x) / l };
  return (p) => (p.x - edge.a.x) * n.x + (p.y - edge.a.y) * n.y;
}

// the height at a share k of the way from the front line to the back line
function heightAt(knots, k) {
  if (k <= knots[0].k) return knots[0].z;
  for (let j = 1; j < knots.length; j++) if (k <= knots[j].k + EPS) return knots[j - 1].z + ((knots[j].z - knots[j - 1].z) * (k - knots[j - 1].k)) / (knots[j].k - knots[j - 1].k || 1);
  return knots.at(-1).z;
}

// the polygon's part where side(p) ≥ 0
function clipBy(pts, side) {
  const out = [];
  pts.forEach((p, j) => {
    const q = pts[(j + 1) % pts.length];
    const sp = side(p);
    const sq = side(q);
    if (sp >= -EPS) out.push(p);
    if ((sp > EPS && sq < -EPS) || (sp < -EPS && sq > EPS)) {
      const t = sp / (sp - sq);
      out.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
    }
  });
  return out.filter((p, j, all) => dist(p, all[(j + 1) % all.length]) > 1e-4);
}

// a winder's point at the dusza (its front and back lines through one point — the underside stands upright there, from
// the one height to the other) blunted by POINT_MM, so the underside has a height at every point of its outline
const POINT_MM = 1;
function bluntPoint(outline, dF, dB) {
  return outline.flatMap((p, j) => {
    if (Math.abs(dF(p)) + Math.abs(dB(p)) > 0.1) return [p];
    const to = (q) => ({ x: p.x + ((q.x - p.x) * POINT_MM) / (dist(p, q) || 1), y: p.y + ((q.y - p.y) * POINT_MM) / (dist(p, q) || 1) });
    return [to(outline[(j - 1 + outline.length) % outline.length]), to(outline[(j + 1) % outline.length])];
  });
}

/**
 * One element's underside: `dF` / `dB` = the distances to its front and back lines, `knots` [{k, z}] the heights by the
 * share k = dF / (dF + dB), `cuts` the shares it is sliced at.
 */
function surface(outline, dF, dB, knots, cuts) {
  const share = (p) => {
    const f = Math.max(0, dF(p));
    const b = Math.max(0, dB(p));
    return f + b > 1e-3 ? clamp01(f / (f + b)) : null; // (null: the point both lines pass through)
  };
  const at = (p) => Math.max(0, heightAt(knots, share(p) ?? 0.5));
  // (where the share is c: dF·(1 − c) − dB·c = 0 — a straight line through the point the two lines meet at)
  const past = (c) => (p) => dF(p) * (1 - c) - dB(p) * c;
  const bounds = [null, ...cuts, null];
  const slices = [];
  for (let j = 0; j < bounds.length - 1; j++) {
    const lo = bounds[j];
    const hi = bounds[j + 1];
    let pts = outline;
    if (lo !== null) pts = clipBy(pts, past(lo));
    if (hi !== null) pts = clipBy(pts, (p) => -past(hi)(p));
    if (pts.length < 3) continue;
    const mid = ((lo ?? 0) + (hi ?? 1)) / 2;
    const z = pts.map((p) => Math.max(0, heightAt(knots, share(p) ?? mid)));
    const on = (p, c) => c !== null && (share(p) === null || Math.abs(past(c)(p)) < 1e-3);
    // `open[j]` = the edge from point j is a side of the element, not a cut between two slices
    const open = pts.map((p, i) => {
      const q = pts[(i + 1) % pts.length];
      return !(on(p, lo) && on(q, lo)) && !(on(p, hi) && on(q, hi));
    });
    // the underside's slope at every point (dz/dx, dz/dy) from the surface itself — for the shading
    const slopes = pts.map((p) => {
      const c = pts.reduce((s, q) => ({ x: s.x + q.x / pts.length, y: s.y + q.y / pts.length }), { x: 0, y: 0 });
      const l = dist(p, c) || 1;
      // (a little inside the slice, so a fold's own slice answers)
      const q = { x: p.x + ((c.x - p.x) * SLOPE_MM) / l, y: p.y + ((c.y - p.y) * SLOPE_MM) / l };
      const h = SLOPE_MM / 4;
      return { x: (at({ x: q.x + h, y: q.y }) - at({ x: q.x - h, y: q.y })) / (2 * h), y: (at({ x: q.x, y: q.y + h }) - at({ x: q.x, y: q.y - h })) / (2 * h) };
    });
    slices.push({ outline: pts, z, open, slopes });
  }
  /** The underside along a straight stretch p → q of the element's edge: [{t: 0..1, z}], t rising. */
  const line = (p, q) => {
    const m = (t) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
    // (an end at the point both lines pass through: the height it is come to along this stretch)
    const end = (t, inner) => ({ t, z: share(m(t)) === null ? at(m(inner)) : at(m(t)) });
    const inside = cuts
      .map((c) => {
        const sp = past(c)(p);
        const sq = past(c)(q);
        return Math.abs(sp - sq) > EPS ? sp / (sp - sq) : -1;
      })
      .filter((t) => t > 1e-4 && t < 1 - 1e-4)
      .sort((a, b) => a - b);
    return [end(0, 1e-3), ...inside.map((t) => ({ t, z: at(m(t)) })), end(1, 1 - 1e-3)];
  };
  return { slices, at, line, minZ: Math.min(...slices.flatMap((s) => s.z)) };
}

/**
 * @returns {{of: (index) => {slices: {outline, z, open, slopes}[], at(p), line(p, q), minZ}, wedges: {index, outline, bottomZ, topZ}[]}}
 *   `of(e.index)` = the element's underside; a wedge = the flight's slab running on under the landing `index`
 */
export function buildSoffit(concrete, slabMm) {
  const els = concrete.elements;
  const below = (i) => (i > 0 ? els[i - 1].topZ : 0); // (els[i].bottomZ)
  const level = (i) => els[i].topZ - slabMm; // a landing's underside
  // the steps in runs: consecutive ones of one flight
  const runOf = new Map();
  for (let i = 0; i < els.length; ) {
    if (els[i].kind !== 'step') {
      i += 1;
      continue;
    }
    let j = i;
    while (els[j + 1]?.kind === 'step' && els[j + 1].flight === els[i].flight) j += 1;
    // the corners the steps stand in: the element below at every riser (not the raw floor — the slab ends on it)
    const corners = [];
    for (let k = i; k <= j; k++) if (k > 0) corners.push({ v: els[k].v0, z: below(k) });
    corners.push({ v: els[j].v1, z: els[j].topZ });
    const a = corners[0];
    const b = corners.at(-1);
    const slope = corners.length > 1 ? (b.z - a.z) / (b.v - a.v) : els[i].riseMm / els[i].goingMm;
    const plumb = slabMm * Math.hypot(1, slope);
    const base = Math.min(...corners.map((c) => c.z - slope * c.v)) - plumb;
    const run = { slope, plumb, zAt: (v) => base + slope * v };
    for (let k = i; k <= j; k++) runOf.set(k, run);
    i = j + 1;
  }
  // a winder zone's slope on its walkline and its plumb thickness
  const zoneOf = new Map();
  for (const e of els) {
    if (e.kind !== 'winder' || zoneOf.has(e.zone)) continue;
    const all = els.filter((x) => x.kind === 'winder' && x.zone === e.zone);
    const going = all.reduce((s, x) => s + (x.walkGoingMm > 0 ? x.walkGoingMm : 250), 0);
    const slope = all.reduce((s, x) => s + x.riseMm, 0) / going;
    zoneOf.set(e.zone, { slope, plumb: slabMm * Math.hypot(1, slope) });
  }
  // the height at a winder's front line = at the back line of what is below it
  const winderLine = (i) => {
    const prev = els[i - 1];
    const next = els[i];
    if (prev?.kind === 'step') return runOf.get(i - 1).zAt(prev.v1);
    if (next?.kind === 'step') return runOf.get(i).zAt(next.v0);
    if (prev?.kind === 'landing') return level(i - 1);
    const plumbs = [prev, next].filter((e) => e?.kind === 'winder').map((e) => zoneOf.get(e.zone).plumb);
    return below(i) - plumbs.reduce((s, x) => s + x, 0) / plumbs.length;
  };

  const surfaces = new Map();
  const wedges = [];
  els.forEach((e, i) => {
    if (e.kind === 'step') {
      const run = runOf.get(i);
      const z0 = run.zAt(e.v0);
      const z1 = run.zAt(e.v1);
      let knots = [{ k: 0, z: z0 }, { k: 1, z: z1 }];
      // leaving a landing: its level underside until the flight's plane comes out of it
      if (els[i - 1]?.kind === 'landing' && z0 < level(i - 1) - EPS) {
        const L = level(i - 1);
        const k = (L - z0) / (z1 - z0);
        knots = k < 1 ? [{ k: 0, z: L }, { k, z: L }, { k: 1, z: z1 }] : [{ k: 0, z: L }, { k: 1, z: z1 }];
      }
      // (where the plane goes into the raw floor: a fold of its own, else the step would sag to its corner)
      const floor = knots.findIndex((x, j) => j > 0 && knots[j - 1].z < -EPS && x.z > EPS);
      if (floor > 0) {
        const p = knots[floor - 1];
        const q = knots[floor];
        knots.splice(floor, 0, { k: p.k + ((q.k - p.k) * -p.z) / (q.z - p.z), z: 0 });
      }
      surfaces.set(e.index, surface(e.outline, (p) => along(e.frame, p) - e.v0, (p) => e.v1 - along(e.frame, p), knots, knots.slice(1, -1).map((x) => x.k)));
      return;
    }
    if (e.kind === 'winder') {
      const edges = dropSlits(e.edges);
      const front = longest(edges.filter((x) => x.role === 'front'));
      const back = longest(edges.filter((x) => x.role === 'back'));
      const knots = [{ k: 0, z: winderLine(i) }, { k: 1, z: els[i + 1] ? winderLine(i + 1) : e.topZ - zoneOf.get(e.zone).plumb }];
      if (!front || !back) {
        surfaces.set(e.index, surface(e.outline, () => 1, () => 1, knots, []));
        return;
      }
      const u = { x: front.b.x - front.a.x, y: front.b.y - front.a.y };
      const w = { x: back.a.x - back.b.x, y: back.a.y - back.b.y };
      const turn = Math.abs((Math.atan2(u.x * w.y - u.y * w.x, u.x * w.x + u.y * w.y) * 180) / Math.PI);
      const n = Math.max(1, Math.min(24, Math.ceil(turn / SLICE_DEG)));
      const dF = inward(front);
      const dB = inward(back);
      surfaces.set(e.index, surface(bluntPoint(edges.map((x) => x.a), dF, dB), dF, dB, knots, Array.from({ length: n - 1 }, (_, j) => (j + 1) / n)));
      return;
    }
    // a landing: level; the flight coming up runs on under it
    const L = level(i);
    const flat = surface(e.outline, (p) => along(e.frame, p) - e.v0, (p) => e.v1 - along(e.frame, p), [{ k: 0, z: L }, { k: 1, z: L }], []);
    const prev = els[i - 1];
    const came = prev?.kind === 'step' ? { z: runOf.get(i - 1).zAt(prev.v1), slope: runOf.get(i - 1).slope } : prev?.kind === 'winder' ? { z: below(i) - zoneOf.get(prev.zone).plumb, slope: zoneOf.get(prev.zone).slope } : null;
    const back = came && longest(prev.edges.filter((x) => x.role === 'back'));
    if (!back || L <= EPS || came.z >= L - EPS || came.slope <= EPS) {
      surfaces.set(e.index, flat);
      return;
    }
    const us = [across(e.frame, back.a), across(e.frame, back.b)];
    const u0 = Math.max(e.u0, Math.min(...us));
    const u1 = Math.min(e.u1, Math.max(...us));
    const z0 = Math.max(0, came.z);
    const reach = Math.min(e.v1 - e.v0, (L - came.z) / came.slope);
    if (u1 - u0 < 1) {
      surfaces.set(e.index, flat);
      return;
    }
    wedges.push({ index: e.index, outline: [framePoint(e.frame, u0, e.v0), framePoint(e.frame, u1, e.v0), framePoint(e.frame, u1, e.v0 + reach), framePoint(e.frame, u0, e.v0 + reach)], bottomZ: [z0, z0, L, L], topZ: L });
    // (along the landing's own sides the wedge is part of its underside)
    const under = (p) => {
      const u = across(e.frame, p);
      const v = along(e.frame, p) - e.v0;
      return u > u0 - 1 && u < u1 + 1 && v < reach ? z0 + ((L - z0) * Math.max(0, v)) / reach : L;
    };
    surfaces.set(e.index, {
      ...flat,
      at: under,
      line: (p, q) => {
        const vp = along(e.frame, p) - e.v0;
        const vq = along(e.frame, q) - e.v0;
        const t = Math.abs(vq - vp) > EPS ? (reach - vp) / (vq - vp) : -1;
        const m = { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
        return [{ t: 0, z: under(p) }, ...(t > 1e-4 && t < 1 - 1e-4 && under(p) + under(q) < 2 * L - EPS ? [{ t, z: under(m) }] : []), { t: 1, z: under(q) }];
      },
    });
  });
  return { of: (index) => surfaces.get(index), wedges };
}
