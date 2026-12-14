import test from 'node:test';
import assert from 'node:assert/strict';

import { createDefaultConfig } from '../../config/schema.js';
import { buildPlanLayout } from '../planLayout.js';
import { buildStaircase } from '../buildStaircase.js';
import { runTakeoffValidationGate } from '../../takeoff/validationGate.js';

// the landing's depth (user request 2026-11-02: "a big landing 1800 x 900 — I need it 1080 deep to even out the
// treads"): config.landingDepthMm along the flight entering the landing, null = the stair's width (the old square)
const cfg = (patch) => ({ ...createDefaultConfig(), stairWidth: 900, treadGoing: 270, turnDirection: 'right', ...patch });
const bigU = { stairType: 'U', turn1Type: 'landing', turn2Type: 'landing', mergeLandings: true, treadsLegA: 6, treadsLegB: 0, treadsLegC: 6 };
const span = (pts, k) => Math.max(...pts.map((p) => p[k])) - Math.min(...pts.map((p) => p[k]));
const landingOf = (layout) => layout.treads.filter((t) => t.type === 'landing');

test('null = the stair’s width: the landing is the old square (nothing changes for an existing project)', () => {
  for (const patch of [bigU, { stairType: 'L', turn1Type: 'landing', treadsLegA: 6, treadsLegB: 5 }]) {
    const a = buildPlanLayout(cfg({ ...patch, landingDepthMm: null }));
    const b = buildPlanLayout(cfg({ ...patch, landingDepthMm: 900 }));
    assert.deepEqual(b.treads.map((t) => t.outline), a.treads.map((t) => t.outline));
    assert.deepEqual(b.innerFullPath, a.innerFullPath);
  }
});

test('the U’s big landing 1080 deep: 2 widths × 1080, flights A and C where they were, one corner post, no spike in the dusza line', () => {
  const sq = buildStaircase(cfg(bigU));
  const deep = buildStaircase(cfg({ ...bigU, landingDepthMm: 1080 }));
  const [L] = landingOf(deep.planLayout);
  assert.ok(Math.abs(span(L.outerChain, 'y') - 1080) < 1e-6, `depth ${span(L.outerChain, 'y')}`);
  assert.ok(Math.abs(span(L.outerChain, 'x') - 1800) < 1e-6);
  assert.ok(Math.abs(span(landingOf(sq.planLayout)[0].outerChain, 'y') - 900) < 1e-6);
  // the flights do not move: every non-landing tread is where it was
  const flights = (b) => b.planLayout.treads.filter((t) => t.type !== 'landing').map((t) => t.frontEdge.final ?? t.frontEdge);
  assert.deepEqual(flights(deep), flights(sq));
  // the dusza line goes from A straight on to C at the landing's near edge (it went out and back along A's line)
  assert.deepEqual(deep.planLayout.innerFullPath, sq.planLayout.innerFullPath);
  assert.deepEqual(deep.postModels.filter((p) => p.kind === 'corner').map((p) => p.position), sq.postModels.filter((p) => p.kind === 'corner').map((p) => p.position));
});

test('an L’s landing 1080 deep: the exit flight at the outer side, the landing’s free dusza edge on the inner wanga, the corner post where the dusza turns', () => {
  const b = buildStaircase(cfg({ stairType: 'L', turn1Type: 'landing', treadsLegA: 6, treadsLegB: 5, landingDepthMm: 1080 }));
  const [L] = landingOf(b.planLayout);
  const Yc = 6 * 270;
  assert.ok(Math.abs(span(L.outerChain, 'y') - 1080) < 1e-6);
  const exitFirst = b.planLayout.treads[L.index + 1];
  const ys = exitFirst.frontEdge.map((p) => p.y).sort((x, y) => x - y);
  assert.ok(Math.abs(ys[0] - (Yc + 180)) < 25 && Math.abs(ys[1] - (Yc + 1080)) < 25, `exit flight between ${ys}`);
  assert.ok(b.stringerModels.inner.segments.some((s) => s.treadBearings.some((x) => x.treadIndex === L.index)), 'the inner wanga carries the landing');
  const corner = b.postModels.find((p) => p.kind === 'corner');
  assert.ok(corner && Math.abs(corner.position.y - (Yc + 180)) < 40, `corner post at ${JSON.stringify(corner?.position)}`);
});

test('a U with two half landings: both 1080 deep, flight C starts where A ends', () => {
  const b = buildPlanLayout(cfg({ stairType: 'U', turn1Type: 'landing', turn2Type: 'landing', mergeLandings: false, treadsLegA: 5, treadsLegB: 2, treadsLegC: 5, landingDepthMm: 1080 }));
  const ls = landingOf(b);
  assert.equal(ls.length, 2);
  for (const L of ls) assert.ok(Math.abs(Math.max(span(L.outerChain, 'y'), span(L.outerChain, 'x')) - 1080) < 1e-6 || Math.abs(span(L.outline, 'y') - 1080) < 25);
  const aEnd = b.treads[4].backEdge[0].y;
  const cStart = b.treads[ls[1].index + 1].frontEdge[0].y;
  assert.ok(Math.abs(aEnd - cStart) < 25, `${aEnd} vs ${cStart}`);
});

test('a U with a big landing (user request 2026-11-02): flight C its own width, flights A and C apart — the landing A + gap + C wide, its free edge between them on the inner wanga, a corner post at each flight', () => {
  const b = buildStaircase(cfg({ ...bigU, stairWidth: 780, stairWidthC: 1020, uFlightGapMm: 120 }));
  const [L] = landingOf(b.planLayout);
  assert.ok(Math.abs(span(L.outerChain, 'x') - (780 + 120 + 1020)) < 1e-6, `${span(L.outerChain, 'x')}`);
  const raw = (t) => [t.innerChain[0], t.outerChain[0]];
  const a0 = b.planLayout.treads[0];
  const cLast = b.planLayout.treads.at(-1);
  assert.ok(Math.abs(Math.hypot(raw(a0)[1].x - raw(a0)[0].x, raw(a0)[1].y - raw(a0)[0].y) - 780) < 1e-6, 'A 780 wide');
  assert.ok(Math.abs(Math.hypot(raw(cLast)[1].x - raw(cLast)[0].x, raw(cLast)[1].y - raw(cLast)[0].y) - 1020) < 1e-6, 'C 1020 wide');
  // the inner lines 120 apart: A's at x = 780, C's at x = 900
  assert.ok(Math.abs(cLast.innerChain[0].x - a0.innerChain[0].x - 120) < 1e-6);
  assert.ok(L.innerChain.length === 2 && b.stringerModels.inner.segments.some((s) => s.treadBearings.some((x) => x.treadIndex === L.index)), 'the free edge on the inner wanga');
  assert.equal(b.postModels.filter((p) => p.kind === 'corner').length, 2);
  // the stair pair spacing checks know both widths and the landing's depth
  const ids = runTakeoffValidationGate(b).errors.map((d) => d.ruleId);
  assert.ok(!ids.includes('CONSTRAINT-STRINGER-PAIR-SPACING') && !ids.includes('CONSTRAINT-STRINGER-PAIR-PARALLEL'), ids.join(' '));
  // side by side (no gap): one corner post, no free edge
  const side = buildStaircase(cfg({ ...bigU, stairWidth: 780, stairWidthC: 1020 }));
  assert.equal(landingOf(side.planLayout)[0].innerChain.length, 0);
  assert.equal(side.postModels.filter((p) => p.kind === 'corner').length, 1);
});

test('a U with two half landings (user request 2026-11-02): flights A and C apart too — flight B makes up B × going of the distance, both half landings the rest equally; less than B × going changes nothing', () => {
  const halves = { stairType: 'U', turn1Type: 'landing', turn2Type: 'landing', mergeLandings: false, treadsLegA: 5, treadsLegB: 2, treadsLegC: 5 };
  const gapOf = (b) => b.planLayout.treads.at(-1).innerChain[0].x - b.planLayout.treads[0].innerChain[0].x;
  const plain = buildStaircase(cfg(halves));
  assert.ok(Math.abs(gapOf(plain) - 2 * 270) < 1e-6);
  assert.ok(Math.abs(gapOf(buildStaircase(cfg({ ...halves, uFlightGapMm: 400 }))) - 540) < 1e-6, 'less than flight B: as it was');
  for (const B of [2, 0]) {
    const b = buildStaircase(cfg({ ...halves, treadsLegB: B, uFlightGapMm: 1200 }));
    assert.ok(Math.abs(gapOf(b) - 1200) < 1e-6, `B = ${B}: ${gapOf(b)}`);
    const ls = landingOf(b.planLayout);
    const along = ls.map((L) => span(L.outerChain, 'x'));
    assert.ok(Math.abs(along[0] - along[1] + 0) < 1e-6 || Math.abs(along[0] - along[1]) < 1e-6, `equal halves ${along}`);
    assert.equal(b.postModels.filter((p) => p.kind === 'corner').length, 2);
    assert.ok(!runTakeoffValidationGate(b).errors.some((d) => d.ruleId.startsWith('CONSTRAINT-STRINGER-PAIR')));
  }
});

// user report 2026-12-14: a U with two half landings, flight B narrower than the landings (the wall between flights A
// and C ends where B begins) and its tread removed: the half landings take only flight B's strip, each half of it —
// L-shaped, not lengthened over their whole depth onto the wall; the inner line as it was with the tread
test('two half landings lengthened along a missing flight B narrower than them: each takes half of B’s strip only (L shape), not the wall’s place', () => {
  const u = { stairType: 'U', turn1Type: 'landing', turn2Type: 'landing', mergeLandings: false, treadsLegA: 8, treadsLegC: 8, stairWidth: 1162, stairWidthB: 1013, stairWidthC: 1150, treadGoing: 268, stringerConstructionTypeOuter: 'cut', stringerConstructionTypeInner: 'cut' };
  const withTread = buildPlanLayout(cfg({ ...u, treadsLegB: 1 }));
  const without = buildPlanLayout(cfg({ ...u, treadsLegB: 0, uFlightGapMm: 268 }));
  // the inner line the same as with the tread (no piece out and back between the landings)
  const clean = (pts) => pts.filter((p, i) => i === 0 || i === pts.length - 1 || Math.abs((p.x - pts[i - 1].x) * (pts[i + 1].y - p.y) - (p.y - pts[i - 1].y) * (pts[i + 1].x - p.x)) > 1e-6);
  assert.deepEqual(clean(without.innerFullPath).map((p) => [Math.round(p.x), Math.round(p.y)]), clean(withTread.innerFullPath).map((p) => [Math.round(p.x), Math.round(p.y)]));
  // where the wall stands (between the flights, short of flight B) no landing
  const [l1, l2] = landingOf(without);
  const yB = Math.min(...withTread.treads.find((t) => t.type === 'straight' && t.index === 9).outline.map((p) => p.y));
  const area = (pts) => Math.abs(pts.reduce((s, p, i) => s + p.x * pts[(i + 1) % pts.length].y - pts[(i + 1) % pts.length].x * p.y, 0)) / 2;
  for (const L of [l1, l2]) assert.ok(L.outline.every((p) => !(p.x > 1162 + 1e-6 && p.x < 1430 - 1e-6 && p.y < yB - 1e-6)), `over the wall: ${JSON.stringify(L.outline)}`);
  // together they cover the two landings + the tread's place, half each
  const [w1, w2] = landingOf(withTread);
  const tread = area(withTread.treads.find((t) => t.index === 9).outline);
  for (const [L, W] of [[l1, w1], [l2, w2]]) assert.ok(Math.abs(area(L.outline) - area(W.outline) - tread / 2) < 1, `${area(L.outline) - area(W.outline)} vs ${tread / 2}`);
});

test('flight B its own width (user request 2026-11-02: 3 winders + a landing 1080 deep): the winder zone a rectangle A × B — its last edge meets the landing along the landing’s whole 1080 side; the dusza side as it was', () => {
  const base = { stairType: 'U', turn1Type: 'winder', turn2Type: 'landing', windersPerTurn: 3, treadsLegA: 5, treadsLegB: 0, treadsLegC: 5 };
  const square = buildStaircase(cfg(base));
  const rect = buildStaircase(cfg({ ...base, stairWidthB: 1080, landingDepthMm: 1080 }));
  const T = rect.planLayout.treads;
  const L = T.find((t) => t.type === 'landing');
  const lastWinder = T[L.index - 1];
  const edge = Math.hypot(lastWinder.outerChain.at(-1).x - lastWinder.innerChain.at(-1).x, lastWinder.outerChain.at(-1).y - lastWinder.innerChain.at(-1).y);
  assert.ok(Math.abs(edge - 1080) < 1e-6, `last winder edge ${edge}`);
  assert.ok(Math.abs(span(L.outerChain, 'y') - 1080) < 1e-6 && Math.abs(span(L.outerChain, 'x') - 900) < 1e-6, 'landing 900 × 1080');
  // the dusza ends and the walkline are as in the square zone: only the outer corner moves out
  const winders = (b) => b.planLayout.treads.filter((t) => t.type === 'winder');
  winders(rect).forEach((t, i) => assert.deepEqual(t.innerChain, winders(square)[i].innerChain));
  // flight C begins on the zone's dusza line, flight A unchanged
  assert.ok(Math.abs(T[L.index + 1].innerChain[0].y - lastWinder.innerChain.at(-1).y) < 1e-6);
  assert.deepEqual(T.slice(0, 5).map((t) => t.outline), square.planLayout.treads.slice(0, 5).map((t) => t.outline));
  assert.ok(!runTakeoffValidationGate(rect).errors.some((d) => d.ruleId.startsWith('CONSTRAINT-')));
});
