// The scale figures of the 3D view (user request 2026-12-29, both modules): „🧍 Postać 180 cm” and a click put a person
// (personFigure.js) where the click hits — on a tread, a landing, the slab or the floor; a click on a riser or another
// upright face = on what lies in front of it. A figure is dragged with the mouse; „Obróć” / „Usuń” work on the one
// touched last. A view tool like the tape measure: not in the config, the project file, the undo or any export — but
// part of the picture, so it is on the saved photos and the offer's frames (sceneSetup.js SCALE_FIGURES: not on the
// automatic offer picture and the AI frame).

import * as THREE from 'three';
import { createPersonFigure } from './personFigure.js';
import { SCALE_FIGURES } from './sceneSetup.js';

export const PERSON_TURN_DEG = 45;
const LEVEL_MIN_NORMAL_Y = 0.7; // a face at most 45° off level can be stood on
const STEP_OFF_MM = 150; // from an upright face this far out, then down
const SETTLE_FROM_MM = 1000; // after a rebuild the floor under a figure is looked for from this far above its feet
const DRAG_START_PX = 3;
// layers nobody stands on: the click goes through them to what is behind
const NOT_A_FLOOR = /^(Railing|Posts|StringerOuter|StringerInner|LedLighting|Finish|.*walls?.*)$/i;

/** Can this object be stood on (none of its parents a balustrade, a post, a wanga, a wall)? */
export function isFloorObject(object) {
  for (let o = object; o; o = o.parent) if (NOT_A_FLOOR.test(o.name || '')) return false;
  return true;
}

const isShown = (o) => {
  for (let x = o; x; x = x.parent) if (!x.visible) return false;
  return true;
};
const normalOf = (hit) => (hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : new THREE.Vector3(0, 1, 0));

/** The first surface to stand on straight below `from`, else the floor at `groundY`. */
export function floorBelow(from, targets, groundY = 0, { hiddenToo = false } = {}) {
  const down = new THREE.Raycaster(from, new THREE.Vector3(0, -1, 0));
  const hit = down.intersectObjects(targets, true).find((h) => h.object.isMesh && isFloorObject(h.object) && (hiddenToo || isShown(h.object)) && Math.abs(normalOf(h).y) >= LEVEL_MIN_NORMAL_Y);
  return new THREE.Vector3(from.x, hit && hit.point.y > groundY ? hit.point.y : groundY, from.z);
}

/** Where a person put by this ray stands (null = the ray meets neither the model nor the floor). */
export function standingPoint(ray, targets, groundY = 0) {
  const caster = new THREE.Raycaster(ray.origin, ray.direction);
  const hit = caster.intersectObjects(targets, true).find((h) => h.object.isMesh && isFloorObject(h.object) && isShown(h.object));
  const ground = ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -groundY), new THREE.Vector3());
  if (!hit || (ground && ground.distanceTo(ray.origin) < hit.distance)) return ground;
  const n = normalOf(hit);
  // the side of the face the ray comes from (a plate drawn from both sides)
  if (n.dot(ray.direction) > 0) n.negate();
  if (n.y >= LEVEL_MIN_NORMAL_Y) return hit.point.clone();
  const out = new THREE.Vector3(n.x, 0, n.z);
  if (out.length() > 1e-6) out.setLength(STEP_OFF_MM);
  const from = hit.point.clone().add(out);
  from.y -= n.y <= -LEVEL_MIN_NORMAL_Y ? 1 : 0; // (an underside: below it)
  return floorBelow(from, targets, groundY);
}

/**
 * @param {{scene: THREE.Scene, getCamera: () => THREE.Camera, domElement: HTMLElement, getTargets: () => THREE.Object3D[],
 *   getGroundY?: () => number, isBlocked?: () => boolean, onChange?: (state: {placing: boolean, count: number}) => void}} opts
 */
export function createPersonTool({ scene, getCamera, domElement, getTargets, getGroundY = () => 0, isBlocked = () => false, onChange = () => {} }) {
  const group = new THREE.Group();
  group.name = SCALE_FIGURES;
  scene.add(group);
  let placing = false;
  let last = null; // the figure put / touched last
  let drag = null; // {person, from: {x, y}, feet: {dx, dy} px from the pointer to the feet, moved, event}
  let taken = false; // the click that ends a press on a figure is not a click on the model

  const targets = () => getTargets().filter(Boolean);
  const notify = () => onChange({ placing, count: group.children.length });
  const rayAt = (event) => {
    // (a figure just put / turned and a camera just moved: their matrices now, not at the next frame)
    getCamera().updateMatrixWorld();
    group.updateMatrixWorld(true);
    const rect = domElement.getBoundingClientRect();
    const caster = new THREE.Raycaster();
    caster.setFromCamera(new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1), getCamera());
    return caster;
  };
  const cursor = (c) => {
    domElement.style.cursor = c;
  };

  // the figure under the pointer, unless the model stands in front of it
  function personAt(event) {
    if (!group.children.length) return null;
    const caster = rayAt(event);
    const hit = caster.intersectObjects(group.children, true)[0];
    if (!hit) return null;
    const front = caster.intersectObjects(targets(), true).find((h) => h.object.isMesh && isShown(h.object) && isFloorObject(h.object));
    return front && front.distance < hit.distance ? null : hit.object.parent;
  }

  function place(event) {
    const at = standingPoint(rayAt(event).ray, targets(), getGroundY());
    if (!at) return;
    const person = createPersonFigure();
    person.position.copy(at);
    // facing the viewer, to the nearest 45°
    const cam = getCamera().position;
    const step = THREE.MathUtils.degToRad(PERSON_TURN_DEG);
    person.rotation.y = Math.round(Math.atan2(cam.x - at.x, cam.z - at.z) / step) * step;
    group.add(person);
    last = person;
    setActive(false); // one press of the button = one figure
  }

  function setActive(on) {
    placing = !!on;
    cursor(placing ? 'crosshair' : '');
    notify();
  }

  // (capture: before the orbit controls, so dragging a figure does not turn the view)
  domElement.addEventListener(
    'pointerdown',
    (event) => {
      taken = false;
      if (event.button !== 0 || placing || isBlocked()) return;
      const person = personAt(event);
      if (!person) return;
      event.stopImmediatePropagation();
      last = person;
      // taken by the body, the figure keeps its place under the pointer (its feet do not jump to it)
      const rect = domElement.getBoundingClientRect();
      const feet = person.position.clone().project(getCamera());
      const at = { dx: rect.left + ((feet.x + 1) / 2) * rect.width - event.clientX, dy: rect.top + ((1 - feet.y) / 2) * rect.height - event.clientY };
      drag = { person, from: { x: event.clientX, y: event.clientY }, feet: at, moved: false, event: null };
      domElement.setPointerCapture?.(event.pointerId);
      cursor('grabbing');
    },
    true
  );
  domElement.addEventListener('pointermove', (event) => {
    if (drag) {
      if (!drag.moved && Math.hypot(event.clientX - drag.from.x, event.clientY - drag.from.y) < DRAG_START_PX) return;
      drag.moved = true;
      drag.event = event;
    } else if (event.buttons === 0 && !placing && !isBlocked() && group.children.length) cursor(personAt(event) ? 'grab' : '');
  });
  const endDrag = () => {
    if (!drag) return;
    follow();
    drag = null;
    taken = true;
    cursor('');
  };
  domElement.addEventListener('pointerup', endDrag);
  domElement.addEventListener('pointercancel', endDrag);

  function follow() {
    if (!drag?.event) return;
    const feet = { clientX: drag.event.clientX + drag.feet.dx, clientY: drag.event.clientY + drag.feet.dy };
    const at = standingPoint(rayAt(feet).ray, targets(), getGroundY());
    drag.event = null;
    if (at) drag.person.position.copy(at);
  }

  return {
    group,
    get active() {
      return placing;
    },
    get count() {
      return group.children.length;
    },
    setActive,
    /** A click on the 3D view. @returns {boolean} it was meant for a figure */
    click(event) {
      if (taken) {
        taken = false;
        return true;
      }
      if (!placing) return false;
      place(event);
      return true;
    },
    turn() {
      if (last) last.rotation.y += THREE.MathUtils.degToRad(PERSON_TURN_DEG);
    },
    remove() {
      if (last) group.remove(last);
      last = group.children[group.children.length - 1] ?? null;
      notify();
    },
    /** After a rebuild: every figure back onto what is under it now. */
    settle() {
      for (const p of group.children) {
        p.position.y = floorBelow(p.position.clone().setY(p.position.y + SETTLE_FROM_MM), targets(), getGroundY(), { hiddenToo: true }).y;
      }
    },
    /** every frame: a dragged figure follows the pointer (one ray per frame, however fast it moves) */
    update: follow,
  };
}
