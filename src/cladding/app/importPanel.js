// „📋 Rozpoznaj z wyceny” (DOM; user request 2026-12-07): the contractor's measurement pasted as text → what each line
// was read as (import/measureText.js; the ones not understood in red) → „Wstaw do projektu” lays it onto the project
// (import/measureImport.js — undoable as any edit) → the sheet compared with the model (the stair in 3D, the quote from
// the model; what differs from the sheet is marked). The pasted text stays for this session.

import { parseMeasureText } from '../import/measureText.js';
import { importMeasure, compareWithSheet } from '../import/measureImport.js';
import { escapeHtml as esc } from '../../util/format.js';

const EXAMPLE = `Schody z podstopniami MDF, bieg 180 stopni w prawo, 5 zabiegów.
Stopnie proste, kr. R6, + kanał na podstopień
40x310x1070 - 5 szt. - P
Stopnie zabiegowe 5 szt. wg szablonu
Stopnie proste, kr. R6 + kanał na podstopnie
40x310x1050 - 6 szt - CZ
Podstopnie MDF czarne
16x185x1050 - 6 szt
16x200x1030 - 6 szt.
Nosek na wyjściu 2000 mm
Słupy dąb 3 szt. 70x70 mm
Poręcz 70x40 - dł. 2200 - 1 szt.
Tralki fi20 metal, czarne - 14 szt.`;
const KIND_LABELS = { header: 'opis', steps: 'stopnie', winders: 'zabiegi', landing: 'podest', risers: 'podstopnice', nosing: 'nosek', posts: 'słupy', handrail: 'poręcz', balusters: 'tralki', railing: 'balustrada', wallrail: 'poręcz przyścienna', skirting: 'listwa', note: 'pominięte', unknown: '?' };

/**
 * @param {{getConfig: () => object, getBuilt: () => object|null, onApply: (r: {config, appearance}) => void}} o
 */
export function createImportPanel({ getConfig, getBuilt, onApply }) {
  const panel = document.createElement('div');
  panel.className = 'clad-import';
  panel.hidden = true;
  document.body.appendChild(panel);
  let text = '';
  let result = null; // importMeasure(...) of the text as it is now
  let applied = null; // the sheet put into the project (its comparison is shown)

  function render() {
    const parsed = text.trim() ? parseMeasureText(text) : null;
    const lines = parsed
      ? `<table class="clad-table clad-import-lines"><tbody>${parsed.lines.map((l) => `<tr class="${l.kind === 'unknown' ? 'bad' : l.kind === 'note' ? 'muted' : ''}"><td>${esc(KIND_LABELS[l.kind] || l.kind)}</td><td>${esc(l.what)}<div class="clad-dims">${esc(l.text)}</div></td></tr>`).join('')}</tbody></table>`
      : '';
    const unknown = parsed ? parsed.lines.filter((l) => l.kind === 'unknown').length : 0;
    const notes = result?.notes?.length ? `<div class="clad-import-notes"><b>Założenia</b>${result.notes.map((n) => `<div>• ${esc(n)}</div>`).join('')}</div>` : '';
    const error = result?.error ? `<div class="clad-finding error">${esc(result.error)}</div>` : '';
    const built = applied ? getBuilt() : null;
    const compare = applied && built
      ? `<div class="clad-subhead">Porównanie z kartką (po wstawieniu)</div><table class="clad-table clad-import-compare"><thead><tr><th></th><th>kartka</th><th>model</th></tr></thead><tbody>${compareWithSheet(applied, built)
          .map((r) => `<tr class="${r.ok ? '' : 'bad'}"><td>${r.ok ? '✓' : '≠'} ${esc(r.label)}</td><td>${esc(r.sheet)}</td><td>${esc(r.model)}</td></tr>`)
          .join('')}</tbody></table><div class="clad-hint">Wycena liczy się z modelu (zakładka „Kosztorys”). Gdzie model różni się od kartki (≠), popraw go na planie (np. słupy, odcinki balustrady, nosek) albo dopisz pozycję własną w kosztorysie.</div>`
      : '';
    panel.innerHTML = `
      <div class="clad-import-head"><b>📋 Rozpoznaj z wyceny</b><button type="button" data-imp="close" title="Zamknij">✕</button></div>
      <div class="clad-hint">Wklej pomiar z kartki: najpierw opis schodów, potem elementy w kolejności wchodzenia — wymiary <b>grubość x szerokość x długość - ilość szt. - typ</b> (P / L / CZ / PL). <button type="button" data-imp="example" class="clad-link">Wstaw przykład</button></div>
      <textarea data-imp-text rows="12" placeholder="Schody z podstopniami MDF, bieg 180 stopni w prawo, 5 zabiegów…">${esc(text)}</textarea>
      <div class="clad-actions"><button type="button" data-imp="read">Rozpoznaj</button>${result && !result.error ? `<button type="button" class="clad-primary" data-imp="apply" title="Zastępuje biegi, ściany i balustradę projektu tym z kartki — można cofnąć (↶ Cofnij)">Wstaw do projektu</button>` : ''}${unknown ? `<span class="clad-import-bad">${unknown} lin. nierozpoznanych</span>` : ''}</div>
      ${error}${lines}${notes}${compare}`;
  }

  panel.addEventListener('input', (e) => {
    if (e.target.matches('[data-imp-text]')) {
      text = e.target.value;
      result = null;
    }
  });
  panel.addEventListener('click', (e) => {
    const act = e.target.closest('[data-imp]')?.dataset.imp;
    if (!act) return;
    if (act === 'close') panel.hidden = true;
    else if (act === 'example') {
      text = EXAMPLE;
      result = null;
      render();
    } else if (act === 'read') {
      result = importMeasure(parseMeasureText(text), getConfig());
      render();
    } else if (act === 'apply' && result && !result.error) {
      onApply(result);
      applied = result.sheet;
      render();
    }
  });
  return {
    open() {
      panel.hidden = false;
      render();
    },
    toggle() {
      if (panel.hidden) this.open();
      else panel.hidden = true;
    },
    /** Redraws the comparison after the project changed (the panel open). */
    refresh() {
      if (!panel.hidden && applied) render();
    },
  };
}
