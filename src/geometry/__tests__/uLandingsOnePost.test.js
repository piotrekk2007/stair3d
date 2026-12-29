// A U with two landings and no tread between them, on ONE post (user report 2026-12-29): the flights could not be closed
// up — with a rigid stairwell side B the last gap stayed and the width was narrowed round it; with the gap 0 the single
// post stood on flight C's axis; C's wanga above A's (as in the 180° winder zone) was not possible at all.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultConfig } from '../../config/schema.js';
import { buildStaircase } from '../buildStaircase.js';
import { runTakeoffValidationGate } from '../../takeoff/validationGate.js';

const B = 1770;
const cfg = (o = {}) => ({
  ...createDefaultConfig(), stairPending: false, stairType: 'U', turnDirection: 'right', turn1Type: 'landing', turn2Type: 'landing',
  mergeLandings: false, treadsLegA: 8, treadsLegB: 0, treadsLegC: 7, totalRise: 3150, rawStoreyHeightMm: null, stairWidth: 877.7, stairWidthC: 882,
  uFlightGapMm: 10.3, landingDepthMm: 878, stringerThickness: 40, postSize: 80, hasCornerPost: true, stairwellRoomEnabled: true, stairwellManualCounts: true,
  stairwellSideAState: 'free', stairwellSideBState: 'rigid', stairwellSideCState: 'main', stairwellSideBMm: B, stairwellSideCMm: 2415, ...o,
});
const build = (o) => buildStaircase(cfg(o));
const corners = (b) => b.postModels.filter((p) => p.kind === 'corner');
const widthOf = (b) => b.planLayout.bounds.maxX - b.planLayout.bounds.minX;
const near = (a, b, tol = 0.2) => Math.abs(a - b) <= tol;
// the plan x range of the two inner boards at the post
const boards = (b) => b.stringerModels.inner.segments.map((s) => {
  const x = s.referenceLine.start.x;
  return [x, x + s.inwardNormal.x * s.thickness].sort((p, q) => p - q);
});

test('flights wider than a rigid B are closed up (gap 0), not narrowed round the last gap', () => {
  for (const [a, c] of [[905, 905], [900, 882], [888, 882]]) {
    const b = build({ stairWidth: a, stairWidthC: c });
    assert.equal(b.fullConfig.uFlightGapMm, 0, `${a}/${c}`);
    assert.ok(near(widthOf(b), B), `${a}/${c}: B ${widthOf(b)}`);
    assert.equal(b.stairwell.diagnostics.length, 0);
    assert.equal(corners(b).length, 1);
  }
});

test('flights side by side: the one post midway between the two wangi, both wholly on it', () => {
  for (const turnDirection of ['right', 'left']) {
    for (const mergeLandings of [false, true]) {
      const b = build({ stairWidth: 885, stairWidthC: 885, turnDirection, mergeLandings });
      const [post] = corners(b);
      assert.equal(corners(b).length, 1);
      for (const [lo, hi] of boards(b)) {
        assert.ok(lo >= post.position.x - 40 - 0.2 && hi <= post.position.x + 40 + 0.2, `${turnDirection} ${mergeLandings}: board ${lo}..${hi}, post at ${post.position.x}`);
      }
    }
  }
});

test("C's wanga above A's: one post, the widths meet the rigid B, the height overlap reported", () => {
  for (const mergeLandings of [false, true]) {
    for (const stairWidthC of [882, null]) {
      const b = build({ uFlightsStacked: true, mergeLandings, stairWidthC });
      assert.equal(corners(b).length, 1);
      assert.ok(near(widthOf(b), B), `B ${widthOf(b)}`);
      const [lower, upper] = boards(b);
      assert.ok(near(lower[0], upper[0]) && near(lower[1], upper[1]), `${lower} over ${upper}`);
      assert.ok(near(corners(b)[0].position.x, (lower[0] + lower[1]) / 2));
      assert.ok(b.stringerConstruction.inner.some((g) => g.diagnostics.some((d) => d.ruleId === 'STRINGER-STACKED-OVERLAP')));
    }
  }
  // no stairwell: the widths stay the user's, the flights share one board's strip
  const free = build({ uFlightsStacked: true, stairwellRoomEnabled: false });
  assert.ok(near(widthOf(free), 877.7 + 882 - 40), `${widthOf(free)}`);
});

test('the half landings over one post keep a straight shared edge; nothing blocks the takeoff', () => {
  for (const o of [{ stairWidth: 885, stairWidthC: 885 }, { uFlightsStacked: true }]) {
    const b = build(o);
    const [l1, l2] = b.planLayout.treads.filter((t) => t.type === 'landing');
    for (const e of [l1.backEdge, l2.frontEdge]) assert.ok(near(e[0].x, e[1].x, 1e-6), JSON.stringify(e));
    const side = l1.outline.filter((p) => near(p.x, l1.backEdge[0].x, 1e-6));
    assert.equal(side.length, 2, 'landing 1 ends square to the walls');
    for (const t of b.treadModels) for (const p of t.outline) assert.ok(p.x > -1 && p.x < B + 1, `${t.stepId} runs out to ${p.x}`);
    const errors = runTakeoffValidationGate({ ...b, config: b.fullConfig }).errors.filter((d) => /MISSING-SURFACE|TOPOLOGY|SIMPLE-POLYGON|STAIRWELL/.test(d.ruleId));
    assert.deepEqual(errors, []);
  }
});

test('two corner posts running into each other are reported; one post or two clear ones are not', () => {
  const found = (o) => runTakeoffValidationGate({ ...build(o), config: build(o).fullConfig }).diagnostics.filter((d) => d.ruleId === 'CORNER-POSTS-OVERLAP');
  const [d] = found({});
  assert.equal(d.severity, 'WARNING');
  assert.match(d.message, /30 mm/);
  assert.equal(found({ stairWidth: 885, stairWidthC: 885 }).length, 0);
  assert.equal(found({ uFlightsStacked: true }).length, 0);
  assert.equal(found({ stairWidth: 800, stairWidthC: 800 }).length, 0);
});
