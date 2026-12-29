// STRINGER PROFILE SOLVER — `solveStringerProfile()`: pure function turning a reference curve
// (the knots through the tread front corners, in the unfolded (u,v) elevation frame) plus the
// profile parameters and the manual-override layer into the stringer's lower (and, for a
// housed board, upper) contour as lines and true tangent ARCS. No Three.js, no side effects.
// See docs/architecture/STRINGER_PROFILE_MODEL.md.
//
// Algorithm (the design study's choice: B's representation, A's generator, C's editing):
//
//   1. NOMINAL control polygon = the reference curve offset along its own local normal by the
//      nominal depth (algorithm A — the minimum depth holds by construction).
//   2. OVERRIDES move / insert control points relative to that nominal polygon.
//   3. RADII: each control point gets a corner radius (the parameter, or an explicit override).
//      The radius is first made geometrically feasible (tangent lengths must fit on the edges),
//      then, in AUTO, reduced at any corner where rounding would remove material and push the
//      local depth below the minimum. Explicit radii are never reduced for depth — the design
//      decision stays, and a violation is reported by the caller as STRINGER-MIN-DEPTH.
//   4. Each contour becomes lines + tangent arcs (algorithm B's representation): a corner
//      with radius 0 stays a sharp corner, so a profile that needs no curvature has none.
//
// LOCAL STRINGER DEPTH  delta = min over q in L of  dist(q, R),  where R is the depth reference
// (cut: the reference curve; closed: the upper contour) and L the lower contour. It is the
// exact distance between two curves (profileCurve.js curveDistance), so it is well defined on
// straight, arc, S-shaped and winder-transition profiles alike and never a bounding-box size.
//
// Why a fillet can violate it, exactly: at a corner where the lower contour turns TOWARD the
// board (board region convex there), rounding with radius r removes material and the arc apex
// ends up at distance (d - r)/cos(phi) + r from the reference vertex — >= d only while r <= d.
// Corners turning the other way only ever add material, so they are always safe.

import { offsetPolylineByNormal, unfoldOffsetPolyline, valueAtU, simplifyCollinear } from './polylineProfile.js';
import {
  filletPolyline,
  feasibleRadii,
  filletArcAt,
  turnSignAt,
  polylineToCurve,
  curveDistance,
  pointToCurveDistance,
  splinePointsThrough,
  curveToPolyline,
  offsetCurve,
} from './profileCurve.js';
import { CONSTRUCTION_TYPES } from './stringerModel.js';
import { PROFILE_CONTOURS, TRANSITION_STYLES, DEPTH_TOLERANCE_MM, MIN_VERTEX_SPACING_MM, scopeIncludes } from './stringerProfileModel.js';

const BISECTION_ITERATIONS = 50;
const MIN_PROBE_RADIUS_MM = 1e-6;
// A radius reduced by less than this is not worth reporting.
const CLAMP_REPORT_MM = 0.5;
// A spline's minimum-depth safety push (see solveContour's SPLINE branch) converges in very few
// steps for any realistically smooth curve; this is a generous cap, not a tuned/expected count.
const SPLINE_DEPTH_CORRECTION_ITERATIONS = 6;
// How far from a corner of the contour a spline may bend (mm): a longer edge — a straight flight, a landing's level
// stretch — stays straight between these two places (user report 2026-12-29: a 1.7 m straight flight bowed by 118 mm).
const SPLINE_CORNER_REACH_MM = 300;
// The depth push acts this far to either side of the place that is too shallow, fading out smoothly.
const SPLINE_PUSH_REACH_MM = 400;

// Left turns (+1) round off a convex corner of the board below the lower contour; right turns
// (-1) of the board above the upper contour. See the header.
const RESTRICTED_TURN = { [PROFILE_CONTOURS.LOWER]: 1, [PROFILE_CONTOURS.UPPER]: -1 };

// --- frames ---------------------------------------------------------------------------------------

// Unit tangent of the reference curve at each vertex: the mean of the adjacent edge directions
// (end vertices use their only edge).
function vertexTangents(points) {
  const dirs = [];
  for (let i = 0; i < points.length - 1; i++) {
    const du = points[i + 1].u - points[i].u;
    const dv = points[i + 1].v - points[i].v;
    const len = Math.hypot(du, dv) || 1;
    dirs.push({ u: du / len, v: dv / len });
  }
  return points.map((_, i) => {
    const a = dirs[Math.max(0, i - 1)];
    const b = dirs[Math.min(dirs.length - 1, i)];
    const u = a.u + b.u;
    const v = a.v + b.v;
    const len = Math.hypot(u, v) || 1;
    return { u: u / len, v: v / len };
  });
}

// The contour's own OUTWARD normal (away from the reference): down for the lower contour, up for
// the upper one. Matches offsetPolylineByNormal's 'down'/'up'.
function outwardNormal(tangent, contour) {
  return contour === PROFILE_CONTOURS.LOWER ? { u: tangent.v, v: -tangent.u } : { u: -tangent.v, v: tangent.u };
}

function finding(fields) {
  return { severity: 'INFO', ...fields };
}

const SUPPORT_MARGIN_MM = 1; // a housed board's lower edge stays at least this far below a tread's back underside corner

// The largest normal offset below the reference needed to stay under a tread's back underside corner: per rising
// reference segment Δv·Δu/length (see solveStringerProfile).
function throatBelowReference(reference) {
  let need = 0;
  for (let i = 1; i < reference.length; i++) {
    const du = reference[i].u - reference[i - 1].u;
    const dv = reference[i].v - reference[i - 1].v;
    const len = Math.hypot(du, dv);
    if (du > 1e-9 && dv > 1e-9 && len > 0) need = Math.max(need, (dv * du) / len);
  }
  return need;
}

// --- control polygon (nominal + overrides) -------------------------------------------------------

// Post anchors (see stringerProfileModel.js postAnchorId): a point on the contour exactly at a post face. An anchor
// with no override is VIRTUAL — reported as a control point (a handle for the editor) at the contour's current height
// there, but not part of the polygon, so an unedited board keeps its shape exactly (spline included). A moved anchor
// becomes a real vertex at (face u, nominal height + dv) and the contour is built through it.
function withPostAnchors(vertices, postAnchors, overrides, contour, solvedCurve) {
  const virtual = [];
  let list = vertices;
  // the anchor's own height is read off the contour AS SOLVED without it (for a spline or a filleted corner that is
  // not the control polygon), so an unmoved anchor sits exactly on the drawn edge
  const drawn = solvedCurve && solvedCurve.length > 0 ? curveToPolyline(solvedCurve) : vertices.map((v) => ({ u: v.u, v: v.v }));
  for (const anchor of postAnchors || []) {
    const nominalV = drawn.length >= 2 ? valueAtU(drawn, anchor.u) : drawn.length === 1 ? drawn[0].v : 0;
    const dv = overrides?.anchors?.[anchor.id]?.[contour]?.dv;
    const point = {
      id: anchor.id,
      u: anchor.u,
      v: nominalV + (Number.isFinite(dv) ? dv : 0),
      nominal: { u: anchor.u, v: nominalV },
      override: Number.isFinite(dv) ? { ds: dv, dn: 0 } : null,
      explicitRadius: undefined,
      inserted: false,
      anchor: true,
      postId: anchor.postId,
      // moves only along the post face (vertical): an editor's drag along this "tangent" is the height change
      tangent: { u: 0, v: 1 },
      normal: { u: 1, v: 0 },
    };
    if (!Number.isFinite(dv)) {
      virtual.push(point);
      continue;
    }
    const at = list.findIndex((v) => v.u > anchor.u);
    list = at < 0 ? [...list, point] : [...list.slice(0, at), point, ...list.slice(at)];
  }
  return { vertices: list, virtual };
}

// Reference knots that lie on a straight line between their neighbours (the same test the construction layer used to
// simplify with — polylineProfile.js simplifyCollinear): unedited, they shape nothing, so they are left out of the
// solve (fillet legs and splines see exactly the polygon they always did) and only reported as handles.
function passiveVertexIds(reference) {
  const kept = new Set(simplifyCollinear(reference).map((p) => p.id));
  return new Set(reference.filter((p) => !kept.has(p.id)).map((p) => p.id));
}

const isEdited = (v) => !!v.override || v.explicitRadius !== undefined || v.inserted || v.anchor;

function isPassive(v, passive) {
  return passive.has(v.id) && !isEdited(v);
}

// The passive set of one contour's vertex list: collinear knots, except the neighbours of an edited point — they stay in
// the solve so an edit stays LOCAL (they hold the rest of the edge where it was). Two on each side: a spline segment
// depends on two points either side of it, so with one the edit still bent the next, long segment.
const EDIT_NEIGHBOURS_KEPT = 2;
function passiveFor(vertices, passive) {
  const out = new Set(passive);
  vertices.forEach((v, i) => {
    if (!isEdited(v)) return;
    for (let k = 1; k <= EDIT_NEIGHBOURS_KEPT; k++) {
      if (vertices[i - k]) out.delete(vertices[i - k].id);
      if (vertices[i + k]) out.delete(vertices[i + k].id);
    }
  });
  return out;
}

// The control points of the vertices left out of the solve, each placed on the edge AS SOLVED (a spline or a fillet
// does not pass through the polygon) so its handle sits on the drawn line; `nominal` stays the polygon point, the
// origin a drag is measured from.
function passiveControls(vertices, passive, solvedCurve, contour) {
  const drawn = solvedCurve && solvedCurve.length > 0 ? curveToPolyline(solvedCurve) : null;
  return vertices
    .filter((v) => isPassive(v, passive))
    .map((v) => ({
      id: v.id,
      contour,
      u: v.u,
      v: drawn && drawn.length >= 2 ? valueAtU(drawn, v.u) : v.v,
      radius: 0,
      overridden: false,
      inserted: false,
      anchor: false,
      nominal: v.nominal ? { u: v.nominal.u, v: v.nominal.v } : null,
      tangent: v.tangent,
      normal: v.normal,
    }));
}

function buildControlPolygon({ reference, contour, nominalPoints, overrides, findings }) {
  const tangents = vertexTangents(reference);
  const referenceIds = new Set(reference.map((p) => p.id));
  const vertexOverrides = (overrides && overrides[contour]) || {};

  for (const anchorId of Object.keys(vertexOverrides)) {
    if (!referenceIds.has(anchorId)) {
      findings.push(
        finding({
          ruleId: 'STRINGER-OVERRIDE-ORPHANED',
          severity: 'WARNING',
          parameter: 'manualStringerProfileOverrides',
          anchorId,
          contour,
          message: `Ręczna edycja profilu wangi odwołuje się do punktu „${anchorId}”, którego już nie ma (zmieniła się liczba lub układ stopni) — pomijam ją.`,
        })
      );
    }
  }

  // Points inserted on a nominal edge, grouped by the vertex they follow.
  const insertedAfter = new Map();
  for (const ins of (overrides && overrides.inserted) || []) {
    if (ins.contour !== contour) continue;
    const idx = reference.findIndex((p) => p.id === ins.after);
    if (idx < 0 || idx >= reference.length - 1) {
      findings.push(
        finding({
          ruleId: 'STRINGER-OVERRIDE-ORPHANED',
          severity: 'WARNING',
          parameter: 'manualStringerProfileOverrides',
          anchorId: ins.id,
          contour,
          message: `Dodany punkt profilu wangi „${ins.id}” nie ma już punktu odniesienia „${ins.after}” — pomijam go.`,
        })
      );
      continue;
    }
    if (!insertedAfter.has(idx)) insertedAfter.set(idx, []);
    insertedAfter.get(idx).push(ins);
  }

  const vertices = [];
  nominalPoints.forEach((p, i) => {
    const o = vertexOverrides[reference[i].id];
    vertices.push({
      id: reference[i].id,
      u: p.u,
      v: p.v,
      nominal: { u: p.u, v: p.v },
      override: o ? { ds: o.ds || 0, dn: o.dn || 0 } : null,
      explicitRadius: o && o.radiusMm !== undefined ? o.radiusMm : undefined,
      inserted: false,
      // the local frame an editor needs to turn a dragged position back into (ds, dn)
      tangent: tangents[i],
      normal: outwardNormal(tangents[i], contour),
    });
    if (o) {
      const n = outwardNormal(tangents[i], contour);
      const last = vertices[vertices.length - 1];
      last.u = p.u + (o.ds || 0) * tangents[i].u + (o.dn || 0) * n.u;
      last.v = p.v + (o.ds || 0) * tangents[i].v + (o.dn || 0) * n.v;
    }
    const inserts = (insertedAfter.get(i) || []).slice().sort((a, b) => a.t - b.t);
    for (const ins of inserts) {
      const a = nominalPoints[i];
      const b = nominalPoints[i + 1];
      const du = reference[i + 1].u - reference[i].u;
      const dv = reference[i + 1].v - reference[i].v;
      const len = Math.hypot(du, dv) || 1;
      const n = outwardNormal({ u: du / len, v: dv / len }, contour);
      const dn = ins.dn || 0;
      const pos = { u: a.u + (b.u - a.u) * ins.t + n.u * dn, v: a.v + (b.v - a.v) * ins.t + n.v * dn };
      vertices.push({
        id: ins.id,
        u: pos.u,
        v: pos.v,
        nominal: { u: pos.u - n.u * dn, v: pos.v - n.v * dn },
        override: { ds: 0, dn },
        explicitRadius: ins.radiusMm,
        inserted: true,
        tangent: { u: du / len, v: dv / len },
        normal: n,
        t: ins.t,
        edgeLength: len,
      });
    }
  });

  return rejectFoldedOverrides(vertices, contour, findings);
}

// A moved or inserted control point must leave the polygon u-monotonic (a board's axis never
// doubles back). The offending override is dropped — the same "reject an edit that makes the
// shape degenerate" rule edgeOverrides.js applies to tread edges — and reported.
function rejectFoldedOverrides(vertices, contour, findings) {
  let list = vertices;
  for (let guard = 0; guard < vertices.length; guard++) {
    let bad = -1;
    for (let i = 0; i < list.length - 1; i++) {
      if (list[i + 1].u < list[i].u + MIN_VERTEX_SPACING_MM) {
        bad = i;
        break;
      }
    }
    if (bad < 0) break;
    const culprit = list[bad + 1].override ? bad + 1 : list[bad].override ? bad : -1;
    if (culprit < 0) break; // the nominal polygon itself is folded — not something an override can fix
    const c = list[culprit];
    findings.push(
      finding({
        ruleId: 'STRINGER-OVERRIDE-REJECTED',
        severity: 'WARNING',
        parameter: 'manualStringerProfileOverrides',
        anchorId: c.id,
        contour,
        message: `Ręczne przesunięcie punktu profilu wangi „${c.id}” odrzucone — zawinęłoby kontur wangi na siebie.`,
      })
    );
    if (c.inserted) list = list.filter((_, i) => i !== culprit);
    else list = list.map((v, i) => (i === culprit ? { ...v, u: v.nominal.u, v: v.nominal.v, override: null } : v));
  }
  return list;
}

// --- radii ---------------------------------------------------------------------------------------

function requestedRadii(vertices, contour, params) {
  const auto = params.transitionStyle !== TRANSITION_STYLES.SHARP && scopeIncludes(params.radiusScope, contour) ? params.cornerRadiusMm : 0;
  return vertices.map((v, i) => (i === 0 || i === vertices.length - 1 ? 0 : v.explicitRadius !== undefined ? v.explicitRadius : auto));
}

// The largest radius <= `radius` at vertex i that keeps the arc at least `minDepth` away from
// the opposite curve. Monotone in the radius (a bigger arc removes more material), so bisection
// is exact enough and fully deterministic.
function largestRadiusKeepingDepth(points, i, radius, opposite, minDepth) {
  const ok = (r) => {
    const arc = filletArcAt(points[i - 1], points[i], points[i + 1], r);
    return !arc || curveDistance([arc], opposite) >= minDepth - DEPTH_TOLERANCE_MM;
  };
  if (ok(radius)) return radius;
  if (!ok(MIN_PROBE_RADIUS_MM)) return 0;
  let lo = MIN_PROBE_RADIUS_MM;
  let hi = radius;
  for (let k = 0; k < BISECTION_ITERATIONS; k++) {
    const mid = (lo + hi) / 2;
    if (ok(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

// Shared shape between the spline path and the fillet path below — an editor needs the SAME
// per-point metadata (nominal position, tangent/normal for its ds/dn drag math, whether it's an
// override) regardless of which path produced the curve; `applied` (per-vertex radius) is simply
// absent (every point reads radius 0) when there is no discrete corner-rounding concept at all.
function controlPointsFrom(vertices, applied) {
  return vertices.map((v, i) => ({
    id: v.id,
    u: v.u,
    v: v.v,
    radius: applied ? applied[i] || 0 : 0,
    overridden: !!v.override || v.explicitRadius !== undefined,
    inserted: v.inserted,
    anchor: !!v.anchor,
    postId: v.postId,
    t: v.t,
    edgeLength: v.edgeLength,
    nominal: v.nominal ? { u: v.nominal.u, v: v.nominal.v } : null,
    tangent: v.tangent,
    normal: v.normal,
  }));
}

// Where the line through `p` along `dir` crosses a polyline (the nearest crossing), or null. The first and last
// segments count as extended past the polyline's ends: an offset curve's end moves a little off the end knot's normal.
function crossingAlong(p, dir, polyline) {
  let best = null;
  for (let i = 1; i < polyline.length; i++) {
    const a = polyline[i - 1];
    const b = polyline[i];
    const eu = b.u - a.u;
    const ev = b.v - a.v;
    const den = dir.u * ev - dir.v * eu;
    if (Math.abs(den) < 1e-12) continue;
    const wu = a.u - p.u;
    const wv = a.v - p.v;
    const t = (wu * ev - wv * eu) / den;
    const s = (wu * dir.v - wv * dir.u) / den;
    if ((i > 1 && s < -1e-9) || (i < polyline.length - 1 && s > 1 + 1e-9)) continue;
    if (!best || Math.abs(t) < Math.abs(best.t)) best = { t, u: p.u + dir.u * t, v: p.v + dir.v * t };
  }
  return best;
}

// A hand-edited spline, kept equal to the AUTO spline wherever the edit cannot reach: a Catmull-Rom piece between
// knots i and i+1 depends only on knots i-1..i+2, so a piece with none of those edited is taken from `autoDense` (the
// AUTO curve, which its two ends already lie on) instead of the new spline — which, through a different set of knots,
// would bend it slightly. The pieces around an edit come from `manualDense` — except that where every edit within reach
// only moved its point OUTWARDS (a deeper board), the piece is never let in past the AUTO curve: an interpolating spline
// swings a little the other way next to a bump, which made "deepen this point" report the board as too shallow.
// `edited[i]` is null (unedited), 'out' (moved outwards only) or 'any'.
function followAutoAwayFromEdits(points, edited, manualDense, autoDense, contour) {
  const between = (poly, u0, u1) => poly.filter((q) => q.u > u0 + 1e-9 && q.u < u1 - 1e-9);
  const outward = contour === PROFILE_CONTOURS.LOWER ? Math.min : Math.max;
  const out = [points[0]];
  for (let i = 0; i < points.length - 1; i++) {
    const inReach = edited.slice(Math.max(0, i - 1), i + 3).filter(Boolean);
    if (inReach.length === 0) {
      out.push(...between(autoDense, points[i].u, points[i + 1].u), points[i + 1]);
      continue;
    }
    const piece = between(manualDense, points[i].u, points[i + 1].u);
    const keepOutside = inReach.every((e) => e === 'out');
    const u0 = autoDense[0].u;
    const u1 = autoDense[autoDense.length - 1].u;
    const clamp = (q) => (q.u >= u0 && q.u <= u1 ? { u: q.u, v: outward(q.v, valueAtU(autoDense, q.u)) } : q);
    out.push(...(keepOutside ? piece.map(clamp) : piece), points[i + 1]);
  }
  return out;
}

// How a vertex was edited, for followAutoAwayFromEdits.
function editKind(v) {
  if (!isEdited(v)) return null;
  if (v.anchor || !v.override) return 'any';
  return (v.override.dn || 0) >= 0 ? 'out' : 'any';
}

// The knots a spline is drawn through: the contour's own points plus, on every edge longer than two corner reaches,
// helpers at SPLINE_CORNER_REACH_MM from each end — a Catmull-Rom piece whose four knots lie on one line IS that line.
// `edited` (parallel to the points, followAutoAwayFromEdits) gets null for a helper.
// With `autoDense` (a hand-edited contour) a helper on an edge neither end of which was edited lies on the AUTO curve.
// `knots` = where the curve passes each point (easedCorners); the helpers stay on the edges between the points.
function withStraightHelpers(points, edited = null, autoDense = null, knots = points) {
  const outPoints = [];
  const outEdited = [];
  points.forEach((p, i) => {
    outPoints.push(knots[i]);
    outEdited.push(edited ? edited[i] : null);
    const q = points[i + 1];
    if (!q) return;
    const length = Math.hypot(q.u - p.u, q.v - p.v);
    if (length <= 2 * SPLINE_CORNER_REACH_MM + MIN_VERTEX_SPACING_MM) return;
    // (a second one just past it: the stretch between the two pairs then has only knots of its own line around it)
    const at = [SPLINE_CORNER_REACH_MM / length];
    if (length > 3 * SPLINE_CORNER_REACH_MM) at.push((1.25 * SPLINE_CORNER_REACH_MM) / length);
    for (const t of [...at, ...at.map((x) => 1 - x).reverse()]) {
      const helper = { u: p.u + (q.u - p.u) * t, v: p.v + (q.v - p.v) * t };
      outPoints.push(autoDense && !edited?.[i] && !edited?.[i + 1] ? { u: helper.u, v: valueAtU(autoDense, helper.u) } : helper);
      outEdited.push(null);
    }
  });
  return { points: outPoints, edited: outEdited };
}

// AUTO only: a corner at the end of a long straight edge is cut a little towards the inside of its angle — a spline drawn
// exactly through it swells past both edges next to it (a hump on a landing's level top). By what the corner has to
// spare: two contours D apart are D / cos(half the turn) apart across a corner, so both cut by the difference keep D.
// `maxDownMm`: how far down a corner may go (the top edge keeps half its margin over the treads).
function easedCorners(points, depthMm, maxDownMm = Infinity) {
  const long = (a, b) => Math.hypot(b.u - a.u, b.v - a.v) > 2 * SPLINE_CORNER_REACH_MM + MIN_VERTEX_SPACING_MM;
  return points.map((p, i) => {
    const a = points[i - 1];
    const b = points[i + 1];
    if (!a || !b || !(long(a, p) || long(p, b))) return p;
    const la = Math.hypot(a.u - p.u, a.v - p.v);
    const lb = Math.hypot(b.u - p.u, b.v - p.v);
    if (!(la > 0) || !(lb > 0)) return p;
    // the bisector of the angle between the two edges: its length is 2·sin(half the turn)
    const m = { u: (a.u - p.u) / la + (b.u - p.u) / lb, v: (a.v - p.v) / la + (b.v - p.v) / lb };
    const sinHalf = Math.hypot(m.u, m.v) / 2;
    if (sinHalf < 1e-6 || sinHalf > 0.9) return p;
    const cut = Math.min(depthMm * (1 / Math.sqrt(1 - sinHalf * sinHalf) - 1), (Math.min(la, lb, SPLINE_CORNER_REACH_MM) * sinHalf) / 2, m.v < 0 ? maxDownMm : Infinity);
    return { u: p.u + (m.u / (2 * sinHalf)) * cut, v: p.v + (m.v / (2 * sinHalf)) * cut };
  });
}

// Moves a dense contour outwards only WHERE it is closer to `opposite` than the minimum depth: each shallow place pushes
// its surroundings by its shortfall, fading to nothing over SPLINE_PUSH_REACH_MM (cos²). Returns the input when nothing
// is short, or when the push would turn the contour back in u.
function pushShallowPlaces(dense, opposite, minimumDepthMm, contour) {
  const shortfall = dense.map((p) => Math.max(0, minimumDepthMm - pointToCurveDistance(p, opposite)));
  if (!shortfall.some((d) => d > 0)) return dense;
  const s = [0];
  for (let i = 1; i < dense.length; i++) s.push(s[i - 1] + Math.hypot(dense[i].u - dense[i - 1].u, dense[i].v - dense[i - 1].v));
  const sign = contour === PROFILE_CONTOURS.LOWER ? 1 : -1;
  const pushed = dense.map((p, i) => {
    let push = 0;
    for (let j = 0; j < dense.length; j++) {
      const x = Math.abs(s[i] - s[j]) / SPLINE_PUSH_REACH_MM;
      if (shortfall[j] > 0 && x < 1) push = Math.max(push, shortfall[j] * Math.cos((x * Math.PI) / 2) ** 2);
    }
    if (push === 0) return p;
    const a = dense[Math.max(0, i - 1)];
    const b = dense[Math.min(dense.length - 1, i + 1)];
    const length = Math.hypot(b.u - a.u, b.v - a.v) || 1;
    return { u: p.u + (sign * push * (b.v - a.v)) / length, v: p.v - (sign * push * (b.u - a.u)) / length };
  });
  return pushed.every((p, i) => i === 0 || p.u >= pushed[i - 1].u) ? pushed : dense;
}

function solveContour({ vertices, contour, params, opposite, findings, autoDense = null }) {
  const points = vertices.map((v) => ({ u: v.u, v: v.v }));

  // SPLINE replaces per-corner rounding with ONE smooth curve through the whole contour — reuses
  // `stringerRadiusScope` (BOTTOM/TOP/BOTH) to decide which contour(s) it applies to, exactly like
  // TANGENT_ARC's own radius already does, so no new "which side" config field is needed. A locally
  // too-sharp turn (splinePointsThrough returning null — see its own doc) falls through to the
  // ordinary path below instead of ever producing a folded/self-crossing contour.
  //
  // Unlike a fillet arc (one tunable radius per corner, bisected down until it stops eating into
  // the minimum depth — see largestRadiusKeepingDepth below), an interpolating spline has no local
  // "shrink this corner" lever: it must pass through every knot exactly, so at a sharp turn it can
  // cut inside the nominal control polygon exactly the way a fillet does, but with no per-corner
  // radius to reduce. In pure AUTO (no manual point on this contour), the fix is the same one
  // profileOffsetMm already uses globally (a positive offset "makes the board deeper everywhere"):
  // measure the spline's actual local depth and, if it undershoots, push the curve THERE away from
  // `opposite` by the shortfall (pushShallowPlaces), then re-measure. (Pushing the WHOLE curve, as before, made a
  // board of three laps 170 mm deeper on both edges for one tight step between two landings — user report
  // 2026-12-29.) Only what is then still missing — fractions of a mm between the samples — moves the whole curve.
  //
  // NEVER once the user has manually moved (or set a radius on) a point of THIS contour — a global
  // push moves EVERY point, not just the one being edited, which is exactly the opposite of what a
  // manual edit means and, reported by the user, visibly "wrecked" the rest of an intentionally
  // hand-shaped board just because one dragged point briefly undershot the minimum. This matches
  // the same rule an explicit fillet radius already follows: "KEPT and reported (STRINGER-MIN-DEPTH),
  // never silently corrected" — a manual edit is a design decision, not something AUTO gets to
  // override just because it also happens to run through this function.
  if (params.transitionStyle === TRANSITION_STYLES.SPLINE && scopeIncludes(params.radiusScope, contour)) {
    const hasManualPoint = vertices.some((v) => isEdited(v));
    // A hand-edited contour keeps the depth push the AUTO profile got (before, the push was simply dropped and the
    // whole rest of the curve jumped): every UNEDITED point is moved along its own normal onto the AUTO curve as it was
    // drawn (`autoDense`, push included), and an edited point is moved by the same local push measured at its nominal
    // place — so its offset counts from where AUTO drew it (a zero drag reproduces AUTO) and is then kept exactly,
    // never "corrected" towards the minimum depth. Post anchors already sit on the solved edge and are left alone.
    const pushAt = (v) => {
      if (!autoDense || !v.normal || v.anchor) return 0;
      const hit = crossingAlong(v.nominal || v, v.normal, autoDense);
      return hit ? hit.t : 0;
    };
    const pushedPoints =
      hasManualPoint && autoDense
        ? vertices.map((v) => {
            const t = pushAt(v);
            if (t === 0) return { u: v.u, v: v.v };
            return { u: v.u + v.normal.u * t, v: v.v + v.normal.v * t };
          })
        : points;
    const knots = withStraightHelpers(pushedPoints, vertices.map(editKind), hasManualPoint ? autoDense : null, hasManualPoint ? pushedPoints : easedCorners(pushedPoints, params.minimumDepthMm, contour === PROFILE_CONTOURS.UPPER ? params.topMarginMm / 2 : Infinity));
    let dense = splinePointsThrough(knots.points);
    if (dense && hasManualPoint && autoDense) {
      dense = followAutoAwayFromEdits(knots.points, knots.edited, dense, autoDense, contour);
    }
    if (dense) {
      if (!hasManualPoint) {
        const pushDirection = contour === PROFILE_CONTOURS.LOWER ? 'down' : 'up';
        for (let iter = 0; iter < SPLINE_DEPTH_CORRECTION_ITERATIONS; iter++) dense = pushShallowPlaces(dense, opposite, params.minimumDepthMm, contour);
        let curve = polylineToCurve(dense);
        for (let iter = 0; iter < SPLINE_DEPTH_CORRECTION_ITERATIONS; iter++) {
          const deficit = params.minimumDepthMm - curveDistance(curve, opposite);
          if (deficit <= DEPTH_TOLERANCE_MM) break;
          dense = offsetPolylineByNormal(dense, deficit, pushDirection);
          curve = polylineToCurve(dense);
        }
        return { curve, control: controlPointsFrom(vertices, null), dense };
      }
      return { curve: polylineToCurve(dense), control: controlPointsFrom(vertices, null), dense };
    }
    findings.push(
      finding({
        ruleId: 'STRINGER-SPLINE-REJECTED',
        severity: 'WARNING',
        parameter: 'stringerTransitionStyle',
        contour,
        message: `Profil (kontur ${contour === PROFILE_CONTOURS.LOWER ? 'dolny' : 'górny'}) ma lokalnie zbyt ostry zwrot na gładką krzywą spline — ten fragment pozostał bez niej.`,
      })
    );
  }

  const requested = requestedRadii(vertices, contour, params);
  const feasible = feasibleRadii(points, requested);
  const applied = feasible.slice();
  const depthClamped = [];
  for (let i = 1; i < points.length - 1; i++) {
    if (!(applied[i] > 0) || vertices[i].explicitRadius !== undefined) continue;
    if (turnSignAt(points[i - 1], points[i], points[i + 1]) !== RESTRICTED_TURN[contour]) continue;
    applied[i] = largestRadiusKeepingDepth(points, i, applied[i], opposite, params.minimumDepthMm);
    if (feasible[i] - applied[i] > CLAMP_REPORT_MM) depthClamped.push(vertices[i].id);
  }
  const lengthClamped = [];
  for (let i = 1; i < points.length - 1; i++) {
    if (requested[i] - feasible[i] > CLAMP_REPORT_MM) lengthClamped.push(vertices[i].id);
  }
  if (depthClamped.length > 0) {
    findings.push(
      finding({
        ruleId: 'STRINGER-FILLET-CLAMPED',
        parameter: 'stringerCornerRadiusMm',
        contour,
        anchorId: depthClamped[0],
        value: depthClamped.length,
        message: `Promień zaokrąglenia zmniejszony w ${depthClamped.length} narożnikach, żeby utrzymać minimalną głębokość wangi (${params.minimumDepthMm} mm).`,
      })
    );
  }
  if (lengthClamped.length > 0) {
    findings.push(
      finding({
        ruleId: 'STRINGER-FILLET-CLAMPED',
        parameter: 'stringerCornerRadiusMm',
        contour,
        anchorId: lengthClamped[0],
        value: lengthClamped.length,
        message: `Promień zaokrąglenia zmniejszony w ${lengthClamped.length} narożnikach — krawędzie profilu są za krótkie na pełny łuk.`,
      })
    );
  }
  const { curve } = filletPolyline(points, applied);
  return { curve, control: controlPointsFrom(vertices, applied) };
}

// --- public API ----------------------------------------------------------------------------------

/**
 * @param {Object} input
 * @param {{u:number,v:number,id:string}[]} input.reference  Reference curve knots, u-increasing.
 * @param {string} input.constructionType  CONSTRUCTION_TYPES.CUT | CLOSED
 * @param {Object} input.params            profileParamsFromConfig(config)
 * @param {Object|null} input.overrides    activeOverridesFor(config.manualStringerProfileOverrides, side)
 * @param {{id:string, u:number, postId:string}[]} [input.postAnchors]  post faces the group's boards butt into (group u)
 * @returns {{
 *   referenceCurve: Object[], lowerCurve: Object[], upperCurve: Object[]|null,
 *   depthReferenceCurve: Object[], lowerControl: Object[], upperControl: Object[]|null,
 *   findings: Object[]
 * }}
 */
export function solveStringerProfile({ reference, constructionType, params, overrides = null, postAnchors = [] }) {
  const findings = [];
  const closed = constructionType === CONSTRUCTION_TYPES.CLOSED;
  const referenceCurve = polylineToCurve(reference);

  // `reference` runs through bearingElevation (the tread's own BOTTOM — see stringerModel.js) and
  // must stay there: it is also what the LOWER contour's minimum-depth guarantee is ultimately
  // anchored to via the total board width below. `params.topMarginMm` is specified relative to the
  // tread's own TOP (the walking surface) instead — the quantity that actually matters for "does
  // the board's visible top edge clear the tread's nosing" — so it is converted to a from-reference
  // distance here, once, by adding back the tread's own thickness (the gap between its top and
  // `reference`). The board's TOTAL width (upper to lower) still stays exactly `nominalDepthMm`
  // either way — only where that fixed-width band sits relative to the tread moves — so this never
  // weakens the minimum-depth guarantee (measured as upper-to-lower distance, not distance below
  // `reference`; see `depthReferenceCurve` below).
  // Clamped to the total board width: an extreme combination (shallow minimum depth, a thick
  // tread, a large top margin) could otherwise push this past nominalDepthMm and flip the lower
  // offset's direction (up instead of down), turning the board inside out.
  const topMarginFromReferenceMm = closed ? Math.min(params.topMarginMm + params.treadThicknessMm, params.nominalDepthMm) : 0;
  // A housed board must also reach below every tread's underside at its BACK corner, which lies one rise (the next
  // knot's height difference) below the reference there: on a reference segment of rise Δv over Δu that takes a normal
  // offset of Δv·Δu/length (the same "throat" as a cut board's notch). A flat, long segment — the long outer side of a
  // winder wrapping the wall corner (walkline-arc layout) — can need more than the minimum depth leaves below the
  // reference; the minimum is a minimum, so the board is made deeper there instead of leaving a tread unsupported.
  const supportDistance = closed ? throatBelowReference(reference) : 0;
  const plainLowerDistance = closed ? params.nominalDepthMm - topMarginFromReferenceMm : params.nominalDepthMm;
  const lowerDistance = Math.max(plainLowerDistance, supportDistance > 0 ? supportDistance + SUPPORT_MARGIN_MM : 0);
  if (lowerDistance > plainLowerDistance + 1e-9) {
    findings.push(
      finding({
        ruleId: 'STRINGER-DEPTH-FOR-SUPPORT',
        parameter: 'minimumStringerDepthMm',
        contour: PROFILE_CONTOURS.LOWER,
        value: Math.round(topMarginFromReferenceMm + lowerDistance),
        expected: params.nominalDepthMm,
        message: `Wanga pogłębiona do ${Math.round(topMarginFromReferenceMm + lowerDistance)} mm (minimum ${params.nominalDepthMm} mm), żeby obejmowała tylne narożniki wszystkich stopni.`,
      })
    );
  }
  // (a fold of the offset at a sharp turn of the reference is straightened — polylineProfile.js unfoldOffsetPolyline)
  const lowerNominal = unfoldOffsetPolyline(offsetPolylineByNormal(reference, lowerDistance, 'down'), 'lower');
  const upperNominal = closed ? unfoldOffsetPolyline(offsetPolylineByNormal(reference, topMarginFromReferenceMm, 'up'), 'upper') : null;

  const lowerBase = buildControlPolygon({ reference, contour: PROFILE_CONTOURS.LOWER, nominalPoints: lowerNominal, overrides, findings });
  const upperBase = closed ? buildControlPolygon({ reference, contour: PROFILE_CONTOURS.UPPER, nominalPoints: upperNominal, overrides, findings }) : null;
  const passiveKnots = passiveVertexIds(reference);
  const active = (list) => {
    if (!list) return list;
    const passive = passiveFor(list, passiveKnots);
    return list.filter((v) => !isPassive(v, passive));
  };
  // The AUTO version of a contour: every point back at its nominal place, no inserted/anchor points.
  const autoOf = (list) => (list ? list.filter((v) => !v.inserted && !v.anchor).map((v) => ({ ...v, u: v.nominal.u, v: v.nominal.v, override: null, explicitRadius: undefined })) : list);
  // The curve each contour's rounding must stay away from. Sharp control polygons on purpose:
  // rounding one contour never gets to "use up" the other's margin.
  const solveBoth = (lowerAll, upperAll, into, auto = { lower: null, upper: null }) => {
    const lowerVertices = active(lowerAll);
    const upperVertices = active(upperAll);
    const lowerOpposite = closed ? polylineToCurve(upperVertices) : referenceCurve;
    const lowerSolved = solveContour({ vertices: lowerVertices, contour: PROFILE_CONTOURS.LOWER, params, opposite: lowerOpposite, findings: into, autoDense: auto.lower });
    const upperSolved = closed ? solveContour({ vertices: upperVertices, contour: PROFILE_CONTOURS.UPPER, params, opposite: polylineToCurve(lowerVertices), findings: into, autoDense: auto.upper }) : null;
    return { lowerSolved, upperSolved };
  };
  // The AUTO spline (its depth push included), solved once and followed by a hand-edited contour away from the edit.
  const anyEdit = (list) => (list || []).some((v) => isEdited(v)) || (postAnchors || []).some((a) => overrides?.anchors?.[a.id]);
  const autoSplines =
    params.transitionStyle === TRANSITION_STYLES.SPLINE && (anyEdit(lowerBase) || anyEdit(upperBase))
      ? (() => {
          const auto = solveBoth(autoOf(lowerBase), autoOf(upperBase), []);
          return { lower: auto.lowerSolved.dense || null, upper: auto.upperSolved?.dense || null };
        })()
      : { lower: null, upper: null };
  // Pass 1 without post anchors; the anchors then read their height off these solved edges. Only if an anchor was
  // MOVED is the profile solved again through it (findings of the discarded pass are dropped).
  const firstFindings = [];
  const first = solveBoth(lowerBase, upperBase, firstFindings, autoSplines);
  const lowerAnchored = withPostAnchors(lowerBase, postAnchors, overrides, PROFILE_CONTOURS.LOWER, first.lowerSolved.curve);
  const upperAnchored = closed ? withPostAnchors(upperBase, postAnchors, overrides, PROFILE_CONTOURS.UPPER, first.upperSolved.curve) : null;
  const anchorsMoved = lowerAnchored.vertices.length !== lowerBase.length || (closed && upperAnchored.vertices.length !== upperBase.length);
  const { lowerSolved: lower, upperSolved: upper } = anchorsMoved ? solveBoth(lowerAnchored.vertices, closed ? upperAnchored.vertices : null, findings, autoSplines) : (findings.push(...firstFindings), first);

  const withVirtual = (control, virtual, contour) =>
    [...control, ...virtual.map((v) => ({ id: v.id, contour, u: v.u, v: v.v, radius: 0, overridden: false, inserted: false, anchor: true, postId: v.postId, nominal: v.nominal, tangent: v.tangent, normal: v.normal }))].sort((a, b) => a.u - b.u);
  const lowerControl = withVirtual([...lower.control, ...passiveControls(lowerAnchored.vertices, passiveFor(lowerAnchored.vertices, passiveKnots), lower.curve, PROFILE_CONTOURS.LOWER)], lowerAnchored.virtual, PROFILE_CONTOURS.LOWER);
  const upperControl = upper ? withVirtual([...upper.control, ...passiveControls(upperAnchored.vertices, passiveFor(upperAnchored.vertices, passiveKnots), upper.curve, PROFILE_CONTOURS.UPPER)], upperAnchored.virtual, PROFILE_CONTOURS.UPPER) : null;
  // The whole line moved by hand (user request 2026-11-24): the solved contour — its shape exactly as above — moved
  // parallel to itself, and its control points with it (their nominal place too, so a point's own edit still counts
  // from where it is drawn). Never corrected towards the minimum depth: a manual edit, reported by the caller.
  const shift = contourShift(overrides, closed);
  const lowerShifted = shiftContour(lower.curve, lowerControl, shift.lower, PROFILE_CONTOURS.LOWER);
  const upperShifted = upper ? shiftContour(upper.curve, upperControl, shift.upper, PROFILE_CONTOURS.UPPER) : null;
  return {
    referenceCurve,
    lowerCurve: lowerShifted.curve,
    upperCurve: upperShifted ? upperShifted.curve : null,
    depthReferenceCurve: closed ? upperShifted.curve : referenceCurve,
    lowerControl: lowerShifted.control,
    upperControl: upperShifted ? upperShifted.control : null,
    shift,
    findings,
  };
}

// The whole-line shift of a group's contours (stringerProfileModel.js: the side's `shift` plus the board's own, summed
// by the construction layer into `overrides.shift`), mm, + = outwards (a deeper board). A cut board's top is its comb.
function contourShift(overrides, closed) {
  const of = (contour) => {
    const d = Number(overrides?.shift?.[contour]);
    return Number.isFinite(d) ? d : 0;
  };
  return { lower: of(PROFILE_CONTOURS.LOWER), upper: closed ? of(PROFILE_CONTOURS.UPPER) : 0 };
}

// One contour moved parallel to itself by `d` (outwards +): its true lines and arcs when they offset cleanly, else its
// chords offset (straightened where they would fold, as the nominal offset is). The control points follow: each along
// its own normal, a post anchor (it only moves up / down its post face) by the curve's own height change there.
function shiftContour(curve, control, d, contour) {
  if (!d || !curve || curve.length === 0) return { curve, control };
  const direction = contour === PROFILE_CONTOURS.LOWER ? 'down' : 'up';
  const moved =
    offsetCurve(curve, d, direction) ||
    polylineToCurve(unfoldOffsetPolyline(offsetPolylineByNormal(curveToPolyline(curve), d, direction), contour));
  const before = curveToPolyline(curve);
  const after = curveToPolyline(moved);
  const heightChange = (u) => (before.length >= 2 && after.length >= 2 ? valueAtU(after, u) - valueAtU(before, u) : 0);
  const shifted = control.map((c) => {
    const step = c.anchor || !c.normal ? { u: 0, v: heightChange(c.u) } : { u: c.normal.u * d, v: c.normal.v * d };
    return { ...c, u: c.u + step.u, v: c.v + step.v, nominal: c.nominal ? { u: c.nominal.u + step.u, v: c.nominal.v + step.v } : c.nominal };
  });
  return { curve: moved, control: shifted };
}

/**
 * Local stringer depth of a lower-contour piece: the exact minimum distance from it to the depth
 * reference. Kept as its own function so a segment can measure just its own slice of L against
 * the whole group's reference (a slice measured only against a slice of R would over-estimate
 * the depth near the slice boundaries).
 */
export function measureLocalDepth(lowerCurve, depthReferenceCurve) {
  return curveDistance(lowerCurve, depthReferenceCurve);
}
