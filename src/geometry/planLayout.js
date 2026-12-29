import { cumulativeDistances, pointAtDistance, subPathPoints, pointsEqual, goesStraightThrough, normalizeVector } from './pathUtils.js';
import { applyManualEdgeOverrides, applyHousingRecess, applyTreadOverhangs, edgeLayoutKey } from './edgeOverrides.js';
import { applyStarterSteps } from './starterSteps.js';
import { concreteRange } from './concreteStair.js';
import { arcWinderGeometry, landingArcPoints, fittingWalklineOffset, isHalfTurnU, halfTurnWinderCount, halfTurnInnerGap, halfTurnWinderGeometry, fittingHalfTurnOffset } from './winderArc.js';

// Buduje płaski (2D, mm) układ schodów: granicę zewnętrzną, wewnętrzną i zarysy stopni.
// Metoda zabiegu: OD LINII BIEGU (winderArc.js) — linia biegu to prosta, ćwiartka łuku wokół narożnika duszy i
// prosta; zabieg dzieli ją na równe odcinki, a każda krawędź przechodzi przez swój punkt na niej i swój punkt na
// duszy (rozwinięcie). Gdy łuk nie mieści się w zabiegu przy ustawionym odsunięciu linii biegu, zabieg jest rozkładany
// na linii biegu przysuniętej do duszy (winderArc.js fittingWalklineOffset, turns[].walklineOffsetMm, zgłaszane w
// Walidacji). Dawna metoda PROPORCJONALNA (buildTurnLocalProportional) została tylko dla niepoprawnych danych
// (0 zabiegów, zerowa głębokość). Układ zwraca też linię biegu jako dane: `walkline = { path, points }` — droga do
// rysowania (łuk jako cięciwy) i punkt linii biegu na każdej granicy stopni (null, gdzie go nie ma).
//
// Zakręty (L, U) są budowane w LOKALNYM układzie współrzędnych (buildTurnLocal) w
// konwencji "skręt w prawo", a następnie łączone łańcuchowo poprzez transformację
// (obrót o -90° + przesunięcie) dla kolejnego odcinka. Całość jest na końcu lustrzana
// względem osi X, jeśli turnDirection === 'left' — dzięki temu oba zakręty schodów U
// zawsze skręcają w tę samą stronę (spirala), a nie zygzakiem.
export function buildPlanLayout(config) {
  const layout =
    config.stairType === 'straight'
      ? buildStraightLayout(config)
      : config.stairType === 'U'
      ? buildMultiTurnLayout(config)
      : config.stairType === 'S'
      ? buildMultiTurnLayout(config, 2, { reverseSecond: true })
      : buildMultiTurnLayout(config, 1);
  layout.handedness = layoutHandedness(config);

  // Ręczne przesunięcia krawędzi (przeciąganie na planie 2D) — jedno miejsce, więc każdy
  // konsument planLayout (widok 3D, plan 2D, wymiary, formatki zabiegowe) dostaje już
  // poprawioną geometrię bez własnej wiedzy o istnieniu edycji. Patrz edgeOverrides.js.
  // Edits made on a different tread layout (another number of treads / winders / turns — edgeLayoutKey) are out of
  // date: their boundary numbers now name other edges. They are NOT applied (and reported, kept until removed);
  // edits whose result would be an invalid tread are skipped. `edgeOverrideStatus` says which did what.
  const status = { applied: [], skipped: [], stale: [] };
  const edits = config.manualEdgeOverrides || {};
  if (Object.keys(edits).length > 0) {
    const madeOn = config.manualEdgeOverridesLayout;
    if (madeOn && madeOn !== edgeLayoutKey(config)) status.stale = Object.keys(edits).map(Number);
    else layout.treads = applyManualEdgeOverrides(layout.treads, edits, status, { innerPath: layout.innerFullPath, outerPath: layout.outerFullPath });
  }
  layout.edgeOverrideStatus = status;
  // A part of the stair on a concrete flight (concreteStair.js): its treads are marked here, once — no wanga carries
  // them (no housing recess below, no bearings, no posts on their lines)
  const concrete = concreteRange(config, layout.treads.length);
  layout.concreteRange = concrete;
  layout.concreteFromIndex = concrete ? concrete.from : null;
  if (concrete) layout.treads = layout.treads.map((t) => (t.index >= concrete.from && t.index <= concrete.to ? { ...t, onConcrete: true } : t));
  // Automatyczne wgłębienie po stronie wpuszczanej — konsekwencja typu konstrukcji wangi, nie
  // ręczna edycja, więc stosowane zawsze, PO ręcznym przesunięciu wspólnego rogu (edytowany róg to
  // "prawdziwa" krawędź, którą dopiero wgłębiamy) i PRZED ewentualnym ręcznym wysunięciem stopnia
  // (patrz edgeOverrides.js applyHousingRecess — oba mechanizmy się swobodnie składają).
  layout.treads = applyHousingRecess(layout.treads, config);
  // Stosowane PO manualEdgeOverrides (a nie zamiast) — kolejność nie ma tu znaczenia
  // geometrycznego (obie edycje operują na rozłącznych aspektach: wspólny róg vs własny,
  // niedzielony róg jednego stopnia), ale trzyma obie ręczne edycje razem, w jednym miejscu.
  if (config.manualTreadOverhangs && Object.keys(config.manualTreadOverhangs).length > 0) {
    layout.treads = applyTreadOverhangs(layout.treads, config.manualTreadOverhangs);
  }
  // Starter steps (starterSteps.js): the first 1–3 treads of flight A as wider blocks on the floor — LAST, their
  // outline replaces whatever the layers above made of those treads (no wanga runs along them, so no housing recess)
  layout.treads = applyStarterSteps(layout.treads, config);

  return layout;
}

function mirrorX(pt) {
  return { x: -pt.x, y: pt.y };
}

// mirrorX() jest liniowe (bez przesunięcia), więc ten sam wzór poprawnie odbija zarówno
// punkty, jak i wektory kierunkowe — używane, żeby winderInfo (patrz buildTurnLocal)
// przetrwało lustrzane odbicie całego układu przy turnDirection === 'left'.
function mirrorWinderEdge(edge) {
  return {
    inner: mirrorX(edge.inner),
    outer: mirrorX(edge.outer),
    innerDirection: mirrorX(edge.innerDirection),
    outerDirection: mirrorX(edge.outerDirection),
  };
}

function mirrorWinderInfo(winderInfo) {
  return {
    ...winderInfo,
    frontEdge: mirrorWinderEdge(winderInfo.frontEdge),
    backEdge: mirrorWinderEdge(winderInfo.backEdge),
    direction: mirrorX(winderInfo.direction),
  };
}

// Usuwa punkty pośrednie leżące na prostej między sąsiadami (np. sztuczny szew po scaleniu
// dwóch łańcuchów) — zostają tylko prawdziwe narożniki (rzeczywiste załamania kierunku).
// Ten sam kanoniczny test współliniowości co stringerSolver.js (patrz pathUtils.js/isCollinear
// + tolerances.js/COLLINEAR_EPS) — wcześniej ta funkcja miała własny, niezależny próg.
function removeCollinearPoints(points) {
  if (points.length < 3) return points;
  const result = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const a = result[result.length - 1];
    const b = points[i];
    const c = points[i + 1];
    if (!goesStraightThrough(a, b, c)) result.push(b);
  }
  result.push(points[points.length - 1]);
  return result;
}

// Łączy dwie sąsiadujące, prostopadłe połówki podestu (każda to osobny zakręt typu 'landing',
// czyli to co UI nazywa "półpodestem") w JEDEN płaski, prostokątny podest na JEDNEJ wysokości —
// zamiast dwóch stopniowanych półpodestów (landingA i landingB inaczej lądowałyby na dwóch
// kolejnych, różnych wysokościach, bo każdy dostawałby własny indeks/stopień). Krawędź wejściowa
// całości to krawędź wejściowa landingA (bez zmian), krawędź wyjściowa to krawędź wyjściowa
// landingB (bez zmian) — łączy się tylko ich wspólna, zewnętrzna granica, usuwając sztuczny szew
// (kolinearny punkt) tam, gdzie się stykały.
function mergeLandingPair(landingA, landingB) {
  const merged = [...landingA.outerChain];
  for (const p of landingB.outerChain) {
    if (!pointsEqual(merged[merged.length - 1], p)) merged.push(p);
  }
  const outerChain = removeCollinearPoints(merged);

  // its free dusza edge: between flights A and C when they stand apart (the halves' own inner chains), else none
  const inner = [...(landingA.innerChain || []), ...(landingB.innerChain || [])].filter((p, i, all) => i === 0 || !pointsEqual(p, all[i - 1]));
  return {
    index: landingA.index,
    type: 'landing',
    outline: [...outerChain].reverse(),
    frontEdge: landingA.frontEdge,
    backEdge: landingB.backEdge,
    innerChain: inner.length > 1 ? removeCollinearPoints(inner) : [],
    outerChain,
  };
}

// Lokalny kierunek "w prawo" względem v (skręt w prawo o -90°) — KANONICZNA definicja
// "kierunku poprzecznego" w całym module (item 3 konsolidacji): przy każdym łańcuchowaniu
// odcinków biegu (makeFrame) i przy każdej transformacji punktu/wektora (toWorld,
// transformDirection) "right" jest DOKŁADNIE tym, co ta funkcja zwraca dla "forward" danej
// lokalnej ramki — nigdzie indziej w tym pliku nie ma alternatywnego sposobu wyznaczania
// strony poprzecznej. Eksportowana, żeby renderer wangi (stringerRenderer.js) używał TEJ
// SAMEJ definicji przy ustalaniu, w którą stronę biegnie grubość policzka (na zewnątrz vs.
// do wnętrza schodów), zamiast liczyć to na nowo własnym wzorem.
export function rotate90CW(v) {
  return { x: v.y, y: -v.x };
}

// +1 when the layout is in its native "turn right" handedness, -1 when the whole plan was mirrored (mirrorX,
// turnDirection === 'left' on an L/U stair). A straight stair is never mirrored.
export function layoutHandedness(config) {
  return config.stairType !== 'straight' && config.turnDirection === 'left' ? -1 : 1;
}

/**
 * THE one answer to "which way is INTO the stair from a wanga's line" (the side the board's thickness, a
 * balustrade's lateral offset, a post's centre go to). rotate90CW(forward) points from the outer toward the inner
 * side only in the native right-turn frame; a mirrored (left-turn) plan flips it — which is what used to extrude
 * every wanga of a left-turn stair OUTWARD, leaving a gap next to the treads.
 * @param {{x:number,y:number}} direction  the line's own walking direction (unit)
 * @param {'outer'|'inner'} side
 * @param {1|-1} handedness  planLayout.handedness
 */
export function inwardNormal(direction, side, handedness) {
  const cw = rotate90CW(direction);
  const s = (side === 'outer' ? 1 : -1) * handedness;
  return { x: cw.x * s, y: cw.y * s };
}

function makeFrame(origin, fwd) {
  return { origin, fwd, right: rotate90CW(fwd) };
}

const IDENTITY_FRAME = makeFrame({ x: 0, y: 0 }, { x: 0, y: 1 });

function toWorld(local, frame) {
  return {
    x: frame.origin.x + local.x * frame.right.x + local.y * frame.fwd.x,
    y: frame.origin.y + local.x * frame.right.y + local.y * frame.fwd.y,
  };
}

function transformPoints(points, frame) {
  if (frame === IDENTITY_FRAME) return points;
  return points.map((p) => toWorld(p, frame));
}

// Obraca (BEZ przesunięcia) wektor kierunkowy — używane dla pól typu "direction"
// (innerDirection/outerDirection/direction w winderInfo), które muszą podążać za obrotem
// ramki przy łańcuchowaniu kolejnych odcinków biegu (buildMultiTurnLayout), ale nie mają
// własnej pozycji do przesunięcia — w przeciwieństwie do punktów (toWorld/transformPoints).
function transformDirection(v, frame) {
  return {
    x: v.x * frame.right.x + v.y * frame.fwd.x,
    y: v.x * frame.right.y + v.y * frame.fwd.y,
  };
}

function transformWinderEdge(edge, frame) {
  return {
    inner: toWorld(edge.inner, frame),
    outer: toWorld(edge.outer, frame),
    innerDirection: transformDirection(edge.innerDirection, frame),
    outerDirection: transformDirection(edge.outerDirection, frame),
  };
}

function transformWinderInfo(winderInfo, frame) {
  return {
    ...winderInfo,
    frontEdge: transformWinderEdge(winderInfo.frontEdge, frame),
    backEdge: transformWinderEdge(winderInfo.backEdge, frame),
    direction: transformDirection(winderInfo.direction, frame),
  };
}

function transformWalkline(walkline, frame) {
  if (frame === IDENTITY_FRAME) return walkline;
  return { path: transformPoints(walkline.path, frame), points: walkline.points.map((p) => (p ? toWorld(p, frame) : null)) };
}

// The walkline point at a fraction of an edge measured from its OUTER end — the old (proportional) definition, kept
// for the fallback layout and the straight stair, where it is exact.
function walkPointOnEdge(inner, outer, stairWidth, walklineOffset) {
  const t = Math.min(1, Math.max(0, (stairWidth - walklineOffset) / stairWidth));
  return { x: outer.x + (inner.x - outer.x) * t, y: outer.y + (inner.y - outer.y) * t };
}

// Arc length of `p` along a polyline (p is on it or close to it).
function alongOnPath(path, cum, p) {
  let best = null;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const ab = { x: path[i].x - a.x, y: path[i].y - a.y };
    const len2 = ab.x * ab.x + ab.y * ab.y;
    const t = len2 > 0 ? Math.min(1, Math.max(0, ((p.x - a.x) * ab.x + (p.y - a.y) * ab.y) / len2)) : 0;
    const d = Math.hypot(a.x + ab.x * t - p.x, a.y + ab.y * t - p.y);
    if (!best || d < best.d - 1e-9) best = { d, along: cum[i - 1] + Math.sqrt(len2) * t };
  }
  return best ? best.along : 0;
}

function transformTread(tread, frame) {
  if (frame === IDENTITY_FRAME) return tread;
  return {
    ...tread,
    outline: transformPoints(tread.outline, frame),
    frontEdge: transformPoints(tread.frontEdge, frame),
    backEdge: transformPoints(tread.backEdge, frame),
    innerChain: transformPoints(tread.innerChain, frame),
    outerChain: transformPoints(tread.outerChain, frame),
    ...(tread.winderInfo ? { winderInfo: transformWinderInfo(tread.winderInfo, frame) } : {}),
  };
}

function buildStraightLayout(config) {
  const { stairWidth, treadGoing, treadsLegA } = config;
  const numTreads = treadsLegA;
  const outerFullPath = [{ x: 0, y: 0 }, { x: 0, y: numTreads * treadGoing }];
  const innerFullPath = [{ x: stairWidth, y: 0 }, { x: stairWidth, y: numTreads * treadGoing }];

  const treads = [];
  for (let i = 0; i < numTreads; i++) {
    const y0 = i * treadGoing;
    const y1 = (i + 1) * treadGoing;
    const inner0 = { x: stairWidth, y: y0 };
    const inner1 = { x: stairWidth, y: y1 };
    const outer0 = { x: 0, y: y0 };
    const outer1 = { x: 0, y: y1 };
    treads.push({
      index: i,
      type: 'straight',
      outline: [inner0, inner1, outer1, outer0],
      frontEdge: [inner0, outer0],
      backEdge: [inner1, outer1],
      innerChain: [inner0, inner1],
      outerChain: [outer0, outer1],
    });
  }

  const walkX = walkPointOnEdge({ x: stairWidth, y: 0 }, { x: 0, y: 0 }, stairWidth, config.walklineOffset).x;
  const points = [];
  for (let k = 0; k <= numTreads; k++) points.push({ x: walkX, y: k * treadGoing });

  return {
    outerFullPath,
    innerFullPath,
    treads,
    turns: [],
    walkline: { path: [points[0], points[points.length - 1]], points },
    // Outer AND inner line: a straight stair's outer line alone is one segment with zero width.
    bounds: computeBounds([...outerFullPath, ...innerFullPath]),
  };
}

// One straight -> winders -> straight piece laid out from the walkline (winderArc.js); the proportional layout when
// the arc does not fit in the winder zone. Same local frame, same output shape as buildTurnLocalProportional.
function buildTurnLocal(params, treadsIn, windersCount, treadsOut, startIndex, pins = {}) {
  // the arc at the configured walkline offset, or — when it does not fit the zone — at the largest offset that does
  // (a shorter zone than the quarter arc itself, e.g. 2 winders × 270 mm at 400 mm, used to fold the old layout back)
  const off = fittingWalklineOffset(params, windersCount);
  const geo = off === null ? null : arcWinderGeometry({ ...params, walklineOffset: off }, treadsIn, windersCount, pins);
  if (!geo) return buildTurnLocalProportional(params, treadsIn, windersCount, treadsOut, startIndex);
  const { stairWidth: W, treadGoing: g } = params;
  // the exit flight's own width (user request 2026-11-02 — a zone W wide and Wout deep; default the square)
  const Wout = params.exitWidth > 0 ? params.exitWidth : W;
  const { s0, Yc, Ic, Oc, xTurnEnd } = geo;
  const zoneEnd = treadsIn + windersCount;
  const xEnd = xTurnEnd + treadsOut * g;
  const outerPath = [{ x: 0, y: 0 }, Oc, { x: xEnd, y: Yc + Wout }];
  const innerPath = [{ x: W, y: 0 }, Ic, { x: xEnd, y: Yc }];
  const outerTurnPath = [{ x: 0, y: s0 }, Oc, { x: xTurnEnd, y: Yc + Wout }];
  const innerTurnPath = [{ x: W, y: s0 }, Ic, { x: xTurnEnd, y: Yc }];
  const outerTurnCum = cumulativeDistances(outerTurnPath);
  const innerTurnCum = cumulativeDistances(innerTurnPath);
  const numTreads = treadsIn + windersCount + treadsOut;
  const ENTRANCE = { x: 0, y: 1 };
  const EXIT = { x: 1, y: 0 };

  const innerPts = [];
  const outerPts = [];
  const walkPts = [];
  const innerAlong = [];
  const outerAlong = [];
  const innerDirAt = [];
  const outerDirAt = [];
  for (let k = 0; k <= numTreads; k++) {
    if (k < treadsIn) {
      innerPts.push({ x: W, y: k * g });
      outerPts.push({ x: 0, y: k * g });
      walkPts.push({ x: W - off, y: k * g });
      innerDirAt.push(ENTRANCE);
      outerDirAt.push(ENTRANCE);
    } else if (k > zoneEnd) {
      const x = xTurnEnd + (k - zoneEnd) * g;
      innerPts.push({ x, y: Yc });
      outerPts.push({ x, y: Yc + Wout });
      walkPts.push({ x, y: Yc + off });
      innerDirAt.push(EXIT);
      outerDirAt.push(EXIT);
    } else {
      const b = geo.boundaries[k - treadsIn];
      innerPts.push(b.inner);
      outerPts.push(b.outer);
      walkPts.push(b.walk);
      const ia = alongOnPath(innerTurnPath, innerTurnCum, b.inner);
      const oa = alongOnPath(outerTurnPath, outerTurnCum, b.outer);
      innerAlong[k] = ia;
      outerAlong[k] = oa;
      // the side's own direction where the edge meets it: before or after that side's corner
      innerDirAt.push(k === treadsIn ? ENTRANCE : k === zoneEnd ? EXIT : ia <= innerTurnCum[1] + 1e-9 ? ENTRANCE : EXIT);
      outerDirAt.push(k === treadsIn ? ENTRANCE : k === zoneEnd ? EXIT : oa <= outerTurnCum[1] + 1e-9 ? ENTRANCE : EXIT);
    }
  }

  const treads = [];
  for (let i = 0; i < numTreads; i++) {
    const k0 = i;
    const k1 = i + 1;
    const isWinder = k0 >= treadsIn && k0 < zoneEnd;
    const innerChain = isWinder ? subPathPoints(innerTurnPath, innerTurnCum, innerAlong[k0], innerAlong[k1]) : [innerPts[k0], innerPts[k1]];
    const outerChain = isWinder ? subPathPoints(outerTurnPath, outerTurnCum, outerAlong[k0], outerAlong[k1]) : [outerPts[k0], outerPts[k1]];
    const tread = {
      index: startIndex + i,
      type: isWinder ? 'winder' : 'straight',
      outline: [...innerChain, ...[...outerChain].reverse()],
      frontEdge: [innerPts[k0], outerPts[k0]],
      backEdge: [innerPts[k1], outerPts[k1]],
      innerChain,
      outerChain,
    };
    if (isWinder) {
      const m = i - treadsIn;
      const inner0 = innerPts[k0];
      const inner1 = innerPts[k1];
      const outer0 = outerPts[k0];
      const outer1 = outerPts[k1];
      tread.winderInfo = {
        frontEdge: { inner: inner0, outer: outer0, innerDirection: innerDirAt[k0], outerDirection: outerDirAt[k0] },
        backEdge: { inner: inner1, outer: outer1, innerDirection: innerDirAt[k1], outerDirection: outerDirAt[k1] },
        // the walking direction of the tread = the walkline's own direction in its middle
        direction: normalizeVector(geo.tangentAt(s0 + (m + 0.5) * g)),
        stationStart: m * g,
        stationEnd: (m + 1) * g,
        widths: {
          atFront: Math.hypot(outer0.x - inner0.x, outer0.y - inner0.y),
          atBack: Math.hypot(outer1.x - inner1.x, outer1.y - inner1.y),
        },
        walklinePosition: { index: m, count: windersCount, fractionStart: m / windersCount, fractionEnd: (m + 1) / windersCount },
      };
    }
    treads.push(tread);
  }

  const walkPath = [{ x: W - off, y: 0 }, ...geo.arcPoints, { x: xEnd, y: Yc + off }].filter((p, i, all) => i === 0 || Math.hypot(p.x - all[i - 1].x, p.y - all[i - 1].y) > 1e-6);
  return {
    outerPath,
    innerPath,
    treads,
    turnInfo: {
      type: 'winder',
      innerCorner: Ic,
      outerCorner: Oc,
      innerTurnSegmentLength: geo.duszaWidth,
      outerBendPoint: Oc,
      innerBendPoint: Ic,
      method: 'walkline-arc',
      // the walkline offset this turn was really laid out with (< config.walklineOffset when the arc did not fit)
      walklineOffsetMm: off,
    },
    walkline: { path: walkPath, points: walkPts },
    numTreadsUsed: numTreads,
    exitOuterPoint: outerPath[outerPath.length - 1],
  };
}

// FALLBACK (the arc does not fit — see buildTurnLocal): the old PROPORTIONAL layout. Buduje pojedynczy odcinek
// prosty->zabieg->prosty w lokalnym układzie (local +Y = kierunek wejścia, local +X = kierunek wyjścia po skręcie w
// prawo o 90°, local x=0 = policzek zewnętrzny, local x=stairWidth = policzek wewnętrzny/dusza).
function buildTurnLocalProportional({ stairWidth, treadGoing, walklineOffset, walklineSplitOffset }, treadsIn, windersCount, treadsOut, startIndex) {
  const Yc = treadsIn * treadGoing;
  const Ic = { x: stairWidth, y: Yc };
  const Oc = { x: 0, y: Yc + stairWidth };

  // Wx: odsunięcie linii biegu od duszy (poprzek biegu, oś X lokalna) — walklineOffset.
  // distanceToCorner_A: ile z długości zabiegu (wzdłuż biegu) przypada PRZED narożnikiem —
  // niezależny parametr walklineSplitOffset, pozwala na niesymetryczny zabieg.
  const Wx = stairWidth - walklineOffset;
  const Wc = { x: Wx, y: Yc + walklineSplitOffset };

  const totalTurnPathLength = windersCount * treadGoing;
  const distanceToCorner_A = walklineSplitOffset;
  const distanceFromCorner_B = totalTurnPathLength - distanceToCorner_A;

  const turnZoneEndWalk = { x: Wx + distanceFromCorner_B, y: Wc.y };

  const outerTurnStart = { x: 0, y: Yc };
  const outerTurnEnd = { x: turnZoneEndWalk.x, y: Yc + stairWidth };
  const outerTurnPath = [outerTurnStart, Oc, outerTurnEnd];
  const outerTurnCum = cumulativeDistances(outerTurnPath);
  const outerTurnLen = outerTurnCum[outerTurnCum.length - 1];

  const innerTurnStart = Ic;
  const innerTurnEnd = { x: turnZoneEndWalk.x, y: Yc };
  const innerTurnPath = [innerTurnStart, innerTurnEnd];
  const innerTurnCum = cumulativeDistances(innerTurnPath);
  const innerTurnLen = innerTurnCum[innerTurnCum.length - 1];

  const xEnd = turnZoneEndWalk.x + treadsOut * treadGoing;
  const outerPath = [{ x: 0, y: 0 }, Oc, { x: xEnd, y: Yc + stairWidth }];
  const innerPath = [{ x: stairWidth, y: 0 }, Ic, { x: xEnd, y: Yc }];

  const numTreads = treadsIn + windersCount + treadsOut;

  // Kierunek "wzdłuż" policzka zewnętrznego/wewnętrznego w punkcie odległości d od początku
  // danej ścieżki — czyli lokalny odpowiednik kierunku wchodzenia (Step.localWalkingDirection
  // z docs/model/STAIRCASE_DATA_MODEL.md §2.8) DLA TEJ KONKRETNEJ strony biegu w tym miejscu.
  // Dusza (policzek wewnętrzny) w metodzie proporcjonalnej ma swój narożnik DOKŁADNIE na
  // starcie strefy zabiegu (Ic), więc jej kierunek jest w całym zabiegu stały. Policzek
  // zewnętrzny łamie się dopiero przy Oc — stąd jego kierunek zależy od tego, czy dana
  // odległość d wypadła przed, czy po tym załamaniu. To właśnie ta różnica faz — gdy
  // kierunek zewnętrzny i wewnętrzny w tym samym punktcie NIE są zgodne — jest źródłem
  // "nienaturalnie szerokiego/obróconego" podstopnia opisanego w audycie: prosty odcinek
  // między punktem wewnętrznym i zewnętrznym łączy dwa punkty, które fizycznie "patrzą" w
  // innych kierunkach. Zamiast łatać to jednym warunkiem przy budowie podstopnia,
  // eksponujemy tu wprost oba kierunki dla każdej granicy — geometria podstopnia
  // (riserGeometry.js) korzysta z nich, żeby zbudować wachlarz paneli zamiast jednego,
  // błędnie zorientowanego płaskiego panelu (patrz buildWinderRiserPanels).
  function unit(dx, dy) {
    return normalizeVector({ x: dx, y: dy });
  }
  const innerDirConst = unit(innerTurnEnd.x - innerTurnStart.x, innerTurnEnd.y - innerTurnStart.y);
  const outerSeg1Len = Math.hypot(Oc.x - outerTurnStart.x, Oc.y - outerTurnStart.y);
  const outerDirBeforeBend = unit(Oc.x - outerTurnStart.x, Oc.y - outerTurnStart.y);
  const outerDirAfterBend = unit(outerTurnEnd.x - Oc.x, outerTurnEnd.y - Oc.y);
  function outerDirectionAtDistance(d) {
    return d <= outerSeg1Len ? outerDirBeforeBend : outerDirAfterBend;
  }

  const outerPts = [];
  const innerPts = [];
  const outerDirAt = [];
  const innerDirAt = [];
  for (let k = 0; k <= numTreads; k++) {
    if (k <= treadsIn) {
      const y = k * treadGoing;
      outerPts.push({ x: 0, y });
      innerPts.push({ x: stairWidth, y });
      outerDirAt.push({ x: 0, y: 1 });
      innerDirAt.push({ x: 0, y: 1 });
    } else if (k >= treadsIn + windersCount) {
      const m = k - (treadsIn + windersCount);
      const x = turnZoneEndWalk.x + m * treadGoing;
      outerPts.push({ x, y: Yc + stairWidth });
      innerPts.push({ x, y: Yc });
      outerDirAt.push({ x: 1, y: 0 });
      innerDirAt.push({ x: 1, y: 0 });
    } else {
      const f = (k - treadsIn) / windersCount;
      outerPts.push(pointAtDistance(outerTurnPath, outerTurnCum, f * outerTurnLen));
      innerPts.push(pointAtDistance(innerTurnPath, innerTurnCum, f * innerTurnLen));
      outerDirAt.push(outerDirectionAtDistance(f * outerTurnLen));
      innerDirAt.push(innerDirConst);
    }
  }

  const treads = [];
  for (let i = 0; i < numTreads; i++) {
    const k0 = i;
    const k1 = i + 1;
    const isWinder = k0 >= treadsIn && k0 < treadsIn + windersCount;

    let outerChain, innerChain;
    if (k0 >= treadsIn && k1 <= treadsIn + windersCount) {
      const f0 = (k0 - treadsIn) / windersCount;
      const f1 = (k1 - treadsIn) / windersCount;
      outerChain = subPathPoints(outerTurnPath, outerTurnCum, f0 * outerTurnLen, f1 * outerTurnLen);
      innerChain = subPathPoints(innerTurnPath, innerTurnCum, f0 * innerTurnLen, f1 * innerTurnLen);
    } else {
      outerChain = [outerPts[k0], outerPts[k1]];
      innerChain = [innerPts[k0], innerPts[k1]];
    }

    const inner0 = innerPts[k0];
    const inner1 = innerPts[k1];
    const outer0 = outerPts[k0];
    const outer1 = outerPts[k1];

    const outline = [...innerChain, ...[...outerChain].reverse()];

    const tread = {
      index: startIndex + i,
      type: isWinder ? 'winder' : 'straight',
      outline,
      frontEdge: [inner0, outer0],
      backEdge: [inner1, outer1],
      innerChain,
      outerChain,
    };

    // Dane zabiegowe stopnia (czoło/tył/kierunek/pozycja na walkline/szerokości) — patrz
    // docs/model/STAIRCASE_DATA_MODEL.md §4.3/§4.6 i §4 audytu naprawy zabiegu. Wyłącznie
    // dla stopni zabiegowych — proste i podestowe mają stałe, zgodne kierunki wewn./zewn.,
    // więc to rozróżnienie nic by im nie dodało.
    if (isWinder) {
      const m = i - treadsIn;
      tread.winderInfo = {
        frontEdge: { inner: inner0, outer: outer0, innerDirection: innerDirAt[k0], outerDirection: outerDirAt[k0] },
        backEdge: { inner: inner1, outer: outer1, innerDirection: innerDirAt[k1], outerDirection: outerDirAt[k1] },
        direction: unit(
          innerDirConst.x + outerDirectionAtDistance(((m + 0.5) / windersCount) * outerTurnLen).x,
          innerDirConst.y + outerDirectionAtDistance(((m + 0.5) / windersCount) * outerTurnLen).y
        ),
        stationStart: m * treadGoing,
        stationEnd: (m + 1) * treadGoing,
        widths: {
          atFront: Math.hypot(outer0.x - inner0.x, outer0.y - inner0.y),
          atBack: Math.hypot(outer1.x - inner1.x, outer1.y - inner1.y),
        },
        walklinePosition: { index: m, count: windersCount, fractionStart: m / windersCount, fractionEnd: (m + 1) / windersCount },
      };
    }

    treads.push(tread);
  }

  return {
    outerPath,
    innerPath,
    treads,
    turnInfo: {
      type: 'winder',
      innerCorner: Ic,
      outerCorner: Oc,
      innerTurnSegmentLength: innerTurnLen / windersCount,
      // Policzek zewnętrzny ma tu jedno ostre załamanie (przy Oc) — policzek wewnętrzny
      // "obraca się" stopniowo przez cały zabieg (metoda proporcjonalna), więc nie ma
      // pojedynczego ostrego punktu do domykania przy braku słupa.
      outerBendPoint: Oc,
      innerBendPoint: null,
      method: 'proportional',
    },
    walkline: (() => {
      const points = innerPts.map((inner, k) => walkPointOnEdge(inner, outerPts[k], stairWidth, walklineOffset));
      return { path: points, points };
    })(),
    numTreadsUsed: numTreads,
    exitOuterPoint: outerPath[outerPath.length - 1],
  };
}

// Podest: płaski prostokąt wypełniający zakręt zamiast stopni zabiegowych.
// Buduje też, tak jak buildTurnLocal, proste stopnie WEJŚCIOWE (treadsIn) i WYJŚCIOWE
// (treadsOut) w tym samym lokalnym układzie — inaczej ginęłyby (nie są budowane nigdzie indziej).
//
// Its size (user requests 2026-11-02: the landing's depth, flights of different widths, flights A and C apart):
// `widthIn` / `widthOut` = the incoming / exit flight's width, `depthIn` = the landing along the incoming flight (at
// least the exit's width), `depthOut` = along the exit flight (at least the incoming width) — all the stair's width by
// default (the old square). The exit flight lies against the OUTER side (the far wall); where the landing is larger its
// dusza side has a free edge between the incoming flight's inner corner and the exit flight's (an inner chain — the
// inner wanga runs along it). An L / U uses depthIn on its first turn, depthOut on the second (the U's two halves
// equally deep); a U's big landing is its two halves (planLayout.js buildMultiTurnLayout).
function buildLandingLocal({ stairWidth, treadGoing, walklineOffset }, treadsIn, treadsOut, startIndex, { widthIn = stairWidth, widthOut = stairWidth, depthIn = widthOut, depthOut = widthIn, overlapIn = 0, overlapOut = 0 } = {}) {
  // `overlapIn` / `overlapOut`: the landing shorter than its flight is wide — a U whose flights A and C share a strip of
  // the plan (C's inner wanga above A's, `landingFlightGap` < 0)
  const W = widthIn;
  const Y = Math.max(widthOut, depthIn) - overlapIn;
  const X = Math.max(widthIn, depthOut) - overlapOut;
  const overlapping = overlapIn > 0 || overlapOut > 0;
  const Yc = treadsIn * treadGoing;
  const Ic = { x: W, y: Yc }; // the incoming flight's inner corner
  const exitInner = { x: X, y: Yc + Y - widthOut }; // where the exit flight's inner line begins
  // A landing longer than its incoming flight is wide (X > W) AND deeper than its exit flight is wide (Y > widthOut) —
  // a U's half landing lengthened along a missing flight B (halfExtra): it takes only flight B's own strip, an L
  // shape, not the whole rectangle (user report 2026-12-14: with B narrower than the landings the lengthened landings
  // ran over the wall between the flights; the inner line went out and back between them). The inner line runs on
  // along the incoming flight's line to the exit's inner line, then along it.
  const notched = X > W + 1e-6 && Y > widthOut + 1e-6;
  const nearInner = notched ? { x: W, y: exitInner.y } : { x: X, y: Yc }; // (= Ic unless the landing runs on past it along the exit)
  const IcFront = { x: X, y: Yc + Y };
  const Oc = { x: 0, y: Yc + Y };
  const rearOuterLanding = { x: 0, y: Yc };
  const dedupe = (pts) => pts.filter((p, i) => i === 0 || !pointsEqual(p, pts[i - 1]));

  const treads = [];
  let idx = startIndex;

  const pushStraight = (inner0, inner1, outer0, outer1) => {
    treads.push({
      index: idx++,
      type: 'straight',
      outline: [inner0, inner1, outer1, outer0],
      frontEdge: [inner0, outer0],
      backEdge: [inner1, outer1],
      innerChain: [inner0, inner1],
      outerChain: [outer0, outer1],
    });
  };

  for (let k = 0; k < treadsIn; k++) {
    const y0 = k * treadGoing;
    const y1 = (k + 1) * treadGoing;
    pushStraight({ x: W, y: y0 }, { x: W, y: y1 }, { x: 0, y: y0 }, { x: 0, y: y1 });
  }

  // Podest ma DWA różne kierunki wejścia/wyjścia (wchodzi się od Yc, wychodzi się przy
  // x=X) — w przeciwieństwie do zwykłego stopnia to NIE jest ten sam kierunek.
  // backEdge (krawędź wyjściowa) musi więc leżeć na x=X (tam gdzie zaczyna się
  // pierwszy stopień odcinka wyjściowego), a nie na y=Yc+Y jak wcześniej błędnie
  // przyjęto — to właśnie ta pomyłka obracała ząb wcięcia policzka o 90° i dawała naprzemienne
  // kolizje/szczeliny. outerChain łamie się w Oc (analogicznie do zabiegu, opasuje zewnętrzny
  // narożnik, bo ani ostatni stopień odc. wejściowego ani pierwszy stopień odc. wyjściowego
  // nie sięgają tam same). innerChain: for the square landing EMPTY — the entry-inner and exit-inner point are the
  // same point Ic (the post's corner, zero length); a deeper landing has its free dusza edge there (Ic → exitInner,
  // or Ic → nearInner).
  // (flights sharing a strip: the line only turns back inside the central post — no free edge, and the landing's outline
  // ends at its own side, not at the flight's)
  const innerChain = overlapping ? [] : dedupe([Ic, nearInner, exitInner]);
  treads.push({
    index: idx++,
    type: 'landing',
    outline: overlapping ? [{ x: X, y: Yc }, IcFront, Oc, rearOuterLanding] : dedupe([Ic, nearInner, exitInner, IcFront, Oc, rearOuterLanding]),
    frontEdge: [Ic, rearOuterLanding],
    backEdge: [exitInner, IcFront],
    innerChain: innerChain.length > 1 ? innerChain : [],
    outerChain: [rearOuterLanding, Oc, IcFront],
  });

  for (let m = 0; m < treadsOut; m++) {
    const x0 = X + m * treadGoing;
    const x1 = X + (m + 1) * treadGoing;
    pushStraight({ x: x0, y: exitInner.y }, { x: x1, y: exitInner.y }, { x: x0, y: Yc + Y }, { x: x1, y: Yc + Y });
  }

  const xEnd = X + treadsOut * treadGoing;
  const outerPath = [{ x: 0, y: 0 }, Oc, { x: xEnd, y: Yc + Y }];
  const innerPath = dedupe([{ x: W, y: 0 }, Ic, nearInner, exitInner, { x: xEnd, y: exitInner.y }]);
  // where the inner line turns first: at the incoming flight's inner corner when the landing runs on past it along the
  // exit, else (straight on along the incoming flight's line) where the exit flight begins
  const innerCorner = notched ? nearInner : X > W ? Ic : exitInner;

  return {
    outerPath,
    innerPath,
    treads,
    turnInfo: {
      type: 'landing',
      innerCorner,
      outerCorner: Oc,
      innerTurnSegmentLength: null,
      // Zewnętrzny policzek łamie się ostro w Oc. Wewnętrzny nie ma własnego panelu (patrz
      // wyżej) — ale ostatni stopień wejściowy i pierwszy wyjściowy stykają się bezpośrednio
      // w Ic, więc TO jest właściwy punkt do domknięcia zakładką przy braku słupa.
      outerBendPoint: Oc,
      innerBendPoint: innerCorner,
      landingSizeMm: { alongIn: Y, alongOut: X },
    },
    // across the landing the walkline is the same quarter arc round the inner corner as in a winder turn (round the
    // exit flight's inner start, with a straight before it when the landing is deeper)
    walkline: (() => {
      const off = walklineOffset;
      const points = [];
      for (let k = 0; k <= treadsIn; k++) points.push({ x: W - off, y: k * treadGoing });
      for (let m = 0; m <= treadsOut; m++) points.push({ x: X + m * treadGoing, y: exitInner.y + off });
      const path = [{ x: W - off, y: 0 }, ...landingArcPoints(W, off, exitInner.y), { x: xEnd, y: exitInner.y + off }].filter(
        (p, i, all) => i === 0 || Math.hypot(p.x - all[i - 1].x, p.y - all[i - 1].y) > 1e-6
      );
      return { path, points };
    })(),
    numTreadsUsed: treadsIn + 1 + treadsOut,
    exitOuterPoint: outerPath[outerPath.length - 1],
  };
}

// The point where segments a1-a2 and b1-b2 cross (strictly inside both), or null.
function segmentCrossing(a1, a2, b1, b2) {
  const d1 = { x: a2.x - a1.x, y: a2.y - a1.y };
  const d2 = { x: b2.x - b1.x, y: b2.y - b1.y };
  const den = d1.x * d2.y - d1.y * d2.x;
  if (Math.abs(den) < 1e-12) return null;
  const w = { x: b1.x - a1.x, y: b1.y - a1.y };
  const t = (w.x * d2.y - w.y * d2.x) / den;
  const u = (w.x * d1.y - w.y * d1.x) / den;
  if (!(t > 1e-9 && t < 1 - 1e-9 && u > 1e-9 && u < 1 - 1e-9)) return null;
  return { x: a1.x + d1.x * t, y: a1.y + d1.y * t };
}

/**
 * The distance between flight A's and C's inner lines a U with two landings asks for: `uFlightGapMm`, or minus one board
 * with `uFlightsStacked` (C's inner wanga straight above A's) — only where no tread of B stands between the landings.
 */
export function landingFlightGap(config) {
  if (isLandingGapU(config) && config.uFlightsStacked) return -(Number(config.stringerThickness) || 0);
  return Math.max(0, Number(config.uFlightGapMm) || 0);
}

/** A U with two landings and nothing between them: one big landing, or two half landings with no tread in B. */
export function isLandingGapU(config) {
  return config.stairType === 'U' && config.turn1Type === 'landing' && config.turn2Type === 'landing' && (!!config.mergeLandings || !(Number(config.treadsLegB) > 0));
}

// One central post holds both inner boards (the rule of the 180° winder zone below): axis gap <= post − board; flights
// touching or sharing a strip have one in any case.
const oneCentralPost = (gap, config) => gap <= 1e-6 || gap + 2 * (Number(config.stringerThickness) || 0) <= (Number(config.postSize) || 0) + 1e-6;

function halfTurnPostSpots(params, geo) {
  const t = params.stringerThickness || 0;
  const y = geo.Yc + t / 2;
  if (params.innerGap + t <= (params.postSize || 0) - t + 1e-6) return [{ at: { x: geo.centre.x, y }, anchors: [geo.c1, geo.c2] }];
  return [
    { at: { x: geo.c1.x - t / 2, y }, anchors: [geo.c1] },
    { at: { x: geo.c2.x + t / 2, y }, anchors: [geo.c2] },
  ];
}

// ONE 180° winder zone of a U stair with no middle flight (winderArc.js halfTurnWinderGeometry): straight treads of A,
// the winders round the dusza, straight treads of C coming back. Same local frame and output shape as buildTurnLocal;
// a single turn with BOTH inner corners (`innerCorners`) — one central post stands between them (postSolver.js).
function buildHalfTurnLocal(params, treadsIn, windersCount, treadsOut) {
  const off = fittingHalfTurnOffset(params, windersCount);
  const geo = off === null ? null : halfTurnWinderGeometry({ ...params, walklineOffset: off }, treadsIn, windersCount);
  if (!geo) return null;
  const { stairWidth: W, treadGoing: g } = params;
  const { s0, c1, c2, xInnerC, xOuterC, yOuter, yZoneEndC } = geo;
  const zoneEnd = treadsIn + windersCount;
  const yEnd = yZoneEndC - treadsOut * g;
  // (flight C's own width and the zone's own depth to the end wall — winderArc.js halfTurnSizes)
  const Oc1 = { x: 0, y: yOuter };
  const Oc2 = { x: xOuterC, y: yOuter };
  const distinct = (pts) => pts.filter((p, i, all) => i === 0 || Math.hypot(p.x - all[i - 1].x, p.y - all[i - 1].y) > 1e-9);
  const outerPath = [{ x: 0, y: 0 }, Oc1, Oc2, { x: xOuterC, y: yEnd }];
  const innerPath = distinct([{ x: W, y: 0 }, c1, c2, { x: xInnerC, y: yEnd }]);
  const outerTurnPath = [{ x: 0, y: s0 }, Oc1, Oc2, { x: xOuterC, y: yZoneEndC }];
  const innerTurnPath = geo.innerPath;
  const outerTurnCum = cumulativeDistances(outerTurnPath);
  const innerTurnCum = cumulativeDistances(innerTurnPath);
  const innerC1Along = innerTurnCum[1];
  const innerC2Along = innerTurnPath.length > 3 ? innerTurnCum[2] : innerTurnCum[1];
  const numTreads = treadsIn + windersCount + treadsOut;
  const ENTRANCE = { x: 0, y: 1 };
  const EXIT = { x: 0, y: -1 };
  const ACROSS = { x: 1, y: 0 };
  const INNER_ACROSS = { x: Math.sign(c2.x - c1.x) || 1, y: 0 };

  const innerPts = [];
  const outerPts = [];
  const walkPts = [];
  const innerAlong = [];
  const outerAlong = [];
  const innerDirAt = [];
  const outerDirAt = [];
  for (let k = 0; k <= numTreads; k++) {
    if (k < treadsIn) {
      innerPts.push({ x: W, y: k * g });
      outerPts.push({ x: 0, y: k * g });
      walkPts.push({ x: W - off, y: k * g });
      innerDirAt.push(ENTRANCE);
      outerDirAt.push(ENTRANCE);
    } else if (k > zoneEnd) {
      const y = yZoneEndC - (k - zoneEnd) * g;
      innerPts.push({ x: xInnerC, y });
      outerPts.push({ x: xOuterC, y });
      walkPts.push({ x: xInnerC + off, y });
      innerDirAt.push(EXIT);
      outerDirAt.push(EXIT);
    } else {
      const b = geo.boundaries[k - treadsIn];
      innerPts.push(b.inner);
      outerPts.push(b.outer);
      walkPts.push(b.walk);
      const ia = b.innerAlong;
      const oa = alongOnPath(outerTurnPath, outerTurnCum, b.outer);
      innerAlong[k] = ia;
      outerAlong[k] = oa;
      const innerDir = ia <= innerC1Along + 1e-9 ? ENTRANCE : ia <= innerC2Along + 1e-9 ? INNER_ACROSS : EXIT;
      const outerDir = oa <= outerTurnCum[1] + 1e-9 ? ENTRANCE : oa <= outerTurnCum[2] + 1e-9 ? ACROSS : EXIT;
      innerDirAt.push(k === treadsIn ? ENTRANCE : k === zoneEnd ? EXIT : innerDir);
      outerDirAt.push(k === treadsIn ? ENTRANCE : k === zoneEnd ? EXIT : outerDir);
    }
  }

  const treads = [];
  for (let i = 0; i < numTreads; i++) {
    const k0 = i;
    const k1 = i + 1;
    const isWinder = k0 >= treadsIn && k0 < zoneEnd;
    const innerChain = isWinder ? subPathPoints(innerTurnPath, innerTurnCum, innerAlong[k0], innerAlong[k1]) : [innerPts[k0], innerPts[k1]];
    const outerChain = isWinder ? subPathPoints(outerTurnPath, outerTurnCum, outerAlong[k0], outerAlong[k1]) : [outerPts[k0], outerPts[k1]];
    // Round a dusza whose two sides overlap (C's wanga over A's), the front and back edges of a tread next to the
    // dusza's middle cross each other — inside the central post. Its outline then starts at that crossing (the post
    // cuts the tread there anyway, jointSolver.js); the chains and edges stay as they are.
    const tip = isWinder ? segmentCrossing(innerPts[k0], outerPts[k0], innerPts[k1], outerPts[k1]) : null;
    const tread = {
      index: i,
      type: isWinder ? 'winder' : 'straight',
      outline: tip ? [tip, ...[...outerChain].reverse()] : [...innerChain, ...[...outerChain].reverse()],
      frontEdge: [innerPts[k0], outerPts[k0]],
      backEdge: [innerPts[k1], outerPts[k1]],
      innerChain,
      outerChain,
    };
    if (isWinder) {
      const m = i - treadsIn;
      const inner0 = innerPts[k0];
      const inner1 = innerPts[k1];
      const outer0 = outerPts[k0];
      const outer1 = outerPts[k1];
      tread.winderInfo = {
        frontEdge: { inner: inner0, outer: outer0, innerDirection: innerDirAt[k0], outerDirection: outerDirAt[k0] },
        backEdge: { inner: inner1, outer: outer1, innerDirection: innerDirAt[k1], outerDirection: outerDirAt[k1] },
        direction: normalizeVector(geo.tangentAt(s0 + (m + 0.5) * g)),
        stationStart: m * g,
        stationEnd: (m + 1) * g,
        widths: {
          atFront: Math.hypot(outer0.x - inner0.x, outer0.y - inner0.y),
          atBack: Math.hypot(outer1.x - inner1.x, outer1.y - inner1.y),
        },
        walklinePosition: { index: m, count: windersCount, fractionStart: m / windersCount, fractionEnd: (m + 1) / windersCount },
      };
    }
    treads.push(tread);
  }

  const walkPath = distinct([{ x: W - off, y: 0 }, ...geo.arcPoints, { x: xInnerC + off, y: yEnd }]);
  return {
    outerPath,
    innerPath,
    treads,
    turnInfo: {
      type: 'winder',
      halfTurn: true,
      innerCorner: c1,
      innerCorners: [c1, c2],
      outerCorner: Oc1,
      outerCorners: [Oc1, Oc2],
      // the middle of the dusza (the half circle's centre)
      centre: { ...geo.centre },
      // Where the structural post(s) of the zone stand (postSolver.js). ONE central post (user decision) on the
      // wangi's axes — midway between A's and C's, half a board in from the dusza line — when it can hold both inner
      // boards (axis gap <= post size − board thickness); otherwise a post at each dusza corner, on the crossing of
      // A's (C's) axis with the dusza board's, the dusza board running between them.
      postSpots: halfTurnPostSpots(params, geo),
      innerTurnSegmentLength: geo.duszaWidth,
      outerBendPoint: Oc1,
      innerBendPoint: c1,
      method: 'walkline-half-arc',
      walklineOffsetMm: off,
      innerGapMm: params.innerGap,
      windersCount,
    },
    walkline: { path: walkPath, points: walkPts },
    numTreadsUsed: numTreads,
    exitOuterPoint: outerPath[outerPath.length - 1],
  };
}

function buildTurnOrLanding(turnType, params, treadsIn, windersCount, treadsOut, startIndex, pins, landingSize) {
  if (turnType === 'landing') return buildLandingLocal(params, treadsIn, treadsOut, startIndex, landingSize);
  // a winder turn: the flight entering it and the one leaving it may differ in width (the zone a rectangle)
  const sized = landingSize ? { ...params, stairWidth: landingSize.widthIn ?? params.stairWidth, exitWidth: landingSize.widthOut ?? params.stairWidth } : params;
  return buildTurnLocal(sized, treadsIn, windersCount, treadsOut, startIndex, pins);
}

// numTurns: 1 dla L, 2 dla U. turn1Type/turn2Type: 'winder' | 'landing' niezależnie na każdym zakręcie.
// An S stair (user request 2026-10-23): the second turn goes the OTHER way. It is built like any turn (in its native
// right-turn frame), mirrored there into a left turn and placed at the first turn's exit on the INNER line; then its
// two lines are swapped, so the plan keeps ONE inner line and ONE outer line through the whole stair (the inner line is
// the first turn's dusza, the outer line the second turn's). Its treads and the turn carry `duszaSide: 'outer'`.
function mirrorLocalTread(t) {
  return {
    ...t,
    outline: t.outline.map(mirrorX),
    frontEdge: t.frontEdge.map(mirrorX),
    backEdge: t.backEdge.map(mirrorX),
    innerChain: t.innerChain.map(mirrorX),
    outerChain: t.outerChain.map(mirrorX),
    ...(t.winderInfo ? { winderInfo: mirrorWinderInfo(t.winderInfo) } : {}),
  };
}

function swapWinderEdge(e) {
  return { inner: e.outer, outer: e.inner, innerDirection: e.outerDirection, outerDirection: e.innerDirection };
}

// The tread with its inner and outer sides exchanged (every [inner, outer] pair and every inner/outer chain).
function swapTreadSides(t) {
  return {
    ...t,
    // (the local mirror reversed the outline's winding — put it back, so every tread of the plan winds the same way)
    outline: [...t.outline].reverse(),
    frontEdge: [t.frontEdge[1], t.frontEdge[0]],
    backEdge: [t.backEdge[1], t.backEdge[0]],
    innerChain: t.outerChain,
    outerChain: t.innerChain,
    ...(t.winderInfo ? { winderInfo: { ...t.winderInfo, frontEdge: swapWinderEdge(t.winderInfo.frontEdge), backEdge: swapWinderEdge(t.winderInfo.backEdge) } } : {}),
    duszaSide: 'outer',
  };
}

// Where the line through p1-p2 crosses the line through q1-q2 (null when parallel).
function lineIntersection(p1, p2, q1, q2) {
  const d = { x: p2.x - p1.x, y: p2.y - p1.y };
  const e = { x: q2.x - q1.x, y: q2.y - q1.y };
  const den = d.x * e.y - d.y * e.x;
  if (Math.abs(den) < 1e-12) return null;
  const t = ((q1.x - p1.x) * e.y - (q1.y - p1.y) * e.x) / den;
  return { x: p1.x + t * d.x, y: p1.y + t * d.y };
}

function buildMultiTurnLayout(config, numTurnsOverride, { reverseSecond = false } = {}) {
  const { stairWidth, treadGoing, treadsLegA, windersPerTurn, treadsLegB, treadsLegC, walklineOffset, walklineSplitOffset, minInnerWidth, turnDirection, turn1Type, turn2Type, mergeLandings } = config;
  const numTurns = numTurnsOverride || 2;
  const params = { stairWidth, treadGoing, walklineOffset, walklineSplitOffset, minInnerWidth };
  // each turn's own split (how much of its winder zone lies before the arc's middle): `turnSplitOffsetsMm[k]` — set
  // only by the stairwell fit (stairwellFit.js solveFixedSides: a turn's winders shifted along the walkline so its two
  // sides come out exactly, user decision 2026-10-23) — else the one `walklineSplitOffset`
  const paramsOfTurn = (k) => {
    const v = Array.isArray(config.turnSplitOffsetsMm) ? Number(config.turnSplitOffsetsMm[k]) : NaN;
    return Number.isFinite(v) ? { ...params, walklineSplitOffset: v } : params;
  };
  // (buildTurnLocal lays winders out from the walkline; landings draw it as the same quarter arc)

  // "1 duży podest" zamiast 2 półpodestów: gdy OBA zakręty w U są typu 'landing' i mergeLandings
  // jest włączone, traktujemy je jako jedną, ciągłą platformę na jednej wysokości — patrz
  // mergeLandingPair(). Odcinek B (proste między zakrętami) nie ma tu fizycznego sensu (nie ma
  // czego wstawiać między dwie połówki jednego podestu), więc jest ignorowany. Przy
  // mergeLandings=false zachowanie wraca do 2 osobnych półpodestów na kolejnych wysokościach.
  // (not in an S: its two landings turn opposite ways, there is no one platform to make of them)
  const isBigLanding = numTurns === 2 && !reverseSecond && turn1Type === 'landing' && turn2Type === 'landing' && mergeLandings;
  // the landing's depth (config.landingDepthMm, null = the stair's width): the first turn's landing deeper along its
  // incoming flight, the second's (a U / S) along its exit — so both halves of a U reach equally far from flights A / C
  const landingDepth = Number(config.landingDepthMm) > stairWidth ? Number(config.landingDepthMm) : stairWidth;
  // a U with landings (user request 2026-11-02): flight C its own width (`stairWidthC`, null = the stair's width; a
  // winder turn keeps one width) and, on one big landing, flights A and C apart by `uFlightGapMm` (between their inner
  // lines — a wall between them); the big landing is then A + gap + C wide, its free edge between them an inner chain
  const widthC = numTurns === 2 && !reverseSecond && Number(config.stairWidthC) > 0 ? Number(config.stairWidthC) : stairWidth;
  // flight B's own width (L: the exit flight; U: between the turns) — `stairWidthB`, null = the stair's width; a winder
  // turn into it is then a rectangle (user request 2026-11-02: 3 winders 900 x 1080 meeting a 1080-deep landing)
  const widthB = !reverseSecond && Number(config.stairWidthB) > 0 ? Number(config.stairWidthB) : stairWidth;
  const gapAC = landingFlightGap(config);
  // flights A and C so close that ONE post holds both inner wangi; nothing of flight B is left between them then — the
  // two half landings meet along their whole depth
  const closeFlights = !reverseSecond && numTurns === 2 && isLandingGapU(config) && oneCentralPost(gapAC, config);
  const flightGap = isBigLanding ? Math.max(0, gapAC) : 0;
  const overlapAC = Math.max(0, -gapAC);
  // two half landings (user request 2026-11-02): the same distance between A's and C's inner lines — flight B makes up
  // B × going of it, the rest lengthens both half landings equally along B (a smaller value changes nothing)
  const halfLandingsU = numTurns === 2 && !reverseSecond && !isBigLanding && turn1Type === 'landing' && turn2Type === 'landing';
  const halfExtra = halfLandingsU ? Math.max(0, gapAC - (Number(treadsLegB) || 0) * treadGoing) / 2 : 0;
  const meetWidth = closeFlights ? Math.max(widthB, landingDepth) : widthB;
  const landing1 = isBigLanding
    ? { widthIn: stairWidth, widthOut: landingDepth, depthIn: landingDepth, depthOut: stairWidth + flightGap, overlapOut: overlapAC }
    : { widthIn: stairWidth, widthOut: meetWidth, depthIn: landingDepth, depthOut: stairWidth + halfExtra, overlapOut: overlapAC / 2 };
  const landing2 = isBigLanding
    ? { widthIn: landingDepth, widthOut: widthC, depthIn: widthC, depthOut: landingDepth }
    : { widthIn: meetWidth, widthOut: widthC, depthIn: widthC + halfExtra, depthOut: landingDepth, overlapIn: overlapAC / 2 };

  // U with no middle flight laid out as ONE 180° winder zone (config.uSingleWinderZone — winderArc.js isHalfTurnU)
  const half = numTurns === 2 && isHalfTurnU(config)
    ? buildHalfTurnLocal({ ...params, stairWidthC: widthC, zoneDepth: widthB, stringerThickness: config.stringerThickness, postSize: config.postSize, innerGap: halfTurnInnerGap(config.uAxisGapMm, config.stringerThickness) }, treadsLegA, halfTurnWinderCount(config), treadsLegC)
    : null;
  if (half) return finishLayout(config, { outerFullPath: half.outerPath, innerFullPath: half.innerPath, treads: half.treads, turns: [half.turnInfo], walkPath: half.walkline.path, walkPoints: half.walkline.points });

  // a flight that starts (ends) with winders starts (ends) at the inner corner — see winderArc.js pins
  const call1 = buildTurnOrLanding(turn1Type, paramsOfTurn(0), treadsLegA, windersPerTurn, isBigLanding ? 0 : treadsLegB, 0, {
    startsFlight: treadsLegA === 0,
    endsFlight: numTurns === 1 && treadsLegB === 0,
  }, landing1);

  let outerFullPath = [...call1.outerPath];
  let innerFullPath = [...call1.innerPath];
  let treads = [...call1.treads];
  const turns = [call1.turnInfo];
  let walkPath = [...call1.walkline.path];
  let walkPoints = [...call1.walkline.points];

  if (numTurns === 2 && reverseSecond) {
    // S: the second turn mirrored into a left turn, its local outer line starting on the first turn's inner line
    const frame2 = makeFrame(call1.innerPath[call1.innerPath.length - 1], IDENTITY_FRAME.right);
    const call2 = buildTurnOrLanding(turn2Type, paramsOfTurn(1), 0, windersPerTurn, treadsLegC, call1.numTreadsUsed, { endsFlight: treadsLegC === 0 }, { depthOut: landingDepth });
    const place = (pts) => transformPoints(pts.map(mirrorX), frame2);
    innerFullPath = innerFullPath.concat(place(call2.outerPath).slice(1));
    outerFullPath = outerFullPath.concat(place(call2.innerPath).slice(1));
    treads = treads.concat(call2.treads.map((t) => swapTreadSides(transformTread(mirrorLocalTread(t), frame2))));
    const walk2 = transformWalkline({ path: call2.walkline.path.map(mirrorX), points: call2.walkline.points.map((p) => (p ? mirrorX(p) : null)) }, frame2);
    // Across flight B the walkline goes over from turn 1's dusza (inner line) to turn 2's (outer line): one straight
    // from the last edge of turn 1's zone to the first edge of turn 2's — the "S" (user report 2026-10-23: drawn as
    // two parallel pieces with a jump across the stair). The same line as walklineModel.js duszaWeights.
    const kB0 = call1.numTreadsUsed - treadsLegB;
    const pB0 = walkPoints[kB0];
    const pBn = walk2.points[0];
    if (treadsLegB > 0 && pB0 && pBn) {
      walkPath = [...walkPath.slice(0, -1), pB0].filter((p, i, all) => i === 0 || Math.hypot(p.x - all[i - 1].x, p.y - all[i - 1].y) > 1e-6);
      walkPath = walkPath.concat(walk2.path);
      // the straight edges in between: their walkline points (edit pivots) on that straight
      for (let k = kB0 + 1; k < call1.numTreadsUsed; k++) {
        const [a, b] = treads[k].frontEdge;
        const hit = lineIntersection(pB0, pBn, a, b);
        if (hit) walkPoints[k] = hit;
      }
      walkPoints = walkPoints.slice(0, -1).concat(walk2.points);
    } else {
      walkPath = walkPath.concat(walk2.path.slice(1));
      walkPoints = walkPoints.concat(walk2.points.slice(1));
    }
    const at = (p) => (p ? toWorld(mirrorX(p), frame2) : null);
    turns.push({
      type: call2.turnInfo.type,
      // the dusza corner (its post) lies on the OUTER line of this plan
      duszaSide: 'outer',
      innerCorner: at(call2.turnInfo.innerCorner),
      outerCorner: at(call2.turnInfo.outerCorner),
      innerTurnSegmentLength: call2.turnInfo.innerTurnSegmentLength,
      outerBendPoint: at(call2.turnInfo.outerBendPoint),
      innerBendPoint: at(call2.turnInfo.innerBendPoint),
      ...(call2.turnInfo.method ? { method: call2.turnInfo.method } : {}),
      ...(call2.turnInfo.walklineOffsetMm !== undefined ? { walklineOffsetMm: call2.turnInfo.walklineOffsetMm } : {}),
    });
  } else if (numTurns === 2) {
    const frame2 = makeFrame(call1.exitOuterPoint, IDENTITY_FRAME.right);
    const call2 = buildTurnOrLanding(turn2Type, paramsOfTurn(1), 0, windersPerTurn, treadsLegC, call1.numTreadsUsed, { endsFlight: treadsLegC === 0 }, landing2);

    outerFullPath = outerFullPath.concat(transformPoints(call2.outerPath, frame2).slice(1));
    innerFullPath = innerFullPath.concat(transformPoints(call2.innerPath, frame2).slice(1));
    let call2Treads = call2.treads.map((t) => transformTread(t, frame2));
    const walk2 = transformWalkline(call2.walkline, frame2);
    walkPath = walkPath.concat(walk2.path.slice(1));
    walkPoints = walkPoints.concat(walk2.points.slice(1));

    if (isBigLanding) {
      const landingA = treads[treads.length - 1];
      const landingB = call2Treads[0];
      treads[treads.length - 1] = mergeLandingPair(landingA, landingB);
      call2Treads = call2Treads.slice(1).map((t) => ({ ...t, index: t.index - 1 }));
      walkPoints.splice(call1.numTreadsUsed, 1); // the boundary between the two halves is gone
    }

    treads = treads.concat(call2Treads);
    turns.push({
      type: call2.turnInfo.type,
      innerCorner: toWorld(call2.turnInfo.innerCorner, frame2),
      outerCorner: toWorld(call2.turnInfo.outerCorner, frame2),
      innerTurnSegmentLength: call2.turnInfo.innerTurnSegmentLength,
      outerBendPoint: call2.turnInfo.outerBendPoint ? toWorld(call2.turnInfo.outerBendPoint, frame2) : null,
      innerBendPoint: call2.turnInfo.innerBendPoint ? toWorld(call2.turnInfo.innerBendPoint, frame2) : null,
      ...(call2.turnInfo.method ? { method: call2.turnInfo.method } : {}),
      ...(call2.turnInfo.walklineOffsetMm !== undefined ? { walklineOffsetMm: call2.turnInfo.walklineOffsetMm } : {}),
    });
    if (closeFlights) {
      // ONE post midway between the two inner wangi (user report 2026-12-29: with the flights touching it stood on C's
      // axis, half of A's wanga beside it), in line with the landings' front edge
      const c1 = { x: stairWidth, y: treadsLegA * treadGoing };
      const c2 = { x: stairWidth + gapAC, y: c1.y };
      Object.assign(turns[0], { innerCorner: c1, innerGapMm: gapAC, postSpots: [{ at: { x: (c1.x + c2.x) / 2, y: c1.y }, anchors: [c1, c2] }] });
      Object.assign(turns[1], { innerCorner: c2, postSpots: [] });
      // the edge the two half landings share is no tread end in a wanga: its inner corner stays (edgeOverrides.js)
      if (!isBigLanding) {
        treads[treadsLegA] = { ...treads[treadsLegA], landingSplitEdge: 'back' };
        treads[treadsLegA + 1] = { ...treads[treadsLegA + 1], landingSplitEdge: 'front' };
      }
    }
  }

  return finishLayout(config, { outerFullPath, innerFullPath, treads, turns, walkPath, walkPoints });
}

// Mirrors a right-turn layout for a left turn and packs the result.
function finishLayout({ turnDirection }, { outerFullPath, innerFullPath, treads, turns, walkPath, walkPoints }) {
  if (turnDirection === 'left') {
    outerFullPath = outerFullPath.map(mirrorX);
    innerFullPath = innerFullPath.map(mirrorX);
    treads = treads.map((t) => ({
      ...t,
      outline: t.outline.map(mirrorX),
      frontEdge: t.frontEdge.map(mirrorX),
      backEdge: t.backEdge.map(mirrorX),
      innerChain: t.innerChain.map(mirrorX),
      outerChain: t.outerChain.map(mirrorX),
      ...(t.winderInfo ? { winderInfo: mirrorWinderInfo(t.winderInfo) } : {}),
    }));
    walkPath = walkPath.map(mirrorX);
    walkPoints = walkPoints.map((p) => (p ? mirrorX(p) : null));
    for (const t of turns) {
      t.innerCorner = mirrorX(t.innerCorner);
      t.outerCorner = mirrorX(t.outerCorner);
      if (t.outerBendPoint) t.outerBendPoint = mirrorX(t.outerBendPoint);
      if (t.innerBendPoint) t.innerBendPoint = mirrorX(t.innerBendPoint);
      if (t.innerCorners) t.innerCorners = t.innerCorners.map(mirrorX);
      if (t.outerCorners) t.outerCorners = t.outerCorners.map(mirrorX);
      if (t.centre) t.centre = mirrorX(t.centre);
      if (t.postSpots) t.postSpots = t.postSpots.map((p) => ({ at: mirrorX(p.at), anchors: p.anchors.map(mirrorX) }));
    }
  }

  return {
    outerFullPath,
    innerFullPath,
    treads,
    turns,
    walkline: { path: walkPath, points: walkPoints },
    // Outer AND inner line: a straight stair's outer line alone is one segment with zero width.
    bounds: computeBounds([...outerFullPath, ...innerFullPath]),
  };
}

function computeBounds(path) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of path) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  return { minX, maxX, minY, maxY };
}
