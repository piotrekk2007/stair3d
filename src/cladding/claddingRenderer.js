// The module "Schody na beton" in 3D: the concrete (grey, its soffit sloping under every flight) and the wooden
// cladding on it (treads, risers). Draws what buildCladdingStair returns, decides nothing.

import * as THREE from 'three';
import { applyWoodGrainToTree, getOakPhotoTexture, getOakTexture, getOakMeanLuminance, OAK_PHOTO_MEAN_HEX } from '../scene/woodGrain.js';
import { applyAppearanceToMaterials, defaultAppearance } from '../scene/appearance.js';
import { insetExposed, profileRings } from './starterProfile.js';
import { GLASS_TINTS } from './balustradeModel.js';
import { sochaPostParts, sochaHandrailOutline } from '../geometry/sochaStyle.js';
import { omegaHandrailOutline } from '../geometry/omegaHandrail.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// A solid between a plan outline's top and bottom heights (one height per outline point); plan (x, y) at z → three
// (x, z, −y). The outline is made counter-clockwise.
export function prismGeometry(outline, bottomZ, topZ) {
  let pts = outline;
  let bottoms = Array.isArray(bottomZ) ? bottomZ : outline.map(() => bottomZ);
  let tops = Array.isArray(topZ) ? topZ : outline.map(() => topZ);
  const area = pts.reduce((s, p, k) => s + p.x * pts[(k + 1) % pts.length].y - pts[(k + 1) % pts.length].x * p.y, 0);
  if (area < 0) {
    pts = [...pts].reverse();
    bottoms = [...bottoms].reverse();
    tops = [...tops].reverse();
  }
  const n = pts.length;
  const pos = [];
  const v = (k, z) => [pts[k].x, z, -pts[k].y];
  const tri = (a, b, c) => pos.push(...a, ...b, ...c);
  const flat = THREE.ShapeUtils.triangulateShape(
    pts.map((p) => new THREE.Vector2(p.x, p.y)),
    []
  );
  for (const [a, b, c] of flat) {
    tri(v(a, tops[a]), v(b, tops[b]), v(c, tops[c]));
    tri(v(a, bottoms[a]), v(c, bottoms[c]), v(b, bottoms[b]));
  }
  for (let k = 0; k < n; k++) {
    const k1 = (k + 1) % n;
    tri(v(k, bottoms[k]), v(k1, bottoms[k1]), v(k1, tops[k1]));
    tri(v(k, bottoms[k]), v(k1, tops[k1]), v(k, tops[k]));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

// A concrete element: level on top, its underside in slices with a height per point (soffitModel.js — a winder's is
// twisted), shaded by the surface's own slope so the slices do not show
function soffitSolidGeometry(outline, slices, topZ) {
  const pos = [];
  const nor = [];
  const v = (p, z) => [p.x, z, -p.y];
  const flat = (a, b, c) => {
    const n = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).cross(new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2])).normalize();
    pos.push(...a, ...b, ...c);
    for (let k = 0; k < 3; k++) nor.push(n.x, n.y, n.z);
  };
  const faces = (pts) => THREE.ShapeUtils.triangulateShape(pts.map((p) => new THREE.Vector2(p.x, p.y)), []);
  for (const [a, b, c] of faces(outline)) flat(v(outline[a], topZ), v(outline[b], topZ), v(outline[c], topZ));
  for (const { outline: pts, z, open, slopes } of slices) {
    for (const t of faces(pts)) {
      for (const k of [t[0], t[2], t[1]]) {
        const l = Math.hypot(slopes[k].x, slopes[k].y, 1);
        pos.push(...v(pts[k], z[k]));
        nor.push(slopes[k].x / l, -1 / l, -slopes[k].y / l);
      }
    }
    pts.forEach((p, k) => {
      if (!open[k]) return;
      const j = (k + 1) % pts.length;
      flat(v(p, z[k]), v(pts[j], z[j]), v(pts[j], topZ));
      flat(v(p, z[k]), v(pts[j], topZ), v(p, topZ));
    });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}

// A solid through rings of the same point count, bottom to top ({pts, z}): the side faces between consecutive rings, a
// cap at each end — a tread with a milled edge (starterProfile.js profileRings)
export function loftGeometry(rings) {
  const ccw = (pts) => pts.reduce((s, p, k) => s + p.x * pts[(k + 1) % pts.length].y - pts[(k + 1) % pts.length].x * p.y, 0) >= 0;
  const flip = !ccw(rings[0].pts);
  const R = flip ? rings.map((r) => ({ ...r, pts: [...r.pts].reverse() })) : rings;
  const pos = [];
  const v = (p, z) => [p.x, z, -p.y];
  const tri = (a, b, c) => pos.push(...a, ...b, ...c);
  const n = R[0].pts.length;
  for (let k = 0; k < R.length - 1; k++) {
    const A = R[k];
    const B = R[k + 1];
    for (let j = 0; j < n; j++) {
      const j1 = (j + 1) % n;
      tri(v(A.pts[j], A.z), v(A.pts[j1], A.z), v(B.pts[j1], B.z));
      tri(v(A.pts[j], A.z), v(B.pts[j1], B.z), v(B.pts[j], B.z));
    }
  }
  const cap = (ring, up) => {
    const faces = THREE.ShapeUtils.triangulateShape(ring.pts.map((p) => new THREE.Vector2(p.x, p.y)), []);
    for (const [a, b, c] of faces) {
      if (up) tri(v(ring.pts[a], ring.z), v(ring.pts[b], ring.z), v(ring.pts[c], ring.z));
      else tri(v(ring.pts[a], ring.z), v(ring.pts[c], ring.z), v(ring.pts[b], ring.z));
    }
  };
  cap(R[0], false);
  cap(R[R.length - 1], true);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

// a tread: a plain prism, or (a milled edge) a loft through its profile's rings — the exposed edges moved in
function treadGeometry(t) {
  const kind = t.profile?.kind || 'square';
  if (kind === 'square' || !t.exposed?.some(Boolean)) return prismGeometry(t.outline, t.bottomZ, t.topZ);
  const rings = profileRings(kind, t.profile.sizeMm, t.topZ - t.bottomZ).map((r) => ({ pts: insetExposed(t.outline, t.exposed, r.inset), z: t.bottomZ + r.z }));
  return loftGeometry(rings);
}

const concreteMaterial = new THREE.MeshStandardMaterial({ color: 0xb4b1aa, roughness: 0.95, metalness: 0, side: THREE.DoubleSide });
// one material per element group, coloured by the presentation's appearance (the SHARED scene/appearance.js: the same
// colour presets and finishes — oak photo / generated oak / solid — as the self-supporting module): tread (treads,
// landings, noses), riser, stringer (the skirting boards and cover stringers), post, railing (the handrail), baluster,
// glassFixing (user request 2026-11-04)
const woodMat = () => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, metalness: 0.02 });
const MATERIALS = { tread: woodMat(), riser: woodMat(), stringer: woodMat(), post: woodMat(), railing: woodMat(), baluster: woodMat(), glassFixing: new THREE.MeshStandardMaterial({ color: 0xb9bdc1, roughness: 0.3, metalness: 0.9 }) };
const OAK_BUMP_SCALE = 0.6; // as the self-supporting renderer — visual only
let appearance = defaultAppearance();
function woodTextures() {
  if (typeof document === 'undefined') return null;
  return { texture: getOakTexture(), meanLuminance: getOakMeanLuminance(), bumpScale: OAK_BUMP_SCALE, photo: { texture: getOakPhotoTexture(), meanHex: OAK_PHOTO_MEAN_HEX } };
}
/** The module's colours / finishes (presentation state, not the config — kept in the project file). */
export function setCladdingAppearance(next) {
  appearance = next || defaultAppearance();
  applyAppearanceToMaterials(MATERIALS, appearance, woodTextures());
}
setCladdingAppearance(appearance);
const wood = () => MATERIALS.tread;
const riserMaterial = MATERIALS.riser;
// the LED strips: a warm glowing band (presentation only)
const ledMaterial = new THREE.MeshStandardMaterial({ color: 0xffe9a8, emissive: 0xffc23a, emissiveIntensity: 2.2, roughness: 0.4, metalness: 0 });
const osbMaterial = new THREE.MeshStandardMaterial({ color: 0xc9a86a, roughness: 0.9, metalness: 0 });
const wallMaterial = new THREE.MeshStandardMaterial({ color: 0xe9e5de, roughness: 0.95, metalness: 0, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide });
// a wall carrying the stair (under it, between its flights): solid masonry
const concreteWallMaterial = new THREE.MeshStandardMaterial({ color: 0xd9d4cc, roughness: 0.95, metalness: 0, side: THREE.DoubleSide });
const slabMaterial = new THREE.MeshStandardMaterial({ color: 0xd8d4cc, roughness: 0.95, metalness: 0, side: THREE.DoubleSide });
// the upper floor's finish on the slab (`floorFinishTopMm` — the exit's nosing / the antresola stand on it)
const floorFinishMaterial = new THREE.MeshStandardMaterial({ color: 0xe8dcc8, roughness: 0.85, metalness: 0, side: THREE.DoubleSide });

const steelFixing = MATERIALS.glassFixing;
const grooveMaterial = new THREE.MeshStandardMaterial({ color: 0x5a3d24, roughness: 0.8, metalness: 0 });

// a board in its own vertical plane (finishModel.js): the polygon in (s along `dir`, z up), its thickness along
// `normal`, s = 0 at `origin`
function planeBoardGeometry(board) {
  const shape = new THREE.Shape(board.polygon.map((p) => new THREE.Vector2(p.s, p.z)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: board.thicknessMm, bevelEnabled: false });
  // a corner cut (finishModel.js cornerCuts): the end's vertices moved along s by k × their depth from the wall's face
  const cuts = [board.corners?.start, board.corners?.end].filter(Boolean);
  if (cuts.length) {
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const cut = cuts.find((c) => Math.abs(pos.getX(i) - c.s) < 0.5);
      if (cut) pos.setX(i, pos.getX(i) + cut.k * pos.getZ(i));
    }
    pos.needsUpdate = true;
    g.computeVertexNormals();
  }
  const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(board.dir.x, 0, -board.dir.y), new THREE.Vector3(0, 1, 0), new THREE.Vector3(board.normal.x, 0, -board.normal.y));
  m.setPosition(board.origin.x, 0, -board.origin.y);
  g.applyMatrix4(m);
  // a mirrored basis turns the faces inside out — turned back here (user report 2026-11-06: the appearance's materials
  // are one-sided, so a skirting board showed its BACK face, in the wall's plane — washed out and flickering in it)
  if (m.determinant() < 0) flipWinding(g);
  return g;
}

/** Every triangle's winding reversed (its 2nd and 3rd corners swapped in each attribute), the normals recomputed. */
export function flipWinding(g) {
  if (g.index) {
    const a = g.index.array;
    for (let i = 0; i + 2 < a.length; i += 3) [a[i + 1], a[i + 2]] = [a[i + 2], a[i + 1]];
    g.index.needsUpdate = true;
  } else {
    for (const attr of Object.values(g.attributes)) {
      const n = attr.itemSize;
      const arr = attr.array;
      for (let t = 0; t + 3 * n <= arr.length; t += 3 * n)
        for (let k = 0; k < n; k++) [arr[t + n + k], arr[t + 2 * n + k]] = [arr[t + 2 * n + k], arr[t + n + k]];
      attr.needsUpdate = true;
    }
  }
  g.computeVertexNormals();
  return g;
}
// A folded wall (sideWallsModel.js joinSideWalls): the region between its bottom and top lines in (cs, z) laid on its
// face line in plan and on the mitred back line, one strip per straight segment (a triangle never spans a corner),
// the outline's edges closed by side faces — one closed body, no inner faces (the walls are see-through).
function foldedWallGeometry(body) {
  const { path, cs, back } = body;
  const EPS = 1e-6;
  const valueAt = (line, s, fromRight) => {
    const hit = line.filter((p) => Math.abs(p.s - s) < EPS);
    if (hit.length) return (fromRight ? hit[hit.length - 1] : hit[0]).z;
    for (let k = 1; k < line.length; k++)
      if (s >= line[k - 1].s - EPS && s <= line[k].s + EPS) return line[k - 1].z + ((line[k].z - line[k - 1].z) * (s - line[k - 1].s)) / (line[k].s - line[k - 1].s || 1);
    return line[s < line[0].s ? 0 : line.length - 1].z;
  };
  const clip = (line, c0, c1) => [{ s: c0, z: valueAt(line, c0, true) }, ...line.filter((p) => p.s > c0 + EPS && p.s < c1 - EPS), { s: c1, z: valueAt(line, c1, false) }];
  const pos = [];
  const tri = (a, b, c) => pos.push(...a, ...b, ...c);
  for (let k = 0; k < path.length - 1; k++) {
    const c0 = cs[k];
    const c1 = cs[k + 1];
    if (c1 - c0 < EPS) continue;
    const at = (line, s, z) => {
      const t = (s - c0) / (c1 - c0);
      return [line[k].x + (line[k + 1].x - line[k].x) * t, z, -(line[k].y + (line[k + 1].y - line[k].y) * t)];
    };
    const strip = [...clip(body.bottom, c0, c1), ...clip(body.top, c0, c1).reverse()].filter((p, i, all) => i === 0 || Math.abs(p.s - all[i - 1].s) > EPS || Math.abs(p.z - all[i - 1].z) > EPS);
    if (strip.length < 3) continue;
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(strip.map((p) => new THREE.Vector2(p.s, p.z)), [])) {
      tri(at(path, strip[a].s, strip[a].z), at(path, strip[b].s, strip[b].z), at(path, strip[c].s, strip[c].z));
      tri(at(back, strip[a].s, strip[a].z), at(back, strip[c].s, strip[c].z), at(back, strip[b].s, strip[b].z));
    }
    // the side faces: every edge of the strip but the joints with the next / previous strip
    for (let i = 0; i < strip.length; i++) {
      const p = strip[i];
      const q = strip[(i + 1) % strip.length];
      const joint = (Math.abs(p.s - c0) < EPS && Math.abs(q.s - c0) < EPS && k > 0) || (Math.abs(p.s - c1) < EPS && Math.abs(q.s - c1) < EPS && k < path.length - 2);
      if (joint) continue;
      const fp = at(path, p.s, p.z);
      const fq = at(path, q.s, q.z);
      const bp = at(back, p.s, p.z);
      const bq = at(back, q.s, q.z);
      tri(fp, fq, bq);
      tri(fp, bq, bp);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

// a box from plan point a (at za) to b (at zb), `w` wide across, `h` high (its centre line a → b)
function beam(a, b, w, h, material) {
  const A = new THREE.Vector3(a.x, a.z, -a.y);
  const B = new THREE.Vector3(b.x, b.z, -b.y);
  const len = A.distanceTo(B);
  const g = new THREE.BoxGeometry(len, h, w);
  const mesh = new THREE.Mesh(g, material);
  mesh.position.copy(A).add(B).multiplyScalar(0.5);
  const dir = B.clone().sub(A).normalize();
  const flat = new THREE.Vector3(dir.x, 0, dir.z).normalize();
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), flat);
  // pitched: turn about the beam's own horizontal across axis
  const pitch = Math.asin(Math.max(-1, Math.min(1, dir.y)));
  mesh.rotateZ(pitch);
  return mesh;
}
// a handrail piece with either end cut PLUMB (user report 2026-11-13: a square end on the pitch stuck out past the post
// it stops at): the cross-section stays square to the axis, the end face vertical — flush with the post's face
// (an end may instead be a plane — {point, normal} in plan x / y + z: the handrail mitred into a post, balustradeModel.js
// `cuts` — its corners slid along the axis onto it)
function railPiece(a, b, w, h, material, plumbA, plumbB) {
  if (!plumbA && !plumbB) return beam(a, b, w, h, material);
  const A = new THREE.Vector3(a.x, a.z, -a.y);
  const B = new THREE.Vector3(b.x, b.z, -b.y);
  const u = B.clone().sub(A).normalize();
  const flat = new THREE.Vector3(u.x, 0, u.z);
  if (flat.lengthSq() < 1e-9) return beam(a, b, w, h, material);
  flat.normalize();
  const n = new THREE.Vector3().crossVectors(u, new THREE.Vector3(0, 1, 0)).normalize();
  const v = new THREE.Vector3().crossVectors(n, u).normalize();
  const uf = u.dot(flat);
  const ring = (P, plumb) =>
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => {
      const c = P.clone().addScaledVector(n, (i * w) / 2).addScaledVector(v, (j * h) / 2);
      // slide the corner along the axis onto the vertical plane through P (across the plan direction)
      if (plumb && typeof plumb === 'object') {
        const P0 = new THREE.Vector3(plumb.point.x, plumb.point.z, -plumb.point.y);
        const N = new THREE.Vector3(plumb.normal.x, plumb.normal.z, -plumb.normal.y);
        const un = u.dot(N);
        return Math.abs(un) < 1e-9 ? c : c.addScaledVector(u, P0.clone().sub(c).dot(N) / un);
      }
      return plumb ? c.addScaledVector(u, -(((j * h) / 2) * v.dot(flat)) / uf) : c;
    });
  const r0 = ring(A, plumbA);
  const r1 = ring(B, plumbB);
  const pts = [...r0, ...r1];
  // faces (outward): the two ends and the four sides
  const quads = [[1, 2, 3, 0], [7, 6, 5, 4], [4, 5, 1, 0], [5, 6, 2, 1], [6, 7, 3, 2], [7, 4, 0, 3]];
  const pos = [];
  for (const [p, q, r, s] of quads) for (const k of [p, q, r, p, r, s]) pos.push(pts[k].x, pts[k].y, pts[k].z);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return new THREE.Mesh(g, material);
}
// a metal baluster of the 'metal-loop' infill (balustradeModel.js metalBaluster): a square tube `t` along each centre
// line of its `parts` — one square prism per chord, its faces square to the balustrade's plane (normal = across `dir`)
const LOOP_COLOR_HEX = { black: 0x1c1c1e, graphite: 0x3d4045, white: 0xefefec, steel: 0xb9bdc1 };
const loopMaterials = new Map();
function loopMaterial(color) {
  if (!loopMaterials.has(color)) loopMaterials.set(color, new THREE.MeshStandardMaterial({ color: LOOP_COLOR_HEX[color] ?? LOOP_COLOR_HEX.black, roughness: color === 'steel' ? 0.35 : 0.6, metalness: color === 'steel' ? 0.9 : 0.4, side: THREE.DoubleSide }));
  return loopMaterials.get(color);
}
function metalBalusterMesh(b, material) {
  const t = b.size / 2;
  const n = new THREE.Vector3(-b.dir.y, 0, -b.dir.x);
  const pos = [];
  for (const part of b.parts) {
    const pts = part.points.map((p) => new THREE.Vector3(p.x, p.z, -p.y));
    if (part.closed) pts.push(pts[0]);
    for (let k = 1; k < pts.length; k++) {
      const A = pts[k - 1];
      const B = pts[k];
      const u = B.clone().sub(A);
      const len = u.length();
      if (len < 1e-6) continue;
      u.divideScalar(len);
      // (a chord of a half circle: overlapping its neighbours by half the tube, no gap on the outside of the bend)
      const ext = part.closed ? t : 0;
      const A1 = A.clone().addScaledVector(u, -ext);
      const B1 = B.clone().addScaledVector(u, ext);
      const v = new THREE.Vector3().crossVectors(n, u).normalize();
      const corner = (P, i, j) => P.clone().addScaledVector(n, i * t).addScaledVector(v, j * t);
      const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      const q = [...c.map(([i, j]) => corner(A1, i, j)), ...c.map(([i, j]) => corner(B1, i, j))];
      for (const [p0, p1, p2, p3] of [[1, 2, 3, 0], [7, 6, 5, 4], [4, 5, 1, 0], [5, 6, 2, 1], [6, 7, 3, 2], [7, 4, 0, 3]]) for (const k2 of [p0, p1, p2, p0, p2, p3]) pos.push(q[k2].x, q[k2].y, q[k2].z);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return Object.assign(new THREE.Mesh(g, material), { name: `MetalBaluster${b.loop ? '-loop' : ''}` });
}
function column(at, z0, z1, size, material) {
  const g = new THREE.BoxGeometry(size, z1 - z0, size);
  g.translate(at.x, (z0 + z1) / 2, -at.y);
  return new THREE.Mesh(g, material);
}
// a decorative post (user, 2026-11-04): the square shaft, milled rings under the top, a flat / pyramid / ball cap
// A handrail piece with any outline round its axis (the Socha balustrade's stepped profile — sochaStyle.js, user request
// 2026-11-24): [{u across, w up}] swept from a to b, each end square, PLUMB (true) or cut by a plane ({point, normal}),
// as railPiece; every face wound outward
// (`smooth`: a profile with curves — their chords shaded as one surface)
function profiledRailPiece(a, b, outline, material, cutA, cutB, smooth = false) {
  const A = new THREE.Vector3(a.x, a.z, -a.y);
  const B = new THREE.Vector3(b.x, b.z, -b.y);
  const u = B.clone().sub(A).normalize();
  const flat = new THREE.Vector3(u.x, 0, u.z);
  const n = flat.lengthSq() < 1e-9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3().crossVectors(u, new THREE.Vector3(0, 1, 0)).normalize();
  if (flat.lengthSq() >= 1e-9) flat.normalize();
  const v = new THREE.Vector3().crossVectors(n, u).normalize();
  const uf = u.dot(flat) || 1;
  const ring = (P, cut) =>
    outline.map(({ u: cu, w }) => {
      const c = P.clone().addScaledVector(n, cu).addScaledVector(v, w);
      if (cut && typeof cut === 'object') {
        const P0 = new THREE.Vector3(cut.point.x, cut.point.z, -cut.point.y);
        const N = new THREE.Vector3(cut.normal.x, cut.normal.z, -cut.normal.y);
        const un = u.dot(N);
        return Math.abs(un) < 1e-9 ? c : c.addScaledVector(u, P0.clone().sub(c).dot(N) / un);
      }
      return cut ? c.addScaledVector(u, -(w * v.dot(flat)) / uf) : c;
    });
  const r0 = ring(A, cutA);
  const r1 = ring(B, cutB);
  const pos = [];
  const tri = (p, q, r, out) => {
    const nrm = new THREE.Vector3().crossVectors(q.clone().sub(p), r.clone().sub(p));
    if (nrm.dot(out) < 0) [q, r] = [r, q];
    for (const x of [p, q, r]) pos.push(x.x, x.y, x.z);
  };
  const m = outline.length;
  for (let k = 0; k < m; k++) {
    const k2 = (k + 1) % m;
    const out = n.clone().multiplyScalar(outline[k2].w - outline[k].w).addScaledVector(v, -(outline[k2].u - outline[k].u));
    tri(r0[k], r0[k2], r1[k2], out);
    tri(r0[k], r1[k2], r1[k], out);
  }
  const caps = THREE.ShapeUtils.triangulateShape(outline.map((p) => new THREE.Vector2(p.u, p.w)), []);
  for (const [i, j, k] of caps) {
    tri(r0[i], r0[j], r0[k], u.clone().negate());
    tri(r1[i], r1[j], r1[k], u);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return new THREE.Mesh(smooth ? toCreasedNormals(g, Math.PI / 6) : g, material);
}

// a Socha post (sochaStyle.js): the plinth, the fluted shaft, the stepped cap — one mesh
function sochaPost(p) {
  const parts = sochaPostParts({ sizeMm: p.size, bottomZ: p.bottomZ, topZ: p.topZ, capped: true, ...(p.socha || {}) });
  const geometries = parts.boxes.map((bx) => {
    const g = new THREE.BoxGeometry(bx.x1 - bx.x0, bx.z1 - bx.z0, bx.y1 - bx.y0);
    g.translate(p.at.x + (bx.x0 + bx.x1) / 2, (bx.z0 + bx.z1) / 2, -(p.at.y + (bx.y0 + bx.y1) / 2));
    return g.toNonIndexed();
  });
  if (parts.frustum) {
    const f = parts.frustum;
    const g = new THREE.CylinderGeometry(f.w1 / Math.SQRT2, f.w0 / Math.SQRT2, f.z1 - f.z0, 4, 1);
    g.rotateY(Math.PI / 4);
    g.translate(p.at.x, (f.z0 + f.z1) / 2, -p.at.y);
    geometries.push(g.toNonIndexed());
  }
  const group = new THREE.Group();
  for (const g of geometries) group.add(new THREE.Mesh(g, MATERIALS.post));
  return group;
}

function decorativePost(p) {
  const group = new THREE.Group();
  group.name = `Post-${p.id}`;
  // a Socha post (user request 2026-11-24) — unless the handrail runs into it on a mitre (the shaft cut along it)
  if (p.style === 'socha' && !p.mitre) {
    group.add(sochaPost(p));
    return group;
  }
  // the handrail running into it: the shaft's top cut along the mitre (no cap, no grooves)
  if (p.mitre) {
    group.add(new THREE.Mesh(planeBoardGeometry(p.mitre), MATERIALS.post));
    return group;
  }
  // (no cap: the shaft up to the post's top)
  const shaftTop = p.cap === 'none' ? p.topZ : p.topZ - p.capHeightMm;
  group.add(column(p.at, p.bottomZ, shaftTop, p.size, MATERIALS.post));
  for (let k = 0; k < p.grooves; k++) {
    const z = shaftTop - 40 - k * 30;
    const ring = column(p.at, z - 4, z + 4, p.size + 4, grooveMaterial);
    ring.name = 'Groove';
    group.add(ring);
  }
  if (p.cap === 'pyramid') {
    // (a 4-sided cone, its corners over the shaft's corners, a little wider)
    const g = new THREE.ConeGeometry((p.size * 1.1) / Math.SQRT2, p.capHeightMm, 4);
    g.rotateY(Math.PI / 4);
    g.translate(p.at.x, shaftTop + p.capHeightMm / 2, -p.at.y);
    group.add(new THREE.Mesh(g, MATERIALS.post));
  } else if (p.cap === 'round') {
    // a turned, rounded top: a lathe profile — a collar the shaft's width, a neck, the dome (user request 2026-11-05)
    const h = Math.max(20, p.capHeightMm);
    const w = p.size / 2;
    const prof = [[w * 1.02, 0], [w * 1.02, h * 0.12], [w * 0.72, h * 0.22], [w * 0.8, h * 0.4], [w * 0.86, h * 0.55], [w * 0.78, h * 0.72], [w * 0.55, h * 0.88], [w * 0.28, h * 0.97], [0, h]];
    const g = new THREE.LatheGeometry(prof.map(([x, y]) => new THREE.Vector2(x, y)), 24);
    g.translate(p.at.x, shaftTop, -p.at.y);
    group.add(Object.assign(new THREE.Mesh(g, MATERIALS.post), { name: 'PostCapRound' }));
  } else if (p.cap === 'none') {
    // (nothing on top)
  } else if (p.cap === 'ball') {
    const r = Math.min(p.size * 0.6, p.capHeightMm);
    const g = new THREE.SphereGeometry(r, 20, 14);
    g.translate(p.at.x, shaftTop + r * 0.9, -p.at.y);
    group.add(new THREE.Mesh(g, MATERIALS.post));
  } else {
    group.add(column(p.at, shaftTop, shaftTop + Math.max(15, p.capHeightMm / 3), p.size * 1.25, MATERIALS.post));
  }
  return group;
}

// the slab with its opening: a plan outline with a hole, from its soffit to its top (three: y up, plan y → −z)
function slabGeometry(outline, hole, bottomZ, topZ) {
  const shape = new THREE.Shape(outline.map((p) => new THREE.Vector2(p.x, p.y)));
  shape.holes.push(new THREE.Path([...hole].reverse().map((p) => new THREE.Vector2(p.x, p.y))));
  const g = new THREE.ExtrudeGeometry(shape, { depth: topZ - bottomZ, bevelEnabled: false });
  // the shape lies in x / y, extruded along +z: turn it so plan y → −z and the extrusion goes up
  g.rotateX(-Math.PI / 2);
  g.translate(0, bottomZ, 0);
  return g;
}

/** @returns {THREE.Group} the stair: layers "Concrete", "Treads", "Risers" */
/**
 * Is a mesh of the 'Room' group (the slab or a wall) shown? In the presentation its own switches „Strop” / „Ściany”
 * decide (user report 2026-12-07: with the 3D view's layer „Strop” off, ticking „Strop” in the presentation showed
 * nothing — the two were ANDed); otherwise the 3D view's layers.
 * @param {boolean} isSlab @param {{slab: boolean, walls: boolean}} layers @param {{on: boolean, slab: boolean, walls: boolean}} present
 */
export function roomPartVisible(isSlab, layers, present) {
  if (present?.on) return !!(isSlab ? present.slab : present.walls);
  return !!(isSlab ? layers.slab : layers.walls);
}

export function renderCladdingStair(built, { riserMaterial: riserMat = null, room: withRoom = true } = {}) {
  const root = new THREE.Group();
  root.name = 'CladdingStair';
  const { concrete, cladding, config } = built;
  const concreteGroup = new THREE.Group();
  concreteGroup.name = 'Concrete';
  for (const e of concrete.elements) {
    const mesh = new THREE.Mesh(soffitSolidGeometry(e.outline, built.soffit.of(e.index).slices, e.topZ), concreteMaterial);
    mesh.name = `Concrete-${e.index}`;
    concreteGroup.add(mesh);
  }
  // the slab of the flight coming up to a landing, running on under it to its level underside
  for (const w of built.soffit.wedges) {
    const mesh = new THREE.Mesh(prismGeometry(w.outline, w.bottomZ, w.topZ), concreteMaterial);
    mesh.name = `ConcreteFold-${w.index}`;
    concreteGroup.add(mesh);
  }
  // a starter step's support under its widening (inside its bent riser)
  for (const b of cladding.starterBlocks || []) {
    const mesh = new THREE.Mesh(prismGeometry(b.outline, b.bottomZ, b.topZ), concreteMaterial);
    mesh.name = `StarterBlock-${b.index}`;
    concreteGroup.add(mesh);
  }
  root.add(concreteGroup);
  const treads = new THREE.Group();
  treads.name = 'Treads';
  const grainOf = (t) => [t.grain.x, 0, -t.grain.y];
  for (const t of cladding.treads) {
    if (t.parts) {
      // a floor-board landing: the solid nosing, the OSB, the boards on it
      const { nosing, osb, boards } = t.parts;
      if (nosing) treads.add(Object.assign(new THREE.Mesh(prismGeometry(nosing.outline, nosing.bottomZ, nosing.topZ), wood()), { name: `LandingNosing-${t.index}`, userData: { geometrySourceId: `cladding:${t.id}:nosing`, grainDirection: [t.nosingGrain.x, 0, -t.nosingGrain.y] } }));
      if (osb) treads.add(Object.assign(new THREE.Mesh(prismGeometry(osb.outline, osb.bottomZ, osb.topZ), osbMaterial), { name: `LandingOSB-${t.index}` }));
      // (the boards along the landing's grain — lengthwise; they were turned across before, user report 2026-11-06)
      if (boards) treads.add(Object.assign(new THREE.Mesh(prismGeometry(boards.outline, boards.bottomZ, boards.topZ), wood()), { name: `LandingBoards-${t.index}`, userData: { geometrySourceId: `cladding:${t.id}:boards`, grainDirection: grainOf(t) } }));
      continue;
    }
    const mesh = new THREE.Mesh(treadGeometry(t), wood());
    mesh.name = `Tread-${t.index}`;
    // the grain across the flight, along the tread's front (as the self-supporting treads)
    mesh.userData = { geometrySourceId: `cladding:${t.id}`, grainDirection: grainOf(t) };
    treads.add(mesh);
  }
  // the antresola nosing at the exit
  for (const n of cladding.exitNosing || []) {
    treads.add(Object.assign(new THREE.Mesh(prismGeometry(n.outline, n.bottomZ, n.topZ), wood()), { name: `ExitNosing`, userData: { geometrySourceId: `cladding:${n.id}`, grainDirection: grainOf(n) } }));
  }
  // the opening's trim („fajka”): the nose into the opening and the board on the slab, one wood
  for (const t of built.openingTrim?.pieces || []) {
    for (const [part, x] of [['nose', t.nose], ['board', t.board]]) treads.add(Object.assign(new THREE.Mesh(prismGeometry(x.outline, x.bottomZ, x.topZ), wood()), { name: `OpeningTrim-${t.edge}-${part}`, userData: { geometrySourceId: `cladding:${t.id}`, grainDirection: grainOf(t) } }));
  }
  root.add(treads);
  const risers = new THREE.Group();
  risers.name = 'Risers';
  for (const r of cladding.risers) {
    if (!(r.heightMm > 0)) continue;
    const mesh = new THREE.Mesh(prismGeometry(r.outline, r.bottomZ, r.topZ), riserMat || riserMaterial);
    mesh.name = `Riser-${r.index}`;
    mesh.userData = { geometrySourceId: `cladding:${r.id}`, grainDirection: [r.grain.x, 0, -r.grain.y] };
    risers.add(mesh);
  }
  root.add(risers);
  // stage 5: skirting boards, cover stringers, the balustrade with its decorative posts
  const finish = new THREE.Group();
  finish.name = 'Finish';
  for (const b of [...(built.finish?.skirting || []), ...(built.finish?.coverStringers || [])]) {
    // (a stepped skirting: one mesh per piece — a vertical piece's grain up)
    for (const part of b.parts || [null]) {
      const mesh = new THREE.Mesh(planeBoardGeometry(part ? { ...b, polygon: part.polygon } : b), MATERIALS.stringer);
      mesh.name = part ? `${b.kind}-${b.id}-${part.id}` : `${b.kind}-${b.id}`;
      mesh.userData = { geometrySourceId: `cladding:${b.id}${part ? `:${part.id}` : ''}`, grainDirection: part?.part === 'vertical' ? [0, 1, 0] : [b.dir.x, 0, -b.dir.y] };
      finish.add(mesh);
    }
  }
  root.add(finish);
  const railing = new THREE.Group();
  railing.name = 'Railing';
  for (const s of built.balustrade?.sections || []) {
    // (the Socha balustrade's stepped profile — sochaStyle.js —, the omega — omegaHandrail.js)
    const kind = s.handrailProfile?.kind;
    const outline =
      kind === 'socha' ? sochaHandrailOutline(config.handrailWidthMm, config.handrailHeightMm, s.handrailProfile) : kind === 'omega' ? omegaHandrailOutline(config.handrailWidthMm, config.handrailHeightMm) : null;
    for (let k = 1; k < s.handrail.length; k++) {
      const cutA = k === 1 && (s.cuts?.start || s.plumb?.start);
      const cutB = k === s.handrail.length - 1 && (s.cuts?.end || s.plumb?.end);
      const piece = outline ? profiledRailPiece(s.handrail[k - 1], s.handrail[k], outline, MATERIALS.railing, cutA, cutB, kind === 'omega') : railPiece(s.handrail[k - 1], s.handrail[k], config.handrailWidthMm, config.handrailHeightMm, MATERIALS.railing, cutA, cutB);
      railing.add(Object.assign(piece, { name: `Handrail-${s.id}-${k}` }));
    }
    for (const b of s.balusters) {
      // a round baluster (toczona) or a square one
      if (b.shape === 'round') {
        const g = new THREE.CylinderGeometry(b.size / 2, b.size / 2, b.topZ - b.bottomZ, 16);
        g.translate(b.at.x, (b.bottomZ + b.topZ) / 2, -b.at.y);
        railing.add(Object.assign(new THREE.Mesh(g, MATERIALS.baluster), { name: 'Baluster' }));
      } else railing.add(Object.assign(column(b.at, b.bottomZ, b.topZ, b.size, MATERIALS.baluster), { name: 'Baluster' }));
    }
    for (const b of s.metalBalusters || []) railing.add(metalBalusterMesh(b, loopMaterial(config.loopColor)));
    for (const p of s.posts) railing.add(decorativePost(p));
    // the harp (balustradeModel.js harpOf): its rods (metal round / wooden baluster), a bracket per rod to the side
    // face, the mounting strip on the ceiling
    if (s.harp) {
      const h = s.harp;
      const rodMat = h.material === 'wood' ? MATERIALS.baluster : steelFixing;
      for (const r of h.rods) {
        if (!(r.lengthMm > 0)) continue;
        // (square tubes with loops — as the metal balusters, their colour)
        if (r.parts) railing.add(Object.assign(metalBalusterMesh({ size: h.sizeMm, dir: r.dir, parts: r.parts }, loopMaterial(config.loopColor)), { name: 'HarpRod' }));
        else if (h.shape === 'round') {
          const g = new THREE.CylinderGeometry(h.sizeMm / 2, h.sizeMm / 2, r.lengthMm, 16);
          g.translate(r.at.x, (r.bottomZ + r.topZ) / 2, -r.at.y);
          railing.add(Object.assign(new THREE.Mesh(g, rodMat), { name: 'HarpRod' }));
        } else railing.add(Object.assign(column(r.at, r.bottomZ, r.topZ, h.sizeMm, rodMat), { name: 'HarpRod' }));
      }
      for (const b of h.brackets) railing.add(Object.assign(railPiece({ ...b.at, z: b.z }, { ...b.face, z: b.z }, 20, 40, steelFixing), { name: 'HarpBracket' }));
      for (const st of h.strips) for (let k = 1; k < st.points.length; k++) railing.add(Object.assign(railPiece({ ...st.points[k - 1], z: st.z - st.thicknessMm / 2 }, { ...st.points[k], z: st.z - st.thicknessMm / 2 }, st.widthMm, st.thicknessMm, MATERIALS.railing), { name: 'HarpStrip' }));
    }
    // glass panes (see-through, the tint) and, on the concrete's side, their point fixings
    const tint = GLASS_TINTS[config.glassTint] || GLASS_TINTS.clear;
    const glass = new THREE.MeshStandardMaterial({ color: tint.color, transparent: true, opacity: tint.opacity, roughness: 0.05, metalness: 0.1, depthWrite: false, side: THREE.DoubleSide });
    for (const pane of s.panes || []) {
      const mesh = new THREE.Mesh(planeBoardGeometry(pane), glass);
      mesh.name = `Glass-${s.id}`;
      mesh.renderOrder = 3;
      railing.add(mesh);
      // glass between posts: a clamp on the post's face reaching over the pane's edge (picture sizes, as the
      // self-supporting renderer: 30 mm grip, 60 high, the pane + 16 thick)
      for (const c of pane.clamps || []) {
        const grip = c.postFaceS < c.s ? 30 : -30;
        const t0 = c.postFaceS;
        const t1 = c.s + grip;
        const mid = (t0 + t1) / 2;
        const g = new THREE.BoxGeometry(Math.abs(t1 - t0), 60, pane.thicknessMm + 16);
        g.rotateY(Math.atan2(pane.dir.y, pane.dir.x));
        const cx = pane.origin.x + pane.dir.x * mid + pane.normal.x * (pane.thicknessMm / 2);
        const cy = pane.origin.y + pane.dir.y * mid + pane.normal.y * (pane.thicknessMm / 2);
        g.translate(cx, c.z, -cy);
        railing.add(Object.assign(new THREE.Mesh(g, steelFixing), { name: 'GlassClamp' }));
      }
      if (s.infill === 'glass-side') {
        const zs = pane.polygon.map((p) => p.z);
        const z = Math.min(...zs) + config.glassOverlapMm / 2;
        const sMin = Math.min(...pane.polygon.map((p) => p.s));
        const sMax = Math.max(...pane.polygon.map((p) => p.s));
        for (let k = 0; k < config.glassFixingsPerPane; k++) {
          const sk = sMin + ((k + 0.5) * (sMax - sMin)) / config.glassFixingsPerPane;
          const c = { x: pane.origin.x + pane.dir.x * sk + pane.normal.x * pane.thicknessMm / 2, y: pane.origin.y + pane.dir.y * sk + pane.normal.y * pane.thicknessMm / 2 };
          const g = new THREE.CylinderGeometry(15, 15, pane.thicknessMm + 40, 12);
          g.rotateX(Math.PI / 2);
          g.rotateY(Math.atan2(pane.normal.y, -pane.normal.x) + Math.PI / 2);
          g.translate(c.x, z, -c.y);
          railing.add(Object.assign(new THREE.Mesh(g, steelFixing), { name: 'GlassFixing' }));
        }
      }
    }
  }
  // the wall handrails (balustradeModel.js wallRail): the handrail, each bracket an arm off the wall under it + a stub
  // up to its underside and a round plate on the wall
  for (const w of built.balustrade?.wallRails || []) {
    const outline = w.handrailProfile?.kind === 'omega' ? omegaHandrailOutline(config.handrailWidthMm, config.handrailHeightMm) : null;
    for (let k = 1; k < w.handrail.length; k++) {
      const piece = outline ? profiledRailPiece(w.handrail[k - 1], w.handrail[k], outline, MATERIALS.railing, null, null, true) : beam(w.handrail[k - 1], w.handrail[k], config.handrailWidthMm, config.handrailHeightMm, MATERIALS.railing);
      railing.add(Object.assign(piece, { name: `WallRail-${w.id}-${k}` }));
    }
    for (const b of w.brackets) {
      const armZ = b.z - 30;
      railing.add(Object.assign(beam({ ...b.wall, z: armZ }, { ...b.rail, z: armZ }, 12, 12, steelFixing), { name: 'WallRailBracket' }));
      railing.add(Object.assign(column(b.rail, armZ - 6, b.z, 12, steelFixing), { name: 'WallRailBracket' }));
      const plate = new THREE.CylinderGeometry(30, 30, 8, 20);
      plate.rotateZ(Math.PI / 2);
      plate.rotateY(Math.atan2(w.outward.y, w.outward.x));
      plate.translate(b.wall.x - w.outward.x * 4, armZ, -(b.wall.y - w.outward.y * 4));
      railing.add(Object.assign(new THREE.Mesh(plate, steelFixing), { name: 'WallRailBracket' }));
    }
  }
  root.add(railing);
  // the LED lighting (ledModel.js): a thin glowing band along every strip
  const leds = new THREE.Group();
  leds.name = 'LedLighting';
  for (const s of built.led?.strips || []) {
    for (let k = 1; k < s.points.length; k++) leds.add(Object.assign(beam(s.points[k - 1], s.points[k], s.kind === 'skirting' ? 3 : config.ledProfileWidthMm, s.kind === 'skirting' ? config.ledProfileWidthMm : 3, ledMaterial), { name: `Led-${s.id}` }));
  }
  root.add(leds);
  applyWoodGrainToTree(root);
  // the surroundings (stage 3) — no wood grain: the walls see-through, the slab with its opening
  const room = new THREE.Group();
  room.name = 'Room';
  for (const w of built.walls || []) {
    const mesh = new THREE.Mesh(prismGeometry(w.outline, w.bottomZ, w.topZ), wallMaterial);
    mesh.name = `Wall-${w.id}`;
    mesh.renderOrder = 2;
    room.add(mesh);
  }
  // the walls following the stair (sideWallsModel.js): above the steps, under the flight, between flights set apart
  // (the pieces meeting round a turn: one folded wall each — sideWallBodies)
  for (const body of built.sideWallBodies || []) {
    const mesh = new THREE.Mesh(foldedWallGeometry(body), body.kind === 'wall-under' ? concreteWallMaterial : wallMaterial);
    mesh.name = `${body.kind}-${body.id}`;
    mesh.renderOrder = 2;
    room.add(mesh);
  }
  for (const w of built.sideWalls || []) {
    if (w.bodyId) continue;
    const mesh = new THREE.Mesh(planeBoardGeometry(w), w.kind === 'wall-under' || w.kind === 'wall-gap' ? concreteWallMaterial : wallMaterial);
    mesh.name = `${w.kind}-${w.id}`;
    mesh.renderOrder = 2;
    room.add(mesh);
  }
  if (built.slab && config.showSlab) {
    const s = built.slab;
    const mesh = new THREE.Mesh(slabGeometry(s.outline, s.opening, s.bottomZ, s.topZ), slabMaterial);
    mesh.name = 'Slab';
    mesh.receiveShadow = true;
    // its top finish layer up to the finished floor (user report 2026-12-08: without it the exit's nosing, standing on
    // the finished floor, hung the finish's thickness over the raw slab) — a child, so it shows / hides with the slab
    // (its top 1 mm under the finished floor: the opening's trim board lies in the finish's place, its top on that
    // plane — the wood wins the shared plane instead of flickering)
    if (s.finishTopZ > s.topZ + 1.5) {
      const finish = new THREE.Mesh(slabGeometry(s.outline, s.opening, s.topZ, s.finishTopZ - 1), floorFinishMaterial);
      finish.name = 'SlabFinish';
      finish.receiveShadow = true;
      mesh.add(finish);
    }
    room.add(mesh);
  }
  if (withRoom) root.add(room);
  return root;
}
