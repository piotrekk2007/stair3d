import test from 'node:test';
import assert from 'node:assert/strict';

import { createDefaultConfig, deriveStairData } from '../../config/schema.js';
import { buildPlanLayout } from '../../geometry/planLayout.js';
import { buildStringerModelsForFlight } from '../../geometry/stringerSolver.js';
import { buildStringerConstructionGeometry } from '../../geometry/stringerConstructionGeometry.js';
import { buildAllPostModels } from '../../geometry/postSolver.js';
import { buildTreadModels } from '../../geometry/treadSolver.js';
import { buildStringerBoardDXF, buildStringerAllBoardsDXF, buildBoardOutlineCurve, buildPostDXF, buildAllPostsDXF, buildTreadDXF, buildAllTreadsDXF } from '../dxfExport.js';

function build(configPatch, side = 'outer') {
  const config = { ...createDefaultConfig(), ...configPatch };
  const derived = deriveStairData(config);
  const fullConfig = { ...config, riserHeight: derived.riserHeight };
  const planLayout = buildPlanLayout(fullConfig);
  const models = buildStringerModelsForFlight(planLayout, fullConfig);
  const model = models[side];
  const geometries = buildStringerConstructionGeometry(model, fullConfig);
  return { config: fullConfig, model, geometries };
}

function dist(a, b) {
  return Math.hypot(a.u - b.u, a.v - b.v);
}

test('buildBoardOutlineCurve: forms one real closed loop from the top and bottom curves', () => {
  const { geometries } = build({ stringerConstructionTypeOuter: 'cut', stringerConstructionTypeInner: 'cut' });
  const outline = buildBoardOutlineCurve(geometries[0]);
  assert.ok(outline && outline.length > 0);
  for (let i = 0; i < outline.length; i++) {
    const next = outline[(i + 1) % outline.length];
    assert.ok(dist(outline[i].b, next.a) < 1e-6, `primitive ${i} end must meet the next primitive's start`);
  }
});

test('buildBoardOutlineCurve: returns null when there is no lower curve (e.g. an empty segment)', () => {
  assert.equal(buildBoardOutlineCurve({ lowerCurve: [], upperCurve: [] }), null);
  assert.equal(buildBoardOutlineCurve({ lowerCurve: null }), null);
});

test('buildStringerBoardDXF: a cut board is a valid, well-formed DXF with an outline and a title block', () => {
  const { geometries, config } = build({ stringerConstructionTypeOuter: 'cut', stringerConstructionTypeInner: 'cut' });
  const dxf = buildStringerBoardDXF(geometries[0], { config });
  assert.ok(dxf.startsWith('0\nSECTION'));
  assert.ok(dxf.trim().endsWith('0\nEOF'));
  assert.ok(dxf.includes('ENTITIES'));
  assert.ok(dxf.includes('8\nOUTLINE'));
  assert.ok(/\bLINE\b/.test(dxf) || /\bARC\b/.test(dxf));
  assert.ok(dxf.includes('Skala 1:1'));
  assert.ok(dxf.includes(geometries[0].segmentId));
});

test('buildStringerBoardDXF: a closed (housed) board marks its housings with their real depth, on their own layer', () => {
  const { geometries, config } = build({ stringerConstructionTypeOuter: 'closed', stringerConstructionTypeInner: 'closed' });
  const withHousings = geometries.find((g) => (g.housings || []).length > 0);
  assert.ok(withHousings, 'a closed construction should produce at least one housed board in this scenario');
  const dxf = buildStringerBoardDXF(withHousings, { config });
  assert.ok(dxf.includes('8\nHOUSINGS'));
  const expectedDepth = Math.round(withHousings.housings[0].depth);
  assert.ok(dxf.includes(`wpust gl. ${expectedDepth} mm`));
});

test('buildStringerBoardDXF: marks tread-bearing positions when a matching StringerModel segment is given', () => {
  const { geometries, model, config } = build({ stringerConstructionTypeOuter: 'cut', stringerConstructionTypeInner: 'cut' });
  const segment = model.segments.find((s) => s.id === geometries[0].segmentId);
  const dxf = buildStringerBoardDXF(geometries[0], { segment, config });
  assert.ok(dxf.includes('8\nBEARINGS'));
  assert.ok(dxf.includes('st. 1'));
});

test('buildStringerBoardDXF: with no segment/config given, still produces a valid outline-only DXF', () => {
  const { geometries } = build({ stringerConstructionTypeOuter: 'cut', stringerConstructionTypeInner: 'cut' });
  const dxf = buildStringerBoardDXF(geometries[0]);
  assert.ok(dxf.includes('8\nOUTLINE'));
  assert.ok(!dxf.includes('8\nBEARINGS\n0\nLINE'));
});

test('buildStringerBoardDXF: DXF text is plain ASCII (Polish diacritics stripped) even though the app is Polish', () => {
  const { geometries, config } = build({ stringerConstructionTypeOuter: 'closed', stringerConstructionTypeInner: 'closed' });
  const dxf = buildStringerBoardDXF(geometries[0], { config });
  assert.ok(dxf.includes('wanga wpuszczana') === false || !/[ąćęłńóśźż]/i.test(dxf));
  assert.ok(!/[ąćęłńóśźż]/i.test(dxf));
});

test('buildStringerAllBoardsDXF: lays every board out with a real gap so none overlap', () => {
  const { geometries, model, config } = build(
    { stairType: 'L', treadsLegA: 4, treadsLegB: 4, windersPerTurn: 5, totalRise: 2700, treadGoing: 280, stringerConstructionTypeOuter: 'cut', stringerConstructionTypeInner: 'cut' },
    'outer'
  );
  assert.ok(geometries.length >= 2, 'an L-winder outer stringer should have more than one board');
  const dxf = buildStringerAllBoardsDXF(geometries, { model, config });
  assert.ok(dxf);
  const titlePositions = [...dxf.matchAll(/10\n(-?[\d.]+)\n20\n(-?[\d.]+)\n30\n0\n40\n[\d.]+\n1\nDeska: /g)].map((m) => Number(m[1]));
  assert.equal(titlePositions.length, geometries.filter((g) => g.lowerCurve?.length).length);
  for (let i = 1; i < titlePositions.length; i++) assert.ok(titlePositions[i] > titlePositions[i - 1], 'each board is laid out further right than the previous one');
});

// Regression: the very first board of a run has its bottom-front corner trimmed flush with the
// floor (stringerConstructionGeometry.js clampFirstSegmentToFloor), so the lower curve's own
// drawn start no longer reaches the board's real start face — a naive direct line from that point
// to the top curve's start cut the corner off as a false diagonal instead of the real right-angle
// (floor, then vertical face) the profile editor shows (same solved outerContour).
test('buildBoardOutlineCurve: a floor-trimmed first board keeps the real floor + vertical-face corner, not a diagonal shortcut', () => {
  const { geometries } = build({
    stairType: 'L',
    treadsLegA: 4,
    treadsLegB: 4,
    windersPerTurn: 5,
    totalRise: 2700,
    treadGoing: 280,
    stringerConstructionTypeOuter: 'closed',
    stringerConstructionTypeInner: 'closed',
  });
  const g = geometries[0];
  assert.equal(g.ends.start.cut, 'FLOOR_HORIZONTAL', 'this scenario only demonstrates the bug when the first board is floor-trimmed');
  const outline = buildBoardOutlineCurve(g);
  const startU = g.ends.start.u;
  const hasFloorCorner = outline.some((prim) => prim.type === 'line' && Math.abs(prim.a.v) < 1e-6 && Math.abs(prim.b.v) < 1e-6 && Math.abs(prim.b.u - startU) < 1e-6);
  assert.ok(hasFloorCorner, 'the outline must include the flat floor segment ending at the start face, not skip straight to the top curve');
  // The corner point itself must be a genuine polygon vertex (both edges connect through it).
  const cornerCount = outline.filter((prim) => Math.abs(prim.a.u - startU) < 1e-6 && Math.abs(prim.a.v) < 1e-6).length + outline.filter((prim) => Math.abs(prim.b.u - startU) < 1e-6 && Math.abs(prim.b.v) < 1e-6).length;
  assert.ok(cornerCount >= 2, 'the floor/start-face corner point must connect two primitives, not float in the middle of a single diagonal');
});

// Regression: a tread's nosing is milled into the SAME physical board, overhanging past its
// structural front edge — the housing that receives that board end-on must be long enough for the
// nosing too, or the workshop cuts a slot 25mm too short for the real board (reported: the DXF
// housing showed only the nominal tread-going width, ignoring the 25mm nosing visible in 3D).
test('buildStringerBoardDXF / housings: the owned front corner of a housing extends by config.nosing, the back corner does not', () => {
  const { geometries, model, config } = build({ stringerConstructionTypeOuter: 'closed', stringerConstructionTypeInner: 'closed', nosing: 25 });
  const g = geometries.find((geo) => (geo.housings || []).length > 0);
  assert.ok(g);
  const segment = model.segments.find((s) => s.id === g.segmentId);
  for (const h of g.housings.filter((x) => x.kind !== 'butt')) {
    const bearing = segment.treadBearings.find((b) => b.treadIndex === h.treadIndex);
    const expectedStart = bearing.finalUStart + (bearing.ownsStart && bearing.riserRecess > 0 ? bearing.riserRecess : 0);
    assert.equal(h.uStart, bearing.ownsStart ? expectedStart - config.nosing : expectedStart);
    assert.equal(h.uEnd, bearing.finalUEnd, 'the back corner is never extended — nosing only overhangs at the front');
  }
});

test('buildStringerAllBoardsDXF: returns null when there is nothing to draw', () => {
  assert.equal(buildStringerAllBoardsDXF([]), null);
  assert.equal(
    buildStringerAllBoardsDXF([{ lowerCurve: [], upperCurve: [] }]),
    null
  );
});

function buildPosts(configPatch) {
  const config = { ...createDefaultConfig(), ...configPatch };
  const derived = deriveStairData(config);
  const fullConfig = { ...config, riserHeight: derived.riserHeight };
  const planLayout = buildPlanLayout(fullConfig);
  return buildAllPostModels(planLayout, fullConfig);
}

test('buildPostDXF: the post unfolded — its 4 faces side by side (section wide, full length) + a plan section, with a title block', () => {
  const posts = buildPosts({});
  const post = posts.find((p) => p.postId === 'post-start');
  const dxf = buildPostDXF(post);
  assert.ok(dxf.startsWith('0\nSECTION'));
  assert.ok(dxf.trim().endsWith('0\nEOF'));
  assert.ok(dxf.includes('8\nOUTLINE'));
  const lines = [...dxf.matchAll(/0\nLINE\n8\nOUTLINE\n10\n(-?[\d.]+)\n20\n(-?[\d.]+)\n30\n0\n11\n(-?[\d.]+)\n21\n(-?[\d.]+)\n31\n0/g)];
  assert.equal(lines.length, 5 * 4, '4 face rectangles + the plan section');
  const height = post.elevation.top - post.elevation.bottom;
  // the four faces: rectangles post.size wide and the post's full length tall, next to each other
  const tall = lines.filter((m) => Math.abs(Math.abs(+m[4] - +m[2]) - height) < 1e-6);
  const us = [...new Set(tall.map((m) => +m[1]))].sort((a, b) => a - b);
  assert.deepEqual(us, [0, 1, 2, 3, 4].map((k) => k * post.size));
  for (const face of ['lico S', 'lico E', 'lico N', 'lico W']) assert.ok(dxf.includes(face), face);
  assert.ok(dxf.includes(`Slup: ${post.postId}`));
  assert.ok(dxf.includes('Skala 1:1'));
});

test('buildPostDXF: null for a removed post or a degenerate one', () => {
  const posts = buildPosts({});
  const post = posts.find((p) => p.postId === 'post-start');
  assert.equal(buildPostDXF({ ...post, removed: true }), null);
  assert.equal(buildPostDXF({ ...post, elevation: { bottom: 100, top: 100 } }), null);
  assert.equal(buildPostDXF({ ...post, size: 0 }), null);
  assert.equal(buildPostDXF(null), null);
});

test('buildAllPostsDXF: every existing post laid out side by side, removed ones excluded', () => {
  const posts = buildPosts({ hasCornerPost: true });
  assert.ok(posts.length >= 3, 'an L-winder with a corner post should have start/end/corner posts');
  const withOneRemoved = posts.map((p, i) => (i === 0 ? { ...p, removed: true } : p));
  const dxf = buildAllPostsDXF(withOneRemoved);
  const titlePositions = [...dxf.matchAll(/10\n(-?[\d.]+)\n20\n(-?[\d.]+)\n30\n0\n40\n[\d.]+\n1\nSlup: /g)].map((m) => Number(m[1]));
  assert.equal(titlePositions.length, posts.length - 1, 'the removed post is excluded');
  for (let i = 1; i < titlePositions.length; i++) assert.ok(titlePositions[i] > titlePositions[i - 1], 'each post is laid out further right than the previous one');
});

test('buildAllPostsDXF: returns null when there is nothing to draw', () => {
  assert.equal(buildAllPostsDXF([]), null);
  assert.equal(buildAllPostsDXF(null), null);
  assert.equal(buildAllPostsDXF([{ removed: true, elevation: { bottom: 0, top: 1000 }, size: 100 }]), null);
});

function buildTreads(configPatch) {
  const config = { ...createDefaultConfig(), ...configPatch };
  const derived = deriveStairData(config);
  const fullConfig = { ...config, riserHeight: derived.riserHeight };
  const planLayout = buildPlanLayout(fullConfig);
  return buildTreadModels(planLayout, fullConfig);
}

test('buildTreadDXF: a straight tread is its real nosed outline, one edge per vertex, with a title block', () => {
  const treads = buildTreads({});
  const straight = treads.find((t) => t.type === 'straight');
  assert.ok(straight);
  const dxf = buildTreadDXF(straight);
  assert.ok(dxf.startsWith('0\nSECTION'));
  assert.ok(dxf.trim().endsWith('0\nEOF'));
  const lines = [...dxf.matchAll(/0\nLINE\n8\nOUTLINE\n10\n(-?[\d.]+)\n20\n(-?[\d.]+)\n30\n0\n11\n(-?[\d.]+)\n21\n(-?[\d.]+)\n31\n0/g)];
  assert.equal(lines.length, straight.outline.length, 'one edge per outline vertex');
  assert.ok(dxf.includes(`Stopien: ${straight.stepId}`));
  assert.ok(dxf.includes('Typ: prosty'));
  assert.ok(dxf.includes('Skala 1:1'));
  assert.ok(!dxf.includes('Formatka surowa'), 'a straight tread has no separate production blank to state');
});

test('buildTreadDXF: a winder tread also states its raw production blank alongside the finished outline', () => {
  const treads = buildTreads({});
  const winder = treads.find((t) => t.type === 'winder');
  assert.ok(winder && winder.winderBlank);
  const dxf = buildTreadDXF(winder);
  assert.ok(dxf.includes('Typ: zabiegowy'));
  assert.ok(dxf.includes(`Formatka surowa: ${Math.round(winder.winderBlank.length)} x ${Math.round(winder.winderBlank.depth)} mm`));
});

test('buildAllTreadsDXF: every tread laid out side by side without overlap, one title per tread', () => {
  const treads = buildTreads({});
  const dxf = buildAllTreadsDXF(treads);
  assert.ok(dxf);
  const titlePositions = [...dxf.matchAll(/10\n(-?[\d.]+)\n20\n(-?[\d.]+)\n30\n0\n40\n[\d.]+\n1\nStopien: /g)].map((m) => Number(m[1]));
  assert.equal(titlePositions.length, treads.length);
  for (let i = 1; i < titlePositions.length; i++) assert.ok(titlePositions[i] > titlePositions[i - 1], 'each tread is laid out further right than the previous one');
});

test('buildTreadDXF / buildAllTreadsDXF: null for missing/degenerate input', () => {
  assert.equal(buildTreadDXF(null), null);
  assert.equal(buildTreadDXF({ outline: [] }), null);
  assert.equal(buildTreadDXF({ outline: [{ x: 0, y: 0 }, { x: 1, y: 0 }] }), null);
  assert.equal(buildAllTreadsDXF([]), null);
  assert.equal(buildAllTreadsDXF(null), null);
});

// A tread with a riser below it has a groove milled into its underside (TreadModel.notch) — the
// workshop drawing must show it (own layer, 4 edges, depth in the label); no risers = no groove.
test('buildTreadDXF: the underside groove for the riser overlap is drawn on its own NOTCH layer, and only when there is one', () => {
  const withRisers = buildTreads({ hasRiserBoards: true, riserTopOverlapMm: 12, riserBoardThickness: 20 });
  const straight = withRisers.find((t) => t.type === 'straight' && t.notch);
  assert.ok(straight);
  const dxf = buildTreadDXF(straight);
  assert.equal([...dxf.matchAll(/0\nLINE\n8\nNOTCH\n/g)].length, 4);
  assert.ok(dxf.includes('rowek od spodu gl. 12 mm'));
  assert.ok(buildAllTreadsDXF(withRisers).includes('8\nNOTCH\n'));

  const noRisers = buildTreads({ hasRiserBoards: false });
  assert.ok(!buildTreadDXF(noRisers.find((t) => t.type === 'straight')).includes('NOTCH\n1'));
  assert.ok(!buildTreadDXF(noRisers.find((t) => t.type === 'straight')).includes('rowek'));
});

// A board with ERROR/WARNING findings must say so in its own DXF title block, never look clean.
test('buildStringerBoardDXF: findings on the board are stated in its title block; a clean board has none', () => {
  const { geometries, model, config } = build({ stringerConstructionTypeOuter: 'closed', stringerConstructionTypeInner: 'closed' });
  const clean = buildStringerBoardDXF({ ...geometries[0], diagnostics: [] }, { segment: model.segments[0], config });
  assert.ok(!clean.includes('UWAGA'));

  const flagged = {
    ...geometries[0],
    diagnostics: [
      { ruleId: 'STRINGER-MIN-DEPTH', severity: 'ERROR' },
      { ruleId: 'STRINGER-MIN-DEPTH', severity: 'ERROR' },
      { ruleId: 'STRINGER-FILLET-CLAMPED', severity: 'INFO' },
    ],
  };
  const dxf = buildStringerBoardDXF(flagged, { segment: model.segments[0], config });
  assert.ok(dxf.includes('UWAGA: deska ma nierozwiazane uwagi'));
  assert.ok(dxf.includes('BLAD STRINGER-MIN-DEPTH (x2)'));
  assert.ok(!dxf.includes('FILLET-CLAMPED'), 'INFO findings are not stated');
  assert.ok(buildStringerAllBoardsDXF([flagged], { model, config }).includes('BLAD STRINGER-MIN-DEPTH (x2)'));
});

// ---- balustrade: cut angles (railingSolver.js annotateCuts) and the one-sheet DXF ----
import { buildStaircase } from '../../geometry/buildStaircase.js';
import { buildRailingDXF, cutBarOutline, balusterOutline, balusterTopCutDeg } from '../dxfExport.js';
import { handrailPieceSolid } from '../../geometry/railingRenderer.js';
import { piecePitchDeg } from '../../geometry/railingSolver.js';

const railed = (patch = {}, side = 'outer') =>
  buildStaircase({ ...createDefaultConfig(), railingEnabled: true, railingSections: [{ id: 'r1', side, fromStep: 0, toStep: null }], ...patch });
const dxfTexts = (dxf) => dxf.split('\n').filter((line, i, all) => all[i - 1] === '1' && all[i - 2] !== undefined);

test('handrail cuts: plumb at a post (+/− pitch), the bisector at a join, cut length from the longer edge', () => {
  const r = railed();
  for (const run of r.railingModel.sections[0].runs) {
    const first = run.pieces[0];
    const last = run.pieces[run.pieces.length - 1];
    assert.equal(first.startCut.kind, 'post');
    assert.ok(Math.abs(first.startCut.verticalDeg - piecePitchDeg(first)) < 1e-9, 'plumb cut at the start post');
    assert.equal(last.endCut.kind, 'post');
    assert.ok(Math.abs(last.endCut.verticalDeg + piecePitchDeg(last)) < 1e-9, 'plumb cut at the end post');
    for (let i = 0; i < run.pieces.length - 1; i++) {
      const a = run.pieces[i];
      const b = run.pieces[i + 1];
      assert.equal(a.endCut.kind, 'join');
      assert.ok(Math.abs(a.endCut.verticalDeg - (piecePitchDeg(b) - piecePitchDeg(a)) / 2) < 1e-9, 'half the pitch change');
      assert.ok(Math.abs(a.endCut.verticalDeg - b.startCut.verticalDeg) < 1e-9, 'both sides of a join cut at the same angle');
      assert.ok(a.endCut.planDeg >= 0 && a.endCut.planDeg <= 90);
    }
    for (const p of run.pieces) assert.ok(p.cutLengthMm >= p.lengthMm - 1e-9);
  }
});

// The drawn side view of a piece against the 3D solid of the same piece (user report 2026-12-29: the plumb cuts at posts
// were drawn mirrored to the joins, so a piece with a post at one end and a join at the other came out wrong).
test('the drawn handrail cuts are the 3D ones: post, join, mitre, under a stacked wanga', () => {
  const stacked = {
    stairPending: false, stairwellRoomEnabled: false, stairType: 'U', turn1Type: 'landing', turn2Type: 'landing', mergeLandings: false,
    treadsLegA: 8, treadsLegB: 0, treadsLegC: 7, totalRise: 3150, rawStoreyHeightMm: null, treadGoing: 218, uFlightsStacked: true, railingSections: [{ id: 'r1', side: 'inner', fromStep: 0, toStep: 16 }],
  };
  const landing = { stairPending: false, stairType: 'L', turn1Type: 'landing', treadsLegA: 6, treadsLegB: 6 };
  const seen = new Set();
  for (const patch of [{}, landing, { ...landing, turnDirection: 'left' }, { ...landing, railingPostJoint: 'both' }, stacked, { ...stacked, railingPostJoint: 'both' }]) {
    const [section] = railed(patch).railingModel.sections;
    const h = section.handrail.heightMm;
    for (const run of section.runs) {
      run.pieces.forEach((piece, i) => {
        // (a join that also turns in plan is a compound cut, given as two angles)
        if (piece.startCut.planDeg > 1e-6 || piece.endCut.planDeg > 1e-6) return;
        const solid = handrailPieceSolid(piece, { ...section.handrail, shape: 'rect' }, piece.startCut.kind === 'join' ? run.pieces[i - 1] : null, piece.endCut.kind === 'join' ? run.pieces[i + 1] : null);
        const along = (c) => ['x', 'y', 'z'].reduce((sum, k) => sum + ((c[k] - piece.start[k]) * (piece.end[k] - piece.start[k])) / piece.lengthMm, 0);
        const drawn = cutBarOutline(piece.lengthMm, h, piece.startCut.verticalDeg, piece.endCut.verticalDeg, 0, 0);
        // the solid's corners: 0, 1 the bottom edge, 2, 3 the top one; the drawing: bottom start / end, top end / start
        const real = [along(solid.start[0]), along(solid.end[0]), along(solid.end[2]), along(solid.start[2])];
        const label = `${piece.startCut.kind}-${piece.endCut.kind}`;
        real.forEach((u, k) => assert.ok(Math.abs(u - drawn[k].u) < 0.01, `${label} corner ${k}: 3D ${u}, drawn ${drawn[k].u}`));
        assert.ok(Math.abs(piece.cutLengthMm - Math.max(real[1] - real[0], real[2] - real[3])) < 0.01, `${label}: cut length`);
        seen.add(piece.startCut.kind).add(piece.endCut.kind);
        if (piece.startCut.kind !== piece.endCut.kind) seen.add('mixed');
      });
    }
  }
  for (const kind of ['post', 'join', 'mitre', 'board', 'mixed']) assert.ok(seen.has(kind), `${kind} covered`);

  // the balusters: both ends as the 3D cuts them (z = ± tan · distance along each cut's own direction)
  const opposite = [];
  for (const patch of [{ stairType: 'straight' }, stacked]) {
    const [section] = railed(patch).railingModel.sections;
    for (const b of section.balusters) {
      const tan = (d) => Math.tan((d * Math.PI) / 180);
      const drawn = balusterOutline({ heightMm: b.heightMm, topCutDeg: balusterTopCutDeg(b), bottomCutDeg: b.bottomCutDeg }, 30);
      const same = b.cutDir.x * b.bottomCutDir.x + b.cutDir.y * b.bottomCutDir.y;
      if (same < 0) opposite.push(b);
      for (const p of drawn) {
        const real = p === drawn[0] || p === drawn[3] ? p.v * tan(b.bottomCutDeg) : b.heightMm + p.v * same * tan(b.topCutDeg);
        assert.ok(Math.abs(p.u - real) < 0.01, `${b.id}: ${p.u} / ${real}`);
      }
    }
  }
  assert.ok(opposite.length > 0, 'a baluster under a stacked wanga covered');
});

test('baluster cuts: top at the handrail pitch; bottom flat on a tread (overlay), parallel to the rail on a housed wanga', () => {
  const housed = railed({ stairType: 'straight' });
  const pitch = piecePitchDeg(housed.railingModel.sections[0].runs[0].pieces[0]);
  for (const b of housed.railingModel.sections[0].balusters) {
    assert.ok(Math.abs(b.topCutDeg - pitch) < 1e-9);
    assert.ok(Math.abs(b.bottomCutDeg - pitch) < 1e-9);
    assert.ok(b.longPointMm > b.heightMm);
  }
  const overlay = railed({ stairType: 'straight', stringerConstructionTypeOuter: 'cut' });
  for (const b of overlay.railingModel.sections[0].balusters) assert.equal(b.bottomCutDeg, 0);
});

test('railing DXF: one sheet with every handrail piece and the whole baluster cut list; ASCII only', () => {
  const r = railed();
  const dxf = buildRailingDXF(r.railingModel, { balusterSizeMm: r.fullConfig.railingBalusterSizeMm });
  assert.ok(dxf.startsWith('0\nSECTION'));
  assert.ok(dxf.trimEnd().endsWith('EOF'));
  assert.ok(/^[\x00-\x7F]*$/.test(dxf), 'a DXF meant for any CAD/CNC stays plain ASCII');
  const texts = dxfTexts(dxf);
  const pieceCount = r.railingModel.sections[0].runs.reduce((s, run) => s + run.pieces.length, 0);
  assert.equal(texts.filter((t) => t.startsWith('Porecz ')).length, pieceCount);
  const balusterTotal = texts.filter((t) => t.startsWith('Tralka ')).reduce((s, t) => s + Number(t.match(/: (\d+) szt/)[1]), 0);
  assert.equal(balusterTotal, r.railingModel.sections[0].balusters.length);
  assert.ok(texts.some((t) => t.includes('st.')), 'angles written as "st."');
});

test('railing DXF: nothing to draw -> null (no empty file)', () => {
  const r = buildStaircase(createDefaultConfig());
  assert.equal(buildRailingDXF(r.railingModel), null);
});


// ---- joints (stage 1): the housings (wręg) the stringers enter in the posts ----
import { buildStaircase as buildForJoints } from '../../geometry/buildStaircase.js';
import { createDefaultConfig as defaultsForJoints } from '../../config/schema.js';

test('post DXF: every pocket a stringer enters is drawn on its face, where and as deep as the joint model says', () => {
  const m = buildForJoints({ ...defaultsForJoints(), stairType: 'L', postHousingDepthMm: 20, postTreadHousingDepthMm: 0 });
  const post = m.postModels.find((p) => p.postId === 'post-corner-0');
  const pockets = m.joints.pocketsByPost[post.postId];
  assert.equal(pockets.length, 2, 'both inner boards of the turn enter the corner post');
  const dxf = buildPostDXF(post, pockets);
  const housingLines = [...dxf.matchAll(/0\nLINE\n8\nHOUSINGS\n10\n(-?[\d.]+)\n20\n(-?[\d.]+)\n30\n0\n11\n(-?[\d.]+)\n21\n(-?[\d.]+)\n31\n0/g)];
  assert.equal(housingLines.length, pockets.length * 4 * 2, 'each pocket: a rectangle on its face + one in the plan section');
  assert.equal((dxf.match(/wreg wangi .* gl\. 20 mm/g) || []).length, 2);
  // the pocket on face k of the unfolding sits at k*size + size/2 + s, from the post's bottom
  const order = ['S', 'E', 'N', 'W'];
  for (const p of pockets) {
    const u0 = order.indexOf(p.faceId) * post.size + post.size / 2 + p.sMin;
    const v0 = p.zMin - post.elevation.bottom;
    assert.ok(housingLines.some((x) => Math.abs(+x[1] - u0) < 1e-3 && Math.abs(+x[2] - v0) < 1e-3), `${p.faceId}: pocket corner at ${u0}, ${v0}`);
  }
  assert.ok(dxf.includes('Gniazda (wregi): 2'));
});

test('stringer DXF: a board entering a post shows the post face line and the housing depth', () => {
  const m = buildForJoints({ ...defaultsForJoints(), stairType: 'L', postHousingDepthMm: 20 });
  const g = m.stringerConstruction.inner[0];
  const dxf = buildStringerBoardDXF(g, { segment: m.stringerModels.inner.segments[0], config: m.fullConfig });
  assert.ok(dxf.includes('8\nJOINTS'));
  assert.ok(dxf.includes('lico slupa post-corner-0 - wreg gl. 20 mm'));
  assert.ok(dxf.includes('lico slupa post-start - wreg gl. 20 mm'));
  const joints = [...dxf.matchAll(/0\nLINE\n8\nJOINTS\n10\n(-?[\d.]+)\n/g)].map((x) => +x[1]);
  assert.ok(joints.some((u) => Math.abs(u - g.ends.end.intoPost.faceU) < 1e-3), 'the line sits on the post face');
});
