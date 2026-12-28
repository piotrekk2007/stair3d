// The small scheme of a winder zone shown beside its size fields („Schody na beton”, user request 2026-12-28: „A, B i
// głębokość … trzeba to jaśniej zdefiniować”): the zone as it is built — walls, dusza, the winders' edges — with every
// size drawn where it is measured and numbered as its field. Pure SVG text from a zone of concreteModel.js.

const NUMBERS = ['①', '②', '③', '④', '⑤', '⑥'];
export const schemeNumber = (k) => NUMBERS[k];

// a plan point back in the zone's own coordinates (x from the incoming flight's wall, y from the zone's start)
function toZone(zone, p) {
  const { frame, uOut, sign, v0 } = zone.mapping;
  const rx = p.x - frame.o.x;
  const ry = p.y - frame.o.y;
  return { x: (rx * frame.r.x + ry * frame.r.y - uOut) * sign, y: rx * frame.f.x + ry * frame.f.y - v0 };
}

/**
 * The zone's sizes as the panel names them, each with the line it is measured along (zone coordinates).
 * @returns {{field, n, valueMm, a, b, place: 'above'|'wall1'|'wall2'|'inside'}[]}
 */
export function zoneDimensions(zone) {
  const { A, B } = zone;
  const { W, Wn } = zone.mapping;
  if (zone.halfTurn) {
    const M = zone.depthMm;
    const G = zone.gapMm;
    const Wt = zone.wellWidthMm;
    const y = A - M;
    return [
      { field: 'wellWidthMm', n: 1, valueMm: Wt, a: { x: 0, y: A }, b: { x: Wt, y: A }, place: 'above' },
      { field: 'spaceAMm', n: 2, valueMm: A, a: { x: 0, y: 0 }, b: { x: 0, y: A }, place: 'wall1' },
      { field: 'spaceBMm', n: 3, valueMm: B, a: { x: Wt, y: A - B }, b: { x: Wt, y: A }, place: 'wall2' },
      { field: 'divisionMm', n: 4, valueMm: W, a: { x: 0, y }, b: { x: W, y }, place: 'inside' },
      { field: 'depthMm', n: 5, valueMm: M, a: { x: W + G / 2, y }, b: { x: W + G / 2, y: A }, place: 'inside' },
      { field: 'gapMm', n: 6, valueMm: G, a: { x: W, y }, b: { x: W + G, y }, place: 'inside' },
    ];
  }
  const y = A - Wn;
  return [
    { field: 'spaceBMm', n: 1, valueMm: B, a: { x: 0, y: A }, b: { x: B, y: A }, place: 'above' },
    { field: 'spaceAMm', n: 2, valueMm: A, a: { x: 0, y: 0 }, b: { x: 0, y: A }, place: 'wall1' },
    { field: 'divisionMm', n: 3, valueMm: W, a: { x: 0, y }, b: { x: W, y }, place: 'inside' },
    { field: 'divisionDepthMm', n: 4, valueMm: Wn, a: { x: W, y }, b: { x: W, y: A }, place: 'inside' },
  ];
}

/** The scheme as an SVG string (`widthPx` wide), a left turn mirrored as it lies on the plan. */
export function winderSchemeSVG(zone, { widthPx = 300 } = {}) {
  const outer = zone.outerPath.map((p) => toZone(zone, p));
  const inner = zone.innerPath.map((p) => toZone(zone, p));
  const maxX = Math.max(...outer.map((p) => p.x));
  const minY = Math.min(0, ...outer.map((p) => p.y));
  const maxY = Math.max(...outer.map((p) => p.y));
  const PAD = { x: 58, top: 26, bottom: 18 };
  const k = Math.min((widthPx - 2 * PAD.x) / maxX, 190 / (maxY - minY));
  const w = maxX * k + 2 * PAD.x;
  const h = (maxY - minY) * k + PAD.top + PAD.bottom;
  const mirrored = zone.mapping.sign < 0;
  const X = (x) => PAD.x + (mirrored ? maxX - x : x) * k;
  const Y = (y) => PAD.top + (maxY - y) * k;
  const f = (v) => Number(v.toFixed(1));
  const poly = (pts, attrs) => `<polyline points="${pts.map((p) => `${f(X(p.x))},${f(Y(p.y))}`).join(' ')}" fill="none" ${attrs}/>`;
  const line = (x1, y1, x2, y2, attrs) => `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" ${attrs}/>`;
  const area = `<polygon points="${[...outer, ...[...inner].reverse()].map((p) => `${f(X(p.x))},${f(Y(p.y))}`).join(' ')}" fill="#f3e3cb"/>`;
  const edges = zone.edges.map((e) => poly([toZone(zone, e.outer), toZone(zone, e.inner)], 'stroke="#b08a5a" stroke-width="1"')).join('');
  const label = (x, y, d, anchor) => `<text x="${f(x)}" y="${f(y)}" text-anchor="${anchor}" font-size="11" fill="#1f4e8c" stroke="#fff" stroke-width="3" paint-order="stroke">${schemeNumber(d.n - 1)} ${Math.round(d.valueMm)}</text>`;
  const dims = zoneDimensions(zone)
    .filter((d) => d.valueMm > 0)
    .map((d) => {
      let [x1, y1, x2, y2] = [X(d.a.x), Y(d.a.y), X(d.b.x), Y(d.b.y)];
      const attrs = 'stroke="#1f4e8c" stroke-width="1.4"';
      const tick = (x, y, across) => (across ? line(x, y - 4, x, y + 4, attrs) : line(x - 4, y, x + 4, y, attrs));
      if (d.place === 'above') {
        y1 = y2 = y1 - 9;
        return line(x1, y1, x2, y2, attrs) + tick(x1, y1, true) + tick(x2, y2, true) + label((x1 + x2) / 2, y1 - 5, d, 'middle');
      }
      if (d.place === 'wall1' || d.place === 'wall2') {
        // (outside the wall it runs along; a mirrored scheme has the walls swapped)
        const left = (d.place === 'wall1') !== mirrored;
        x1 = x2 = x1 + (left ? -9 : 9);
        return line(x1, y1, x2, y2, attrs) + tick(x1, y1, false) + tick(x2, y2, false) + label(x1 + (left ? -4 : 4), (y1 + y2) / 2 + 4, d, left ? 'end' : 'start');
      }
      const across = Math.abs(y1 - y2) < 0.5;
      const at = across ? label((x1 + x2) / 2, y1 + 13, d, 'middle') : label(x1 + (mirrored ? -5 : 5), (y1 + y2) / 2 + 4, d, mirrored ? 'end' : 'start');
      return line(x1, y1, x2, y2, attrs) + tick(x1, y1, across) + tick(x2, y2, across) + at;
    })
    .join('');
  const centre = (zone.halfTurn ? inner.slice(1, 3) : inner.slice(1, 2)).map((p) => `<circle cx="${f(X(p.x))}" cy="${f(Y(p.y))}" r="3.5" fill="#c0392b"/>`).join('');
  return `<svg class="clad-winder-scheme" viewBox="0 0 ${f(w)} ${f(h)}" width="${f(w)}" height="${f(h)}" role="img" aria-label="Schemat wymiarów zabiegu">${area}${edges}${poly(outer, 'stroke="#4d4943" stroke-width="3"')}${poly(inner, 'stroke="#8a5a34" stroke-width="1.5"')}${dims}${centre}</svg>`;
}
