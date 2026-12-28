// A winder's wooden outline stays by its concrete (found 2026-12-28 on a 180° zone, flights 250 apart): the front of a
// winder running almost along the dusza side crossed the side nosing's line 1.7 m away — a spike down the flight beside
// it, in the DXF, the order and the price; its neighbour's outline folded back over itself; between touching flights the
// middle winder's dusza side (up and back along one line) crossed itself.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createDefaultCladdingConfig, sanitizeCladdingConfig } from '../schema.js';
import { buildCladdingStair } from '../buildCladdingStair.js';
import { offsetEdges, dropSlits } from '../claddingModel.js';

const cross = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
const crossing = (a, b, c, d) => cross(a, b, c) * cross(a, b, d) < -1e-3 && cross(c, d, a) * cross(c, d, b) < -1e-3;
const selfCrossing = (o) => o.some((p, i) => o.some((q, j) => j >= i + 2 && !(i === 0 && j === o.length - 1) && crossing(p, o[(i + 1) % o.length], q, o[(j + 1) % o.length])));
const build = (zone, rest = {}, w = 1000) =>
  buildCladdingStair(
    sanitizeCladdingConfig({
      ...createDefaultCladdingConfig(),
      sequence: [
        { kind: 'steps', count: 7, riseMm: 180, goingMm: 270, widthMm: w },
        { kind: 'winders', count: 6, riseMm: 185, turn: 'u-right', ...zone },
        { kind: 'steps', count: 7, riseMm: 185, goingMm: 265, widthMm: w },
      ],
      ...rest,
    })
  );
const winders = (b) => b.cladding.treads.filter((t) => t.kind === 'winder');

test('flights 250 apart, 6 winders: no winder reaches down the flight below its own concrete', () => {
  const b = build({ spaceAMm: 1300, gapMm: 250 });
  for (const t of winders(b)) {
    const con = b.concrete.elements[t.index].outline;
    const lowest = Math.min(...con.map((p) => p.y));
    // (the nosing's tip cut at 3 × the 50 mm it stands out by, the cut's own corner a little further)
    assert.ok(Math.min(...t.outline.map((p) => p.y)) > lowest - 160, `${t.id}: ${Math.min(...t.outline.map((p) => p.y))} under ${lowest}`);
    assert.ok(!selfCrossing(t.outline), `${t.id} crosses itself`);
  }
});

test('no winder outline crosses itself: both hands, odd and even counts, flights touching or apart', () => {
  for (const turn of ['left', 'right', 'u-left', 'u-right'])
    for (const count of [3, 4, 5, 6, 7])
      for (const gapMm of [0, 60, 250])
        for (const measured of ['concrete', 'finished']) {
          const b = build({ turn, count, gapMm, measured }, { sideNosingLeft: true, sideNosingRight: true }, 900);
          for (const t of winders(b)) assert.ok(!selfCrossing(t.outline), `${turn} ${count} ${gapMm} ${measured} ${t.id}`);
        }
});

test('an ordinary corner is still the crossing of its two nosings', () => {
  const sq = [[0, 0], [1000, 0], [1000, 300], [0, 300]].map(([x, y]) => ({ x, y }));
  const edges = sq.map((a, k) => ({ a, b: sq[(k + 1) % 4], role: ['front', 'right', 'back', 'left'][k] }));
  assert.deepEqual(offsetEdges(edges, (e) => ({ front: 50, right: 30 })[e.role] ?? 0), [{ x: 0, y: -50 }, { x: 1030, y: -50 }, { x: 1030, y: 300 }, { x: 0, y: 300 }]);
  assert.equal(dropSlits(edges).length, 4);
});
