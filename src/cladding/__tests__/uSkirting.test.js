import test from 'node:test';
import assert from 'node:assert/strict';

import { createDefaultCladdingConfig, sanitizeCladdingConfig } from '../schema.js';
import { buildCladdingStair } from '../buildCladdingStair.js';
import { boardPolygons } from '../finishModel.js';
import { pointInPolygon } from '../../geometry/polygonClip.js';

// user report 2026-11-06: on a U stair the skirting did not run along the landing's long (back) edge, and where it
// met that wall it ran into it
const steps = (n) => ({ kind: 'steps', count: n, riseMm: 180, goingMm: 270, widthMm: 1000 });
const build = (turn, style) => {
  const outer = turn === 'u-left' ? 'right' : 'left';
  return buildCladdingStair(
    sanitizeCladdingConfig({
      ...createDefaultCladdingConfig(),
      sequence: [steps(4), { kind: 'landing', riseMm: 180, depthMm: 1000, turn, gapMm: 200 }, steps(4)],
      wallList: [0, 1].map((flight) => ({ id: `w${flight}`, flight, side: outer, type: 'full', from: null, to: null })),
      skirtingEnabled: true,
      skirtingStyle: style,
    }),
  );
};
const faceLine = (k) => {
  const ss = boardPolygons(k).flat().map((p) => p.s);
  const at = (s) => ({ x: k.origin.x + k.dir.x * s, y: k.origin.y + k.dir.y * s });
  return [at(Math.min(...ss)), at(Math.max(...ss))];
};

for (const turn of ['u-left', 'u-right'])
  for (const style of ['raked', 'stepped'])
    test(`a U stair (${turn}, ${style}): skirting along the landing's back edge, corner to corner, none in a wall`, () => {
      const b = build(turn, style);
      const landing = b.concrete.elements.find((e) => e.kind === 'landing');
      const back = landing.edges.find((e) => e.role === 'back');
      const endBoard = b.finish.skirting.find((k) => /-end$/.test(k.id));
      assert.ok(endBoard, 'a skirting board on the back edge');
      // on the back wall's face, from one corner to the other, its thickness into the stair (toward the landing)
      const [p, q] = faceLine(endBoard);
      for (const pt of [p, q]) assert.ok(Math.abs(pt.y - back.a.y) < 1e-6, `on the back edge's line: ${pt.y}`);
      assert.ok(Math.abs(Math.abs(q.x - p.x) - Math.abs(back.b.x - back.a.x)) < 1e-6, 'corner to corner');
      assert.ok(endBoard.normal.y < -0.99, 'into the stair');
      assert.ok(endBoard.corners?.start && endBoard.corners?.end, 'cut at both corners (it meets both flights’ boards)');
      // the return flight's board starts at the back corner (the landing's side on its line is skirted too)
      const returnBoard = b.finish.skirting.find((k) => k.key.flight === 1 && !/-end/.test(k.id));
      assert.ok(faceLine(returnBoard).some((pt) => Math.abs(pt.y - back.a.y) < 1e-6), 'the return flight’s board from the back corner');
      // no part of any board inside a wall
      for (const k of b.finish.skirting)
        for (const poly of boardPolygons(k))
          for (const pt of poly)
            for (const depth of [1, k.thicknessMm / 2, k.thicknessMm - 1]) {
              let s = pt.s;
              for (const c of [k.corners?.start, k.corners?.end].filter(Boolean)) if (Math.abs(pt.s - c.s) < 0.5) s += c.k * depth;
              const x = { x: k.origin.x + k.dir.x * s + k.normal.x * depth, y: k.origin.y + k.dir.y * s + k.normal.y * depth };
              for (const w of b.walls) assert.ok(!pointInPolygon(x, w.outline), `${k.id} at s ${Math.round(pt.s)} in the wall`);
            }
    });

// user report 2026-11-06: the skirting looked washed out and flickering in the wall — its mesh was inside out (a
// mirrored basis) and the appearance's one-sided material showed its back face, in the wall's plane; and a wall
// handrail appeared along the U's end wall, never asked for
test('every skirting / cover-stringer mesh faces outward (a positive signed volume); no wall handrail along a U end', async () => {
  const { renderCladdingStair } = await import('../claddingRenderer.js');
  for (const turn of ['u-left', 'u-right'])
    for (const style of ['raked', 'stepped']) {
      const b = build(turn, style);
      const root = renderCladdingStair(b);
      let n = 0;
      root.traverse((o) => {
        if (!o.isMesh || !/^(skirting|cover-stringer)-/.test(o.name)) return;
        const p = o.geometry.attributes.position;
        const idx = o.geometry.index ? [...o.geometry.index.array] : [...Array(p.count).keys()];
        let vol = 0;
        for (let i = 0; i < idx.length; i += 3) {
          const [a, c, d] = [idx[i], idx[i + 1], idx[i + 2]].map((k) => [p.getX(k), p.getY(k), p.getZ(k)]);
          vol += (a[0] * (c[1] * d[2] - c[2] * d[1]) - a[1] * (c[0] * d[2] - c[2] * d[0]) + a[2] * (c[0] * d[1] - c[1] * d[0])) / 6;
        }
        assert.ok(vol > 0, `${turn} ${style} ${o.name}: faces outward (${vol.toFixed(0)})`);
        n++;
      });
      assert.ok(n >= 3, 'the boards are there');
    }
  const outer = 'right';
  const withRails = buildCladdingStair(
    sanitizeCladdingConfig({
      ...createDefaultCladdingConfig(),
      sequence: [steps(4), { kind: 'landing', riseMm: 180, depthMm: 1000, turn: 'u-left', gapMm: 200 }, steps(4)],
      wallList: [0, 1].map((flight) => ({ id: `w${flight}`, flight, side: outer, type: 'full', from: null, to: null })),
      wallRails: { 0: { right: true }, 1: { right: true } },
    }),
  );
  assert.deepEqual(withRails.balustrade.wallRails.map((w) => w.id).sort(), ['wall-rail-0-right', 'wall-rail-1-right']);
});

// user report 2026-12-07 (a U turning left, the flights touching, the upper flight's inner side walled UNDER it): the
// lower flight's inner side runs along that wall's face — it is a walled side (skirting, no side nosing), the upper
// flight's inner side above the wall stays open
for (const turn of ['u-left', 'u-right'])
  test(`a U stair (${turn}) with no gap: the wall under the upper flight walls the lower flight's inner side`, () => {
    const inner = turn === 'u-left' ? 'left' : 'right';
    const cfg = (wallFlight) =>
      sanitizeCladdingConfig({
        ...createDefaultCladdingConfig(),
        sequence: [steps(7), { kind: 'landing', riseMm: 180, depthMm: 1000, turn, gapMm: 0 }, steps(7)],
        wallList: [{ id: 'u', flight: wallFlight, side: inner, type: 'under', from: null, to: null }],
        skirtingEnabled: true,
        skirtingStyle: 'stepped',
        sideNosingLeft: true,
        sideNosingRight: true,
      });
    const b = buildCladdingStair(cfg(1));
    const runs = (flight) => b.sideRuns.filter((r) => r.key.flight === flight && r.key.side === inner && r.pieces.length);
    assert.ok(runs(0).length && runs(0).every((r) => r.walled), 'the lower flight\'s inner side is walled');
    assert.ok(runs(1).every((r) => !r.walled), 'the upper flight\'s inner side (above its own wall) stays open');
    assert.ok(b.finish.skirting.some((k) => k.key.flight === 0 && k.key.side === inner), 'the skirting along it');
    // (no side nosing against the wall)
    const lower = b.cladding.treads.filter((t) => b.concrete.elements.find((e) => e.index === t.index)?.flight === 0 && b.concrete.elements.find((e) => e.index === t.index)?.kind === 'step');
    assert.ok(lower.length && lower.every((t) => t.nosing[`${inner}Mm`] === 0), JSON.stringify(lower[0]?.nosing));
    // the wall under the LOWER flight is below the upper one's treads: nothing walled there
    const c = buildCladdingStair(cfg(0));
    assert.ok(c.sideRuns.filter((r) => r.key.flight === 1 && r.key.side === inner).every((r) => !r.walled));
  });

// user report 2026-12-09: a U made of two quarter landings (6 steps, landing, landing, 8 steps) — the wall between
// them (flight 1, a "flight" that is only a landing) got no side run, so no skirting could be added there
test('two quarter landings in a row: the wall across both (flight 1) gets its own skirting, corner to corner', () => {
  const land = { kind: 'landing', riseMm: 190, depthMm: 1070, turn: 'right', gapMm: 0, finish: 'wood' };
  const b = buildCladdingStair(
    sanitizeCladdingConfig({
      ...createDefaultCladdingConfig(),
      sequence: [{ ...steps(6), widthMm: 1040 }, land, { ...land }, { ...steps(8), widthMm: 1030 }],
      wallList: [0, 1, 2].map((flight) => ({ id: `w${flight}`, flight, side: 'left', type: 'full', from: null, to: null })),
      skirtingEnabled: true,
      skirtingStyle: 'stepped',
    }),
  );
  const run = b.sideRuns.find((r) => r.id === '1-left');
  assert.ok(run, 'a side run along the wall between the landings');
  assert.ok(run.walled);
  const [l1, l2] = b.concrete.elements.filter((e) => e.kind === 'landing');
  assert.deepEqual(run.pieces.map((p) => p.element.index), [l1.index, l2.index]);
  const board = b.finish.skirting.find((k) => k.id === 'skirting-1-left');
  assert.ok(board, 'a skirting board there');
  // along the back wall's line, from the first flight's wall to the last one's
  const backY = l1.edges.find((e) => e.role === 'back').a.y;
  const [p, q] = faceLine(board);
  for (const pt of [p, q]) assert.ok(Math.abs(pt.y - backY) < 1e-6, `on the wall's line: ${pt.y}`);
  const xs = [p.x, q.x].sort((a, c) => a - c);
  const allX = [...l1.edges, ...l2.edges].flatMap((e) => [e.a.x, e.b.x]);
  assert.ok(Math.abs(xs[0] - Math.min(...allX)) < 1 && Math.abs(xs[1] - Math.max(...allX)) < 1, `corner to corner: ${xs}`);
});
