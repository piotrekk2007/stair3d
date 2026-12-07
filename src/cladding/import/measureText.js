// „Rozpoznaj z wyceny” (user request 2026-12-07): the contractors bring their measurement written on a sheet — a short
// description of the stair, then the list of the elements to make, in the workshop's own order format („t x w x l -
// n szt. - typ”, as export/productionOrder.js prints it). This reads such a text into plain data, line by line, saying
// what each line was taken for — the lines it does not understand are kept and marked (the panel shows them red).
// Pure; no DOM. The mapping onto the module's config: import/measureImport.js.
//
// What it understands (case and diacritics optional, bullets / „<-- notes” ignored):
//   header      „Schody z podstopniami MDF, bieg 180 stopni w prawo, 5 zabiegów”, „wysokość 2800”, „wznios 185”
//   steps       „Stopnie proste, kr. R6, + kanał na podstopień” then „40x310x1070 - 5 szt. - P” (t × depth × length,
//               type P / L / CZ / PL = the visible / walled sides); the header's attributes go to its size lines
//   winders     „Stopnie zabiegowe 5 szt. wg szablonu”
//   landing     „Podest 40x1000x1070 - 1 szt.”
//   risers      „Podstopnie MDF czarne” then „16x185x1050 - 6 szt” (t × height × length)
//   exit nosing „Nosek na wyjściu 2000 mm”
//   posts       „Słupy dąb 3 szt. 70x70 mm”
//   handrail    „Poręcz 70x40 - dł. 2200 - 1 szt.”
//   balusters   „Tralki fi20 metal, czarne - 14 szt.”
//   skirting    „Listwa schodowa 11x70 - po lewej stronie przy ścianie” (thickness × height, the side / flight; „schodkowa”
//               / „skośna”) — user report 2026-12-07
//   balustrade  „Balustrada na 1 biegu: harfa od stopni do sufitu” (its flight / side / infill — harfa, tralki, szkło,
//               tralki z oczkiem), „Na drugim biegu poręcz na ścianie z prawej strony” (a wall handrail) — user report
//               2026-12-07

const fold = (s) =>
  String(s)
    .toLowerCase()
    .replace(/[ąàá]/g, 'a')
    .replace(/[ćč]/g, 'c')
    .replace(/[ęé]/g, 'e')
    .replace(/[łl]/g, 'l')
    .replace(/[ńñ]/g, 'n')
    .replace(/[óò]/g, 'o')
    .replace(/[śš]/g, 's')
    .replace(/[źżž]/g, 'z');
const num = (s) => Number(String(s).replace(',', '.'));
const DIMS = /(\d+(?:[.,]\d+)?)\s*[x×*]\s*(\d+(?:[.,]\d+)?)(?:\s*[x×*]\s*(\d+(?:[.,]\d+)?))?/i;
const COUNT = /(\d+)\s*(?:szt|sztuk|kpl|el)\b/;
const COLORS = [
  [/czarn/, 'black'],
  [/bial/, 'white'],
  [/antracyt/, 'anthracite'],
  [/szar/, 'grey'],
  [/orzech/, 'walnut'],
];
const colorOf = (f) => COLORS.find(([re]) => re.test(f))?.[1] ?? null;
export const COLOR_NAMES = Object.freeze({ black: 'czarny', white: 'biały', anthracite: 'antracyt', grey: 'szary', walnut: 'orzech' });

// a line's type token (P / L / CZ / PL), from the original text outside its sizes
function typeOf(raw) {
  const rest = raw.replace(DIMS, ' ');
  const all = [...rest.matchAll(/(?:^|[\s\-–—,;(])(PL|LP|CZ|L|P)(?=$|[\s.,;)\-–—])/g)];
  const t = all.at(-1)?.[1];
  return t === 'LP' ? 'PL' : t || null;
}
function countOf(f) {
  const m = f.match(COUNT);
  return m ? Number(m[1]) : null;
}
function dimsOf(raw) {
  const m = raw.match(DIMS);
  return m ? [num(m[1]), num(m[2]), m[3] !== undefined ? num(m[3]) : null] : null;
}
function profileOf(f) {
  const r = f.match(/\br\s*(\d+(?:[.,]\d+)?)/);
  if (r) return { kind: 'round', sizeMm: num(r[1]) };
  if (/polwal/.test(f)) return { kind: 'bullnose', sizeMm: null };
  const ch = f.match(/fazk\w*\s*(\d+)?/);
  if (ch) return { kind: 'chamfer', sizeMm: ch[1] ? Number(ch[1]) : null };
  if (/prost\w* krawedz|bez profil/.test(f)) return { kind: 'square', sizeMm: 0 };
  return null;
}
const grooveOf = (f) => /kanal|wpust|frez|rowek/.test(f);
// which flight a sentence is about (0-based; „na 1 biegu”, „bieg 2”, „drugi bieg”, „na drugim biegu”), null = not said
const ORDINALS = [['pierwsz', 0], ['drug', 1], ['trzec', 2], ['czwart', 3]];
function flightOf(f) {
  const n = f.match(/(\d+)\s*\.?\s*bieg/) || f.match(/bieg\w*\s*(?:nr\.?\s*)?(\d+)/);
  if (n) return Math.max(0, Number(n[1]) - 1);
  const o = f.match(/(pierwsz|drug|trzec|czwart)\w*\s+bieg/);
  return o ? ORDINALS.find(([w]) => w === o[1])[1] : null;
}
// which side a sentence names (walking up), null = not said
const sideOf = (f) => (/(?:^|[^a-z])praw/.test(f) ? 'right' : /(?:^|[^a-z])lew/.test(f) ? 'left' : null);
// the infill a sentence names, null = not said
function infillOf(f) {
  if (/harf/.test(f)) return 'harp';
  if (/oczk/.test(f)) return 'metal-loop';
  if (/szk|szyb/.test(f)) return /rotul|na boku|boczn/.test(f) ? 'glass-side' : 'glass-posts';
  if (/tralk/.test(f)) return 'balusters';
  return null;
}
export const INFILL_NAMES = Object.freeze({ harp: 'harfa', 'metal-loop': 'tralki metalowe z oczkiem', 'glass-side': 'szkło na boku', 'glass-posts': 'szkło między słupkami', balusters: 'tralki' });
const SIDE_NAMES = { left: 'z lewej', right: 'z prawej' };

/**
 * @param {string} text
 * @returns {{header: object, items: object[], risers: object[], riserInfo: object, exitNosing: object|null,
 *   posts: object|null, handrail: object|null, balusters: object|null, lines: {text, kind, what}[]}}
 *   items = the steps / winders / landings in walking order
 */
export function parseMeasureText(text) {
  const header = { turn: null, degrees: null, winders: null, risers: null, totalRiseMm: null, riseMm: null };
  const items = [];
  const risers = [];
  const riserInfo = { material: null, color: null };
  let exitNosing = null;
  let posts = null;
  let handrail = null;
  let balusters = null;
  const railings = []; // {flight, side, infill} — „balustrada na 1 biegu: harfa”
  const wallRails = []; // {flight, side} — „poręcz na ścianie”
  const skirting = []; // {thicknessMm, heightMm, side, flight, style, lengthM} — „listwa schodowa 11x70 po lewej”
  const lines = [];
  let section = null; // 'steps' | 'risers' | 'landing'
  let stepAttrs = { profile: null, groove: false };

  for (const original of String(text || '').split(/\r?\n/)) {
    const raw = original.replace(/<-+.*$/, '').replace(/^\s*[-*•–—·]+\s*/, '').trim();
    if (!raw) continue;
    const f = fold(raw);
    const dims = dimsOf(raw);
    const count = countOf(f);
    const say = (kind, what) => lines.push({ text: original.trim(), kind, what });

    // --- the stair's description
    // (a line about the whole stair: „Schody …”, or „bieg 180 w prawo …” — never a size line)
    const headerish = !dims && (/^schody\b/.test(f) || (/\bbieg\b/.test(f) && /180|90|prawo|lewo/.test(f)));
    if (headerish) {
      const parts = [];
      const deg = f.match(/(180|90)\s*(?:stopni|°|st\b)?/);
      if (deg) header.degrees = Number(deg[1]);
      const dir = /\bw?\s*prawo\b|prawosk|\bprawy\b|\bprawe\b/.test(f) ? 'right' : /\bw?\s*lewo\b|lewosk|\blewy\b|\blewe\b/.test(f) ? 'left' : null;
      if (dir) header.turn = header.degrees === 180 ? `u-${dir}` : dir;
      else if (header.degrees === 180) header.turn = 'u-right';
      const w = f.match(/(\d+)\s*zabieg/);
      if (w) header.winders = Number(w[1]);
      if (/bez podstop/.test(f)) header.risers = false;
      else if (/podstop/.test(f)) header.risers = true;
      if (/mdf/.test(f)) riserInfo.material = 'MDF';
      // („podstopnie MDF (czarne)” in the description)
      if (/podstop/.test(f) && colorOf(f)) riserInfo.color = colorOf(f);
      if (header.turn) parts.push(`skręt ${header.degrees === 180 ? '180°' : '90°'} w ${header.turn.endsWith('left') ? 'lewo' : 'prawo'}`);
      if (header.winders) parts.push(`${header.winders} zabiegów`);
      if (header.risers !== null) parts.push(header.risers ? `z podstopnicami${riserInfo.material ? ` ${riserInfo.material}` : ''}` : 'bez podstopnic');
      const h = f.match(/wysokos\w*\s*(?:calkowit\w*\s*)?(?:=|:)?\s*(\d{3,4})/);
      if (h) (header.totalRiseMm = Number(h[1])), parts.push(`wysokość ${h[1]} mm`);
      const r = f.match(/wznios\w*\s*(?:=|:)?\s*(\d{2,3})/);
      if (r) (header.riseMm = Number(r[1])), parts.push(`wznios ${r[1]} mm`);
      say(parts.length ? 'header' : 'note', parts.length ? `Opis schodów: ${parts.join(', ')}` : 'pominięte');
      continue;
    }
    const total = f.match(/^wysokos\w*\s*(?:calkowit\w*\s*)?(?:=|:)?\s*(\d{3,4})/);
    if (total) {
      header.totalRiseMm = Number(total[1]);
      say('header', `Wysokość całkowita ${total[1]} mm`);
      continue;
    }
    const rise = f.match(/^wznios\w*\s*(?:=|:)?\s*(\d{2,3})/);
    if (rise) {
      header.riseMm = Number(rise[1]);
      say('header', `Wznios ${rise[1]} mm`);
      continue;
    }

    // --- winders
    if (/zabieg/.test(f)) {
      const n = count ?? Number(f.match(/(\d+)/)?.[1] ?? 0);
      items.push({ kind: 'winders', count: n || header.winders || 3, templates: /szablon/.test(f), dims, type: typeOf(raw) });
      section = null;
      say('winders', `Zabiegi: ${n || header.winders || 3} szt.${/szablon/.test(f) ? ' (wg szablonów)' : ''}`);
      continue;
    }
    // --- risers: a line STARTING so („kanał na podstopień” is a tread's attribute)
    if (/^podstop/.test(f)) {
      if (/mdf/.test(f)) riserInfo.material = 'MDF';
      riserInfo.color = colorOf(f) ?? riserInfo.color;
      section = 'risers';
      if (dims) {
        risers.push({ thicknessMm: dims[0], heightMm: dims[1], lengthMm: dims[2], count: count ?? 1 });
        say('risers', `Podstopnice ${dims.filter(Boolean).join('×')} — ${count ?? 1} szt.`);
      } else say('risers', `Podstopnice${riserInfo.material ? ` ${riserInfo.material}` : ''}${riserInfo.color ? `, kolor: ${COLOR_NAMES[riserInfo.color]}` : ''}`);
      continue;
    }
    // --- the exit nosing
    if (/\bnos(ek|ki)\b/.test(f)) {
      const len = f.match(/(\d{3,5})\s*mm/) || f.match(/dl\.?\s*(\d{3,5})/) || f.match(/(\d{3,5})/);
      exitNosing = { lengthMm: dims?.[2] ?? (len ? Number(len[1]) : null), count: count ?? 1 };
      say('nosing', `Nosek na wyjściu${exitNosing.lengthMm ? ` ${exitNosing.lengthMm} mm` : ''}`);
      continue;
    }
    // --- the skirting board along a wall
    if (/listw/.test(f)) {
      const mb = f.match(/(\d+(?:[.,]\d+)?)\s*mb(?![a-z])/);
      // (the length in running metres, „6 mb”)
      const sk = { thicknessMm: dims?.[0] ?? null, heightMm: dims?.[1] ?? null, side: sideOf(f), flight: flightOf(f), style: /schodkow/.test(f) ? 'stepped' : /skosn|ukosn/.test(f) ? 'raked' : null, lengthM: mb ? num(mb[1]) : null };
      skirting.push(sk);
      say('skirting', `Listwa przyścienna${sk.thicknessMm ? ` ${sk.thicknessMm} × ${sk.heightMm}` : ''}${sk.flight !== null ? ` — bieg ${sk.flight + 1}` : ''}${sk.side ? `, ${SIDE_NAMES[sk.side]}` : ''}${sk.style ? `, ${sk.style === 'stepped' ? 'schodkowa' : 'skośna'}` : ''}${sk.lengthM ? `, ${sk.lengthM} mb` : ''}`);
      continue;
    }
    // --- a sentence about the balustrade on a flight (no sizes): a wall handrail, or the balustrade with its infill
    if (!dims && count === null && /porecz/.test(f) && /scian|przyscien/.test(f)) {
      const w = { flight: flightOf(f), side: sideOf(f) };
      wallRails.push(w);
      say('wallrail', `Poręcz przyścienna${w.flight !== null ? ` — bieg ${w.flight + 1}` : ''}${w.side ? `, ${SIDE_NAMES[w.side]}` : ''}`);
      continue;
    }
    if (!dims && count === null && /balustrad|harf/.test(f)) {
      const r = { flight: flightOf(f), side: sideOf(f), infill: infillOf(f) };
      railings.push(r);
      say('railing', `Balustrada${r.flight !== null ? ` — bieg ${r.flight + 1}` : ''}${r.side ? `, ${SIDE_NAMES[r.side]}` : ''}${r.infill ? `: ${INFILL_NAMES[r.infill]}` : ''}`);
      continue;
    }
    // --- the balustrade's elements
    if (/slup/.test(f)) {
      posts = { count: count ?? 1, sizeMm: dims?.[0] ?? null, material: /dab/.test(f) ? 'dąb' : null };
      say('posts', `Słupy: ${posts.count} szt.${posts.sizeMm ? `, ${posts.sizeMm} × ${dims[1] ?? posts.sizeMm} mm` : ''}`);
      continue;
    }
    if (/porecz/.test(f)) {
      const len = f.match(/dl\.?\s*(\d{3,5})/) || f.match(/(\d{3,5})\s*mm/);
      handrail = { widthMm: dims?.[0] ?? null, heightMm: dims?.[1] ?? null, lengthMm: len ? Number(len[1]) : dims?.[2] ?? null, count: count ?? 1 };
      say('handrail', `Poręcz${handrail.widthMm ? ` ${handrail.widthMm} × ${handrail.heightMm}` : ''}${handrail.lengthMm ? `, dł. ${handrail.lengthMm} mm` : ''} — ${handrail.count} szt.`);
      continue;
    }
    if (/tralk/.test(f)) {
      const fi = f.match(/(?:fi|ø|φ|o)\s*(\d{1,3})/i) || raw.match(/[Øø∅φ]\s*(\d{1,3})/);
      balusters = { count: count ?? null, sizeMm: fi ? Number(fi[1]) : dims?.[0] ?? null, shape: fi ? 'round' : 'square', metal: /metal|stal|rurk/.test(f), color: colorOf(f) };
      say('balusters', `Tralki: ${balusters.count ?? '?'} szt., ${balusters.shape === 'round' ? 'Ø' : ''}${balusters.sizeMm ?? '?'} mm${balusters.metal ? ', metal' : ''}${balusters.color ? `, ${COLOR_NAMES[balusters.color]}` : ''}`);
      continue;
    }
    // --- a landing
    if (/podest/.test(f)) {
      section = 'landing';
      items.push({ kind: 'landing', thicknessMm: dims?.[0] ?? null, depthMm: dims?.[1] ?? null, lengthMm: dims?.[2] ?? null, type: typeOf(raw) });
      say('landing', `Podest${dims ? ` ${dims.filter(Boolean).join('×')}` : ''}`);
      continue;
    }
    // --- the straight steps: a header with its attributes, its size lines
    if (/stopn|trep/.test(f)) {
      section = 'steps';
      stepAttrs = { profile: profileOf(f), groove: grooveOf(f) };
      if (dims && dims[2]) {
        items.push({ kind: 'steps', thicknessMm: dims[0], depthMm: dims[1], lengthMm: dims[2], count: count ?? 1, type: typeOf(raw), ...stepAttrs });
        say('steps', `Stopnie proste ${dims.join('×')} — ${count ?? 1} szt.${typeOf(raw) ? ` — ${typeOf(raw)}` : ''}`);
      } else say('steps', `Stopnie proste${stepAttrs.profile ? `, krawędź ${stepAttrs.profile.kind === 'round' ? `R${stepAttrs.profile.sizeMm}` : stepAttrs.profile.kind}` : ''}${stepAttrs.groove ? ', kanał na podstopnicę' : ''}`);
      continue;
    }
    // --- a size line under the last header
    if (dims && dims[2] && section === 'steps') {
      items.push({ kind: 'steps', thicknessMm: dims[0], depthMm: dims[1], lengthMm: dims[2], count: count ?? 1, type: typeOf(raw), ...stepAttrs });
      say('steps', `Stopnie proste ${dims.join('×')} — ${count ?? 1} szt.${typeOf(raw) ? ` — ${typeOf(raw)}` : ''}`);
      continue;
    }
    if (dims && section === 'risers') {
      risers.push({ thicknessMm: dims[0], heightMm: dims[1], lengthMm: dims[2], count: count ?? 1 });
      say('risers', `Podstopnice ${dims.filter(Boolean).join('×')} — ${count ?? 1} szt.`);
      continue;
    }
    say('unknown', 'nie rozpoznano');
  }
  return { header, items, risers, riserInfo, exitNosing, posts, handrail, balusters, railings, wallRails, skirting, lines };
}
