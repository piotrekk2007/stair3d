// The omega handrail in the concrete module (user request 2026-12-23, as the self-supporting one): the balustrade's and
// the wall handrail's section; 3D, the quote, the offer, the cut list and the production order.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { createDefaultCladdingConfig, sanitizeCladdingConfig } from '../schema.js';
import { buildCladdingStair } from '../buildCladdingStair.js';
import { buildCladdingQuote } from '../quote/claddingQuote.js';
import { claddingFacts } from '../quote/claddingOffer.js';
import { createDefaultQuoteSettings } from '../quote/labour.js';
import { buildCutList } from '../export/cutList.js';
import { buildProductionOrder, productionOrderHTML } from '../export/productionOrder.js';
import { renderCladdingStair } from '../claddingRenderer.js';

const stair = (patch = {}) =>
  sanitizeCladdingConfig({
    ...createDefaultCladdingConfig(),
    sequence: [{ kind: 'steps', count: 9, riseMm: 180, goingMm: 280, widthMm: 1000 }],
    railingSides: { 0: { right: true } },
    walls: { 0: { left: true } },
    wallRails: { 0: { left: true } },
    handrailShape: 'omega',
    handrailWidthMm: 60,
    handrailHeightMm: 60,
    ...patch,
  });
const meshes = (root, re) => {
  const out = [];
  root.traverse((o) => re.test(o.name) && out.push(o));
  return out;
};

test('the omega: saved in the config, on the balustrade and the wall handrail, not on a Socha balustrade', () => {
  assert.equal(sanitizeCladdingConfig({ ...createDefaultCladdingConfig(), handrailShape: 'x' }).handrailShape, 'rect');
  const b = buildCladdingStair(stair());
  assert.equal(b.balustrade.sections[0].handrailProfile.kind, 'omega');
  assert.equal(b.balustrade.wallRails.length, 1);
  assert.equal(b.balustrade.wallRails[0].handrailProfile.kind, 'omega');
  assert.equal(buildCladdingStair(stair({ railingStyle: 'socha' })).balustrade.sections[0].handrailProfile.kind, 'socha');
  assert.equal(buildCladdingStair(stair({ handrailShape: 'rect' })).balustrade.sections[0].handrailProfile.kind, 'rect');
});

test('3D, quote, offer, cut list and production order', () => {
  const b = buildCladdingStair(stair());
  const root = renderCladdingStair(b);
  for (const re of [/^Handrail-/, /^WallRail-/]) {
    const list = meshes(root, re).filter((m) => m.isMesh && !/Bracket/.test(m.name));
    assert.ok(list.length && list.every((m) => m.geometry.attributes.position.count > 200), `${re} swept`);
  }
  const plain = renderCladdingStair(buildCladdingStair(stair({ handrailShape: 'rect' })));
  const size = (r, re) => new THREE.Box3().setFromObject(meshes(r, re)[0]).getSize(new THREE.Vector3());
  assert.ok(Math.abs(size(root, /^Handrail-/).z - size(plain, /^Handrail-/).z) < 0.01, 'as wide as the rectangle');
  const settings = createDefaultQuoteSettings();
  const rails = buildCladdingQuote(b, settings).lines.filter((l) => /-handrail$/.test(l.id));
  assert.equal(rails.length, 2);
  assert.ok(rails.every((l) => /omega 60 × 60 mm/.test(l.dims)));
  assert.match(claddingFacts(b, settings).rows.find(([k]) => k === 'Balustrada')[1], /poręcz o profilu omega/);
  assert.equal(buildCutList(b).filter((r) => /przekrój omega 60 × 60 mm/.test(r.notes)).length, 2);
  const order = buildProductionOrder(b, settings);
  const g = order.groups.find((x) => x.title.startsWith('Poręcze'));
  assert.ok(g.lines.every((l) => /profil omega/.test(l.note)));
  assert.equal(g.drawing.kind, 'omega');
  assert.match(productionOrderHTML(order), />41<\/text>/, 'the neck on the drawing');
});
