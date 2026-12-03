// User requests 2026-12-03 (the concrete module): plain posts priced from the post table and named „Słupy”, decorative
// ones only when ticked at their own price per piece; a balustrade's ends dragged on the plan (shorter / longer, the
// stair and the antresola); the production order's „stopnie zabiegowe wg szablonów” as an option.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createDefaultCladdingConfig, sanitizeCladdingConfig } from '../schema.js';
import { buildCladdingStair } from '../buildCladdingStair.js';
import { buildCladdingQuote } from '../quote/claddingQuote.js';
import { createDefaultQuoteSettings } from '../quote/labour.js';
import { buildProductionOrder } from '../export/productionOrder.js';
import { RAILING_MIN_SECTION_MM } from '../balustradeModel.js';

const stair = (patch = {}) =>
  sanitizeCladdingConfig({
    ...createDefaultCladdingConfig(),
    sequence: [{ kind: 'steps', count: 9, riseMm: 180, goingMm: 280, widthMm: 1000 }],
    railingSides: { 0: { right: true } },
    ...patch,
  });
const settingsWithPostTable = () => {
  const s = createDefaultQuoteSettings();
  s.boardPricing = { ...(s.boardPricing || {}), postPrices: [{ sectionMm: 100, price: 150, unit: 'szt' }] };
  return s;
};

test('posts: plain from the post table („Słupy”), decorative only when ticked — at the price typed for the job', () => {
  const plain = buildCladdingQuote(buildCladdingStair(stair({ postSizeMm: 70 })), settingsWithPostTable()).lines.find((l) => l.id.endsWith('-posts'));
  assert.match(plain.name, /^Słupy — /);
  assert.doesNotMatch(plain.name, /ozdobne/);
  assert.equal(plain.material.value, 2 * 150, 'two end posts from the table');
  const deco = buildCladdingQuote(buildCladdingStair(stair({ postSizeMm: 70, postDecorative: true, postDecorativePriceNet: 480 })), settingsWithPostTable()).lines.find((l) => l.id.endsWith('-posts'));
  assert.match(deco.name, /^Słupy ozdobne/);
  assert.equal(deco.material.value, 2 * 480);
  // ticked with no price yet: unpriced (flagged), never the table's price
  const noPrice = buildCladdingQuote(buildCladdingStair(stair({ postDecorative: true })), settingsWithPostTable()).lines.find((l) => l.id.endsWith('-posts'));
  assert.equal(noPrice.material.value, null);
  assert.equal(sanitizeCladdingConfig({ ...stair(), postDecorative: 'yes' }).postDecorative, false);
});

test('a stair balustrade\'s ends dragged: shorter at its start, longer at its end (within the flight side)', () => {
  const base = buildCladdingStair(stair({ railingRangeSides: { 0: { right: [{ from: 2, to: 7 }] } } })).balustrade.sections[0];
  const id = base.id;
  assert.ok(base.ends && base.axis && base.base, 'the plan\'s handles');
  const edited = buildCladdingStair(stair({ railingRangeSides: { 0: { right: [{ from: 2, to: 7 }] } }, railingEndEdits: { [id]: { fromMm: 140, toMm: -280 } } })).balustrade.sections[0];
  assert.ok(Math.abs(edited.s0 - (base.s0 + 140)) < 1e-6, 'start 140 mm later');
  assert.ok(Math.abs(edited.s1 - (base.s1 + 280)) < 1e-6, 'end one going further, onto step 8');
  assert.ok(edited.lengthMm > base.lengthMm, 'the handrail longer in all');
  // the end posts moved with the ends
  assert.ok(edited.posts[0].s > base.posts[0].s + 100);
  assert.ok(edited.posts.at(-1).s > base.posts.at(-1).s + 200);
  // never past the side's own ends, never shorter than the minimum
  const far = buildCladdingStair(stair({ railingEndEdits: { 'railing-0-right': { fromMm: -5000, toMm: -5000 } } })).balustrade.sections[0];
  const whole = buildCladdingStair(stair()).balustrade.sections[0];
  assert.ok(Math.abs(far.s0 - whole.s0) < 1e-6 && Math.abs(far.s1 - whole.s1) < 1e-6);
  const tiny = buildCladdingStair(stair({ railingEndEdits: { 'railing-0-right': { fromMm: 1200, toMm: 1300 } } })).balustrade.sections[0];
  assert.ok(tiny.s1 - tiny.s0 >= RAILING_MIN_SECTION_MM - 1e-6);
});

test('the antresola\'s balustrade shortened at its ends; the order\'s „wg szablonów” on the winders as an option', () => {
  const cfg = (patch) =>
    stair({
      sequence: [
        { kind: 'steps', count: 3, riseMm: 180, goingMm: 280, widthMm: 1000 },
        { kind: 'winders', count: 3, riseMm: 180, turn: 'right' },
        { kind: 'steps', count: 8, riseMm: 180, goingMm: 280, widthMm: 1000 },
      ],
      railingSides: {},
      railingAntresola: true,
      ...patch,
    });
  const a = buildCladdingStair(cfg()).balustrade.sections.find((s) => s.kind === 'antresola');
  assert.ok(a?.ends, 'an open antresola line has ends');
  const b = buildCladdingStair(cfg({ railingEndEdits: { [a.id]: { fromMm: 300 } } })).balustrade.sections.find((s) => s.kind === 'antresola');
  assert.ok(Math.abs(b.s0 - (a.s0 + 300)) < 1e-6);
  assert.ok(Math.abs(b.posts[0].s - (a.posts[0].s + 300)) < 1e-6, 'its end post with it');
  // the order: the winders' group says „wg szablonów”, in bold — unless switched off
  const on = buildProductionOrder(buildCladdingStair(cfg()), createDefaultQuoteSettings()).groups.find((g) => g.title.startsWith('Stopnie zabiegowe'));
  assert.equal(on.note, 'Stopnie zabiegowe wg szablonów');
  assert.equal(on.strong, true);
  const off = buildProductionOrder(buildCladdingStair(cfg({ orderWindersFromTemplates: false })), createDefaultQuoteSettings()).groups.find((g) => g.title.startsWith('Stopnie zabiegowe'));
  assert.equal(off.note, undefined);
});
