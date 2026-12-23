// The omega handrail (user request 2026-12-23: „a handrail profile called omega, within 60 × 60 mm”): a rounded wide top,
// a neck for the fingers, a flat foot; a shape like rect / round — 3D, takeoff volume, DXF, structural check, the offer.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createDefaultConfig } from '../../config/schema.js';
import { buildStaircase } from '../buildStaircase.js';
import { omegaHandrailOutline, omegaHandrailArea, omegaHandrailInertia, omegaNeck } from '../omegaHandrail.js';
import { handrailPieceSolid, renderRailing } from '../railingRenderer.js';
import { renderConcreteCapRails } from '../concreteRenderer.js';
import { HANDRAIL_PRESETS } from '../railingSolver.js';
import { segmentsProperlyIntersect } from '../pathUtils.js';
import { buildPricedMaterialTakeoff } from '../../takeoff/index.js';
import { buildRailingDXF } from '../../export/dxfExport.js';
import { checkRailing } from '../../structural/railingCheck.js';
import * as THREE from 'three';

const build = (patch = {}) =>
  buildStaircase({ ...createDefaultConfig(), stairPending: false, openingMode: 'derived', railingEnabled: true, railingSections: [{ id: 'r', side: 'inner', fromStep: 0, toStep: null }], railingHandrailWidthMm: 60, railingHandrailHeightMm: 60, ...patch });
const omega = { railingHandrailShape: 'omega' };

test('the section: exactly 60 × 60, symmetric, counter-clockwise, a neck between the foot and the top, no crossing', () => {
  const o = omegaHandrailOutline(60, 60);
  const us = o.map((p) => p.u);
  const ws = o.map((p) => p.w);
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} vs ${b}`);
  near(Math.min(...us), -30);
  near(Math.max(...us), 30);
  near(Math.min(...ws), -30);
  near(Math.max(...ws), 30);
  for (const p of o) assert.ok(o.some((q) => Math.abs(q.u + p.u) < 1e-9 && Math.abs(q.w - p.w) < 1e-9), 'symmetric');
  // the drawing's neck, 38 of 55
  const neck = omegaNeck(60, 60);
  near(neck.widthMm, (38 / 55) * 60);
  assert.ok(o.some((p) => Math.abs(p.u - neck.widthMm / 2) < 1e-9 && Math.abs(p.w - neck.w) < 1e-9));
  const area = omegaHandrailArea(60, 60);
  assert.ok(area > 0.7 * 3600 && area < 0.95 * 3600, `counter-clockwise, less than the full square: ${area}`);
  const P = o.map((p) => ({ x: p.u, y: p.w }));
  for (let i = 0; i < P.length; i++) for (let j = i + 2; j < P.length; j++) assert.ok(!segmentsProperlyIntersect(P[i], P[(i + 1) % P.length], P[j], P[(j + 1) % P.length]));
  assert.ok(omegaHandrailInertia(60, 60) < 60 ** 4 / 12 && omegaHandrailInertia(60, 60) > 0.5 * (60 ** 4 / 12));
});

test('the preset and the 3D piece: the omega swept along the handrail, its volume = the section × the length', () => {
  const p = HANDRAIL_PRESETS.find((x) => x.shape === 'omega');
  assert.deepEqual([p.width, p.height], [60, 60]);
  const b = build(omega);
  const sec = b.railingModel.sections[0];
  assert.equal(sec.handrail.shape, 'omega');
  const solid = handrailPieceSolid(sec.runs[0].pieces[0], sec.handrail);
  assert.equal(solid.start.length, omegaHandrailOutline(60, 60).length);
  // the mesh is closed and filled right (its caps too — a non-convex profile): signed volume = area × length
  const straight = { ...sec, handrail: { ...sec.handrail, pieces: [{ start: { x: 0, y: 0, z: 0 }, end: { x: 1000, y: 0, z: 0 }, startCut: { kind: 'post' }, endCut: { kind: 'post' } }] }, balusters: [], runs: [], glassPanes: [], baseRail: null };
  const mesh = renderRailing({ sections: [straight] }, {}, new THREE.MeshBasicMaterial()).children[0];
  const pos = mesh.geometry.getAttribute('position');
  let vol = 0;
  const [A, B, C] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < pos.count; i += 3) {
    A.fromBufferAttribute(pos, i);
    B.fromBufferAttribute(pos, i + 1);
    C.fromBufferAttribute(pos, i + 2);
    vol += A.dot(B.cross(C)) / 6;
  }
  assert.ok(Math.abs(vol / (omegaHandrailArea(60, 60) * 1000) - 1) < 1e-4, `${vol}`);
});

test('takeoff, DXF, structural check and the wall handrail of a concrete flight know the omega', () => {
  const o = build(omega);
  const rect = build();
  const rails = (b) => buildPricedMaterialTakeoff(b, {}).items.filter((i) => i.materialId === 'railing-handrail');
  const [a, r] = [rails(o)[0], rails(rect)[0]];
  assert.ok(Math.abs(a.netVolume / r.netVolume - omegaHandrailArea(60, 60) / 3600) < 1e-9);
  assert.match(a.notes[0], /przekrój omega 60 × 60 mm/);
  const dxf = buildRailingDXF(o.railingModel, { balusterSizeMm: 40, config: o.fullConfig });
  assert.match(dxf, /Przekroj poreczy r: omega 60x60/);
  assert.match(dxf, /przekroj omega 60x60/);
  const [so, sr] = [checkRailing(o), checkRailing(rect)];
  assert.ok(so.rails.length && JSON.stringify(so.rails) !== JSON.stringify(sr.rails), 'its own (weaker) section');
  const cap = { side: 'outer', mount: 'top', points: [{ x: 0, y: 0, z: 900 }, { x: 1000, y: 0, z: 900 }], widthMm: 60, heightMm: 60, shape: 'omega' };
  const box = new THREE.Box3().setFromObject(renderConcreteCapRails({ capRails: [cap] }, new THREE.MeshBasicMaterial()));
  assert.deepEqual([box.min.y, box.max.y].map(Math.round), [900, 960], 'its foot on the wall');
});
