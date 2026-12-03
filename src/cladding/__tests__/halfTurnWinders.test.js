// A 180° winder zone in the concrete module (user request 2026-12-03: „a U with 5 winders turning back — I cannot add
// it”): turn 'u-left' / 'u-right' of a winders group — the stair turns back beside itself, split into winders round
// the dusza (a point, or the gap between the flights); A / B along the walls, the depth to the end wall, the edges as
// positions along the wall / the dusza; the sides go to the incoming flight, the end wall's own run, the return flight.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createDefaultCladdingConfig, sanitizeCladdingConfig } from '../schema.js';
import { buildConcreteModel, signedOnZoneLine, halfTurnSizes } from '../concreteModel.js';
import { buildCladdingStair } from '../buildCladdingStair.js';

const area = (pts) => Math.abs(pts.reduce((s, p, k) => s + p.x * pts[(k + 1) % pts.length].y - pts[(k + 1) % pts.length].x * p.y, 0) / 2);
const signed = (pts) => pts.reduce((s, p, k) => s + p.x * pts[(k + 1) % pts.length].y - pts[(k + 1) % pts.length].x * p.y, 0) / 2;
const stair = (zone = {}, rest = {}) =>
  sanitizeCladdingConfig({
    ...createDefaultCladdingConfig(),
    sequence: [
      { kind: 'steps', count: 4, riseMm: 180, goingMm: 270, widthMm: 1000 },
      { kind: 'winders', count: 5, riseMm: 180, turn: 'u-right', ...zone },
      { kind: 'steps', count: 4, riseMm: 180, goingMm: 270, widthMm: 900 },
    ],
    ...rest,
  });

test('sanitize: the 180° turns kept with the depth and the gap; a 90° zone unchanged', () => {
  const c = stair({ depthMm: 1100, gapMm: 200, edges: [{ outerMm: 900, innerMm: 300 }] });
  const g = c.sequence[1];
  assert.equal(g.turn, 'u-right');
  assert.equal(g.depthMm, 1100);
  assert.equal(g.gapMm, 200);
  assert.deepEqual(g.edges[0], { outerMm: 900, innerMm: 300 });
  const ninety = sanitizeCladdingConfig({ ...c, sequence: [{ kind: 'winders', count: 3, riseMm: 180, turn: 'right', depthMm: 900, gapMm: 50 }] }).sequence[0];
  assert.equal(ninety.depthMm, undefined, 'no 180° fields on a 90° zone');
});

test('a U with 5 winders turning right: the return flight beside the incoming one, the winders fill the zone exactly', () => {
  for (const [turn, side] of [['u-right', 1], ['u-left', -1]]) {
    const c = stair({ turn, gapMm: 200, depthMm: 1000, spaceAMm: 1400, spaceBMm: 1300 });
    const m = buildConcreteModel(c);
    const z = m.zones[0];
    assert.equal(z.halfTurn, true);
    const winders = m.elements.filter((e) => e.kind === 'winder');
    assert.equal(winders.length, 5);
    // heights one rise each, walking on
    winders.forEach((w, k) => assert.equal(w.topZ, (4 + k + 1) * 180));
    // every winder a proper CCW polygon; together exactly the zone: Wt·A less the gap under the turning part and the
    // return flight's part below the zone end
    for (const w of winders) assert.ok(signed(w.outline) > 0);
    const W = 1000;
    const Wn = 900;
    const G = 200;
    const expected = (W + G + Wn) * 1400 - G * (1400 - 1000) - Wn * (1400 - 1300);
    assert.ok(Math.abs(winders.reduce((s, w) => s + area(w.outline), 0) - expected) < 1, `${turn}: area`);
    // the return flight walks back (−y) on the turn's side, its outer line at W + G + Wn from the incoming one's
    const back = m.elements.filter((e) => e.kind === 'step' && e.flight === 1);
    assert.equal(back.length, 4);
    assert.ok(back[0].frame.f.y < -0.99);
    const xs = back[0].outline.map((p) => p.x * side);
    assert.ok(Math.abs(Math.max(...xs) - (W + G + Wn)) < 1e-6 && Math.abs(Math.min(...xs) - (W + G)) < 1e-6, `${turn}: ${xs}`);
    // it starts where the zone ends: A − B along the incoming direction
    assert.ok(Math.abs(Math.max(...back[0].outline.map((p) => p.y)) - (4 * 270 + 1400 - 1300)) < 1e-6);
    assert.ok(z.orderOk);
  }
});

test('unmeasured A / B: equal goings on the walkline, the straight going when the zone is long enough', () => {
  // (5 × 270 on the walkline: the gap + two quarter arcs 300 from the dusza fit, the straight pieces make up the rest)
  const c = stair({ gapMm: 300, walklineOffsetMm: 300 });
  const z = buildConcreteModel(c).zones[0];
  const { A, B } = halfTurnSizes(c.sequence[1], 1000, 900, 270);
  assert.equal(z.A, A);
  assert.equal(z.B, B);
  for (const g of z.walkGoingsMm) assert.ok(Math.abs(g - 270) < 1, `going ${g}`);
  // the dusza ends spread evenly along the dusza line
  const widths = z.duszaWidthsMm;
  for (const w of widths) assert.ok(Math.abs(w - widths[0]) < 1e-6);
});

test('measured edges: a position along the wall / the dusza from the zone start; dragging on the plan gives it back', () => {
  const c = stair({ gapMm: 200, depthMm: 1000, spaceAMm: 1400, spaceBMm: 1400, edges: [null, { outerMm: 1700, innerMm: 450 }, null, null] });
  const z = buildConcreteModel(c).zones[0];
  assert.equal(z.edges[2].outerMm, 1700);
  assert.equal(z.edges[2].innerMm, 450);
  assert.ok(z.edges[2].measuredOuter && z.edges[2].measuredInner);
  // 1700 along the wall: 1400 up the incoming wall, then 300 along the end wall
  assert.deepEqual(z.outerCornersMm, [1400, 1400 + 2100]);
  for (const e of z.edges) {
    assert.ok(Math.abs(signedOnZoneLine(z, 'outer', e.outer) - e.outerMm) < 1e-6);
    assert.ok(Math.abs(signedOnZoneLine(z, 'inner', e.inner) - e.innerMm) < 1e-6);
  }
  // edges out of order → the zone's ERROR
  const bad = buildCladdingStair(stair({ edges: [{ outerMm: 2500 }, { outerMm: 1000 }, null, null] }));
  assert.ok(bad.diagnostics.some((d) => d.ruleId === 'CLAD-WINDER-ORDER' && d.severity === 'ERROR'));
});

test('the sides: the incoming wall the first flight\'s, the end wall its own end run, the return wall the second flight\'s', () => {
  const c = stair({ gapMm: 200, depthMm: 1000, spaceAMm: 1400, spaceBMm: 1400 }, { wallList: [{ id: 'w1', flight: 0, side: 'left', type: 'full', from: null, to: null }, { id: 'w2', flight: 1, side: 'left', type: 'full', from: null, to: null }] });
  const b = buildCladdingStair(c);
  const ids = b.sideRuns.map((r) => r.id);
  assert.ok(ids.includes('0-left') && ids.includes('0-left-end') && ids.includes('1-left'), ids.join(', '));
  // the end run along the end wall: as long as the zone is wide (W + G + Wn)
  const end = b.sideRuns.find((r) => r.id === '0-left-end');
  const len = Math.max(...end.pieces.map((p) => p.s1)) - Math.min(...end.pieces.map((p) => p.s0));
  assert.ok(Math.abs(len - 2100) < 1, `end run ${len}`);
  // the winders by the incoming / return walls get no side nosing on the wall; the whole stair builds with no ERROR
  assert.ok(!b.diagnostics.some((d) => d.severity === 'ERROR'), b.diagnostics.filter((d) => d.severity === 'ERROR').map((d) => d.ruleId).join());
  assert.equal(b.cladding.treads.filter((t) => t.kind === 'winder').length, 5);
});

// user request 2026-12-03: the wall between the flights set apart, as a U landing's (sideWallsModel.js)
test('the wall in the gap between the flights: the gap wide, from the flights\' start up to the dusza by the end wall', () => {
  const zone = { gapMm: 200, depthMm: 1000, spaceAMm: 1400, spaceBMm: 1300, gapWall: true };
  const c = stair(zone);
  assert.equal(c.sequence[1].gapWall, true);
  assert.equal(c.sequence[1].gapWallTop, 'slab');
  const b = buildCladdingStair(c);
  const w = b.sideWalls.find((x) => x.kind === 'wall-gap');
  assert.ok(w, 'a wall in the gap');
  assert.equal(w.thicknessMm, 200);
  // its face on the incoming flight's inner line (x = 1000), up to the dusza line (4 × 270 + A − M = 1480), back to the
  // flights' start (the return flight ends at 4 × 270 + A − B − 4 × 270 = 100, the incoming one starts at 0)
  assert.ok(Math.abs(w.origin.x - 1000) < 1e-6);
  const ss = w.polygon.map((p) => p.s);
  assert.ok(Math.abs(Math.max(...ss) - 1480) < 1e-6, `top end ${Math.max(...ss)}`);
  assert.ok(Math.abs(Math.min(...ss) - 0) < 1e-6, `bottom end ${Math.min(...ss)}`);
  assert.ok(w.polygon.some((p) => Math.abs(p.z - b.concrete.exit.rawSlabTopZ) < 1e-6), 'up to the slab');
  // both flights' dusza sides count as walled (no side nosing, skirting there)
  assert.ok(b.gapWalls.some((g) => g.flight === 0 && g.side === 'right') && b.gapWalls.some((g) => g.flight === 1 && g.side === 'right'));
  // over the noses: the higher flight's noses + the height (as a U landing's) — the return flight's top step + 300
  const nb = buildCladdingStair(stair({ ...zone, gapWallTop: 'nose', gapWallAboveMm: 300 }));
  const nose = nb.sideWalls.find((x) => x.kind === 'wall-gap');
  const zs = nose.polygon.map((p) => p.z).filter((z) => z > 0);
  const topTread = Math.max(...nb.cladding.treads.map((t) => t.topZ));
  assert.ok(Math.abs(Math.max(...zs) - (topTread + 300)) < 1, `${Math.max(...zs)} vs ${topTread + 300}`);
  assert.ok(Math.min(...zs) < nb.concrete.exit.rawSlabTopZ - 500, 'raked, low by the first steps');
  // no gap → no wall
  assert.ok(!buildCladdingStair(stair({ ...zone, gapMm: 0 })).sideWalls.some((x) => x.kind === 'wall-gap'));
});
