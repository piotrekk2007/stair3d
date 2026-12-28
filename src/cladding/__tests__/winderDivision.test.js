// The stairwell and the division point of a winder zone (user request 2026-12-28): the stairwell's width and depth, the
// point the winders turn round given on its own („czasem 1 bieg ma 1100, a drugi 900 i podział trzeba robić od punktu
// 1100, albo jest rozsunięcie 250 mm w środku”), the flights keeping their widths, what does not fit reported.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createDefaultCladdingConfig, sanitizeCladdingConfig } from '../schema.js';
import { buildCladdingStair } from '../buildCladdingStair.js';
import { signedOnZoneLine } from '../concreteModel.js';
import { winderSchemeSVG, zoneDimensions } from '../winderScheme.js';

const config = (zone, w1 = 1100, w2 = 900, rest = {}) =>
  sanitizeCladdingConfig({
    ...createDefaultCladdingConfig(),
    sequence: [
      { kind: 'steps', count: 4, riseMm: 180, goingMm: 280, widthMm: w1 },
      { kind: 'winders', count: 5, riseMm: 180, turn: 'u-right', ...zone },
      { kind: 'steps', count: 4, riseMm: 180, goingMm: 280, widthMm: w2 },
    ],
    ...rest,
  });
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.01, `${msg ?? ''} ${a} ≠ ${b}`);
const ids = (b) => b.diagnostics.map((d) => d.ruleId).filter((r) => r === 'CLAD-WINDER-SPLIT' || r === 'CLAD-WINDER-SIZE');
const xs = (e) => [Math.min(...e.outline.map((p) => p.x)), Math.max(...e.outline.map((p) => p.x))];

test('flights 1100 and 900 in a stairwell 2000 wide: the winders turn round the point 1100 from the first wall', () => {
  const b = buildCladdingStair(config({ wellWidthMm: 2000, spaceAMm: 1400 }));
  const z = b.concrete.zones[0];
  near(z.duszaCorner.x, 1100);
  near(z.gapMm, 0);
  near(z.wellWidthMm, 2000);
  near(z.A, 1400);
  assert.deepEqual(xs(b.concrete.elements.at(-1)).map(Math.round), [1100, 2000]);
  assert.deepEqual(ids(b), []);
});

test('two flights 1000 in a stairwell 2250 wide: the 250 left over is the gap, on both hands', () => {
  for (const [turn, k] of [['u-right', 1], ['u-left', -1]]) {
    const b = buildCladdingStair(config({ turn, wellWidthMm: 2250 }, 1000, 1000));
    const z = b.concrete.zones[0];
    near(z.gapMm, 250, turn);
    const [, , c1, c2] = z.corners;
    near(Math.abs(c2.x - c1.x), 250, turn);
    const last = xs(b.concrete.elements.at(-1)).map((x) => Math.round(x * k)).sort((p, q) => p - q);
    const first = xs(b.concrete.elements[0]).map((x) => x * k);
    assert.deepEqual(last.map((x) => Math.round(x - Math.min(...first))), [1250, 2250], turn);
    assert.deepEqual(ids(b), [], turn);
  }
});

test('an older file (gap 0, no stairwell width) builds as before and takes the gap once the width is typed in', () => {
  const old = buildCladdingStair(config({ gapMm: 0 }, 1000, 1000));
  near(old.concrete.zones[0].gapMm, 0);
  near(old.concrete.zones[0].wellWidthMm, 2000);
  const c = config({ gapMm: 0 }, 1000, 1000);
  c.sequence[1].wellWidthMm = 2250;
  near(buildCladdingStair(c).concrete.zones[0].gapMm, 250);
  // a 0 typed in a stairwell of a given width stays a 0
  near(buildCladdingStair(config({ wellWidthMm: 2250, gapMm: 0 }, 1000, 1000)).concrete.zones[0].gapMm, 0);
});

test('the division given on its own moves the winders, not the flights; the misfit is reported', () => {
  const b = buildCladdingStair(config({ divisionMm: 1200, wellWidthMm: 2000 }));
  const z = b.concrete.zones[0];
  near(z.duszaCorner.x, 1200);
  assert.deepEqual(xs(b.concrete.elements[0]), [0, 1100]);
  // the second flight (900) has 800 left; the first is 100 narrower than the division
  const split = b.diagnostics.filter((d) => d.ruleId === 'CLAD-WINDER-SPLIT');
  assert.equal(split.length, 2);
  assert.ok(split.every((d) => d.severity === 'WARNING'));
  assert.match(split[1].message, /brakuje 100 mm/);
});

test('a 90° zone: the division from both walls; the edges measured from it', () => {
  const c = config({ turn: 'right', count: 3, divisionMm: 1150, divisionDepthMm: 950, spaceAMm: 1300, spaceBMm: 1500, wellWidthMm: 2000 }, 1100, 900);
  assert.equal(c.sequence[1].wellWidthMm, undefined, 'the wall-to-wall width is a 180° size');
  const z = buildCladdingStair(c).concrete.zones[0];
  near(z.duszaCorner.x, 1150);
  near(z.wallCorner.y - z.duszaCorner.y, 950);
  near(signedOnZoneLine(z, 'inner', z.duszaCorner), 0);
  const plain = buildCladdingStair(config({ turn: 'right', count: 3 })).concrete.zones[0];
  near(plain.duszaCorner.x, 1100);
  near(plain.wallCorner.y - plain.duszaCorner.y, 900);
});

test('the stairwell shallower than the first flight is wide: the depth kept, the division inside it', () => {
  const b = buildCladdingStair(config({ spaceAMm: 1000, spaceBMm: 1000 }));
  const z = b.concrete.zones[0];
  near(z.A, 1000);
  near(z.depthMm, 1000);
  assert.deepEqual(ids(b), []);
  // a depth less than a measured division: said, not silently raised
  const bad = buildCladdingStair(config({ spaceAMm: 1000, depthMm: 1200 }));
  assert.ok(ids(bad).includes('CLAD-WINDER-SIZE'));
});

test('the scheme shows every size of the zone with its number; a zone built from its own scheme is the same', () => {
  const z = buildCladdingStair(config({ turn: 'u-left', wellWidthMm: 2250, spaceAMm: 1500, spaceBMm: 1300, depthMm: 1000 }, 1100, 900)).concrete.zones[0];
  const svg = winderSchemeSVG(z);
  for (const t of ['① 2250', '② 1500', '③ 1300', '④ 1100', '⑤ 1000', '⑥ 250']) assert.ok(svg.includes(t), t);
  assert.ok(!svg.includes('NaN'));
  const typed = Object.fromEntries(zoneDimensions(z).map((d) => [d.field, d.valueMm]));
  const again = buildCladdingStair(config({ turn: 'u-left', ...typed }, 1100, 900)).concrete.zones[0];
  z.corners.forEach((p, k) => near(Math.hypot(p.x - again.corners[k].x, p.y - again.corners[k].y), 0));
  const l = buildCladdingStair(config({ turn: 'left', count: 3 })).concrete.zones[0];
  assert.ok(winderSchemeSVG(l).includes('③ 1100') && !winderSchemeSVG(l).includes('⑤'));
});
