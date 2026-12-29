// The SCALE FIGURE: a plain standing person, 180 cm tall (user request 2026-12-29), for showing the size of the stair.
// Built from lofts — horizontal ellipses joined up a body part — in mm, the feet at y = 0 round the origin, facing +z.
// Presentation only: never in the model, the config, the takeoff or an export.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const PERSON_HEIGHT_MM = 1800;
const SEGMENTS = 24;

const COLORS = { skin: 0xc99f84, hair: 0x4b3a2f, shirt: 0x6d8799, trousers: 0x3b424d, shoes: 0x2a2826 };

// ellipses from the bottom up: [y, half width, half depth, centre x, centre z]; `mirror` = the other side too
const PARTS = [
  { material: 'shoes', mirror: true, rings: [[0, 44, 128, 98, 42], [22, 48, 134, 98, 44], [48, 46, 120, 98, 34], [72, 43, 88, 97, 12], [104, 41, 52, 97, -4]] },
  { material: 'trousers', mirror: true, rings: [[62, 54, 66, 97, 2], [110, 52, 62, 97, -4], [260, 56, 64, 96, -10], [380, 61, 70, 95, -10], [480, 62, 68, 94, 2], [560, 68, 74, 93, 4], [700, 80, 88, 91, 2], [830, 90, 100, 87, 0], [915, 88, 104, 84, -2]] },
  { material: 'trousers', rings: [[800, 60, 70, 0, 0], [850, 158, 100, 0, -2], [920, 172, 112, 0, -4], [1000, 162, 104, 0, 0], [1030, 158, 100, 0, 0]] },
  { material: 'shirt', rings: [[965, 172, 112, 0, 0], [985, 174, 114, 0, 0], [1080, 160, 104, 0, 2], [1180, 162, 108, 0, 4], [1290, 176, 118, 0, 4], [1370, 184, 114, 0, 0], [1430, 176, 98, 0, -6], [1470, 142, 80, 0, -10], [1500, 88, 66, 0, -10], [1520, 62, 60, 0, -8]] },
  { material: 'shirt', mirror: true, rings: [[882, 33, 37, 252, 26], [900, 36, 40, 251, 24], [1000, 41, 45, 245, 8], [1120, 45, 49, 235, -10], [1240, 50, 54, 222, -10], [1340, 55, 60, 207, -6], [1410, 56, 62, 190, -6], [1450, 42, 50, 172, -8], [1468, 18, 26, 156, -10]] },
  { material: 'skin', mirror: true, rings: [[690, 9, 20, 252, 46], [712, 16, 32, 253, 44], [770, 19, 41, 254, 40], [820, 21, 40, 254, 36], [862, 24, 30, 253, 30], [892, 26, 31, 252, 26]] },
  { material: 'skin', rings: [[1490, 62, 62, 0, -8], [1530, 55, 58, 0, -4], [1590, 53, 58, 0, 2]] },
  { material: 'skin', rings: [[1562, 14, 18, 0, 50], [1570, 34, 42, 0, 36], [1590, 52, 66, 0, 22], [1625, 66, 84, 0, 10], [1670, 73, 94, 0, 4], [1715, 73, 93, 0, 0], [1752, 62, 80, 0, -4], [1776, 40, 54, 0, -6], [1786, 14, 20, 0, -6]] },
  // the nose (a hint of where the figure faces) and the ears
  { material: 'skin', rings: [[1638, 5, 6, 0, 94], [1646, 13, 14, 0, 98], [1662, 9, 12, 0, 97], [1692, 5, 8, 0, 91]] },
  { material: 'skin', mirror: true, rings: [[1640, 5, 10, 72, 0], [1660, 8, 17, 75, -2], [1682, 9, 18, 76, -4], [1696, 4, 9, 75, -4]] },
  { material: 'hair', rings: [[1618, 46, 34, 0, -54], [1640, 66, 52, 0, -42], [1680, 77, 72, 0, -28], [1720, 79, 88, 0, -13], [1746, 75, 96, 0, -4], [1770, 60, 80, 0, -5], [1790, 36, 50, 0, -7], [1800, 8, 12, 0, -8]] },
];

function loft(rings, mirror) {
  const pos = [];
  const index = [];
  const sx = mirror ? -1 : 1;
  for (const [y, rx, rz, cx, cz] of rings) {
    for (let k = 0; k < SEGMENTS; k++) {
      const a = (2 * Math.PI * k) / SEGMENTS;
      pos.push(sx * cx + rx * Math.cos(a), y, cz + rz * Math.sin(a));
    }
  }
  for (let r = 0; r < rings.length - 1; r++) {
    for (let k = 0; k < SEGMENTS; k++) {
      const [a, b] = [r * SEGMENTS + k, r * SEGMENTS + ((k + 1) % SEGMENTS)];
      index.push(a, a + SEGMENTS, b, b, a + SEGMENTS, b + SEGMENTS);
    }
  }
  // the ends closed by a fan round their centres (own vertices are not needed: the end ellipses are small or hidden)
  const cap = (r, up) => {
    const c = pos.length / 3;
    pos.push(sx * rings[r][3], rings[r][0], rings[r][4]);
    for (let k = 0; k < SEGMENTS; k++) {
      const [a, b] = [r * SEGMENTS + k, r * SEGMENTS + ((k + 1) % SEGMENTS)];
      index.push(...(up ? [c, b, a] : [c, a, b]));
    }
  };
  cap(0, false);
  cap(rings.length - 1, true);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

let shared = null; // geometry and materials are built once and shared by every figure
function parts() {
  if (shared) return shared;
  shared = Object.keys(COLORS).map((key) => ({
    name: key,
    geometry: mergeGeometries(PARTS.filter((p) => p.material === key).flatMap((p) => (p.mirror ? [loft(p.rings, false), loft(p.rings, true)] : [loft(p.rings, false)]))),
    material: new THREE.MeshStandardMaterial({ color: COLORS[key], roughness: 0.85, metalness: 0 }),
  }));
  return shared;
}

/** @returns {THREE.Group} a new figure, feet at the group's origin, facing +z */
export function createPersonFigure() {
  const group = new THREE.Group();
  group.name = 'PersonFigure';
  for (const p of parts()) {
    const mesh = new THREE.Mesh(p.geometry, p.material);
    mesh.name = `Person-${p.name}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}
