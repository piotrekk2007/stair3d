// Editing the ceiling opening by hand on the plan (mode „▭ Otwór i antresola”, claddingApp.js) — user request
// 2026-12-08: „when drawing the opening I cannot tell the edge's length — a guide and the edge's length”. Pure:
//  - snapOpeningCorner: a dragged corner snaps to the x / y of the other corners (and of given points — the stair's,
//    the walls') within a tolerance, so its edges come out square; else to 10 mm. It returns the guides it snapped to
//    (drawn dashed across the plan) and the two edges' lengths;
//  - openingEdgeLabels: every edge's length and where to write it (outside the opening, off the edge's middle).

const GRID_MM = 10;

const len = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

/**
 * @param {Array<{x, y}>} opening  the opening's corners (plan mm)
 * @param {number} k               the corner dragged
 * @param {{x, y}} p               the cursor (plan mm)
 * @param {{tolMm?: number, points?: Array<{x, y}>}} [o]  the snap distance (mm — from the screen's px) and other
 *   points to align with (the opening's own corners always; its two neighbours first)
 * @returns {{point: {x, y}, guides: Array<{axis: 'x'|'y', value: number, through: {x, y}}>, edges: Array<{from: number, to: number, lengthMm: number}>}}
 */
export function snapOpeningCorner(opening, k, p, { tolMm = 0, points = [] } = {}) {
  const n = opening.length;
  const prev = (k - 1 + n) % n;
  const next = (k + 1) % n;
  // the neighbours first (a square edge), then the other corners, then the given points
  const candidates = [opening[prev], opening[next], ...opening.filter((_, i) => i !== k && i !== prev && i !== next), ...points].filter(Boolean);
  const best = (axis) => {
    let found = null;
    for (const c of candidates) {
      const d = Math.abs(c[axis] - p[axis]);
      if (d <= tolMm && (!found || d < found.d - 1e-9)) found = { d, value: c[axis], through: c };
    }
    return found;
  };
  const sx = best('x');
  const sy = best('y');
  const point = { x: sx ? sx.value : Math.round(p.x / GRID_MM) * GRID_MM, y: sy ? sy.value : Math.round(p.y / GRID_MM) * GRID_MM };
  const guides = [...(sx ? [{ axis: 'x', value: sx.value, through: sx.through }] : []), ...(sy ? [{ axis: 'y', value: sy.value, through: sy.through }] : [])];
  return { point, guides, edges: [{ from: prev, to: k, lengthMm: len(opening[prev], point) }, { from: k, to: next, lengthMm: len(point, opening[next]) }] };
}

/**
 * Every edge's length and its label's place: off the edge's middle by `offsetMm`, outside the opening.
 * @returns {Array<{k, lengthMm, at: {x, y}, angleDeg}>}  angleDeg = the text's rotation in the SVG (y flipped), kept readable
 */
export function openingEdgeLabels(opening, offsetMm) {
  const n = opening.length;
  if (n < 3) return [];
  // the polygon's turn: CCW (area > 0) → the outside is to the right of an edge
  const area = opening.reduce((s, a, i) => {
    const b = opening[(i + 1) % n];
    return s + a.x * b.y - b.x * a.y;
  }, 0);
  const out = area > 0 ? 1 : -1;
  return opening.map((a, k) => {
    const b = opening[(k + 1) % n];
    const L = len(a, b);
    const ux = L > 0 ? (b.x - a.x) / L : 1;
    const uy = L > 0 ? (b.y - a.y) / L : 0;
    // right normal of the edge = (uy, −ux)
    const nx = uy * out;
    const ny = -ux * out;
    let angleDeg = (Math.atan2(-uy, ux) * 180) / Math.PI;
    if (angleDeg > 90) angleDeg -= 180;
    if (angleDeg < -90) angleDeg += 180;
    return { k, lengthMm: L, at: { x: (a.x + b.x) / 2 + nx * offsetMm, y: (a.y + b.y) / 2 + ny * offsetMm }, angleDeg };
  });
}
