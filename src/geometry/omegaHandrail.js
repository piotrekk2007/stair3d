// The OMEGA handrail (user request 2026-12-23: „a handrail profile called omega, within 60 × 60 mm”) — ONE definition of
// its cross-section for both modules (the self-supporting railingRenderer / takeoff / DXF / structural check and the
// concrete module): pure numbers, no three.js.
//
// The shape: a rounded, wide top (the belly) over a neck for the fingers and a flat foot as wide as the belly — a
// flattened Ω. The proportions are read off a dimensioned drawing of a stock oak omega 55 × 50 mm (Treppen- und
// Geländerstudio Graber, treppenshop-dresden.de „Handrail Oak 55x50mm Omega”: neck 38, foot's straight side 7), scaled to
// the handrail's own width × height — DO WERYFIKACJI against the workshop's own cutter.

export const OMEGA_DEFAULTS = Object.freeze({ widthMm: 60, heightMm: 60 }); // the user's envelope

// shares of the half width (u) / of the height (z from the bottom)
const NECK_U = 38 / 55;
const FOOT_Z = 0.15; // the top of the foot's straight side
const NECK_Z = 0.345;
const BELLY_Z = 0.69; // the widest place of the top; above it half an ellipse
const FOOT_CHAMFER_U = 0.96; // the foot's bottom edge eased
const FOOT_CHAMFER_Z = 0.03;
const CURVE_STEPS = 10;

const bezier = (p0, p1, p2, p3, t) => {
  const s = 1 - t;
  const f = (a, b, c, d) => s * s * s * a + 3 * s * s * t * b + 3 * s * t * t * c + t * t * t * d;
  return [f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])];
};

// the right half, bottom → top (the last point on the axis): [u share, z share]
const HALF = (() => {
  const pts = [
    [FOOT_CHAMFER_U, 0],
    [1, FOOT_CHAMFER_Z],
    [1, FOOT_Z],
  ];
  for (let k = 1; k <= CURVE_STEPS; k++) pts.push(bezier([1, FOOT_Z], [1, 0.22], [NECK_U, 0.25], [NECK_U, NECK_Z], k / CURVE_STEPS));
  for (let k = 1; k <= CURVE_STEPS; k++) pts.push(bezier([NECK_U, NECK_Z], [NECK_U, 0.45], [1, 0.54], [1, BELLY_Z], k / CURVE_STEPS));
  for (let k = 1; k < CURVE_STEPS; k++) {
    const a = (k / CURVE_STEPS) * (Math.PI / 2);
    pts.push([Math.cos(a), BELLY_Z + (1 - BELLY_Z) * Math.sin(a)]);
  }
  pts.push([0, 1]);
  return pts;
})();

/**
 * The omega's outline round the handrail's axis — [{u (across), w (up)}], counter-clockwise looking along the axis, the
 * axis at half its height (as sochaStyle.js sochaHandrailOutline).
 */
export function omegaHandrailOutline(widthMm = OMEGA_DEFAULTS.widthMm, heightMm = OMEGA_DEFAULTS.heightMm) {
  const at = ([u, z], sign) => ({ u: (sign * u * widthMm) / 2, w: (z - 0.5) * heightMm });
  const right = HALF.map((p) => at(p, 1));
  const left = HALF.slice(0, -1).reverse().map((p) => at(p, -1));
  return [...right, ...left];
}

/** The neck: its width and its height on the profile (w from the axis) [mm]. */
export const omegaNeck = (widthMm, heightMm) => ({ widthMm: NECK_U * widthMm, w: (NECK_Z - 0.5) * heightMm });

/** The omega's cross-section area [mm²] (its volume for the takeoff). */
export function omegaHandrailArea(widthMm, heightMm) {
  const o = omegaHandrailOutline(widthMm, heightMm);
  return o.reduce((s, p, i) => s + p.u * o[(i + 1) % o.length].w - o[(i + 1) % o.length].u * p.w, 0) / 2;
}

/** Its second moment of area about the VERTICAL axis [mm⁴] — the bending under the horizontal load on the handrail. */
export function omegaHandrailInertia(widthMm, heightMm) {
  const o = omegaHandrailOutline(widthMm, heightMm);
  return (
    o.reduce((s, p, i) => {
      const q = o[(i + 1) % o.length];
      return s + (p.u * q.w - q.u * p.w) * (p.u * p.u + p.u * q.u + q.u * q.u);
    }, 0) / 12
  );
}
