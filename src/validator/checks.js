// Additional, previously-uncovered checks feeding the Staircase Validator
// (src/validator/StaircaseValidator.js). Every function here is pure and READ-ONLY: it takes
// already-built model data and returns Diagnostic[] (src/diagnostics/diagnostic.js) — it never
// mutates a model, never touches Three.js, and never calls a solver itself. Checks that
// already exist elsewhere (self-intersection, zero-length tread edges, topological
// continuity, stringer parallelism/spacing, bearing attachment, the riser nominal/final
// invariant) are NOT reimplemented here — see geometricConstraints.js — this file exists
// specifically for the items on the Validator's checklist that had no home yet: walkline
// consistency, collisions, invalid points, reversed normals, and missing surfaces.

import { isLandingGapU, landingFlightGap } from '../geometry/planLayout.js';
import { pointsEqual, signedPolygonArea } from '../geometry/pathUtils.js';
import { outwardNormalFromOutline } from '../geometry/nosingUtils.js';
import { buildWalklineModel } from '../geometry/walklineModel.js';
import { deriveCeilingFit } from '../config/schema.js';
import { OPENING_ISSUE_LABELS_PL } from '../geometry/ceilingOpening.js';
import { createDiagnostic } from '../diagnostics/diagnostic.js';
import { GEOMETRY_EPS } from '../geometry/tolerances.js';

function finding(severity, ruleId, elementType, elementId, parameter, message, extra = {}) {
  return createDiagnostic({ ruleId, severity, elementType, elementId, parameter, message, ...extra });
}

// --- A turn laid out on a walkline closer to the dusza than configured ------------------------

// When the winder zone is shorter than the quarter arc of the configured walkline (e.g. 2 winders × 270 mm at 400 mm
// from the dusza), planLayout.js lays that turn out on the walkline nearest the dusza that fits
// (geometry/winderArc.js fittingWalklineOffset) — a valid stair, but not the one asked for: reported, never silent.
export function checkWalklineMovedInTurn(config, planLayout) {
  return (planLayout.turns || [])
    .map((turn, i) => ({ turn, i }))
    .filter(({ turn }) => turn.walklineOffsetMm !== undefined && turn.walklineOffsetMm < config.walklineOffset - 1e-6)
    .map(({ turn, i }) => {
      // the arc the configured walkline needs: a quarter circle per 90° turn, a half circle for one 180° zone — and the
      // winder count whose goings would cover it (an estimate: the zone also has to reach the flights)
      const half = !!turn.halfTurn;
      const count = half ? config.uWindersTotal : config.windersPerTurn;
      const going = Number(config.treadGoing) || 0;
      const arc = (half ? Math.PI : Math.PI / 2) * config.walklineOffset;
      const needed = going > 0 ? Math.ceil(arc / going) : null;
      const what = half ? `Strefa zabiegowa 180°: ${count} stopni zabiegowych` : `Zakręt ${i + 1}: ${count} stopni zabiegowych`;
      return finding(
        'WARNING',
        'WINDER-WALKLINE-MOVED',
        'stair',
        `turn-${i}`,
        'walklineOffset',
        `${what} × ${Math.round(going)} mm nie mieści się na linii biegu ${config.walklineOffset} mm od duszy — zabieg rozłożono na linii biegu ${Math.round(turn.walklineOffsetMm)} mm od duszy (stopnie przy duszy są bardzo wąskie, w narożnikach bardzo duże). ${needed && needed > count ? `Potrzeba ok. ${needed} stopni zabiegowych przy tej głębokości stopnia` : 'Zwiększ liczbę stopni zabiegowych'}, albo zwiększ głębokość stopnia lub zmniejsz odsunięcie linii biegu.`,
        { value: Math.round(turn.walklineOffsetMm), expected: config.walklineOffset, unit: 'mm' }
      );
    });
}

// --- Two corner posts in one place -----------------------------------------------------------

// A U whose flights A and C stand closer than two posts need but too far apart for ONE post to hold both inner wangi
// (planLayout.js: one post up to axis gap = post − board): the two corner posts run into each other. Both are kept —
// reported, with the widths that close the flights up (user report 2026-12-29: a 10 mm gap nobody asked for).
export function checkCornerPostsOverlap(config, planLayout) {
  if (config.hasCornerPost === false || (config.stairConstruction && config.stairConstruction !== 'stringers')) return [];
  const t = Number(config.stringerThickness) || 0;
  const size = Number(config.postSize) || 0;
  const half = (planLayout.turns || []).find((turn) => turn.halfTurn);
  if (!half && !isLandingGapU(config)) return [];
  const gap = half ? Number(half.innerGapMm) || 0 : landingFlightGap(config);
  if ((planLayout.turns || []).some((turn) => turn.postSpots?.length === 1)) return [];
  const overlap = size - (gap + t);
  if (!(overlap > 0.5)) return [];
  const how = half
    ? 'zmień rozstaw osi wang A–C albo szerokość biegów'
    : `poszerz biegi razem o ${Math.round(gap * 10) / 10} mm (wangi staną obok siebie na jednym słupie) albo włącz „U z podestami: wanga C nad wangą A”`;
  return [
    finding('WARNING', 'CORNER-POSTS-OVERLAP', 'post', 'post-corner-1', 'postSize', `Dwa słupy narożne nachodzą na siebie o ${Math.round(overlap)} mm — wangi biegów A i C są rozsunięte o ${Math.round(gap * 10) / 10} mm, za mało na dwa słupy ${Math.round(size)} mm. Żeby został jeden słup: ${how}; na dwa osobne słupy trzeba odstępu co najmniej ${Math.round(size - t)} mm.`, {
      value: Math.round(gap * 10) / 10,
      expected: `>= ${Math.round(size - t)}`,
      unit: 'mm',
    }),
  ];
}

// --- Walkline consistency ------------------------------------------------------------------

// The walkline (src/geometry/walklineModel.js) is built independently per tread (each point is
// "offsetMm across THIS tread's own width"). At a shared boundary, two neighbouring treads
// computing the SAME physical edge at the SAME offset must land on the exact same point — if
// they don't, the walkline itself is inconsistent (a real defect, not a rounding artifact),
// which would silently corrupt any rule measured "from the walkline" (e.g. winder width).
export function checkWalklineConsistency(walklineModel, treadModels) {
  const diags = [];
  if (walklineModel.points.length !== treadModels.length) {
    diags.push(
      finding('ERROR', 'VALIDATOR-WALKLINE-COVERAGE', 'stair', null, 'walkline.points.length', 'Linia biegu (walkline) nie ma jednego punktu na każdy stopień.', {
        value: walklineModel.points.length,
        expected: treadModels.length,
      })
    );
    return diags;
  }
  for (let i = 0; i < walklineModel.points.length - 1; i++) {
    const a = walklineModel.points[i];
    const b = walklineModel.points[i + 1];
    // Wysunięcie krawędzi jednego stopnia zmienia jego szerokość, więc ten sam odsunięcie od duszy
    // wypada w innym punkcie niż u sąsiada — to skutek celowej edycji, nie niespójność linii biegu.
    const overhungNeighbour = treadModels[i].overhang || treadModels[i + 1].overhang;
    if (!overhungNeighbour && !pointsEqual(a.back, b.front)) {
      diags.push(
        finding(
          'ERROR',
          'VALIDATOR-WALKLINE-CONTINUITY',
          'stair',
          treadModels[i + 1].stepId,
          'walkline continuity',
          `Linia biegu jest nieciągła między ${treadModels[i].stepId} a ${treadModels[i + 1].stepId}.`,
          { value: b.front, expected: a.back }
        )
      );
    }
  }
  for (const point of walklineModel.points) {
    const dist = Math.hypot(point.back.x - point.front.x, point.back.y - point.front.y);
    if (!(dist > GEOMETRY_EPS)) {
      const stepId = treadModels[walklineModel.points.indexOf(point)]?.stepId ?? null;
      diags.push(
        finding('ERROR', 'VALIDATOR-WALKLINE-DEGENERATE', 'tread', stepId, 'walkline segment length', `Odcinek linii biegu na tym stopniu ma zerową długość.`, {
          value: dist,
          expected: '> 0',
          unit: 'mm',
        })
      );
    }
  }
  return diags;
}

// --- Collisions (headroom / ceiling opening) ------------------------------------------------

// Wraps config/schema.js's existing deriveCeilingFit (already computed for the 3D ceiling
// visualisation) as a Validator-level diagnostic — this was previously only surfaced as a
// boolean `fits`/`violatingTreads` pair consumed ad hoc by the UI banner, never as a structured
// finding alongside everything else.
export function checkCollisions(config, planLayout, riserHeight, treadModels) {
  const ceilingFit = deriveCeilingFit(config, planLayout, riserHeight);
  const diags = [];
  // A drawn polygon that cannot be an opening is never silently "fixed": the rectangle from the sliders is used and
  // this says so.
  if (ceilingFit.openingInvalidReason) {
    diags.push(
      finding('WARNING', 'CEILING-OPENING-INVALID', 'staircase', null, 'openingPolygon', `Narysowany otwór w stropie jest niepoprawny (${OPENING_ISSUE_LABELS_PL[ceilingFit.openingInvalidReason] || ceilingFit.openingInvalidReason}) — użyto prostokąta z suwaków. Popraw wielokąt na planie 2D.`)
    );
  }
  if (ceilingFit.fits) return diags;
  const treadByIndex = new Map(treadModels.map((t) => [t.index, t]));
  const where = ceilingFit.openingShape === 'polygon'
    ? 'wewnątrz narysowanego wielokąta otworu'
    : `wewnątrz otworu [${ceilingFit.openMinX.toFixed(0)}..${ceilingFit.openMaxX.toFixed(0)}] x [${ceilingFit.openMinY.toFixed(0)}..${ceilingFit.openMaxY.toFixed(0)}] mm`;
  return diags.concat(
    ceilingFit.violatingTreads.map((index) => {
      const stepId = treadByIndex.get(index)?.stepId ?? `step-${index}`;
      return finding('ERROR', 'VALIDATOR-CEILING-COLLISION', 'tread', stepId, 'headroom', `Stopień koliduje ze stropem — nie mieści się w otworze i nie ma wymaganej skrajni (minHeadroom) pod stropem.`, { expected: where });
    }),
    (ceilingFit.violatingRisers || []).map((riserId) =>
      finding('ERROR', 'VALIDATOR-CEILING-COLLISION', 'riser', riserId, 'headroom', `Ostatni podstopień koliduje ze stropem — stoi za tylną krawędzią ostatniego stopnia na swoją grubość (${config.riserBoardThickness} mm) aż do podłogi, więc otwór musi sięgać co najmniej tyle dalej. Przesuń / powiększ otwór przy wyjściu ze schodów.`, { expected: where, value: config.riserBoardThickness, unit: 'mm' })
    )
  );
}

// --- Invalid points (NaN / Infinity anywhere in the solved geometry) ------------------------

function isFinitePoint(p) {
  return p && Number.isFinite(p.x) && Number.isFinite(p.y);
}

export function checkInvalidPoints(treadModels, riserModels, stringerModels) {
  const diags = [];
  for (const t of treadModels) {
    for (const p of t.outline) {
      if (!isFinitePoint(p)) diags.push(finding('ERROR', 'VALIDATOR-INVALID-POINT', 'tread', t.stepId, 'outline', 'Kontur stopnia zawiera nieprawidłowy punkt (NaN/Infinity).', { value: p }));
    }
    if (!isFinitePoint(t.direction)) diags.push(finding('ERROR', 'VALIDATOR-INVALID-POINT', 'tread', t.stepId, 'direction', 'Kierunek stopnia jest nieprawidłowy (NaN/Infinity).', { value: t.direction }));
  }
  for (const r of riserModels || []) {
    for (const panel of r.panels) {
      if (!isFinitePoint(panel.p0) || !isFinitePoint(panel.p1)) {
        diags.push(finding('ERROR', 'VALIDATOR-INVALID-POINT', 'riser', r.stepId, 'panel endpoints', 'Panel podstopnia zawiera nieprawidłowy punkt (NaN/Infinity).', { value: [panel.p0, panel.p1] }));
      }
    }
  }
  if (stringerModels) {
    for (const [label, model] of [['StringerOuter', stringerModels.outer], ['StringerInner', stringerModels.inner]]) {
      for (const seg of model.segments) {
        if (!isFinitePoint(seg.referenceLine.start) || !isFinitePoint(seg.referenceLine.end)) {
          diags.push(finding('ERROR', 'VALIDATOR-INVALID-POINT', 'stringer', seg.id, 'referenceLine', `${label}: linia odniesienia wangi zawiera nieprawidłowy punkt (NaN/Infinity).`, {}));
        }
      }
    }
  }
  return diags;
}

// --- Zero-length geometry (riser panels / stringer segments) --------------------------------

// geometricConstraints.js's checkNoZeroLengthEdges is deliberately scoped to TREAD edges only
// (frontEdge/backEdge) — see that file. This extends the same "zerowe długości" checklist item
// to the two other element types that could, in principle, produce a degenerate span: a riser
// panel with zero width, or a stringer reference-line segment with zero length (the solver
// itself already guards against the latter at construction time — see stringerSolver.js's
// splitWalkIntoRuns — so this exists as a regression net, not because it is expected to fire).
export function checkZeroLengthGeometry(riserModels, stringerModels) {
  const diags = [];
  for (const r of riserModels || []) {
    for (const panel of r.panels) {
      if (!(panel.width > GEOMETRY_EPS)) {
        diags.push(finding('ERROR', 'VALIDATOR-ZERO-LENGTH', 'riser', r.stepId, 'panel width', 'Panel podstopnia ma zerową szerokość.', { value: panel.width, expected: '> 0', unit: 'mm' }));
      }
    }
  }
  if (stringerModels) {
    for (const [label, model] of [['StringerOuter', stringerModels.outer], ['StringerInner', stringerModels.inner]]) {
      for (const seg of model.segments) {
        if (!(seg.referenceLine.length > GEOMETRY_EPS)) {
          diags.push(finding('ERROR', 'VALIDATOR-ZERO-LENGTH', 'stringer', seg.id, 'referenceLine.length', `${label}: odcinek wangi ma zerową długość.`, { value: seg.referenceLine.length, expected: '> 0', unit: 'mm' }));
        }
      }
    }
  }
  return diags;
}

// --- Reversed normals ------------------------------------------------------------------------

// (a) Outline winding order must be consistent across the whole flight — a flipped winding on
// one tread means that ONE tread's face normal points the opposite way from every other tread
// (visible as an inside-out face in the 3D view / a wrong-side normal in an export).
export function checkOutlineWindingConsistency(treadModels) {
  const diags = [];
  const signs = treadModels.map((t) => Math.sign(signedPolygonArea(t.outline)));
  const positive = signs.filter((s) => s > 0).length;
  const negative = signs.filter((s) => s < 0).length;
  const majoritySign = positive >= negative ? 1 : -1;
  treadModels.forEach((t, i) => {
    if (signs[i] !== 0 && signs[i] !== majoritySign) {
      diags.push(
        finding('ERROR', 'VALIDATOR-REVERSED-NORMAL', 'tread', t.stepId, 'outline winding', 'Kontur stopnia ma odwróconą orientację (kolejność wierzchołków) względem reszty biegu — normalna powierzchni wskazuje w złą stronę.', {
          value: signs[i],
          expected: majoritySign,
        })
      );
    }
  });
  return diags;
}

// (b) A straight/landing riser panel's actual extrusion normal (-panel.direction, per
// riserRenderer.js's own outwardNormalFromForward convention) must point outward, agreeing
// with the tread's own outward direction (outwardNormalFromOutline) — a mismatch means the
// riser board would be extruded INTO the stairs instead of outward. Scoped to straight/landing
// only: a winder's panel direction is a NOMINAL construction reference (see riserSolver.js
// header) computed in a different frame, so comparing it against a FINAL-outline-derived
// normal would produce false positives, not a real defect.
export function checkRiserNormalOrientation(treadModels, riserModels) {
  const diags = [];
  const treadByStep = new Map(treadModels.map((t) => [t.stepId, t]));
  for (const riser of riserModels || []) {
    if (riser.type === 'winder' || riser.starter) continue; // (a starter's bent riser: every panel faces its own way)
    const tread = treadByStep.get(riser.stepId);
    if (!tread || riser.panels.length === 0) continue;
    const { normal: expectedOutward } = outwardNormalFromOutline({ outline: tread.outline, frontEdge: tread.frontEdge.final });
    const panel = riser.panels[0];
    const actualOutward = { x: -panel.direction.x, y: -panel.direction.y };
    const dot = expectedOutward.x * actualOutward.x + expectedOutward.y * actualOutward.y;
    if (dot < 0) {
      diags.push(
        finding('ERROR', 'VALIDATOR-REVERSED-NORMAL', 'riser', riser.riserId, 'panel direction', `Podstopień stopnia ${riser.stepId} ma odwróconą normalną — wytłoczenie wskazuje do wnętrza schodów zamiast na zewnątrz.`, {
          value: dot,
          expected: '> 0',
        })
      );
    }
  }
  return diags;
}

// --- Missing surfaces ------------------------------------------------------------------------

// (a) Every tread that SHOULD have a riser board (hasRiserBoards on, and this tread's computed
// thickness is > 0 — see riserSolver.js's own filter) must actually have one; a tread silently
// dropped between buildRiserModel and buildRiserModels' filter would be a "missing surface".
export function checkMissingRiserSurfaces(treadModels, riserModels, config) {
  if (!config.hasRiserBoards) return [];
  const diags = [];
  const coveredSteps = new Set((riserModels || []).map((r) => r.stepId));
  for (const t of treadModels) {
    if (t.starter) continue; // a starter step has its own riser choice (starterSteps.js)
    const expectedThickness = t.type === 'landing' ? config.riserBoardThickness : config.nosing;
    if (expectedThickness > 0 && !coveredSteps.has(t.stepId)) {
      diags.push(finding('ERROR', 'VALIDATOR-MISSING-SURFACE', 'riser', t.stepId, 'riser coverage', `Brakuje podstopnia dla stopnia ${t.stepId}, mimo że konfiguracja go wymaga.`, { expected: 'RiserModel obecny' }));
    }
  }
  return diags;
}

// (b) Every tread must be structurally supported by at least one bearing on EACH stringer side
// — the reverse direction of checkBearingAttachment (which checks a bearing points at a real
// tread; this checks every real tread has a bearing at all). A tread with no bearing on one
// side would mean that side's stringer has a gap exactly where this tread needs support.
//
// A landing that meets a side only with its CORNER (planLayout's chain there has no length: a square landing at the
// dusza) has nothing for a board to carry on that side — it stands on the corner post / the boards' joint (user report
// 2026-12-29: reported as a gap, it blocked the takeoff of every such stair).
export function checkMissingStringerSupport(treadModels, stringerModels, planLayout = null) {
  const diags = [];
  const cornerOnly = (t, chainKey) => {
    const chain = t.type === 'landing' ? planLayout?.treads?.[t.index]?.[chainKey] : null;
    return !!chain && !chain.some((p) => Math.hypot(p.x - chain[0].x, p.y - chain[0].y) > 1e-6);
  };
  for (const [label, model] of [['StringerOuter', stringerModels.outer], ['StringerInner', stringerModels.inner]]) {
    // a side that deliberately has no stringer (cantilever stair — cantileverModel.js) has no gap to report
    if (model?.absent) continue;
    const covered = new Set();
    for (const seg of model.segments) {
      for (const b of seg.treadBearings) covered.add(b.treadIndex);
    }
    for (const t of treadModels) {
      // (a tread on the concrete flight has no wanga under it by design — concreteStair.js)
      if (!covered.has(t.index) && !t.onConcrete && !cornerOnly(t, label === 'StringerOuter' ? 'outerChain' : 'innerChain')) {
        diags.push(finding('ERROR', 'VALIDATOR-MISSING-SURFACE', 'stringer', t.stepId, 'bearing coverage', `${label}: brak wspornika (bearing) dla stopnia ${t.stepId} — wanga ma lukę dokładnie w miejscu tego stopnia.`, {}));
      }
    }
  }
  return diags;
}

// --- Informational: manual corrections applied ----------------------------------------------

// Not a defect — an INFO-level record that a tread's geometry actually differs from nominal,
// read directly off TreadModel's own overridden flag (treadSolver.js) rather than merely
// checking whether config.manualEdgeOverrides HAS an entry for a boundary: an edit the
// solver's own admission-time guard rejected (edgeOverrides.js's signedArea check) leaves the
// tread's final geometry identical to nominal, so it correctly produces NO note here — this
// reports what actually took effect, not what was merely requested.
export function checkManualOverridesApplied(treadModels) {
  return treadModels
    .filter((t) => t.frontEdge.overridden || t.backEdge.overridden)
    .map((t) => finding('INFO', 'VALIDATOR-MANUAL-OVERRIDE', 'tread', t.stepId, 'manualEdgeOverrides', `Wprowadzono ręczną korektę geometrii ${t.stepId}.`, {}));
}

// Edge edits that do NOT shape the layout: made on another tread layout (the number of treads / winders / turns has
// changed since — their boundary numbers now name other edges), or rejected because the tread would be invalid. Kept
// and reported, never silently re-applied (planLayout.js edgeOverrideStatus).
export function checkEdgeOverridesNotApplied(planLayout) {
  const s = planLayout?.edgeOverrideStatus;
  if (!s) return [];
  const out = [];
  if (s.stale.length) {
    out.push(
      finding('WARNING', 'EDGE-OVERRIDES-OUT-OF-DATE', 'stair', null, 'manualEdgeOverrides', `${s.stale.length} ręczn${s.stale.length === 1 ? 'a edycja' : 'e edycje'} krawędzi stopni ${s.stale.length === 1 ? 'pochodzi' : 'pochodzą'} z innego układu stopni (zmieniono liczbę stopni, zabiegów lub zakrętów) — nie ${s.stale.length === 1 ? 'jest stosowana' : 'są stosowane'}. Pierwsza nowa edycja krawędzi je zastąpi; przycisk „Resetuj ręczne edycje krawędzi” (Plan 2D) usuwa je od razu.`, { value: s.stale.length })
    );
  }
  for (const b of s.skipped) {
    out.push(finding('WARNING', 'EDGE-OVERRIDE-SKIPPED', 'stair', `boundary-${b}`, 'manualEdgeOverrides', `Ręczna edycja krawędzi ${b} jest pominięta: przy obecnym układzie stopień miałby niepoprawny kształt. Usuń ją (prawy klik na krawędzi w trybie edycji) albo ustaw krawędź od nowa.`, { value: b }));
  }
  return out;
}

// --- Aggregator --------------------------------------------------------------------------------

/**
 * @param {Object} input
 * @param {Object} input.config       Full config, including `riserHeight`
 * @param {Object} input.derived
 * @param {import('../geometry/planLayout.js').PlanLayout} input.planLayout
 * @param {import('../geometry/treadSolver.js').TreadModel[]} input.treadModels
 * @param {import('../geometry/riserSolver.js').RiserModel[]} input.riserModels
 * @param {{outer, inner}} input.stringerModels
 * @returns {import('../diagnostics/diagnostic.js').Diagnostic[]}
 */
export function evaluateAdditionalChecks({ config, derived, planLayout, treadModels, riserModels, stringerModels }) {
  const walklineModel = buildWalklineModel(planLayout, config);
  return [
    ...checkWalklineConsistency(walklineModel, treadModels),
    ...checkCollisions(config, planLayout, derived.riserHeight, treadModels),
    ...checkInvalidPoints(treadModels, riserModels, stringerModels),
    ...checkZeroLengthGeometry(riserModels, stringerModels),
    ...checkOutlineWindingConsistency(treadModels),
    ...checkRiserNormalOrientation(treadModels, riserModels),
    ...checkMissingRiserSurfaces(treadModels, riserModels, config),
    ...checkMissingStringerSupport(treadModels, stringerModels, planLayout),
    ...checkManualOverridesApplied(treadModels),
    ...checkEdgeOverridesNotApplied(planLayout),
    ...checkWalklineMovedInTurn(config, planLayout),
    ...checkCornerPostsOverlap(config, planLayout),
  ];
}
