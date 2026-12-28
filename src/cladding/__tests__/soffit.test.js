// The concrete's underside is smooth (user request 2026-12-29: „przy zabiegach płyta robi się ząbkowana, a w większości
// przypadków od spodu beton jest gładki”): every winder had its own level underside. Now one continuous surface — also
// where a flight meets a landing, and in what follows it (walls under the flight, cover stringers, the 3D).
import test from 'node:test';
import assert from 'node:assert/strict';

import { createDefaultCladdingConfig, sanitizeCladdingConfig } from '../schema.js';
import { buildCladdingStair } from '../buildCladdingStair.js';
import { renderCladdingStair } from '../claddingRenderer.js';

const SLAB = 150;
const steps = (count, widthMm = 1000) => ({ kind: 'steps', count, riseMm: 180, goingMm: 270, widthMm });
const build = (sequence, rest = {}) => buildCladdingStair(sanitizeCladdingConfig({ ...createDefaultCladdingConfig(), concreteSlabThicknessMm: SLAB, sequence, ...rest }));
const winders = (turn, count, o = {}) => ({ kind: 'winders', count, riseMm: 180, turn, ...o });
const landing = (turn, o = {}) => ({ kind: 'landing', riseMm: 180, depthMm: 1000, turn, ...o });
const ZONES = [];
for (const turn of ['left', 'right', 'u-left', 'u-right']) for (const count of [3, 5, 6, 7]) for (const gapMm of turn[0] === 'u' ? [0, 250] : [0]) ZONES.push([turn, count, gapMm]);
const lerp = (e, t) => ({ x: e.a.x + (e.b.x - e.a.x) * t, y: e.a.y + (e.b.y - e.a.y) * t });

test('a winder zone: neighbours meet at one height all along their common edge, the zone meets the flights', () => {
  for (const [turn, count, gapMm] of ZONES) {
    const b = build([steps(5), winders(turn, count, { gapMm }), steps(5, 900)]);
    const els = b.concrete.elements;
    for (let i = 1; i < els.length; i++) {
      const front = els[i].edges.find((e) => e.role === 'front');
      for (const t of [0.05, 0.3, 0.6, 0.95]) {
        const p = lerp(front, t);
        const z0 = b.soffit.of(els[i - 1].index).at(p);
        const z1 = b.soffit.of(els[i].index).at(p);
        assert.ok(Math.abs(z0 - z1) < 0.5, `${turn} ${count} ${gapMm}: element ${i} at ${t}: ${z0} / ${z1}`);
        // the slab's thickness kept under the tread below (plumb ≥ square to the pitch), never under the floor
        assert.ok(z1 === 0 || els[i - 1].topZ - z1 >= SLAB - 0.5, `${turn} ${count}: thickness ${els[i - 1].topZ - z1}`);
      }
    }
  }
});

test('a winder rises evenly from its front to its back — not level', () => {
  const b = build([steps(5), winders('right', 3), steps(5)]);
  for (const e of b.concrete.elements.filter((x) => x.kind === 'winder')) {
    const s = b.soffit.of(e.index);
    const zs = s.slices.flatMap((x) => x.z);
    assert.ok(Math.abs(Math.max(...zs) - Math.min(...zs) - 180) < 15, `${e.index}: ${Math.min(...zs)}…${Math.max(...zs)}`);
    assert.ok(s.slices.length >= 4);
    // the slices cover the winder exactly
    const area = (p) => Math.abs(p.reduce((a, q, k) => a + q.x * p[(k + 1) % p.length].y - p[(k + 1) % p.length].x * q.y, 0) / 2);
    assert.ok(Math.abs(s.slices.reduce((a, x) => a + area(x.outline), 0) - area(e.outline)) < 1);
  }
});

test('steps measured a few mm uneven: the underside one straight plane, the slab nowhere thinner', () => {
  const b = build([steps(8)], { stepOverrides: { 2: { riseMm: 188 }, 3: { riseMm: 172 }, 5: { goingMm: 262 } } });
  const pts = b.concrete.elements.slice(2).map((e) => ({ v: e.v1, z: b.soffit.of(e.index).slices.at(-1).z.reduce((m, z) => Math.max(m, z), 0) }));
  const k = (pts.at(-1).z - pts[0].z) / (pts.at(-1).v - pts[0].v);
  for (const p of pts) assert.ok(Math.abs(p.z - (pts[0].z + k * (p.v - pts[0].v))) < 0.01);
});

test('a flight up to a landing runs on under it to its level underside; the one leaving starts level', () => {
  for (const turn of ['none', 'right', 'u-left']) {
    const b = build([steps(5), landing(turn), steps(5)]);
    const [last, land, next] = b.concrete.elements.slice(4, 7);
    assert.equal(b.soffit.wedges.length, 1, turn);
    const w = b.soffit.wedges[0];
    assert.ok(Math.abs(w.bottomZ[0] - b.soffit.of(last.index).at(lerp(last.edges.find((e) => e.role === 'back'), 0.5))) < 0.5);
    assert.equal(w.bottomZ[2], land.topZ - SLAB);
    assert.ok(Math.abs(b.soffit.of(next.index).at(lerp(next.edges.find((e) => e.role === 'front'), 0.5)) - (land.topZ - SLAB)) < 0.5);
  }
});

test('the walls under the flight and the cover stringers follow it: no upright jag along a winder zone', () => {
  for (const [turn, count, gapMm] of ZONES) {
    const outer = turn.endsWith('left') ? 'right' : 'left';
    const seq = [steps(5), winders(turn, count, { gapMm }), steps(5)];
    const wall = (flight) => ({ id: `w${flight}`, flight, side: outer, type: 'under', from: null, to: null });
    const under = build(seq, { wallList: [wall(0), wall(1)] }).sideWalls.filter((w) => w.kind === 'wall-under');
    assert.ok(under.length >= 2);
    const covers = build(seq, { coverStringers: { 0: { [outer]: true }, 1: { [outer]: true } } }).finish.coverStringers;
    assert.ok(covers.length >= 2);
    // (a cover stringer's bottom line, without its upright end)
    for (const line of [...under.map((w) => w.top), ...covers.map((c) => c.polygon.slice(0, c.polygon.findIndex((p, k) => k > 0 && p.s < c.polygon[k - 1].s) - 1))]) {
      for (let k = 1; k < line.length; k++) {
        if (line[k].s - line[k - 1].s < 0.5) assert.ok(Math.abs(line[k].z - line[k - 1].z) < 1, `${turn} ${count} ${gapMm}: a jag of ${line[k].z - line[k - 1].z} at ${line[k].s}`);
      }
    }
  }
});

test('3D: every concrete body closed at its underside height, the fold under a landing drawn', () => {
  const b = build([steps(5), winders('u-right', 5), steps(3), landing('none'), steps(2)]);
  const group = renderCladdingStair(b, { room: false }).getObjectByName('Concrete');
  for (const e of b.concrete.elements) {
    const pos = group.getObjectByName(`Concrete-${e.index}`).geometry.attributes.position;
    let min = Infinity;
    let volume = 0;
    const v = (i) => [pos.getX(i), pos.getY(i), pos.getZ(i)];
    for (let i = 0; i < pos.count; i += 3) {
      const [a, c, d] = [v(i), v(i + 1), v(i + 2)];
      min = Math.min(min, a[1], c[1], d[1]);
      volume += (a[0] * (c[1] * d[2] - c[2] * d[1]) - a[1] * (c[0] * d[2] - c[2] * d[0]) + a[2] * (c[0] * d[1] - c[1] * d[0])) / 6;
    }
    if (e.kind !== 'landing') assert.ok(Math.abs(min - b.soffit.of(e.index).minZ) < 0.1);
    // (a closed body facing outwards: its volume = the area under every slice)
    let want = 0;
    for (const s of b.soffit.of(e.index).slices) {
      const area = Math.abs(s.outline.reduce((x, q, k) => x + q.x * s.outline[(k + 1) % s.outline.length].y - s.outline[(k + 1) % s.outline.length].x * q.y, 0) / 2);
      want += area * (e.topZ - s.z.reduce((x, z) => x + z, 0) / s.z.length);
    }
    assert.ok(Math.abs(volume - want) / want < 0.05, `${e.index} ${e.kind}: ${volume} / ${want}`);
  }
  assert.ok(group.getObjectByName('ConcreteFold-13'));
});
