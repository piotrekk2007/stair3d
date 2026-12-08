import test from 'node:test';
import assert from 'node:assert/strict';

import { createDefaultCladdingConfig } from '../schema.js';
import { buildCladdingStair } from '../buildCladdingStair.js';
import { buildCladdingQuote } from '../quote/claddingQuote.js';
import { createDefaultQuoteSettings, sanitizeQuoteSettings } from '../quote/labour.js';
import { buildCladdingOffer, createDefaultCladdingOffer, claddingFacts, claddingOfferFacts, extraElementsNote, offerNotes } from '../quote/claddingOffer.js';
import { claddingProjectToFile, parseCladdingProjectFile } from '../projectFile.js';
import { buildOfferHTML } from '../../offer/offerDocument.js';
import { buildModernOfferHTML } from '../../offer/offerDocumentModern.js';
import { sanitizeCompany } from '../../offer/offerModel.js';
import { snapOpeningCorner, openingEdgeLabels } from '../openingEdit.js';
import { renderCladdingPlanSVG } from '../claddingPlanRenderer.js';

const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.011, `${msg}: ${a} vs ${b}`);

// user request 2026-12-08: the printed offer leaves out the riser height and the total rise
test('the printed offer has no riser height and no total rise (both styles); the full facts keep them', () => {
  const b = buildCladdingStair(createDefaultCladdingConfig());
  const qs = createDefaultQuoteSettings();
  const all = claddingFacts(b, qs).rows.map(([k]) => k);
  assert.ok(all.includes('Wysokość całkowita') && all.includes('Wysokość stopnia (po wykończeniu)'), 'the client viewer / AI still have them');
  const facts = claddingOfferFacts(b, qs);
  assert.ok(!facts.rows.some(([k]) => /Wysokość (całkowita|stopnia)/.test(k)));
  assert.ok(facts.rows.length === all.length - 2 && facts.comfort.length > 0);
  const offer = { lines: [{ label: 'Stopnie', net: 100 }], totals: { net: 100, vat: 8, gross: 108, vatRatePct: 8 }, warnings: [] };
  for (const build of [buildOfferHTML, buildModernOfferHTML]) {
    const html = build({ offer, facts, settings: { ...createDefaultCladdingOffer(), showComfort: false }, company: sanitizeCompany({}), date: new Date(2026, 11, 8) });
    assert.ok(!/Wysokość całkowita|Wysokość podstopnia|Wysokość stopnia/.test(html), build.name);
  }
});

// user request 2026-12-08: an element outside the price list and the model (an MDF board) — priced by hand, material
// and installation, named in the offer's notes as not shown in the visualisation
test('extra elements: their own quote group (material + installation per unit), in every offer mode, named in the notes, saved', () => {
  const b = buildCladdingStair(createDefaultCladdingConfig());
  const qs = createDefaultQuoteSettings();
  const base = buildCladdingQuote(b, qs);
  qs.extraElements = [
    { id: 'a', name: 'Płyta MDF 18 mm', qty: 2, unit: 'm²', materialPrice: 150, labourPrice: 80 },
    { id: 'b', name: '', qty: 1, unit: 'szt.', materialPrice: 0, labourPrice: 0 }, // being typed: not quoted
  ];
  const q = buildCladdingQuote(b, sanitizeQuoteSettings(qs));
  const x = q.lines.filter((l) => l.group === 'Elementy dodatkowe');
  assert.equal(x.length, 1);
  assert.deepEqual([x[0].name, x[0].qty, x[0].unit, x[0].material.value, x[0].labour.value, x[0].total], ['Płyta MDF 18 mm', 2, 'm²', 300, 160, 460]);
  near(q.totals.materialNet, base.totals.materialNet + 300, 'material');
  near(q.totals.labourNet, base.totals.labourNet + 160, 'labour');
  assert.equal(q.unpriced, base.unpriced, 'no unpriced line added');
  // the offer: every mode carries it
  const offer = (mode) => buildCladdingOffer(q, { ...createDefaultCladdingOffer(), mode });
  for (const mode of ['groups', 'detailed', 'split', 'groups-split']) near(offer(mode).totals.net, q.totals.net, mode);
  assert.ok(offer('groups').lines.some((l) => l.label === 'Elementy dodatkowe' && l.net === 460));
  const split = offer('groups-split').lines;
  assert.ok(split.some((l) => l.label === 'Elementy dodatkowe' && l.net === 300) && split.some((l) => l.label === 'Montaż elementów dodatkowych' && l.net === 160));
  // the notes
  const s = sanitizeQuoteSettings(qs);
  assert.equal(extraElementsNote(s), 'Element dodatkowy niewidoczny na wizualizacji: Płyta MDF 18 mm (2 m²).');
  assert.equal(offerNotes('Termin do uzgodnienia.', s), 'Termin do uzgodnienia.\nElement dodatkowy niewidoczny na wizualizacji: Płyta MDF 18 mm (2 m²).');
  s.extraElements.push({ id: 'c', name: 'Listwa maskująca', qty: 3.5, unit: 'mb', materialPrice: 20, labourPrice: 0 });
  assert.match(extraElementsNote(s), /^Elementy dodatkowe niewidoczne na wizualizacji: Płyta MDF 18 mm \(2 m²\), Listwa maskująca \(3,5 mb\)\.$/);
  assert.equal(offerNotes('', createDefaultQuoteSettings()), '');
  // a row with only installation: no material part
  const q2 = buildCladdingQuote(b, s);
  const strip = q2.lines.find((l) => l.name === 'Listwa maskująca');
  assert.equal(strip.labour, null);
  assert.equal(strip.material.value, 70);
  // saved in the project file
  const file = JSON.parse(JSON.stringify(claddingProjectToFile({ config: createDefaultCladdingConfig(), quote: s, offer: createDefaultCladdingOffer() })));
  assert.deepEqual(parseCladdingProjectFile(file).quote.extraElements.map((r) => r.name), ['Płyta MDF 18 mm', '', 'Listwa maskująca']);
  assert.deepEqual(sanitizeQuoteSettings({ extraElements: [{ qty: -1, unit: 'kg', materialPrice: 'x' }] }).extraElements, [{ id: 'extra-0', name: '', qty: 0, unit: 'szt.', materialPrice: 0, labourPrice: 0 }]);
});

// user request 2026-12-08: drawing the opening — a guide and the edge's length
test('an opening corner snaps square to the other corners (a guide), else 10 mm; the edges labelled outside', () => {
  const o = [{ x: 0, y: 0 }, { x: 2000, y: 0 }, { x: 2000, y: 1000 }, { x: 0, y: 1000 }];
  // corner 2 dragged near (1996, 1213): x snaps to corner 1's x (the edge 1–2 square), y to 10 mm
  const s = snapOpeningCorner(o, 2, { x: 1996, y: 1213 }, { tolMm: 10 });
  assert.deepEqual(s.point, { x: 2000, y: 1210 });
  assert.deepEqual(s.guides.map((g) => [g.axis, g.value]), [['x', 2000]]);
  assert.deepEqual(s.edges.map((e) => Math.round(e.lengthMm)), [1210, Math.round(Math.hypot(2000, 210))]);
  // near both neighbours: both guides
  const t = snapOpeningCorner(o, 2, { x: 2007, y: 994 }, { tolMm: 10 });
  assert.deepEqual(t.point, { x: 2000, y: 1000 });
  assert.equal(t.guides.length, 2);
  // a given point (the stair's corner) when no corner is near
  assert.deepEqual(snapOpeningCorner(o, 2, { x: 2433, y: 1500 }, { tolMm: 10, points: [{ x: 2437.5, y: -50 }] }).point, { x: 2437.5, y: 1500 });
  // off every guide: 10 mm, no guide
  const u = snapOpeningCorner(o, 2, { x: 2433, y: 1557 }, { tolMm: 10 });
  assert.deepEqual([u.point, u.guides.length], [{ x: 2430, y: 1560 }, 0]);
  // the labels: the lengths, outside a CCW and a CW opening alike
  for (const poly of [o, [...o].reverse()]) {
    const labels = openingEdgeLabels(poly, 50);
    assert.deepEqual(labels.map((l) => Math.round(l.lengthMm)).sort(), [1000, 1000, 2000, 2000]);
    for (const l of labels) assert.ok(l.at.x < 0 || l.at.x > 2000 || l.at.y < 0 || l.at.y > 1000, `outside: ${JSON.stringify(l.at)}`);
    assert.ok(labels.every((l) => l.angleDeg >= -90 && l.angleDeg <= 90), 'readable');
  }
});

test('the plan in the opening mode writes every edge length; a dragged corner its guides and its edges highlighted', () => {
  const b = buildCladdingStair(createDefaultCladdingConfig());
  if (!b.slab?.opening?.length) return;
  const viewport = { x: -1000, y: -6000, width: 8000, height: 8000 };
  const plain = renderCladdingPlanSVG(b, { viewport, mode: 'select' });
  assert.ok(!/clad-opening-lengths/.test(plain));
  const svg = renderCladdingPlanSVG(b, { viewport, mode: 'opening', mmPerPx: 8 });
  const n = b.slab.opening.length;
  assert.equal((svg.match(/<text[^>]*>\d+ mm<\/text>/g) || []).length, n);
  const dragged = renderCladdingPlanSVG(b, { viewport, mode: 'opening', mmPerPx: 8, openingDrag: { vertex: 1, guides: [{ axis: 'x', value: 500 }] } });
  assert.equal((dragged.match(/fill="#d35400"[^>]*font-weight="700"/g) || []).length, 2, 'its two edges');
  assert.match(dragged, /stroke="#d35400" stroke-width="1" stroke-dasharray="6,4"/);
});
