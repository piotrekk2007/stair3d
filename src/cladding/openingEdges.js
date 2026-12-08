// The ceiling opening's EXIT edge — ONE rule for the trim („fajka”), the antresola's balustrade and the plan (user
// reports 2026-11-13 / 2026-11-18): an opening edge is the stair's exit when it lies on the line of the last element's
// back edge AND overlaps it (> 1 mm). A U stair's opening edge over the lower flight lies on that line too, beside the
// exit — it is a free edge (it carries a trim / an antresola balustrade). Pure.

const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

/**
 * The antresola nosing carried along the opening's WHOLE exit edge (`exitNosingFullEdge`, user request 2026-12-08: a U
 * stair's opening edge on the exit's line runs on over the lower flight — the nosing stopped at the stair's width): each
 * nosing's edge stretched along its own line to cover every exit edge of the opening on it; its outline rebuilt with its
 * own overhang / depth. Returns new nosing objects (the others as they are).
 */
export function exitNosingsAlongOpening(nosings, opening, onExit) {
  if (!opening?.length) return nosings;
  const exits = opening.map((a, k) => [a, opening[(k + 1) % opening.length]]).filter(([a, b]) => onExit(a, b));
  return nosings.map((nz) => {
    const { a, b } = nz.edge;
    const L = dist(a, b);
    if (!(L > 0) || !nz.normal) return nz;
    const d = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
    const u = (p) => (p.x - a.x) * d.x + (p.y - a.y) * d.y;
    const off = (p) => Math.abs((p.x - a.x) * d.y - (p.y - a.y) * d.x);
    let lo = 0;
    let hi = L;
    for (const [p, q] of exits) {
      if (off(p) > 1 || off(q) > 1) continue;
      // (an exit edge overlapping this nosing's stretch)
      if (Math.max(u(p), u(q)) < -1 || Math.min(u(p), u(q)) > L + 1) continue;
      lo = Math.min(lo, u(p), u(q));
      hi = Math.max(hi, u(p), u(q));
    }
    if (lo > -0.5 && hi < L + 0.5) return nz;
    const at = (s) => ({ x: a.x + d.x * s, y: a.y + d.y * s });
    const A = at(lo);
    const B = at(hi);
    const n = nz.normal;
    const add = (p, m) => ({ x: p.x + n.x * m, y: p.y + n.y * m });
    return { ...nz, outline: [add(A, -nz.overMm), add(B, -nz.overMm), add(B, nz.onSlabMm), add(A, nz.onSlabMm)].reverse(), lengthMm: hi - lo, edge: { a: A, b: B }, fullEdge: true };
  });
}

/** @returns {(a: {x,y}, b: {x,y}) => boolean} is the opening edge a→b the stair's exit */
export function exitEdgeTest(built) {
  const last = built.concrete.elements.at(-1);
  const exitEdges = (last?.edges || []).filter((e) => e.role === 'back');
  return (a, b) =>
    exitEdges.some((e) => {
      const l = dist(e.a, e.b) || 1;
      if (![a, b].every((p) => Math.abs((e.b.x - e.a.x) * (p.y - e.a.y) - (e.b.y - e.a.y) * (p.x - e.a.x)) / l < 1)) return false;
      // the overlap along the back edge's line (mm)
      const u = (p) => ((p.x - e.a.x) * (e.b.x - e.a.x) + (p.y - e.a.y) * (e.b.y - e.a.y)) / l;
      return Math.min(l, Math.max(u(a), u(b))) - Math.max(0, Math.min(u(a), u(b))) > 1;
    });
}
