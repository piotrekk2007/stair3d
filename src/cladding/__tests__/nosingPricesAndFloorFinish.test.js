import test from 'node:test';
import assert from 'node:assert/strict';

import { createDefaultCladdingConfig, sanitizeCladdingConfig } from '../schema.js';
import { buildCladdingStair } from '../buildCladdingStair.js';
import { renderCladdingStair } from '../claddingRenderer.js';
import { buildCladdingQuote } from '../quote/claddingQuote.js';
import { createDefaultQuoteSettings, sanitizeQuoteSettings, claddingPricesOf, applyCladdingPrices } from '../quote/labour.js';

// user report 2026-12-08 (a project with „Posadzka na górze” 200 mm): the exit's nosing stands on the FINISHED floor
// above, but the 3D drew only the raw slab — the nosing hung the finish's thickness over it. The slab now carries its
// top finish layer up to the finished floor.
const straight = (patch = {}) =>
  sanitizeCladdingConfig({ ...createDefaultCladdingConfig(), sequence: [{ kind: 'steps', count: 14, riseMm: 185, goingMm: 270, widthMm: 1000 }], showSlab: true, exitNosing: true, ...patch });

test('the slab in 3D has its top floor finish: up to the finished floor the exit nosing stands on', () => {
  const b = buildCladdingStair(straight({ floorFinishTopMm: 200 }));
  const slab = renderCladdingStair(b, { room: true }).getObjectByName('Slab');
  assert.ok(slab, 'the slab');
  const finish = slab.getObjectByName('SlabFinish');
  assert.ok(finish, 'its finish layer');
  finish.geometry.computeBoundingBox();
  const { min, max } = finish.geometry.boundingBox;
  assert.ok(Math.abs(min.y - b.slab.topZ) < 1e-6, 'from the raw slab');
  assert.ok(Math.abs(max.y - (b.slab.finishTopZ - 1)) < 1e-6, 'to the finished floor (1 mm under, the trim on it)');
  // the exit's nosing on the finished floor — on the layer, not over the raw slab
  const n = b.cladding.exitNosing[0];
  assert.ok(n, 'the exit nosing');
  // no finish: no layer
  assert.equal(renderCladdingStair(buildCladdingStair(straight({ floorFinishTopMm: 0 })), { room: true }).getObjectByName('SlabFinish'), undefined);
});

// user request 2026-12-08: the nosings in the module's price list „jak słupki balustrady” — by depth, per piece or per mb
test('the nosings priced from their own table: the smallest depth ≥ the nosing, per piece or per mb; empty = the boards', () => {
  const b = buildCladdingStair(straight({ exitNosing: true }));
  const n = b.cladding.exitNosing[0];
  const line = (settings) => buildCladdingQuote(b, sanitizeQuoteSettings(settings)).lines.find((l) => l.id === n.id);
  const base = createDefaultQuoteSettings();
  // empty table: the board price list (as before)
  const before = line(base);
  assert.ok(!/cennik nosków/.test(before.material?.note || ''), 'from the boards');
  // per piece: the smallest row deep enough
  const rows = [{ depthMm: 100, price: 100, unit: 'szt' }, { depthMm: 200, price: 280, unit: 'szt' }, { depthMm: 150, price: 220, unit: 'szt' }];
  const deep = n.depthMm <= 150 ? 220 : 280;
  assert.deepEqual([line({ ...base, nosingPrices: rows }).material.value], [deep]);
  // per mb of its length
  const mb = line({ ...base, nosingPrices: [{ depthMm: 300, price: 200, unit: 'mb' }] });
  assert.equal(mb.material.value, Math.round(200 * n.lengthMm / 10) / 100);
  assert.match(mb.material.note, /cennik nosków: do 300 mm, 200 zł\/mb/);
  // deeper than every row: not priced (as a post missing from the post table)
  const none = line({ ...base, nosingPrices: [{ depthMm: 50, price: 100, unit: 'szt' }] });
  assert.equal(none.material.value, null);
  assert.match(none.material.note, /brak ceny noska/);
  // kept in the project / the whole price list file
  const s = sanitizeQuoteSettings({ ...base, nosingPrices: [{ depthMm: 170, price: 300, unit: 'mb' }, { depthMm: -1, price: 5 }] });
  assert.deepEqual(s.nosingPrices, [{ depthMm: 170, price: 300, unit: 'mb' }]);
  assert.deepEqual(applyCladdingPrices(base, claddingPricesOf(s)).nosingPrices, s.nosingPrices);
});
