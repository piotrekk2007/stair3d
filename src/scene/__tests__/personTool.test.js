// The 180 cm scale figure (user request 2026-12-29): its size, and where a click puts it.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createPersonFigure, PERSON_HEIGHT_MM } from '../personFigure.js';
import { standingPoint, floorBelow, isFloorObject, createPersonTool } from '../personTool.js';
import { createDefaultConfig } from '../../config/schema.js';
import { buildStaircase } from '../../geometry/buildStaircase.js';

const ray = (from, to) => {
  const a = new THREE.Vector3(...from);
  return new THREE.Ray(a, new THREE.Vector3(...to).sub(a).normalize());
};

test('the figure is 180 cm tall, stands on its origin and is of human width', () => {
  const box = new THREE.Box3().setFromObject(createPersonFigure());
  assert.equal(PERSON_HEIGHT_MM, 1800);
  assert.ok(Math.abs(box.min.y) < 0.5 && Math.abs(box.max.y - 1800) < 0.5, `${box.min.y}..${box.max.y}`);
  assert.ok(Math.abs(box.max.x + box.min.x) < 1, 'symmetric');
  assert.ok(box.max.x - box.min.x > 450 && box.max.x - box.min.x < 620);
  assert.ok(box.max.z - box.min.z < 330);
});

test('the figure\'s faces look outwards (it is not drawn inside out)', () => {
  for (const mesh of createPersonFigure().children) {
    const p = mesh.geometry.getAttribute('position');
    const idx = mesh.geometry.index;
    let volume = 0;
    const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (let i = 0; i < idx.count; i += 3) {
      a.fromBufferAttribute(p, idx.getX(i));
      b.fromBufferAttribute(p, idx.getX(i + 1));
      c.fromBufferAttribute(p, idx.getX(i + 2));
      volume += a.dot(b.cross(c)) / 6;
    }
    assert.ok(volume > 0, `${mesh.name}: ${volume}`);
  }
});

test('a click on a real stair: on the tread, through the balustrade and the wanga, in front of an upright face, on the floor', () => {
  const b = buildStaircase({ ...createDefaultConfig(), stairPending: false, stairwellRoomEnabled: false, stairType: 'straight', treadsLegA: 14, railingEnabled: true, railingSections: [{ id: 'r1', side: 'outer', fromStep: 0, toStep: null }] });
  b.root.updateMatrixWorld(true);
  const targets = [b.root];
  const t = b.treadModels[6];
  const cx = t.outline.reduce((s, p) => s + p.x, 0) / t.outline.length;
  const cy = t.outline.reduce((s, p) => s + p.y, 0) / t.outline.length;
  const top = b.derived.riserHeight * 7;
  // from above and in front
  const onTread = standingPoint(ray([cx, top + 1500, -cy + 50], [cx, top, -cy]), targets);
  assert.ok(Math.abs(onTread.y - top) < 1, `${onTread.y} / ${top}`);
  // from either side, low: whatever wanga / balustrade is in the way, never on top of it
  for (const side of [-1, 1]) {
    const at = standingPoint(ray([cx + side * 2500, top + 1700, -cy], [cx, top, -cy]), targets);
    assert.ok(Math.abs(at.y - top) < 1 || at.y === 0, `side ${side}: ${at.y}`);
  }
  // straight at the front of tread 7 from the front: the tread below it (or the floor), never inside the stair's edge
  const front = standingPoint(ray([cx, top - 10, 2000], [cx, top - 10, -cy]), targets);
  assert.ok(front.y < top - 1 && front.y >= 0);
  // past the stair: the floor
  const floor = standingPoint(ray([cx, 1700, 3000], [cx, 0, 1000]), targets);
  assert.ok(Math.abs(floor.y) < 1e-6 && Math.abs(floor.z - 1000) < 1);
  assert.equal(standingPoint(ray([0, 1700, 3000], [0, 2500, 9000]), targets), null, 'at the sky: nowhere');
  // the finished floor above the raw one
  assert.equal(standingPoint(ray([cx, 1700, 3000], [cx, 0, 1000]), targets, 80).y, 80);
  // a rebuild: the figure comes down / up onto the tread that is there now
  assert.ok(Math.abs(floorBelow(new THREE.Vector3(cx, top - 60 + 1000, -cy), targets).y - top) < 1);
});

test('a balustrade, a post, a wanga and a wall are no floor', () => {
  const inside = (name) => {
    const g = new THREE.Group();
    g.name = name;
    const m = new THREE.Mesh();
    g.add(m);
    return m;
  };
  for (const n of ['Railing', 'Posts', 'StringerOuter', 'StringerInner', 'StairwellWalls', 'ReferenceWalls', 'wall-under-1', 'Wall-0']) assert.equal(isFloorObject(inside(n)), false, n);
  for (const n of ['Treads', 'RiserBoards', 'Ceiling', 'Concrete', 'Slab', 'OpeningTrim']) assert.equal(isFloorObject(inside(n)), true, n);
});

test('the tool: one press puts one figure; it is dragged by its body (feet keep their distance to the pointer), also before the next frame; turn, remove', () => {
  const on = {};
  const el = { style: {}, addEventListener: (t, f) => (on[t] ??= []).push(f), getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 800 }), setPointerCapture() {} };
  const camera = new THREE.PerspectiveCamera(45, 1.25, 10, 50000);
  camera.position.set(0, 1700, 6000);
  camera.lookAt(0, 900, 0);
  camera.updateMatrixWorld();
  const px = (x, y, z) => {
    const v = new THREE.Vector3(x, y, z).project(camera);
    return { clientX: (v.x + 1) * 500, clientY: (1 - v.y) * 400 };
  };
  const states = [];
  const tool = createPersonTool({ scene: new THREE.Scene(), getCamera: () => camera, domElement: el, getTargets: () => [], onChange: (s) => states.push(s) });
  assert.equal(tool.click(px(300, 0, 0)), false, 'off: the click is somebody else\'s');
  tool.setActive(true);
  assert.equal(tool.click(px(300, 0, 0)), true);
  assert.deepEqual(states.at(-1), { placing: false, count: 1 });
  const person = tool.group.children[0];
  assert.ok(person.position.distanceTo(new THREE.Vector3(300, 0, 0)) < 1);
  // no frame rendered in between
  let stopped = 0;
  const body = px(300, 1200, 0);
  for (const f of on.pointerdown) f({ ...body, button: 0, pointerId: 1, stopImmediatePropagation: () => stopped++ });
  assert.equal(stopped, 1, 'the view does not turn');
  const [a, b] = [px(300, 0, 0), px(-400, 0, 500)];
  for (const f of on.pointermove) f({ clientX: body.clientX + b.clientX - a.clientX, clientY: body.clientY + b.clientY - a.clientY, buttons: 1 });
  tool.update();
  assert.ok(person.position.distanceTo(new THREE.Vector3(-400, 0, 500)) < 1, JSON.stringify(person.position));
  for (const f of on.pointerup) f({});
  assert.equal(tool.click(b), true, 'the click ending the drag selects nothing');
  assert.equal(tool.click(b), false);
  const before = person.rotation.y;
  tool.turn();
  assert.ok(Math.abs(person.rotation.y - before - Math.PI / 4) < 1e-9);
  tool.remove();
  assert.deepEqual(states.at(-1), { placing: false, count: 0 });
});
