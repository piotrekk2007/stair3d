// user report 2026-12-07: in the presentation the slab could not be shown — its switch „Strop” was ANDed with the 3D
// view's layer „Strop” (off in that browser), so ticking it did nothing
import test from 'node:test';
import assert from 'node:assert/strict';

import { roomPartVisible } from '../claddingRenderer.js';

test('the presentation\'s own „Strop” / „Ściany” switches decide there, the 3D view\'s layers elsewhere', () => {
  const layersOff = { slab: false, walls: false };
  assert.equal(roomPartVisible(true, layersOff, { on: true, slab: true, walls: true }), true, 'the slab ticked in the presentation shows');
  assert.equal(roomPartVisible(false, layersOff, { on: true, slab: true, walls: true }), true, 'the walls ticked in the presentation show');
  assert.equal(roomPartVisible(true, { slab: true, walls: true }, { on: true, slab: false, walls: true }), false, 'unticked there = hidden');
  // outside the presentation: the layers
  assert.equal(roomPartVisible(true, layersOff, { on: false, slab: true, walls: true }), false);
  assert.equal(roomPartVisible(true, { slab: true, walls: false }, { on: false, slab: false, walls: false }), true);
});
