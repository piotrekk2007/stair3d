import { pointsEqual, signedPolygonArea, normalizeVector, cumulativeDistances, subPathPoints } from './pathUtils.js';
import { concreteTreadRecessMm } from './concreteStair.js';
import { CONSTRUCTION_TYPES, constructionTypeForSide, housingDepthMm } from './stringerModel.js';

// Każda z (numTreads + 1) granic między stopniami jest adresowana "indeksem granicy":
// 0 = krawędź czołowa pierwszego stopnia (jego frontEdge), N = krawędź tylna ostatniego
// stopnia (jego backEdge), a każda pośrednia i (0<i<N) to WSPÓLNA krawędź —
// treads[i-1].backEdge === treads[i].frontEdge (te same 2 punkty, [wewnętrzny, zewnętrzny]).
//
// Zwraca { before, after, current } — stopnie sąsiadujące z granicą (jeden z nich może być
// null na krańcach biegu) i aktualne (wzorcowe, z formuły) punkty tej granicy jako
// [wewnętrzny, zewnętrzny]. `current` to null, gdy boundaryIndex wypadł poza dzisiejszy zakres
// stopni (np. po zmianie liczby stopni granica przestała istnieć).
export function getBoundaryPoints(treads, boundaryIndex) {
  const n = treads.length;
  if (boundaryIndex < 0 || boundaryIndex > n || n === 0) return { before: null, after: null, current: null };
  if (boundaryIndex === 0) {
    const after = treads[0];
    return { before: null, after, current: after.frontEdge };
  }
  if (boundaryIndex === n) {
    const before = treads[n - 1];
    return { before, after: null, current: before.backEdge };
  }
  const before = treads[boundaryIndex - 1];
  const after = treads[boundaryIndex];
  return { before, after, current: after.frontEdge };
}

// Jak getBoundaryPoints, ale zwraca WYŁĄCZNIE punkty [wewnętrzny, zewnętrzny] z SUROWEGO,
// nieedytowanego łańcucha (innerChain/outerChain) — czyli NominalEdgeGeometry z
// docs/model/STAIRCASE_DATA_MODEL.md §3, nigdy FinalEdgeGeometry. Używane wszędzie tam, gdzie
// linia ma pozostać konstrukcyjnym odniesieniem niezależnym od ręcznej edycji (np. walkline
// na planie 2D — patrz plan2d/plan2dRenderer.js) — dokładnie ta sama zasada, z której korzysta
// już stringerSolver.js. Zwraca null, gdy granica nie istnieje albo sąsiadujący stopień ma
// pusty łańcuch po tej stronie (np. wewnętrzna strona podestu).
export function getNominalBoundaryPoints(treads, boundaryIndex) {
  const n = treads.length;
  if (boundaryIndex < 0 || boundaryIndex > n || n === 0) return null;
  const tread = boundaryIndex === n ? treads[n - 1] : treads[boundaryIndex];
  if (!tread.innerChain?.length || !tread.outerChain?.length) return null;
  const inner = boundaryIndex === n ? tread.innerChain[tread.innerChain.length - 1] : tread.innerChain[0];
  const outer = boundaryIndex === n ? tread.outerChain[tread.outerChain.length - 1] : tread.outerChain[0];
  return [inner, outer];
}

// Podmienia (przez porównanie wartości z epsilonem) każde wystąpienie `oldPoint` na `newPoint`
// w polach stopnia opisujących jego WŁASNY, widoczny kształt: `outline` (bryła stopnia),
// `frontEdge`/`backEdge` (krawędzie, z których korzysta też nosek i podstopień — patrz
// treadGeometry.js/riserGeometry.js — więc one słusznie mają podążać za edycją).
//
// CELOWO NIE dotyka `innerChain`/`outerChain` — to jedyne pola, z których korzysta
// stringerSolver.js do budowania wangi. Wanga ma zostać na surowej, wzorcowej linii,
// dokładnie tak jak przy nosku (patrz treadGeometry.js/nosingUtils.js: nosek też liczy się
// z osobnej, nieedytowanej linii konstrukcyjnej, a wanga nigdy go "nie goni"). Bez tego
// rozdzielenia przesunięcie jednego punktu przekręcało od razu 2 sąsiednie panele wangi w
// przeciwne strony (bo każdy panel wangi liczy swoją płaszczyznę z WŁASNYCH dwóch końców
// outerChain/innerChain, niezależnie od sąsiada).
function retargetPoint(tread, oldPoint, newPoint) {
  const replace = (pts) => pts.map((p) => (pointsEqual(p, oldPoint) ? newPoint : p));
  tread.outline = replace(tread.outline);
  tread.frontEdge = replace(tread.frontEdge);
  tread.backEdge = replace(tread.backEdge);
}

// Pole powierzchni konturu (wzór Gaussa, patrz pathUtils.js signedPolygonArea — THE canonical
// implementation) — dodatnie i sensownie duże = kształt nie jest zdegenerowany/samoprzecinający
// się w prosty sposób. Używane jako lekka walidacja po edycji.
function signedArea(tread) {
  const pts = tread.outline;
  if (pts.length < 3) return 0;
  return signedPolygonArea(pts);
}

function cloneTread(tread) {
  return {
    ...tread,
    outline: [...tread.outline],
    frontEdge: [...tread.frontEdge],
    backEdge: [...tread.backEdge],
    innerChain: [...tread.innerChain],
    outerChain: [...tread.outerChain],
    ...(tread.innerSide ? { innerSide: [...tread.innerSide] } : {}),
    ...(tread.outerSide ? { outerSide: [...tread.outerSide] } : {}),
  };
}

// One manualEdgeOverrides entry as {inner?, outer?} — the moved end(s) of that boundary. The current shape stores
// both ends at once ({inner, outer}, written by the 2D editor's walkline-pivot drag); the older shape
// {movedEndpoint, point} (one end only) is still read, so older project files load unchanged.
export function edgeOverrideEndpoints(override) {
  if (!override || typeof override !== 'object') return {};
  const ok = (p) => p && Number.isFinite(p.x) && Number.isFinite(p.y);
  const out = {};
  if (ok(override.inner)) out.inner = { x: override.inner.x, y: override.inner.y };
  if (ok(override.outer)) out.outer = { x: override.outer.x, y: override.outer.y };
  if (!out.inner && !out.outer && (override.movedEndpoint === 'inner' || override.movedEndpoint === 'outer') && ok(override.point)) {
    out[override.movedEndpoint] = { x: override.point.x, y: override.point.y };
  }
  return out;
}

// Nakłada ręczne przesunięcia krawędzi (patrz schema.js/config.manualEdgeOverrides) na stopnie
// wyliczone wzorem. Wpis porusza jeden albo oba końce danej granicy (edgeOverrideEndpoints) — koniec
// bez edycji zostaje na aktualnej, wzorcowej pozycji. Jeśli wynikowy kształt
// któregoś z dotkniętych stopni wyszedłby zdegenerowany (zerowe/ujemne pole albo odwrócony
// zwrot), edycja tej granicy jest pomijana (z ostrzeżeniem w konsoli) — reszta nadal się
// stosuje. Zwraca nową tablicę stopni; nie mutuje `treads` przekazanego na wejściu.
export function applyManualEdgeOverrides(treads, overrides, report = null, paths = null) {
  const keys = overrides ? Object.keys(overrides) : [];
  if (keys.length === 0) return treads;

  const result = treads.map(cloneTread);
  // With the stair's inner/outer lines given, a tread next to an edited edge gets its outline RE-CUT along those lines
  // between its (final) edges — so an edge end may pass a corner of its line (the winders round a dusza: their ends
  // sit at or next to the corners); the corner simply goes to the tread it now lies in.
  const recut = paths ? outlineRecutter(paths) : null;

  for (const key of keys) {
    const boundaryIndex = Number(key);
    const override = overrides[key];
    if (!override || !Number.isInteger(boundaryIndex)) continue;

    const { before, after, current } = getBoundaryPoints(result, boundaryIndex);
    if (!current) {
      report?.skipped.push(boundaryIndex); // granica już nie istnieje przy dzisiejszej liczbie stopni
      continue;
    }

    const ends = edgeOverrideEndpoints(override);
    // [old, new] per moved end — both taken from the edge BEFORE either is moved
    const moves = [];
    if (ends.inner) moves.push([current[0], ends.inner]);
    if (ends.outer) moves.push([current[1], ends.outer]);
    if (moves.length === 0) continue;
    const affected = [before, after].filter(Boolean);

    const areasBefore = affected.map(signedArea);
    // (the raw outline of a winder at a dusza running backwards — a 180 degree zone with a narrow axis gap — crosses
    // itself by design, the housing recess resolves it; such a tread is only checked by its area)
    const simpleBefore = affected.map((t) => simpleOutline(t.outline));
    const saved = affected.map((t) => ({ outline: t.outline, innerSide: t.innerSide, outerSide: t.outerSide }));
    for (const [oldPoint, newPoint] of moves) for (const tread of affected) retargetPoint(tread, oldPoint, newPoint);
    if (recut) for (const tread of affected) recut(tread, result);
    const areasAfter = affected.map(signedArea);

    const broken =
      areasAfter.some((a, i) => Math.abs(a) < 1 || Math.sign(a) !== Math.sign(areasBefore[i])) || affected.some((t, i) => simpleBefore[i] && !simpleOutline(t.outline));
    if (broken) {
      for (const [oldPoint, newPoint] of [...moves].reverse()) for (const tread of affected) retargetPoint(tread, newPoint, oldPoint);
      affected.forEach((t, i) => Object.assign(t, saved[i]));
      report?.skipped.push(boundaryIndex);
    } else {
      report?.applied.push(boundaryIndex);
    }
  }

  return result;
}

// --- Re-cutting a tread's outline along the stair's lines ------------------------------------------------------------

const ON_LINE_MM = 0.5;

// Every position along `path` of the point p (a point where two pieces of the line overlap, as in a 180 degree zone
// whose two inner lines coincide, has more than one).
function alongsOf(path, cum, p) {
  const out = [];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    const ab = { x: b.x - a.x, y: b.y - a.y };
    const len2 = ab.x * ab.x + ab.y * ab.y;
    if (len2 === 0) continue;
    const t = Math.min(1, Math.max(0, ((p.x - a.x) * ab.x + (p.y - a.y) * ab.y) / len2));
    if (Math.hypot(a.x + ab.x * t - p.x, a.y + ab.y * t - p.y) <= ON_LINE_MM) out.push(cum[i - 1] + Math.sqrt(len2) * t);
  }
  return out;
}

// The outline re-cutter: a tread whose four corners lie on the stair's lines gets the pieces of those lines between
// its edges as its sides (innerSide / outerSide; the outline = innerSide + outerSide reversed, like the layout's own).
// The edge ends are read in stair order, each at the first position along its line not before the previous edge's
// end, so where two pieces of a line overlap every end is placed on the right one.
function outlineRecutter({ innerPath, outerPath }) {
  const lines = { inner: { path: innerPath, cum: cumulativeDistances(innerPath) }, outer: { path: outerPath, cum: cumulativeDistances(outerPath) } };
  return (tread, treads) => {
    if (!(tread.innerChain?.length >= 2) || !(tread.outerChain?.length >= 2)) return; // a landing side without a line
    const i = treads.indexOf(tread);
    const sides = {};
    for (const [side, k] of [['inner', 0], ['outer', 1]]) {
      const { path, cum } = lines[side];
      let prev = -Infinity;
      let from = null;
      let to = null;
      for (let j = 0; j <= i + 1 && j <= treads.length; j++) {
        const p = j < treads.length ? treads[j].frontEdge[k] : treads[treads.length - 1].backEdge[k];
        const candidates = alongsOf(path, cum, p);
        if (candidates.length === 0) return; // an end off its line (a free move): keep the outline as moved
        const after = candidates.filter((a) => a >= prev - ON_LINE_MM);
        const at = after.length ? Math.min(...after) : Math.max(...candidates);
        if (j === i) from = at;
        if (j === i + 1) to = at;
        prev = at;
      }
      if (from === null || to === null || to < from - 1e-6) return;
      sides[side] = subPathPoints(path, cum, from, to);
    }
    // a winder whose two edges cross before they reach the inner line (the narrow middle of a 180 degree zone) is the
    // triangle up to that crossing, as the layout cuts it
    const apex = segmentCrossing(tread.frontEdge[0], tread.frontEdge[1], tread.backEdge[0], tread.backEdge[1]);
    if (apex) {
      delete tread.innerSide;
      tread.outerSide = sides.outer;
      tread.outline = [apex, ...[...sides.outer].reverse()];
      return;
    }
    // an edge crossing a piece of the tread's own inner side (a dusza running backwards inside the stair, where the
    // wangi stand on each other) ends the side there
    let inner = sides.inner;
    for (let k = 1; k < inner.length; k++) {
      const x = segmentCrossing(inner[k - 1], inner[k], tread.backEdge[0], tread.backEdge[1]);
      if (x) {
        inner = [...inner.slice(0, k), x];
        break;
      }
    }
    for (let k = inner.length - 1; k >= 1; k--) {
      const x = segmentCrossing(inner[k - 1], inner[k], tread.frontEdge[0], tread.frontEdge[1]);
      if (x) {
        inner = [x, ...inner.slice(k)];
        break;
      }
    }
    tread.innerSide = inner;
    tread.outerSide = sides.outer;
    tread.outline = [...inner, ...[...sides.outer].reverse()];
  };
}

// The point where segments ab and cd properly cross; null when they do not.
function segmentCrossing(a, b, c, d) {
  const r = { x: b.x - a.x, y: b.y - a.y };
  const q = { x: d.x - c.x, y: d.y - c.y };
  const den = r.x * q.y - r.y * q.x;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c.x - a.x) * q.y - (c.y - a.y) * q.x) / den;
  const u = ((c.x - a.x) * r.y - (c.y - a.y) * r.x) / den;
  if (t <= 1e-9 || t >= 1 - 1e-9 || u <= 1e-9 || u >= 1 - 1e-9) return null;
  return { x: a.x + r.x * t, y: a.y + r.y * t };
}

// No two non-adjacent sides of the outline cross.
function simpleOutline(pts) {
  const n = pts.length;
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const proper = (a, b, c, d) => cross(c, d, a) * cross(c, d, b) < -1e-9 && cross(a, b, c) * cross(a, b, d) < -1e-9;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (proper(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n])) return false;
    }
  }
  return true;
}

// Which tread layout a set of edge edits was made on: the edits are keyed by boundary number and hold absolute points,
// so they only mean what they meant while the number of treads, winders and turns is the same. Stored with the edits
// (config.manualEdgeOverridesLayout) when an edge is edited; a different key now = the edits are out of date.
export function edgeLayoutKey(config) {
  const f = (k) => (config?.[k] === undefined ? '' : String(config[k]));
  return ['stairType', 'turnDirection', 'treadsLegA', 'treadsLegB', 'treadsLegC', 'windersPerTurn', 'turn1Type', 'turn2Type', 'mergeLandings', 'uSingleWinderZone', 'uWindersTotal']
    .map((k) => `${k}=${f(k)}`)
    .join(';');
}

/**
 * The edge edits after setting one boundary's edit, stamped with the tread layout it is made on. Edits made on another
 * layout (out of date — not applied) are dropped by this first edit on the new one; they no longer name these edges.
 * @returns {{manualEdgeOverrides: Object, manualEdgeOverridesLayout: string}}
 */
export function withEdgeOverride(config, boundaryIndex, override) {
  const key = edgeLayoutKey(config);
  const current = config.manualEdgeOverridesLayout && config.manualEdgeOverridesLayout !== key ? {} : { ...(config.manualEdgeOverrides || {}) };
  current[boundaryIndex] = override;
  return { manualEdgeOverrides: current, manualEdgeOverridesLayout: key };
}

/** The edge edits that really shape the layout now (the ones buildPlanLayout applied) — what the plan draws and edits. */
export function effectiveEdgeOverrides(planLayout, overrides) {
  const applied = new Set(planLayout?.edgeOverrideStatus?.applied || []);
  return Object.fromEntries(Object.entries(overrides || {}).filter(([k]) => applied.has(Number(k))));
}

// Przesuwa JEDEN róg stopnia (na krawędzi `edgeKey`, po stronie `sideIdx`) wzdłuż WŁASNEGO
// lokalnego kierunku tej krawędzi (od zawiasu — drugiego końca tej samej krawędzi — w stronę
// przesuwanego rogu) o `offsetMm`. To NIE jest projekcja na globalną oś biegu — dla stopnia
// zabiegowego front/back mają własne, niekoniecznie równoległe kierunki (patrz winderInfo), a
// ten kierunek zawsze poprawnie odzwierciedla "na zewnątrz od duszy" dla TEJ konkretnej
// krawędzi. Używa retargetPoint scoped do JEDNEGO stopnia — bez dotykania sąsiada, mimo że ten
// sam punkt (przed przesunięciem) mógł być z nim współdzielony.
function shiftEdgeCorner(tread, edgeKey, sideIdx, offsetMm) {
  const edge = tread[edgeKey];
  const hinge = edge[1 - sideIdx];
  const point = edge[sideIdx];
  const dir = normalizeVector({ x: point.x - hinge.x, y: point.y - hinge.y });
  const newPoint = { x: point.x + dir.x * offsetMm, y: point.y + dir.y * offsetMm };
  retargetPoint(tread, point, newPoint);
  return { oldPoint: point, newPoint };
}

// O ile (mm, per strona) koniec stopnia jest cofnięty od linii łańcucha przy wandze WPUSZCZANEJ — jako czysta
// funkcja config -> { inner, outer } (bez treads), żeby treadSolver.js mogło policzyć DOKŁADNIE to samo
// cofnięcie przy budowaniu "nominal" (patrz recessedEdge niżej), bez duplikowania warunku w dwóch miejscach.
//
// Wanga zajmuje pas [0, t] od łańcucha W GŁĄB schodów (lico zewnętrzne leży na łańcuchu — stringerRenderer.js),
// a gniazdo jest frezowane w jej licu WEWNĘTRZNYM na głębokość d = housingDepthMm(config) (parametr, domyślnie 20 mm). Stopień kończy się na dnie
// gniazda, czyli t − d od łańcucha (40 − 16 = 24 mm domyślnie). Wcześniej było tu samo d (16 mm) — stopień wchodził
// wtedy 24 mm w deskę przy gnieździe 16 mm, czyli 8 mm w lite drewno wangi.
// Wanga NAKŁADANA: stopień leży na wandze aż do jej lica zewnętrznego — cofnięcie 0.
export function housingRecessMm(config) {
  // Cantilever stair (cantileverModel.js): no wangi — the box ends a small gap before the wall (the outer line) and
  // reaches the free (inner) line.
  if (config?.stairConstruction === 'cantilever') {
    const gap = Number(config.cantileverWallGapMm);
    return { inner: 0, outer: Number.isFinite(gap) && gap > 0 ? gap : 0 };
  }
  const recessFor = (side) =>
    constructionTypeForSide(config, side) === CONSTRUCTION_TYPES.CLOSED ? Math.max(0, config.stringerThickness - housingDepthMm(config)) : 0;
  return { inner: recessFor('inner'), outer: recessFor('outer') };
}

// --- Cofnięcie końców stopnia przy wandze WPUSZCZANEJ ---------------------------------------------------------
//
// Koniec stopnia ma leżeć na linii RÓWNOLEGŁEJ do wangi, `depth` od jej łańcucha (dno gniazda) — nie `depth`
// wzdłuż krawędzi stopnia. Przy stopniach zabiegowych krawędzie biegną ukośnie do wangi; przesunięcie wzdłuż
// krawędzi dawało wtedy za każdym razem inne cofnięcie prostopadle do wangi (brzeg biegu falował), a wierzchołek
// stopnia leżący w narożniku wangi nie cofał się wcale. Teraz: róg przesuwa się wzdłuż SWOJEJ krawędzi do
// przecięcia z linią łańcucha odsuniętą o `depth` w stronę stopnia; wierzchołek łańcucha wewnątrz stopnia (narożnik
// wangi) — do przecięcia obu odsuniętych linii (ucios). Wszystko liczone z ORYGINALNYCH punktów, więc kolejność
// przesuwania rogów niczego nie zmienia. Wspólne dla applyHousingRecess (final) i treadSolver.js nominalEdgesOf
// (nominal) — nieedytowany stopień ma nominal == final bit w bit.

// Below this |sin| the tread edge runs (nearly) along the wanga — no sensible intersection; shift along the edge.
const RECESS_MIN_EDGE_SIN = 0.05;

function distinctChain(chain) {
  const out = [];
  for (const p of chain || []) if (out.length === 0 || !pointsEqual(out[out.length - 1], p)) out.push(p);
  return out;
}

// Unit normal of segment a->b pointing toward `toward` (the tread's side).
function normalToward(a, b, toward) {
  const d = normalizeVector({ x: b.x - a.x, y: b.y - a.y });
  let n = { x: -d.y, y: d.x };
  if ((toward.x - a.x) * n.x + (toward.y - a.y) * n.y < 0) n = { x: -n.x, y: -n.y };
  return n;
}

// Where `corner` lands when moved along its edge (corner -> hinge) onto the line parallel to chain segment a->b,
// `depth` toward the tread. Falls back to `depth` along the edge when the edge runs along the wanga.
function recessCorner(corner, hinge, a, b, depth, toward) {
  const n = normalToward(a, b, toward);
  const e = { x: hinge.x - corner.x, y: hinge.y - corner.y };
  const eLen = Math.hypot(e.x, e.y);
  const along = e.x * n.x + e.y * n.y;
  if (eLen < 1e-9) return corner;
  if (Math.abs(along) / eLen < RECESS_MIN_EDGE_SIN) return { x: corner.x + (e.x / eLen) * depth, y: corner.y + (e.y / eLen) * depth };
  const t = (depth - ((corner.x - a.x) * n.x + (corner.y - a.y) * n.y)) / along;
  return { x: corner.x + e.x * t, y: corner.y + e.y * t };
}

/**
 * The tread's recessed geometry for the given per-side depths — pure, from the ORIGINAL points only.
 * @param {{frontEdge, backEdge, innerChain, outerChain}} tread  (frontEdge/backEdge = [inner, outer])
 * @param {{inner:number, outer:number}} depthMm
 * @returns {{front:[{x,y},{x,y}], back:[{x,y},{x,y}], interior: {from:{x,y}, to:{x,y}}[]}}
 */
export function recessTreadToWangi(tread, depthMm) {
  const front = [...tread.frontEdge];
  const back = [...tread.backEdge];
  const interior = [];
  // (the sides an edge edit re-cut the outline to, applyManualEdgeOverrides, or the layout's own chains)
  const chains = { inner: distinctChain(tread.innerSide || tread.innerChain), outer: distinctChain(tread.outerSide || tread.outerChain) };
  for (const [side, idx] of [['inner', 0], ['outer', 1]]) {
    const depth = depthMm[side];
    if (!(depth > 0)) continue;
    const chain = chains[side];
    // "Toward the tread" from each end's OWN edge: the front corner's segment of the chain points to the front edge's
    // other end, the back corner's to the back edge's. (The middle of the other chain was used before — wrong for a
    // chain that turns back round a 180° winder zone's dusza, where that middle can lie on the other flight's side.)
    const towardFront = tread.frontEdge[1 - idx];
    const towardBack = tread.backEdge[1 - idx];
    if (chain.length < 2) {
      // no chain to measure from (a collapsed dusza point): the old rule, `depth` along the edge
      // (not on the edge two half landings share over one central post — planLayout.js `landingSplitEdge`)
      if (tread.landingSplitEdge !== 'front') front[idx] = shiftAlong(tread.frontEdge[idx], tread.frontEdge[1 - idx], depth);
      if (tread.landingSplitEdge !== 'back') back[idx] = shiftAlong(tread.backEdge[idx], tread.backEdge[1 - idx], depth);
      continue;
    }
    front[idx] = recessCorner(tread.frontEdge[idx], tread.frontEdge[1 - idx], chain[0], chain[1], depth, towardFront);
    back[idx] = recessCorner(tread.backEdge[idx], tread.backEdge[1 - idx], chain[chain.length - 2], chain[chain.length - 1], depth, towardBack);
    for (let i = 1; i < chain.length - 1; i++) {
      // the piece before a chain corner faces the tread's front, the piece after it the tread's back
      const n1 = normalToward(chain[i - 1], chain[i], towardFront);
      const n2 = normalToward(chain[i], chain[i + 1], towardBack);
      const denom = 1 + n1.x * n2.x + n1.y * n2.y;
      const n = denom < 1e-6 ? n2 : { x: (n1.x + n2.x) / denom, y: (n1.y + n2.y) / denom };
      interior.push({ from: chain[i], to: { x: chain[i].x + n.x * depth, y: chain[i].y + n.y * depth } });
    }
  }
  return { front, back, interior };
}

function shiftAlong(point, hinge, depth) {
  const dir = normalizeVector({ x: hinge.x - point.x, y: hinge.y - point.y });
  return { x: point.x + dir.x * depth, y: point.y + dir.y * depth };
}

// Nominal edges for treadSolver.js: the same recess, computed on the RAW edges (see nominalEdgesOf).
export function recessedEdges(tread, depthMm) {
  const { front, back } = recessTreadToWangi(tread, depthMm);
  return { front, back };
}

// Automatyczne wgłębienie krawędzi stopnia po stronie WPUSZCZANEJ (housed) wangi — konsekwencja
// wybranego typu konstrukcji, NIE ręczna edycja użytkownika (patrz stringerModel.js
// constructionTypeForSide). Na wandze wpuszczanej stopień jest wsuwany w gniazdo wyfrezowane w
// jej licu wewnętrznym na głębokość housingDepthMm(config) — jego koniec leży więc na dnie
// gniazda, housingRecessMm() od łańcucha (grubość wangi − głębokość gniazda), na linii równoległej do wangi
// (recessTreadToWangi). Na wandze nakładanej stopień LEŻY na wandze — ta strona zostaje nietknięta.
//
// Ręczne wysunięcie (applyTreadOverhangs), jeśli jest, liczy się od już-wgłębionej krawędzi. Nigdy nie dotyka
// innerChain/outerChain — wanga nie przesuwa się ani o milimetr tylko dlatego, że wyfrezowano w niej gniazdo.
export function applyHousingRecess(treads, config) {
  const housed = housingRecessMm(config);
  // a tread on the concrete flight (concreteStair.js) is housed in no wanga — but ends at the face of a wall standing
  // above the flight there
  const onConcrete = concreteTreadRecessMm(config);
  const none = (r) => r.inner === 0 && r.outer === 0;
  if (none(housed) && (none(onConcrete) || !treads.some((t) => t.onConcrete))) return treads;

  const result = treads.map(cloneTread);
  for (const tread of result) {
    if (!tread.frontEdge?.length || !tread.backEdge?.length) continue; // np. podest bez jednej strony
    const recessMm = tread.onConcrete ? concreteTreadRecessMm(config, tread) : housed;
    if (none(recessMm)) continue;

    // Oba cofnięcia razem muszą się zmieścić w krawędzi stopnia.
    const edgeLen = (e) => Math.hypot(e[1].x - e[0].x, e[1].y - e[0].y);
    if (Math.min(edgeLen(tread.frontEdge), edgeLen(tread.backEdge)) <= recessMm.inner + recessMm.outer) {
      console.warn(`Pominięto automatyczne wgłębienie stopnia ${tread.index}: przy tej szerokości biegu i głębokości wręgi stopień stałby się niepoprawny.`);
      continue;
    }

    const original = { outline: [...tread.outline], frontEdge: [...tread.frontEdge], backEdge: [...tread.backEdge] };
    const before = signedArea(tread);
    const { front, back, interior } = recessTreadToWangi(tread, recessMm);
    const frontMap = [
      [original.frontEdge[0], front[0]],
      [original.frontEdge[1], front[1]],
    ];
    const backMap = [
      [original.backEdge[0], back[0]],
      [original.backEdge[1], back[1]],
    ];
    // (a half landing's corner on the post is one point of both edges: the shared edge's own corner is the outline's)
    const map = [
      ...(tread.landingSplitEdge === 'back' ? [...backMap, ...frontMap] : [...frontMap, ...backMap]),
      ...interior.map((m) => [m.from, m.to]),
    ];
    // Each outline point takes the first not-yet-used matching corner, in outline order: where the inner line turns
    // back on itself (a 180° winder zone whose two inner lines coincide) the front and back inner corners are ONE
    // point, met twice along the outline — the first time it is the front corner, the second time the back one.
    const used = new Set();
    const moveTo = (p) => {
      let i = map.findIndex(([from], k) => !used.has(k) && pointsEqual(from, p));
      if (i < 0) i = map.findIndex(([from]) => pointsEqual(from, p));
      if (i < 0) return p;
      used.add(i);
      return map[i][1];
    };
    tread.outline = original.outline.map(moveTo);
    tread.frontEdge = front;
    tread.backEdge = back;
    const after = signedArea(tread);

    if (Math.abs(after) < 1 || Math.sign(after) !== Math.sign(before)) {
      Object.assign(tread, original);
      console.warn(`Pominięto automatyczne wgłębienie stopnia ${tread.index}: przy tej szerokości biegu i głębokości wręgi stopień stałby się niepoprawny.`);
    }
  }
  return result;
}

// Ręczne "wysunięcie" bocznej krawędzi POJEDYNCZEGO stopnia — patrz schema.js/
// config.manualTreadOverhangs. W przeciwieństwie do applyManualEdgeOverrides powyżej, NIGDY
// nie dotyka sąsiedniego stopnia: przesuwa WŁASNY front-róg i back-róg danego stopnia po
// stronie `side`, niezależnie od tego, że przed edycją mogły być identyczne z rogiem sąsiada
// (współdzielona granica). Wanga (innerChain/outerChain) i tak nigdy nie widzi tej edycji —
// dokładnie ta sama zasada co przy manualEdgeOverrides (patrz retargetPoint powyżej) — więc
// stopień może faktycznie wystawać poza wangę bez żadnej dodatkowej logiki po tamtej stronie.
// Zwraca nową tablicę stopni; nie mutuje `treads` przekazanego na wejściu.
export function applyTreadOverhangs(treads, overhangs) {
  const keys = overhangs ? Object.keys(overhangs) : [];
  if (keys.length === 0) return treads;

  const result = treads.map(cloneTread);

  for (const key of keys) {
    const treadIndex = Number(key);
    const overhang = overhangs[key];
    if (!overhang || !Number.isInteger(treadIndex) || treadIndex < 0 || treadIndex >= result.length) continue;

    const tread = result[treadIndex];
    if (!tread.frontEdge?.length || !tread.backEdge?.length) continue; // np. podest bez jednej strony
    const sideIdx = overhang.side === 'inner' ? 0 : 1;

    const before = signedArea(tread);
    const front = shiftEdgeCorner(tread, 'frontEdge', sideIdx, overhang.offsetMm);
    const back = shiftEdgeCorner(tread, 'backEdge', sideIdx, overhang.offsetMm);
    const after = signedArea(tread);

    if (Math.abs(after) < 1 || Math.sign(after) !== Math.sign(before)) {
      retargetPoint(tread, front.newPoint, front.oldPoint);
      retargetPoint(tread, back.newPoint, back.oldPoint);
      console.warn(`Pominięto wysunięcie krawędzi stopnia ${treadIndex}: wynikowy kształt byłby niepoprawny.`);
    } else {
      // Znacznik dla dalszych warstw (TreadModel -> walidator): ta krawędź została WYSUNIĘTA
      // celowo, więc brak ciągłości z sąsiadem po tej stronie nie jest defektem geometrii.
      tread.overhang = { side: overhang.side === 'inner' ? 'inner' : 'outer', offsetMm: overhang.offsetMm };
    }
  }

  return result;
}
