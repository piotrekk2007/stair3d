// „Rozpoznaj z wyceny” (user request 2026-12-07): the contractor's sheet as text → the module's project → the model
// compared with the sheet. The user's own example first.
import test from 'node:test';
import assert from 'node:assert/strict';

import { parseMeasureText } from '../import/measureText.js';
import { importMeasure, compareWithSheet } from '../import/measureImport.js';
import { createDefaultCladdingConfig } from '../schema.js';
import { buildCladdingStair } from '../buildCladdingStair.js';

const SAMPLE = `Schody z podstopniami MDF, bieg 180 stopni w prawo, 5 zabiegów.

* Stopnie proste, kr. R6, + kanał na podstopień

40x310x1070 - 5 szt. - P <-- to P oznacza, że schody mają nawis z prawej strony i że z prawej strony są widoczne.

* Stopnie zabiegowe 5 szt. wg. szablonu
* Stopnie proste, kr. R6 + kanał na podstopnie

 40x310x1050 - 6 szt - CZ <-- CZ oznacza że między ścianami

Podstopnie MDF CZARNE

* 16x185x1050 - 6 szt
- 16x200x1030 - 6 szt.

Nosek na wyjściu 2000 mm długi.

Słupy dąb 3 szt. 70x70 mm
Poręcz 70x40 - dł. 2200 - 1 szt.
Tralki fi20 metal, czarne - 14 szt.
`;

test('the user\'s sheet read line by line: the stair, the steps with their type, the winders, the risers, the balustrade', () => {
  const p = parseMeasureText(SAMPLE);
  assert.deepEqual(p.lines.filter((l) => l.kind === 'unknown'), [], 'every line understood');
  assert.equal(p.header.turn, 'u-right');
  assert.equal(p.header.winders, 5);
  assert.equal(p.header.risers, true);
  assert.deepEqual(
    p.items.map((x) => [x.kind, x.count, x.type ?? null, x.depthMm ?? null, x.lengthMm ?? null]),
    [['steps', 5, 'P', 310, 1070], ['winders', 5, null, null, null], ['steps', 6, 'CZ', 310, 1050]]
  );
  assert.deepEqual(p.items[0].profile, { kind: 'round', sizeMm: 6 });
  assert.equal(p.items[0].groove, true, '„kanał na podstopień” is the tread\'s, not a riser line');
  assert.deepEqual(p.risers.map((r) => [r.thicknessMm, r.heightMm, r.lengthMm, r.count]), [[16, 185, 1050, 6], [16, 200, 1030, 6]]);
  assert.deepEqual(p.riserInfo, { material: 'MDF', color: 'black' });
  assert.equal(p.exitNosing.lengthMm, 2000);
  assert.deepEqual(p.posts, { count: 3, sizeMm: 70, material: 'dąb' });
  assert.deepEqual(p.handrail, { widthMm: 70, heightMm: 40, lengthMm: 2200, count: 1 });
  assert.deepEqual(p.balusters, { count: 14, sizeMm: 20, shape: 'round', metal: true, color: 'black' });
});

test('the sheet laid onto the project: finished sizes, the rise from the risers, walls by the type, the balustrade fitted', () => {
  const r = importMeasure(parseMeasureText(SAMPLE), createDefaultCladdingConfig());
  assert.equal(r.error, undefined);
  const c = r.config;
  assert.deepEqual(
    c.sequence.map((g) => [g.kind, g.count, g.riseMm, g.goingMm ?? null, g.widthMm ?? null, g.turn ?? null, g.measured ?? null]),
    [['steps', 5, 175, 310, 1070, null, 'finished'], ['winders', 5, 175, null, null, 'u-right', null], ['steps', 6, 190, 310, 1050, null, 'finished']]
  );
  assert.equal(c.treadThicknessMm, 40);
  assert.deepEqual([c.edgeProfile, c.edgeProfileMm], ['round', 6]);
  assert.deepEqual([c.riserBoards, c.riserThicknessMm, c.riserTopOverlapMm], [true, 16, 10]);
  // P: the wall on the left of flight 1 (and round the winders' outer side), CZ: both sides of the return flight
  const walls = c.wallList.map((w) => `${w.flight}${w.side[0]}:${w.from}-${w.to}`).sort();
  assert.deepEqual(walls, ['0l:0-4', '0l:5-9', '1l:10-15', '1l:5-9', '1r:10-15']);
  assert.deepEqual(c.railingSides, { 0: { left: false, right: true } });
  assert.deepEqual([c.postSizeMm, c.handrailWidthMm, c.handrailHeightMm, c.balusterShape, c.balusterSizeMm], [70, 70, 40, 'round', 20]);
  assert.equal(c.orderWindersFromTemplates, true);
  assert.deepEqual(r.appearance, { riser: '#1a1a1a', riserFinish: 'solid', baluster: '#1a1a1a', balusterFinish: 'solid' });
  // the model against the sheet: the steps, the winders, the risers and the posts as on it, no ERROR
  const built = buildCladdingStair(c);
  assert.deepEqual(built.diagnostics.filter((d) => d.severity === 'ERROR'), []);
  const rows = Object.fromEntries(compareWithSheet(r.sheet, built).map((x) => [x.label, x]));
  for (const k of ['Stopnie proste 40×310×1070', 'Stopnie zabiegowe', 'Stopnie proste 40×310×1050', 'Podstopnice', 'Słupy']) assert.equal(rows[k]?.ok, true, `${k}: ${rows[k]?.model}`);
  assert.match(rows['Stopnie proste 40×310×1070'].model, /— P$/);
  assert.match(rows['Stopnie proste 40×310×1050'].model, /— CZ$/);
  assert.ok(rows['Poręcz'] && rows['Tralki'] && rows['Nosek na wyjściu'], 'the rest compared too');
});

test('other ways of writing it: an L with a landing, the height given, no risers, a left turn, unknown lines kept', () => {
  const p = parseMeasureText(`Schody bez podstopnic, skręt w lewo
wysokość 2700
Stopnie 40 x 300 x 1000 - 6szt - L
Podest 40x1000x1000 - 1 szt
Stopnie 40×300×1000 – 7 szt. – PL
coś zupełnie innego`);
  assert.equal(p.header.turn, 'left');
  assert.equal(p.header.risers, false);
  assert.equal(p.header.totalRiseMm, 2700);
  assert.deepEqual(p.lines.filter((l) => l.kind === 'unknown').map((l) => l.text), ['coś zupełnie innego']);
  const r = importMeasure(p, createDefaultCladdingConfig());
  const c = r.config;
  assert.deepEqual(c.sequence.map((g) => [g.kind, g.turn ?? null]), [['steps', null], ['landing', 'left'], ['steps', null]]);
  assert.equal(c.sequence[0].riseMm, Math.round((2700 / 15) * 10) / 10, 'the height over the 15 rises');
  assert.equal(c.riserBoards, false);
  // L: the wall on the right of the first flight; PL: none
  assert.deepEqual(c.wallList.map((w) => `${w.flight}${w.side[0]}`), ['0r']);
  // nothing to build the stair from → said so
  assert.match(importMeasure(parseMeasureText('Poręcz 2 m'), createDefaultCladdingConfig()).error, /Nie znaleziono stopni/);
});

// user report 2026-12-07: „the harp was not recognised, nor the wall handrail on the second flight”
test('sentences about the balustrade: a harp on flight 1, a wall handrail on flight 2 on the right', () => {
  const sheet = `Schody z podstopniami MDF (czarne), skręcają w prawo 180 stopni, drugi bieg między ścianami.
Stopnie proste kr. R6 + kanał na podstopnie
40x310x1020 - L - 8 szt.

Stopnie zabiegowe wg. szablonów 4 szt.

Stopnie proste kr. r6 + kanał 
40x310x1000 - CZ -4 szt.

Nosek wykończeniowy 1000 mm

Balustrada na 1 biegu: Harfa od stopni do sufitu.
Na drugim biegu poręcz na ścianie z prawej strony.`;
  const p = parseMeasureText(sheet);
  assert.deepEqual(p.lines.filter((l) => l.kind === 'unknown'), []);
  assert.deepEqual(p.railings, [{ flight: 0, side: null, infill: 'harp' }]);
  assert.deepEqual(p.wallRails, [{ flight: 1, side: 'right' }]);
  assert.equal(p.riserInfo.color, 'black', '„(czarne)” in the description');
  const r = importMeasure(p, createDefaultCladdingConfig());
  // L on flight 1: open on the left → the harp there; CZ on flight 2: walled → the wall handrail on its right
  assert.deepEqual(r.config.railingSides, { 0: { left: true, right: false } });
  assert.deepEqual(r.config.railingInfillSides, { 0: { left: 'harp' } });
  assert.deepEqual(r.config.wallRails, { 1: { left: false, right: true } });
  const b = buildCladdingStair(r.config);
  const harp = b.balustrade.sections.find((s) => s.id === 'railing-0-left');
  assert.equal(harp?.infill, 'harp');
  assert.ok(harp.harp.rods.length > 10);
  assert.deepEqual(b.balustrade.wallRails.map((w) => `${w.key.flight}-${w.key.side}`), ['1-right']);
  // other phrasings
  const q = parseMeasureText('Stopnie 40x300x1000 - 5 szt - PL\nbalustrada z prawej: szkło na rotulach\nporęcz przyścienna bieg 1 z lewej');
  assert.deepEqual(q.railings, [{ flight: null, side: 'right', infill: 'glass-side' }]);
  assert.deepEqual(q.wallRails, [{ flight: 0, side: 'left' }]);
});

// user decision 2026-12-07: the default posts are plain 70 × 70 with a straight top (no pointed cap, no grooves)
test('the default balustrade post: 70 × 70, a straight top, no grooves', () => {
  const c = createDefaultCladdingConfig();
  assert.deepEqual([c.postSizeMm, c.postCap, c.postGrooves], [70, 'none', 0]);
});

// user report 2026-12-07: „Listwa schodowa 11x70 - po lewej stronie przy ścianie” was not recognised
test('the skirting board from the sheet: 11 × 70 on the left walls only; the per-side switch in the model', () => {
  const sheet = `Schody bez podstopnic, skręcają w prawo 180 stopni.
Stopnie proste 40x310x1020 - L - 8 szt.
Stopnie zabiegowe 4 szt.
Stopnie proste 40x310x1000 - CZ - 4 szt.
Listwa schodowa 11x70 - po lewej stronie przy ścianie.`;
  const p = parseMeasureText(sheet);
  assert.deepEqual(p.lines.filter((l) => l.kind === 'unknown'), []);
  assert.deepEqual(p.skirting, [{ thicknessMm: 11, heightMm: 70, side: 'left', flight: null, style: null, lengthM: null }]);
  const r = importMeasure(p, createDefaultCladdingConfig());
  const c = r.config;
  assert.deepEqual([c.skirtingEnabled, c.skirtingThicknessMm, c.skirtingHeightMm, c.skirtingStyle], [true, 11, 70, 'stepped']);
  const b = buildCladdingStair(c);
  // only on the left walls: flight 2 (CZ — walls both sides) and the winders' outer side; never on a right wall
  const where = new Set(b.finish.skirting.map((x) => `${x.key.flight}-${x.key.side}`));
  assert.ok(where.size > 0 && [...where].every((k) => k.endsWith('-left')), [...where].join());
  assert.ok(b.sideRuns.some((x) => x.walled && x.key.side === 'right'), 'right walls exist — and carry none');
  const row = compareWithSheet(r.sheet, b).find((x) => x.label === 'Listwa przyścienna');
  assert.equal(row.ok, true);
  // the older projects: no list = every walled side
  const all = buildCladdingStair({ ...c, skirtingSides: null });
  assert.ok(all.finish.skirting.some((x) => x.key.side === 'right'));
});
