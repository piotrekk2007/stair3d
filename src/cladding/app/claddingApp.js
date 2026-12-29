// The tab "Schody na beton" (docs/architecture/CONCRETE_CLADDING_MODULE.md): its own toolbar, panel, plan, 3D view,
// finished-heights table and step editor — all on the module's own state (`config` of src/cladding/schema.js). The
// self-supporting app knows nothing of it beyond mounting it (main.js hook).

import * as THREE from 'three';
import GUI from 'lil-gui';
import './cladding.css';
import { skirtedSide } from '../schema.js';
import { createDefaultCladdingConfig, sanitizeCladdingConfig, LANDING_TURNS, LANDING_TURN_LABELS, WINDER_TURN_LABELS, WALL_TYPE_LABELS } from '../schema.js';
import { buildCladdingStair } from '../buildCladdingStair.js';
import { expandSequence, signedOnZoneLine } from '../concreteModel.js';
import { winderSchemeSVG, schemeNumber } from '../winderScheme.js';
import { renderCladdingStair, setCladdingAppearance, roomPartVisible } from '../claddingRenderer.js';
import { defaultAppearance, sanitizeAppearance, COLOR_PRESETS, FINISHES, FINISH_LABELS_PL, METAL_PRESETS, finishKey } from '../../scene/appearance.js';
import { renderCladdingPlanSVG, claddingPlanBounds, claddingMeasureRefs } from '../claddingPlanRenderer.js';
import { snapMeasurePoint } from '../../plan2d/planMeasure.js';
import { createMeasureTool } from '../../scene/measureTool.js';
import { createPersonTool } from '../../scene/personTool.js';
import { claddingProjectToFile, parseCladdingProjectFile } from '../projectFile.js';
import { claddingAsFloor } from '../floorStair.js';
import { sNearest, RAILING_INFILLS, GLASS_TINTS, endPostOnFloorMm } from '../balustradeModel.js';
import { buildCladdingQuote } from '../quote/claddingQuote.js';
import { createDefaultQuoteSettings, sanitizeQuoteSettings, UNIT_LABELS, LABOUR_UNITS, claddingPricesOf, applyCladdingPrices, EXTRA_ELEMENT_UNITS } from '../quote/labour.js';
import { createDefaultBoardPricing } from '../../takeoff/boardPricing.js';
import { EDGE_PROFILE_LABELS } from '../starterProfile.js';
import { TREAD_SIDE_TYPES } from '../claddingModel.js';
import { wallListOf, wallCells, wallRange, toggleWallCell, newWall, moveWallEnd, sideSAt } from '../wallEdits.js';
import { WALL_TYPES, POST_CAP_LABELS, LOOP_COLORS, railingRangesOf } from '../schema.js';
import { applyPriceListFile, priceListToFile } from '../../takeoff/priceListFile.js';
import { buildOfferHTML } from '../../offer/offerDocument.js';
import { buildModernOfferHTML, HERO_BACKGROUND, HERO_FULL_MM, HERO_BOX_MM } from '../../offer/offerDocumentModern.js';
import { fitViewToBox } from '../../scene/offerFraming.js';
import { printHtml } from '../../app/printHtml.js';
import { createDefaultCladdingOffer, sanitizeCladdingOffer, buildCladdingOffer, claddingFacts, claddingOfferFacts, offerNotes, extraElementsNote, claddingAiAbsent, buildEstimateHTML, suggestOfferNumber, OFFER_MODES, mergeQuotes, quoteFromOfferLines } from '../quote/claddingOffer.js';
import { claddingFloorOfferPart } from '../floorOffer.js';
import { createScene } from '../../scene/sceneSetup.js';
import { fitToBounds, zoomAt, panBy } from '../../plan2d/viewport.js';
import { createHistory, commit, undo, redo, canUndo, canRedo } from '../../history/modelHistory.js';
import { escapeHtml } from '../../util/format.js';
import { buildCladdingDXF } from '../export/claddingDxf.js';
import { buildCutList, cutListToCSV } from '../export/cutList.js';
import { buildProductionOrder, productionOrderHTML } from '../export/productionOrder.js';
import { trimNoseWidthMm, trimBoardDepthMm } from '../openingTrimModel.js';
import { OMEGA_DEFAULTS } from '../../geometry/omegaHandrail.js';
import { snapOpeningCorner } from '../openingEdit.js';
import { claddingClientScene, claddingClientFacts } from '../export/clientModel.js';
import { sceneToGLB, sceneToUSDZ, arrayBufferToBase64, clientViewerHTML } from '../../export/clientModelExport.js';
import { claddingExportRoot, buildCladdingOBJ, buildCladdingDAE } from '../export/claddingMeshExport.js';
import { downloadTextFile } from '../../export/downloadTextFile.js';
import { createPresentationLogo, savePresentationSnapshot } from '../../app/presentation.js';
import { createAiRenderPanel } from '../../app/aiRenderPanel.js';
import { createAiOfferTextPanel } from '../../app/aiOfferTextPanel.js';
import { createImportPanel } from './importPanel.js';
import { createOfferFramesPanel } from '../../app/offerFramesPanel.js';
import { LOGO_CORNERS, LOGO_SIZE_PCT } from '../../scene/presentationImage.js';

const r0 = (n) => (Number.isFinite(n) ? Math.round(n) : '');

/**
 * @param {HTMLElement} rootEl
 * @param {{linkFloor?: Function, readFloorFile?: Function, priceLinkedStair?: Function}} host  from the app shell (main.js):
 *   the shared check of a linked floor (the other floor built, placed, the headroom checked — geometry/referenceStair.js),
 *   the reading of a floor file of either kind (without them the floor link is not offered), and the pricing of a
 *   linked SELF-SUPPORTING floor for this offer (app/linkedFloorOffer.js — the module never imports the engine)
 */
export function mountCladdingApp(rootEl, host = {}) {
  const state = { config: createDefaultCladdingConfig(), projectName: '', notes: '', selected: null, view: 'plan', built: null, quote: createDefaultQuoteSettings(), offer: createDefaultCladdingOffer(), appearance: defaultAppearance(), pane: 'measure' };
  let history = createHistory(state.config);
  let active = false;

  rootEl.innerHTML = `
    <div class="clad-app">
      <div class="clad-bar">
        <strong class="clad-title">Schody na beton</strong>
        <input class="clad-name" type="text" placeholder="Nazwa projektu" maxlength="80" />
        <button type="button" data-act="new">Nowy</button>
        <button type="button" data-act="save">Zapisz</button>
        <button type="button" data-act="load">Wczytaj</button>
        <button type="button" data-act="import-sheet" title="Wklej pomiar z kartki (opis schodów + lista elementów: grubość x szerokość x długość - ilość - typ) — program rozpozna stopnie, zabiegi, podstopnice, balustradę i zbuduje z nich schody do wizualizacji i wyceny">📋 Rozpoznaj z wyceny</button>
        <span class="clad-sep"></span>
        <button type="button" data-act="dxf" title="Wszystkie elementy schodów drewnianych płasko 1:1 (mm): stopnie, podesty, noski, podstopnice, listwy, wangi obiciowe, szyby — z kodami i wymiarami">⬇ DXF 1:1</button>
        <button type="button" data-act="dae" title="Model 3D schodów drewnianych dla SketchUpa (COLLADA, mm) — grupy Stopnie / Podstopnice / Listwy i wangi / Balustrada / Beton">⬇ DAE</button>
        <button type="button" data-act="cutlist" title="Lista formatek dla warsztatu (CSV dla Excela): kod, element, ilość, wymiary formatki, grubość, materiał, uwagi — te same kody co w DXF">⬇ Formatki CSV</button>
        <button type="button" data-act="order" title="Zamówienie na produkcję (PDF): elementy z krawędziami i rysunkami profili, wymiary grubość x szerokość x długość, typ L / P / CZ / PL, ilości — duża czcionka">🏭 Zamówienie PDF</button>
        <button type="button" data-act="obj" title="Model 3D schodów drewnianych z betonem (OBJ, mm — przy imporcie ustaw milimetry); grupy jak w DAE">⬇ OBJ</button>
        <span class="clad-meta"></span>
        <span class="clad-sep"></span>
        <button type="button" data-act="undo" title="Cofnij (Ctrl+Z)">↶ Cofnij</button>
        <button type="button" data-act="redo" title="Ponów (Ctrl+Y)">↷ Ponów</button>
        <span class="clad-spacer"></span>
        <button type="button" data-act="present" title="Czysty widok 3D dla klienta: bez paneli i siatki, logo firmy, „Zapisz zdjęcie” (Esc — koniec)">🎬 Prezentacja</button>
        <div class="clad-views">
          <button type="button" data-view="plan" class="active">Plan 2D</button>
          <button type="button" data-view="3d">Widok 3D</button>
        </div>
      </div>
      <aside class="clad-left">
        <section class="clad-box">
          <h3>Stopnie — pomiar betonu</h3>
          <div class="clad-hint">W kolejności wchodzenia. Wymiary surowego betonu: wysokość (od stopnia niżej), głębokość, szerokość [mm].</div>
          <div class="clad-seq"></div>
          <div class="clad-actions">
            <button type="button" data-add="steps">+ Stopnie proste</button>
            <button type="button" data-add="landing">+ Podest</button>
            <button type="button" data-add="winders">+ Zabiegi</button>
          </div>
          <label class="clad-field">Ostatnia wysokość do stropu [mm] <input type="number" class="clad-exit" placeholder="jak ostatni stopień" /></label>
        </section>
        <section class="clad-box"><h3>Ściany przy biegach</h3><div class="clad-walls"></div></section>
        <section class="clad-box"><h3>Listwy, wangi obiciowe, balustrada</h3><div class="clad-sides"></div><div class="clad-wall-rails"></div></section>
        <section class="clad-box clad-floor-box"><h3>Piętro wyżej / niżej</h3><div class="clad-floor"></div></section>
        <section class="clad-box clad-gui"><h3>Wykończenie</h3></section>
        <section class="clad-box"><h3>Kolory i wykończenie (prezentacja)</h3><div class="clad-colors"></div></section>
      </aside>
      <main class="clad-main">
        <div class="clad-plan"></div>
        <div class="clad-plan-modes"><button type="button" data-plan-mode="select" class="active" title="Wybór stopnia, krawędzie zabiegów">Wybór</button><button type="button" data-plan-mode="posts" title="Klik na linii balustrady = dodaj słup, klik na słupie = usuń, klik na przerywanym = przywróć">▮ Słupy</button><button type="button" data-plan-mode="opening" title="Przeciągnij narożnik otworu, klik na kwadracie = nowy narożnik, prawy klik = usuń narożnik, klik na krawędzi = balustrada antresoli tak / nie">▭ Otwór i antresola</button><button type="button" data-plan-mode="trim" title="Fajka (obróbka otworu / antresoli): klik na krawędzi otworu = fajka tak / nie">▬ Fajka</button><button type="button" data-plan-mode="walls" title="Klik na boku stopnia = ściana przy tym stopniu tak / nie, prawy klik = inny typ ściany">▥ Ściany</button><button type="button" data-plan-mode="measure" title="Dwa kliknięcia = wymiar (przyciąga do narożników betonu, stopni, ścian, otworu, słupów); prawy klik = usuń ostatni, Esc = przerwij">📏 Miarka</button></div>
        <details class="clad-3d-layers" hidden><summary>Warstwy</summary><div class="clad-3d-layer-list"></div></details>
        <div class="clad-3d-tools" hidden><button type="button" data-measure3d="toggle" title="Dwa kliknięcia na modelu = wymiar: odległość, różnica wysokości, w poziomie (przyciąga do narożników i krawędzi)">📏 Miarka</button><button type="button" data-measure3d="clear" title="Usuń wszystkie wymiary">Wyczyść</button><button type="button" data-person="toggle" title="Postać 180 cm dla pokazania skali: kliknij miejsce na stopniu, podeście, stropie albo podłodze. Postawioną postać można przeciągnąć myszą.">🧍 Postać 180 cm</button><button type="button" data-person="turn" title="Obróć ostatnio klikniętą postać o 45°" hidden>↻ Obróć</button><button type="button" data-person="remove" title="Usuń ostatnio klikniętą postać" hidden>Usuń postać</button></div>
        <div class="clad-3d" hidden></div>
        <div class="clad-present-bar">
          <button type="button" data-present="photo" title="Widok 3D w podwójnej rozdzielczości z logo — plik PNG">📷 Zapisz zdjęcie</button>
          <button type="button" data-present="ai" title="Kadr z widoku → realistyczny obraz z AI (Gemini) do oferty nowoczesnej — test">✨ Obraz AI do oferty</button>
          <button type="button" data-present="frames" title="Kadry z widoku 3D do oferty: galeria na osobnej stronie (do 6) albo obraz po lewej">🖼 Kadry do oferty</button>
          <label title="Strop nad schodami"><input type="checkbox" data-present="slab" /> Strop</label>
          <label title="Ściany przy schodach"><input type="checkbox" data-present="walls" checked /> Ściany</label>
          <span class="clad-sep"></span>
          <button type="button" data-present="logo" title="Logo firmy na ekranie i na zdjęciach (to samo co w schodach samonośnych — zapamiętane w tej przeglądarce)">Logo…</button>
          <select data-present="corner" title="Róg logo">${LOGO_CORNERS.map((c) => `<option value="${c.id}">${c.label}</option>`).join('')}</select>
          <input type="range" data-present="size" min="${LOGO_SIZE_PCT.min}" max="${LOGO_SIZE_PCT.max}" step="1" title="Wielkość logo [% szerokości]" />
          <button type="button" data-present="logo-remove" title="Usuń logo">✕ logo</button>
          <span class="clad-present-status"></span>
          <span class="clad-spacer"></span>
          <button type="button" data-present="exit" title="Koniec prezentacji (Esc)">✕ Zakończ</button>
          <input type="file" accept="image/*" data-present="logo-file" hidden />
        </div>
      </main>
      <aside class="clad-right">
        <nav class="clad-tabs"><button type="button" data-pane="measure" class="active">Pomiar</button><button type="button" data-pane="quote">Kosztorys</button><button type="button" data-pane="offer">Oferta</button></nav>
        <div class="clad-pane" data-pane-body="measure">
          <section class="clad-box clad-step"></section>
          <section class="clad-box"><h3>Wysokości po wykończeniu</h3><div class="clad-heights"></div></section>
          <section class="clad-box"><h3>Uwagi</h3><div class="clad-findings"></div></section>
        </div>
        <div class="clad-pane" data-pane-body="quote" hidden>
          <section class="clad-box"><h3>Kosztorys</h3><div class="clad-quote"></div></section>
          <section class="clad-box"><h3>Elementy dodatkowe (poza modelem)</h3><div class="clad-extra-elements"></div></section>
          <section class="clad-box"><h3>Cennik robocizny i materiałów</h3><div class="clad-rates"></div></section>
        </div>
        <div class="clad-pane" data-pane-body="offer" hidden>
          <section class="clad-box"><h3>Oferta dla klienta</h3><div class="clad-offer"></div></section>
          <section class="clad-box"><h3>Dane firmy (w tej przeglądarce)</h3><div class="clad-company"></div></section>
        </div>
      </aside>
    </div>
    <input type="file" accept=".json,application/json" class="clad-file" hidden />
    <input type="file" accept=".json,application/json" class="clad-floor-file" hidden />
    <input type="file" accept=".json,application/json" class="clad-pricelist-file" hidden />
    <input type="file" accept=".json,application/json" class="clad-pricelist-all-file" hidden />
  `;
  const $ = (sel) => rootEl.querySelector(sel);
  // („📋 Rozpoznaj z wyceny” — made further down; rebuild() refreshes its comparison)
  let importPanel = null;
  const seqEl = $('.clad-seq');
  const planEl = $('.clad-plan');
  const view3dEl = $('.clad-3d');
  const fileInput = $('.clad-file');
  const nameInput = $('.clad-name');

  // --- history -------------------------------------------------------------------------------------------------
  function commitHistory() {
    commit(history, state.config);
    syncHistoryButtons();
  }
  function restore(snapshot) {
    if (!snapshot) return;
    state.config = sanitizeCladdingConfig(snapshot);
    refreshAll();
    syncHistoryButtons();
  }
  function syncHistoryButtons() {
    $('[data-act="undo"]').disabled = !canUndo(history);
    $('[data-act="redo"]').disabled = !canRedo(history);
  }

  // --- edits ---------------------------------------------------------------------------------------------------
  function change(mutator, { record = true } = {}) {
    mutator(state.config);
    state.config = sanitizeCladdingConfig(state.config);
    rebuild();
    if (record) commitHistory();
  }

  // --- the sequence editor -------------------------------------------------------------------------------------
  const numIn = (i, field, value, title, placeholder = '') => `<input type="number" data-i="${i}" data-f="${field}" value="${value ?? ''}" title="${title}" placeholder="${placeholder}" />`;
  // a winder zone: its count, rise, turn, the sizes of the stairwell and its division (A — from the zone start to the wall corner, B — from
  // the wall corner to the zone end; empty = automatic) and, folded, the edges measured from the corners
  const openEdges = new Set();
  // how a group was measured: the raw concrete or the finished elements (the concrete derived — buildCladdingStair.js
  // concreteFromFinished)
  const measuredSel = (g, i) => `<select data-i="${i}" data-f="measured" class="clad-measured" title="Wymiary betonu — albo gotowych stopni / podestów / zabiegów (beton wyliczony: głębokość bez noska, szerokość bez nosków bocznych, wysokość bez grubości drewna; przy zabiegach krawędzie = gdzie nosek gotowego stopnia dochodzi do ściany / duszy)"><option value="concrete" ${g.measured !== 'finished' ? 'selected' : ''}>beton</option><option value="finished" ${g.measured === 'finished' ? 'selected' : ''}>gotowe</option></select>`;
  // a 180° zone's edge end: stored as the position along the wall / the dusza from the zone start, shown from the
  // nearest corner — before the 1st (in), past the 1st (end: the end wall / the dusza between the flights), past the
  // 2nd (out)
  const HALF_SEGMENTS = {
    outer: { in: 'ściana wejściowa (do 1. narożnika)', end: 'ściana czołowa (od 1. narożnika)', out: 'ściana powrotna (od 2. narożnika)' },
    inner: { in: 'dusza wejściowa (do 1. narożnika)', end: 'między biegami (od 1. narożnika)', out: 'dusza powrotna (od 2. narożnika)' },
  };
  const halfCorners = (zone, end) => (end === 'outer' ? zone.outerCornersMm : zone.innerCornersMm);
  const halfToSegment = (s, [c1, c2]) => (s <= c1 + 1e-6 ? { seg: 'in', mm: c1 - s } : s <= c2 + 1e-6 ? { seg: 'end', mm: s - c1 } : { seg: 'out', mm: s - c2 });
  const halfFromSegment = (seg, mm, [c1, c2]) => (seg === 'in' ? c1 - mm : seg === 'end' ? c1 + mm : c2 + mm);
  // a zone's sizes (user request 2026-12-28): the scheme with every size numbered where it is measured, then the fields
  // named the same — the stairwell first, the point the winders turn round next; empty = automatic (the placeholder)
  const winderScheme = (zone) => `<div class="clad-winder-scheme-box">${winderSchemeSVG(zone)}</div>`;
  const sizeField = (i, g, n, label, field, auto, title) => `<label title="${title}"><b>${schemeNumber(n - 1)}</b> ${label} ${numIn(i, field, g[field], `${title} [mm]`, r0(auto))}</label>`;
  const sizeRow = (name, cells) => `<div class="clad-row clad-winders-sizes"><span class="clad-size-name">${name}</span>${cells.join('')}</div>`;
  const walklineRow = (g, i, zone) => sizeRow('Linia biegu', [`<label title="Odległość linii biegu od duszy (równe stopnie na niej przy krawędziach wyliczanych)">od duszy ${numIn(i, 'walklineOffsetMm', g.walklineOffsetMm, 'od duszy [mm]', r0(zone.walklineOffsetMm))}</label>`]);
  function windersRow(g, i, tools) {
    const zone = state.built?.concrete.zones.find((z) => z.groupIndex === i);
    if (zone?.halfTurn) return halfWindersRow(g, i, tools, zone);
    const turn = `<select data-i="${i}" data-f="turn">${Object.entries(WINDER_TURN_LABELS).map(([v, l]) => `<option value="${v}" ${v === g.turn ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
    const head = `<div class="clad-row clad-winders"><span class="clad-kind">Zabiegi</span>${numIn(i, 'count', g.count, 'Ilość zabiegów')}<span>×</span>${numIn(i, 'riseMm', g.riseMm, 'Wysokość [mm]')}${turn}${measuredSel(g, i)}${tools}</div>`;
    const sizes = zone
      ? winderScheme(zone) +
        sizeRow('Klatka', [
          sizeField(i, g, 1, 'szerokość', 'spaceBMm', zone.B, 'Wzdłuż ściany wyjściowej: od narożnika ścian do końca ostatniego zabiegu'),
          sizeField(i, g, 2, 'głębokość', 'spaceAMm', zone.A, 'Wzdłuż ściany wejściowej: od początku pierwszego zabiegu do narożnika ścian'),
        ]) +
        sizeRow('Środek podziału', [
          sizeField(i, g, 3, 'od ściany biegu 1', 'divisionMm', zone.mapping.W, 'Punkt, wokół którego skręcają zabiegi: odległość od ściany biegu przed zabiegiem (puste = szerokość tego biegu)'),
          sizeField(i, g, 4, 'od ściany na wprost', 'divisionDepthMm', zone.mapping.Wn, 'Punkt, wokół którego skręcają zabiegi: odległość od ściany na wprost (puste = szerokość biegu za zabiegiem)'),
        ]) +
        walklineRow(g, i, zone)
      : '';
    const sideSel = (k, end, v) =>
      `<select data-i="${i}" data-edge="${k}" data-end="${end}" data-part="side" title="Po której stronie narożnika"><option value="in" ${v !== undefined && v < 0 ? 'selected' : ''}>przed narożnikiem</option><option value="out" ${v !== undefined && v >= 0 ? 'selected' : ''}>za narożnikiem</option></select>`;
    const rows = Array.from({ length: g.count - 1 }, (_, k) => {
      const own = g.edges?.[k] || {};
      const auto = zone?.edges[k + 1];
      const cell = (end, label) => {
        const v = own[`${end}Mm`];
        const shown = v ?? auto?.[`${end}Mm`];
        return `<span class="clad-edge-cell">${label} ${sideSel(k, end, shown)}<input type="number" data-i="${i}" data-edge="${k}" data-end="${end}" data-part="mm" value="${v === undefined ? '' : r0(Math.abs(v))}" placeholder="${shown === undefined ? '' : r0(Math.abs(shown))}" title="mm od narożnika (puste = wyliczone)" /></span>`;
      };
      return `<div class="clad-edge-row"><b>${k + 1}.</b>${cell('outer', 'ściana')}${cell('inner', 'dusza')}<button type="button" data-clear-edge="${i}:${k}" title="Wyczyść pomiar tej krawędzi">✕</button></div>`;
    }).join('');
    const edges = `<details class="clad-edges" data-group="${i}" ${openEdges.has(i) ? 'open' : ''}><summary>Krawędzie zabiegów z pomiaru (od narożnika ściany / duszy)</summary>${rows}<div class="clad-hint">Puste = wyliczone (równe stopnie na linii biegu, równe odcinki przy duszy). Uchwyty krawędzi można też przeciągać na planie.</div></details>`;
    return `<div class="clad-group-winders">${head}${sizes}${edges}</div>`;
  }
  // the 180° zone (user request 2026-12-03)
  function halfWindersRow(g, i, tools, zone) {
    const turn = `<select data-i="${i}" data-f="turn">${Object.entries(WINDER_TURN_LABELS).map(([v, l]) => `<option value="${v}" ${v === g.turn ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
    const head = `<div class="clad-row clad-winders"><span class="clad-kind">Zabiegi</span>${numIn(i, 'count', g.count, 'Ilość zabiegów')}<span>×</span>${numIn(i, 'riseMm', g.riseMm, 'Wysokość [mm]')}${turn}${measuredSel(g, i)}${tools}</div>`;
    const gapWall = `${zone.gapMm > 0 ? `<label title="Ściana wypełnia odstęp między biegami — od początku biegów do duszy przy ścianie czołowej"><input type="checkbox" data-i="${i}" data-f="gapWall" ${g.gapWall ? 'checked' : ''}/> ściana między biegami</label>${g.gapWall ? `<select data-i="${i}" data-f="gapWallTop"><option value="slab" ${g.gapWallTop !== 'nose' ? 'selected' : ''}>do stropu</option><option value="nose" ${g.gapWallTop === 'nose' ? 'selected' : ''}>nad noskami o</option></select>${g.gapWallTop === 'nose' ? numIn(i, 'gapWallAboveMm', g.gapWallAboveMm, 'Wysokość nad noskami wyższego biegu [mm]') : ''}` : ''}` : ''}`;
    const sizes =
      winderScheme(zone) +
      sizeRow('Klatka', [
        sizeField(i, g, 1, 'szerokość', 'wellWidthMm', zone.wellWidthMm, 'Od ściany do ściany, w poprzek obu biegów (puste = biegi + rozsunięcie)'),
        sizeField(i, g, 2, 'głębokość', 'spaceAMm', zone.A, 'Od początku pierwszego zabiegu do ściany czołowej'),
        sizeField(i, g, 3, 'głęb. przy biegu powrotnym', 'spaceBMm', zone.B, 'Od ściany czołowej do końca ostatniego zabiegu'),
      ]) +
      sizeRow('Środek podziału', [
        sizeField(i, g, 4, 'od ściany biegu 1', 'divisionMm', zone.mapping.W, 'Punkt, wokół którego skręcają zabiegi: odległość od ściany biegu przed zabiegiem (puste = szerokość tego biegu)'),
        sizeField(i, g, 5, 'od ściany czołowej', 'depthMm', zone.depthMm, 'Punkt, wokół którego skręcają zabiegi: odległość od ściany czołowej (puste = tyle, co od ściany biegu 1)'),
        sizeField(i, g, 6, 'rozsunięcie biegów', 'gapMm', zone.gapMm, 'Odstęp między biegami w środku (puste = tyle, ile biegi zostawiają w podanej szerokości klatki; 0 = biegi się stykają)'),
        gapWall,
      ]) +
      walklineRow(g, i, zone);
    const rows = Array.from({ length: g.count - 1 }, (_, k) => {
      const own = g.edges?.[k] || {};
      const auto = zone.edges[k + 1];
      const cell = (end, label) => {
        const v = own[`${end}Mm`];
        const shown = halfToSegment(v ?? auto[`${end}Mm`], halfCorners(zone, end));
        const segs = Object.entries(HALF_SEGMENTS[end]).filter(([seg]) => !(seg === 'end' && end === 'inner' && zone.gapMm <= 0));
        const sel = `<select data-i="${i}" data-edge="${k}" data-end="${end}" data-part="side" title="Od którego narożnika">${segs.map(([seg, l]) => `<option value="${seg}" ${seg === shown.seg ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
        return `<span class="clad-edge-cell">${label} ${sel}<input type="number" data-i="${i}" data-edge="${k}" data-end="${end}" data-part="mm" value="${v === undefined ? '' : r0(shown.mm)}" placeholder="${r0(shown.mm)}" title="mm od narożnika (puste = wyliczone)" /></span>`;
      };
      return `<div class="clad-edge-row"><b>${k + 1}.</b>${cell('outer', 'ściana')}${cell('inner', 'dusza')}<button type="button" data-clear-edge="${i}:${k}" title="Wyczyść pomiar tej krawędzi">✕</button></div>`;
    }).join('');
    const edges = `<details class="clad-edges" data-group="${i}" ${openEdges.has(i) ? 'open' : ''}><summary>Krawędzie zabiegów z pomiaru (od narożników ściany / duszy)</summary>${rows}<div class="clad-hint">Zabieg 180°: ściana ma dwa narożniki (wejściowa → czołowa → powrotna), dusza też (przy rozsunięciu biegów). Puste = wyliczone (równe stopnie na linii biegu, równe odcinki przy duszy). Uchwyty krawędzi można też przeciągać na planie.</div></details>`;
    return `<div class="clad-group-winders">${head}${sizes}${edges}</div>`;
  }
  function renderSequence() {
    seqEl.innerHTML = state.config.sequence
      .map((g, i) => {
        const tools = `<span class="clad-row-tools"><button type="button" data-move="${i}:-1" title="Wyżej">↑</button><button type="button" data-move="${i}:1" title="Niżej">↓</button><button type="button" data-del="${i}" title="Usuń">✕</button></span>`;
        if (g.kind === 'steps') {
          return `<div class="clad-row"><span class="clad-kind">Stopnie</span>${numIn(i, 'count', g.count, 'Ilość')}<span>×</span>${numIn(i, 'riseMm', g.riseMm, 'Wysokość [mm]')}${numIn(i, 'goingMm', g.goingMm, 'Głębokość [mm]')}${numIn(i, 'widthMm', g.widthMm, 'Szerokość [mm]')}${measuredSel(g, i)}${tools}</div>`;
        }
        if (g.kind === 'winders') return windersRow(g, i, tools);
        const turn = `<select data-i="${i}" data-f="turn">${LANDING_TURNS.map((t) => `<option value="${t}" ${t === g.turn ? 'selected' : ''}>${LANDING_TURN_LABELS[t]}</option>`).join('')}</select>`;
        const u = g.turn === 'u-left' || g.turn === 'u-right';
        const gapWall = u && g.gapMm > 0 ? `<label title="Ściana wypełnia odstęp między biegami"><input type="checkbox" data-i="${i}" data-f="gapWall" ${g.gapWall ? 'checked' : ''}/> ściana między biegami</label>${g.gapWall ? `<select data-i="${i}" data-f="gapWallTop"><option value="slab" ${g.gapWallTop !== 'nose' ? 'selected' : ''}>do stropu</option><option value="nose" ${g.gapWallTop === 'nose' ? 'selected' : ''}>nad noskami o</option></select>${g.gapWallTop === 'nose' ? numIn(i, 'gapWallAboveMm', g.gapWallAboveMm, 'Wysokość nad noskami wyższego biegu [mm]') : ''}` : ''}` : '';
        const gap = u ? `<label>rozsunięcie ${numIn(i, 'gapMm', g.gapMm, 'Odstęp między biegami [mm]')}</label>${gapWall}` : '';
        const finish = `<select data-i="${i}" data-f="finish" title="Wykończenie podestu"><option value="wood" ${g.finish !== 'floorboard' ? 'selected' : ''}>drewno (jak stopnie)</option><option value="floorboard" ${g.finish === 'floorboard' ? 'selected' : ''}>deska podłogowa na OSB + nosek</option></select>`;
        return `<div class="clad-row clad-landing"><span class="clad-kind">Podest</span><label title="Wysokość podestu — od stopnia poniżej do wierzchu podestu (jak wysokość stopni w wierszu „Stopnie”; „gotowe” = po wykończeniu)">wys. ${numIn(i, 'riseMm', g.riseMm, 'Wysokość podestu [mm] — od stopnia poniżej')}</label><label title="Głębokość podestu wzdłuż biegu (puste = jak szerokość biegu)">głęb. ${numIn(i, 'depthMm', g.depthMm, 'Głębokość [mm] (puste = jak szerokość biegu)', 'auto')}</label>${turn}${gap}${finish}${measuredSel(g, i)}${tools}</div>`;
      })
      .join('');
    const head = `<div class="clad-row clad-head"><span class="clad-kind"></span><span>ile</span><span></span><span>wys.</span><span>głęb.</span><span>szer.</span></div>`;
    seqEl.insertAdjacentHTML('afterbegin', head);
    const exit = $('.clad-exit');
    exit.value = state.config.exitRiseMm ?? '';
  }
  seqEl.addEventListener('change', (ev) => {
    const el = ev.target;
    const i = Number(el.dataset.i);
    if (el.dataset.edge !== undefined && Number.isInteger(i)) {
      // an edge measured from its corner: the side (before / past the corner) gives the sign
      const k = Number(el.dataset.edge);
      const end = el.dataset.end;
      const row = el.closest('.clad-edge-row');
      const side = row.querySelector(`select[data-end="${end}"]`).value;
      const input = row.querySelector(`input[data-end="${end}"]`);
      const raw = input.value === '' ? (el.dataset.part === 'side' && input.placeholder !== '' ? input.placeholder : '') : input.value;
      const zone = state.built?.concrete.zones.find((z) => z.groupIndex === i);
      change((c) => {
        const g = c.sequence[i];
        g.edges = Array.from({ length: g.count - 1 }, (_, j) => g.edges?.[j] ?? null);
        const own = { ...(g.edges[k] || {}) };
        if (raw === '') delete own[`${end}Mm`];
        // (a 180° zone: from the chosen corner → the position along the line)
        else if (zone?.halfTurn) own[`${end}Mm`] = Math.max(0, halfFromSegment(side, Math.abs(Number(raw)), halfCorners(zone, end)));
        else own[`${end}Mm`] = (side === 'in' ? -1 : 1) * Math.abs(Number(raw));
        g.edges[k] = Object.keys(own).length ? own : null;
      });
      renderSequence();
      return;
    }
    const f = el.dataset.f;
    if (!f || !Number.isInteger(i)) return;
    change((c) => {
      const g = c.sequence[i];
      // (a winder zone switched between 90° and 180°: its edges' numbers mean something else — measured again)
      if (f === 'turn' && g.kind === 'winders' && /^u-/.test(g.turn || '') !== /^u-/.test(el.value)) g.edges = [];
      if (f === 'turn' || f === 'finish' || f === 'gapWallTop') g[f] = el.value;
      else if (f === 'measured') {
        if (el.value === 'finished') g.measured = 'finished';
        else delete g.measured;
      }
      else if (f === 'gapWall') g.gapWall = el.checked;
      else if ((['depthMm', 'spaceAMm', 'spaceBMm', 'walklineOffsetMm', 'wellWidthMm', 'divisionMm', 'divisionDepthMm'].includes(f) || (f === 'gapMm' && g.kind === 'winders')) && el.value === '') g[f] = null;
      else g[f] = Number(el.value);
    });
    renderSequence();
  });
  seqEl.addEventListener(
    'toggle',
    (ev) => {
      const d = ev.target.closest?.('details[data-group]');
      if (!d) return;
      const g = Number(d.dataset.group);
      if (d.open) openEdges.add(g);
      else openEdges.delete(g);
    },
    true
  );
  seqEl.addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.clearEdge) {
      const [i, k] = b.dataset.clearEdge.split(':').map(Number);
      change((c) => {
        if (c.sequence[i].edges) c.sequence[i].edges[k] = null;
      });
    } else if (b.dataset.del !== undefined) {
      const i = Number(b.dataset.del);
      if (state.config.sequence.length <= 1) return;
      change((c) => c.sequence.splice(i, 1));
      state.selected = null;
    } else if (b.dataset.move) {
      const [i, d] = b.dataset.move.split(':').map(Number);
      const j = i + d;
      if (j < 0 || j >= state.config.sequence.length) return;
      change((c) => ([c.sequence[i], c.sequence[j]] = [c.sequence[j], c.sequence[i]]));
    }
    renderSequence();
  });
  rootEl.querySelectorAll('[data-add]').forEach((b) =>
    b.addEventListener('click', () => {
      const last = [...state.config.sequence].reverse().find((g) => g.kind === 'steps');
      const rise = last?.riseMm ?? 180;
      change((c) =>
        c.sequence.push(
          b.dataset.add === 'steps'
            ? { kind: 'steps', count: 3, riseMm: rise, goingMm: last?.goingMm ?? 270, widthMm: last?.widthMm ?? 1000 }
            : b.dataset.add === 'winders'
              ? { kind: 'winders', count: 3, riseMm: rise, turn: 'right', spaceAMm: null, spaceBMm: null, walklineOffsetMm: null, edges: [] }
              : { kind: 'landing', riseMm: rise, depthMm: null, turn: 'right', gapMm: 0 }
        )
      );
      renderSequence();
    })
  );
  $('.clad-exit').addEventListener('change', (ev) => change((c) => (c.exitRiseMm = ev.target.value === '' ? null : Number(ev.target.value))));

  // --- the finish (lil-gui) ------------------------------------------------------------------------------------
  const gui = new GUI({ container: $('.clad-gui'), title: 'Schody drewniane', autoPlace: false });
  const live = (ctrl) => ctrl.onChange(() => change(() => {}, { record: false })).onFinishChange(() => commitHistory());
  const proxy = new Proxy({}, { get: (_, k) => state.config[k], set: (_, k, v) => ((state.config[k] = v), true) });
  live(gui.add(proxy, 'treadThicknessMm', 10, 100, 1).name('Grubość stopnia [mm]'));
  live(gui.add(proxy, 'nosingFrontMm', 0, 100, 1).name('Nosek z przodu [mm]'));
  live(gui.add(proxy, 'edgeProfile', Object.fromEntries(Object.entries(EDGE_PROFILE_LABELS).map(([k, l]) => [l, k]))).name('Profil krawędzi stopni'));
  live(gui.add(proxy, 'edgeProfileMm', 0, 30, 1).name('Profil: wymiar (fazka / R) [mm]'));
  live(gui.add(proxy, 'sideNosingMm', 0, 100, 1).name('Nosek boczny poza beton [mm]'));
  live(gui.add(proxy, 'sideNosingLeft').name('Nosek boczny z lewej'));
  live(gui.add(proxy, 'sideNosingRight').name('Nosek boczny z prawej'));
  live(gui.add(proxy, 'riserBoards').name('Podstopnice'));
  live(gui.add(proxy, 'riserThicknessMm', 5, 60, 1).name('Grubość podstopnicy [mm]'));
  live(gui.add(proxy, 'riserMount', { 'za stopnicą (wpust w stopnicę wyżej)': 'behind', 'dywanowa — między stopniami, na obce pióro': 'carpet' }).name('Podstopnica: montaż'));
  live(gui.add(proxy, 'riserTopOverlapMm', 0, 30, 1).name('Podstopnica: wpust w stopnicę [mm]'));
  live(gui.add(proxy, 'floorFinishBottomMm', 0, 200, 1).name('Posadzka na dole [mm]'));
  live(gui.add(proxy, 'floorFinishTopMm', 0, 200, 1).name('Posadzka na górze [mm]'));
  live(gui.add(proxy, 'concreteSlabThicknessMm', 50, 500, 5).name('Płyta betonu (rysunek) [mm]'));
  live(gui.add(proxy, 'riseToleranceMm', 0, 50, 1).name('Ostrzegaj przy różnicy wysokości [mm]'));
  // stage 3: landing on floor boards, the antresola nosing, the slab, the walls; the winder checks
  const land = gui.addFolder('Podest z deski podłogowej');
  live(land.add(proxy, 'osbThicknessMm', 0, 60, 1).name('Płyta OSB [mm]'));
  live(land.add(proxy, 'floorboardThicknessMm', 5, 40, 1).name('Deska podłogowa [mm]'));
  live(land.add(proxy, 'landingNosingDepthMm', 30, 500, 5).name('Nosek podestu na beton [mm]'));
  land.close();
  const top = gui.addFolder('Antresola i strop');
  live(top.add(proxy, 'exitNosing').name('Nosek antresoli na wyjściu'));
  live(top.add(proxy, 'exitNosingDepthMm', 20, 500, 5).name('Nosek antresoli: na strop [mm]'));
  live(top.add(proxy, 'exitNosingFullEdge').name('Nosek antresoli na całej krawędzi otworu (nie tylko na szer. schodów)'));
  live(top.add(proxy, 'showSlab').name('Pokaż strop z otworem'));
  top.add({ auto: () => change((c) => (c.openingManual = null)) }, 'auto').name('Otwór: wróć do wyznaczonego');
  live(top.add(proxy, 'slabThicknessMm', 80, 600, 5).name('Grubość stropu [mm]'));
  live(top.add(proxy, 'minHeadroomMm', 1500, 3000, 10).name('Skrajnia nad stopniami [mm]'));
  live(top.add(proxy, 'wallThicknessMm', 50, 600, 5).name('Grubość ścian (rysunek) [mm]'));
  top.close();
  const fin = gui.addFolder('Listwy i wangi obiciowe');
  live(fin.add(proxy, 'skirtingEnabled').name('Listwa przyścienna (przy ścianach)'));
  live(fin.add(proxy, 'skirtingStyle', { pochyła: 'raked', schodkowa: 'stepped' }).name('Listwa: kształt'));
  live(fin.add(proxy, 'skirtingHeightMm', 20, 300, 1).name('Listwa: wysokość nad noskami [mm]'));
  live(fin.add(proxy, 'skirtingThicknessMm', 5, 60, 1).name('Listwa: grubość [mm]'));
  live(fin.add(proxy, 'coverStringerTop', { 'schodkowa (pod stopniami)': 'stepped', 'pochyła (nad noskami)': 'raked' }).name('Wanga obiciowa: góra'));
  live(fin.add(proxy, 'coverStringerAboveMm', 0, 300, 1).name('Wanga pochyła: nad noskami [mm]'));
  live(fin.add(proxy, 'coverStringerThicknessMm', 10, 80, 1).name('Wanga obiciowa: grubość [mm]'));
  fin.close();
  const rail = gui.addFolder('Balustrada i słupy');
  live(rail.add(proxy, 'railingAntresola').name('Balustrada na antresoli'));
  // the antresola's own infill (user request 2026-11-18; '' = the default below) — the flights' sides are set in the
  // sides table („balustrada”: the infill and the steps per side)
  const antresolaInfill = {
    get v() {
      return state.config.railingAntresolaInfill || '';
    },
    set v(x) {
      state.config.railingAntresolaInfill = x || null;
    },
  };
  live(rail.add(antresolaInfill, 'v', { 'jak domyślne': '', ...Object.fromEntries(Object.entries(RAILING_INFILLS).map(([k, l]) => [l, k])) }).name('Antresola: wypełnienie'));
  // the last post on the floor (switched per side in the sides table): its centre past the exit edge
  const floorPost = {
    get v() {
      return endPostOnFloorMm(state.config);
    },
    set v(x) {
      state.config.railingEndOnFloorMm = x;
    },
  };
  live(rail.add(floorPost, 'v', 0, 600, 5).name('Słup na podłodze: oś za krawędzią wyjścia [mm]'));
  live(rail.add(proxy, 'railingHeightMm', 600, 1500, 10).name('Wysokość nad noskami [mm]'));
  live(rail.add(proxy, 'railingAntresolaHeightMm', 600, 1500, 10).name('Antresola: wysokość [mm]'));
  live(rail.add(proxy, 'balustersPerTread', 0, 6, 1).name('Tralki na stopień'));
  live(rail.add(proxy, 'railingInfill', Object.fromEntries(Object.entries(RAILING_INFILLS).map(([k, l]) => [l, k]))).name('Wypełnienie (domyślne — na boku biegu w tabeli boków)'));
  live(rail.add(proxy, 'balusterShape', { kwadratowe: 'square', 'okrągłe (toczone)': 'round' }).name('Tralki'));
  live(rail.add(proxy, 'balusterSizeMm', 10, 120, 1).name('Tralka: przekrój / średnica [mm]'));
  live(rail.add(proxy, 'railingMaxClearMm', 50, 300, 5).name('Maks. prześwit (podest, antresola) [mm]'));
  // the harp (balustradeModel.js harpOf, user request 2026-11-18): rods from the treads up to the ceiling
  const harp = rail.addFolder('Harfa (Wypełnienie: harfa)');
  live(harp.add(proxy, 'harpMaterial', { 'rurka metalowa': 'tube', 'tralka drewniana (kształt i przekrój jak tralki)': 'wood', 'tralka metalowa z oczkiem (rurka i oczko jak w „Tralki metalowe z oczkiem”)': 'metal-loop' }).name('Harfa: z czego'));
  live(harp.add(proxy, 'harpMount', { 'od góry stopnia / podłogi': 'top', 'z boku schodów (uchwyt na każdą)': 'side' }).name('Harfa: mocowanie na dole'));
  live(harp.add(proxy, 'harpTubeDiameterMm', 6, 60, 1).name('Rurka: średnica [mm]'));
  live(harp.add(proxy, 'harpMaxClearMm', 20, 300, 5).name('Maks. prześwit między rurkami [mm]'));
  live(harp.add(proxy, 'harpEndMm', 0, 300, 5).name('Od końca odcinka [mm]'));
  live(harp.add(proxy, 'harpSideStandoffMm', 0, 150, 1).name('Z boku: odsunięcie od lica [mm]'));
  live(harp.add(proxy, 'harpSideBelowMm', 20, 500, 5).name('Z boku: poniżej góry betonu [mm]'));
  live(harp.add(proxy, 'harpLoopCentreMm', 100, 3000, 10).name('Z oczkiem: środek oczka nad stopniem [mm]'));
  live(harp.add(proxy, 'harpCeilingAboveFloorMm', 1800, 6000, 10).name('Sufit piętra nad podłogą (w otworze) [mm]'));
  live(harp.add(proxy, 'harpStrip').name('Listwa montażowa na suficie'));
  live(harp.add(proxy, 'harpStripThicknessMm', 5, 80, 1).name('Listwa: grubość [mm]'));
  live(harp.add(proxy, 'harpStripWidthMm', 20, 300, 5).name('Listwa: szerokość [mm]'));
  harp.close();
  // metal balusters with a loop (balustradeModel.js metalBaluster, user request 2026-11-23): a square tube, every second
  // one with an elongated loop in its middle — the places as the balusters' ("Tralki na stopień")
  const loop = rail.addFolder('Tralki metalowe z oczkiem (Wypełnienie: tralki metalowe)');
  live(loop.add(proxy, 'loopTubeMm', 6, 40, 1).name('Rurka kwadratowa [mm]'));
  live(loop.add(proxy, 'loopWidthMm', 20, 300, 5).name('Oczko: szerokość (zewn.) [mm]'));
  live(loop.add(proxy, 'loopHeightMm', 50, 1200, 10).name('Oczko: wysokość (zewn.) [mm]'));
  live(loop.add(proxy, 'loopColor', Object.fromEntries(Object.entries(LOOP_COLORS).map(([k, l]) => [l, k]))).name('Kolor (malowanie proszkowe)'));
  loop.close();
  // the handrail's section (user request 2026-12-23): choosing the omega sets its 60 × 60, the sizes below still change it
  rail
    .add(proxy, 'handrailShape', { prostokątna: 'rect', omega: 'omega' })
    .name('Poręcz: kształt')
    .onChange((v) => {
      change((c) => {
        c.handrailShape = v;
        if (v === 'omega') {
          c.handrailWidthMm = OMEGA_DEFAULTS.widthMm;
          c.handrailHeightMm = OMEGA_DEFAULTS.heightMm;
        }
      });
      gui.controllersRecursive().forEach((ctl) => ctl.updateDisplay());
    })
    .domElement.title = 'Omega: zaokrąglona góra, przewężenie na palce, płaska stopka (60 × 60). Przy typie balustrady „Socha” poręcz ma zawsze profil Socha.';
  live(rail.add(proxy, 'handrailWidthMm', 20, 150, 1).name('Poręcz: szerokość [mm]'));
  live(rail.add(proxy, 'handrailHeightMm', 20, 150, 1).name('Poręcz: wysokość [mm]'));
  live(rail.add(proxy, 'railingInsetMm', 0, 300, 1).name('Oś od końca stopnia [mm]'));
  live(rail.add(proxy, 'antresolaSetbackMm', 0, 300, 1).name('Antresola: oś od krawędzi [mm]'));
  live(rail.add(proxy, 'postSizeMm', 40, 250, 1).name('Słup: przekrój [mm]'));
  live(rail.add(proxy, 'postAboveHandrailMm', 0, 500, 5).name('Słup: ponad poręcz [mm]'));
  live(rail.add(proxy, 'postCap', Object.fromEntries(Object.entries(POST_CAP_LABELS).map(([k, l]) => [l, k]))).name('Słup: czapka'));
  // decorative posts at their own price (user request 2026-12-03): the price field shows when ticked; plain posts are
  // priced from the post table by their section
  const decoTick = rail.add(proxy, 'postDecorative').name('Słupy ozdobne (cena indywidualna)');
  const decoPrice = live(rail.add(proxy, 'postDecorativePriceNet').name('— cena słupa ozdobnego [zł/szt. netto]'));
  const syncDecoPrice = () => decoPrice.show(state.config.postDecorative === true);
  live(decoTick).onChange(() => {
    change(() => {}, { record: false });
    syncDecoPrice();
  });
  syncDecoPrice();
  // the handrail running into the flight's end post, mitred (user request 2026-11-23); per post in its editor
  live(rail.add(proxy, 'orderPostMarginMm', 0, 500, 10).name('Słup w zamówieniu: zapas na docięcie [mm]'));
  // the production order: the winders cut from the templates (user request 2026-12-03 — usually so, on by default)
  live(gui.add(proxy, 'orderWindersFromTemplates').name('Zamówienie: stopnie zabiegowe wg szablonów'));
  // the balustrade's type (user request 2026-11-24, as the self-supporting one): Socha = its posts and its stepped
  // handrail 60 × 70 (set on choosing it); a post's own type in its editor („▮ Słupy”)
  rail
    .add(proxy, 'railingStyle', { zwykła: 'standard', Socha: 'socha' })
    .name('Typ balustrady')
    .onChange((v) => {
      change((c) => {
        c.railingStyle = v;
        if (v === 'socha') {
          c.handrailWidthMm = 60;
          c.handrailHeightMm = 70;
        }
      });
      gui.controllersRecursive().forEach((ctl) => ctl.updateDisplay());
    });
  const sochaDims = rail.addFolder('Socha: wymiary');
  live(sochaDims.add(proxy, 'sochaBaseHeightMm', 0, 500, 5).name('Słup: wysokość podstawy [mm]'));
  live(sochaDims.add(proxy, 'sochaBaseExtraMm', 0, 40, 1).name('Słup: podstawa szersza o [mm]'));
  live(sochaDims.add(proxy, 'sochaTopHeightMm', 10, 60, 1).name('Poręcz: wysokość szerszej góry [mm]'));
  live(sochaDims.add(proxy, 'sochaBottomWidthMm', 20, 100, 1).name('Poręcz: szerokość węższego dołu [mm]'));
  sochaDims.close();
  live(rail.add(proxy, 'postHandrailJoint', { 'nie — poręcz do lica słupa': 'none', 'pierwszy słup biegu': 'start', 'pierwszy i ostatni słup biegu': 'both' }).name('Poręcz przechodzi w słup (na skos)'));
  live(rail.add(proxy, 'postCapHeightMm', 0, 300, 5).name('Słup: wysokość czapki [mm]'));
  live(rail.add(proxy, 'postGrooves', 0, 6, 1).name('Słup: frezy (pierścienie)'));
  rail.close();
  const trimF = gui.addFolder('Obróbka otworu (fajka)');
  live(trimF.add(proxy, 'openingTrimEnabled').name('Fajka przy otworze / antresoli'));
  // (the reach: as the antresola nosing — null — or the user's own; the slider shows the one in use)
  const trimProxy = {
    get asNosing() {
      return state.config.openingTrimNoseWidthMm === null && state.config.openingTrimBoardDepthMm === null;
    },
    set asNosing(v) {
      state.config.openingTrimNoseWidthMm = v ? null : trimNoseWidthMm(state.config);
      state.config.openingTrimBoardDepthMm = v ? null : trimBoardDepthMm(state.config);
    },
    get depth() {
      return trimBoardDepthMm(state.config);
    },
    set depth(v) {
      state.config.openingTrimBoardDepthMm = v;
    },
    get reach() {
      return trimNoseWidthMm(state.config);
    },
    set reach(v) {
      state.config.openingTrimNoseWidthMm = v;
    },
  };
  live(trimF.add(trimProxy, 'asNosing').name('Wymiary jak nosek antresoli (45°)'));
  live(trimF.add(trimProxy, 'reach', 0, 200, 1).name('Nosek: wysięg w otwór [mm]'));
  live(trimF.add(trimProxy, 'depth', 0, 600, 5).name('Deska: na strop [mm]'));
  trimF.close();
  const wallRailF = gui.addFolder('Poręcz przyścienna');
  live(wallRailF.add(proxy, 'wallRailHeightMm', 600, 1500, 10).name('Wysokość nad noskami [mm]'));
  live(wallRailF.add(proxy, 'wallRailClearanceMm', 20, 200, 1).name('Odstęp od ściany [mm]'));
  live(wallRailF.add(proxy, 'wallRailBracketSpacingMm', 300, 2000, 10).name('Uchwyty co maks. [mm]'));
  live(wallRailF.add(proxy, 'wallRailBracketEndMm', 0, 500, 5).name('Skrajny uchwyt od końca [mm]'));
  live(wallRailF.add(proxy, 'wallRailReturn').name('Końce zawinięte do ściany'));
  wallRailF.close();
  const glassF = gui.addFolder('Szkło balustrady');
  live(glassF.add(proxy, 'glassTint', Object.fromEntries(Object.entries(GLASS_TINTS).map(([k, t]) => [t.label, k]))).name('Kolor szkła'));
  live(glassF.add(proxy, 'glassThicknessMm', 6, 40, 0.5).name('Grubość [mm]'));
  live(glassF.add(proxy, 'glassMaxWidthMm', 300, 3000, 10).name('Maks. szerokość tafli [mm]'));
  live(glassF.add(proxy, 'glassGapMm', 0, 100, 1).name('Szczelina [mm]'));
  live(glassF.add(proxy, 'glassTopGapMm', 0, 300, 1).name('Między słupami: od poręczy [mm]'));
  live(glassF.add(proxy, 'glassBottomGapMm', 0, 300, 1).name('Między słupami: nad noskami [mm]'));
  live(glassF.add(proxy, 'glassStandoffMm', 0, 100, 1).name('Na boku: odsunięcie od betonu [mm]'));
  live(glassF.add(proxy, 'glassOverlapMm', 0, 500, 5).name('Na boku: poniżej stopni [mm]'));
  live(glassF.add(proxy, 'glassFixingsPerPane', 1, 8, 1).name('Na boku: rotule na taflę'));
  live(glassF.add(proxy, 'glassClampsPerSide', 1, 4, 1).name('Między słupami: uchwyty na krawędź'));
  glassF.close();
  const ledF = gui.addFolder('Oświetlenie LED');
  live(ledF.add(proxy, 'ledTreadEnabled').name('Pod noskami stopni'));
  live(ledF.add(proxy, 'ledSkirtingEnabled').name('W listwie przyściennej'));
  live(ledF.add(proxy, 'ledHandrailEnabled').name('Pod poręczą'));
  live(ledF.add(proxy, 'ledSkirtingAboveMm', 0, 300, 1).name('W listwie: nad noskami [mm]'));
  live(ledF.add(proxy, 'ledProfileWidthMm', 5, 60, 1).name('Profil: szerokość [mm]'));
  live(ledF.add(proxy, 'ledProfileDepthMm', 2, 40, 1).name('Profil: głębokość [mm]'));
  live(ledF.add(proxy, 'ledTreadSetbackMm', 0, 50, 1).name('Pod noskiem: od czoła [mm]'));
  live(ledF.add(proxy, 'ledEndMarginMm', 0, 300, 5).name('Od końców [mm]'));
  live(ledF.add(proxy, 'ledPowerWPerM', 0, 60, 0.1).name('Moc taśmy [W/m]'));
  live(ledF.add(proxy, 'ledSupplyReservePct', 0, 100, 1).name('Zapas zasilacza [%]'));
  ledF.close();
  const wind = gui.addFolder('Kontrola zabiegów');
  live(wind.add(proxy, 'winderLegalOffsetMm', 100, 1000, 10).name('Pomiar od duszy [mm]'));
  live(wind.add(proxy, 'winderLegalMinGoingMm', 0, 500, 5).name('Min. głębokość tam [mm]'));
  live(wind.add(proxy, 'winderMinDuszaMm', 0, 500, 5).name('Min. szerokość przy duszy [mm]'));
  live(wind.add(proxy, 'winderGoingToleranceMm', 0, 200, 1).name('Różnica kroku na linii biegu [mm]'));
  wind.close();

  // --- the quote (stage 4): every element its material and labour; the rates (not undo history — as the
  // self-supporting takeoff settings), saved in the project file ------------------------------------------------
  const money = (v) => (v === null || v === undefined ? '—' : `${v.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
  rootEl.querySelectorAll('[data-pane]').forEach((b) =>
    b.addEventListener('click', () => {
      state.pane = b.dataset.pane;
      rootEl.querySelectorAll('[data-pane]').forEach((x) => x.classList.toggle('active', x.dataset.pane === state.pane));
      rootEl.querySelectorAll('[data-pane-body]').forEach((x) => (x.hidden = x.dataset.paneBody !== state.pane));
      renderQuote();
    })
  );
  // the quote's categories fold to their heads — folded by default (user request 2026-12-03, as the self-supporting
  // takeoff); the open ones remembered for this session
  const openQuoteGroups = new Set();
  function renderQuote() {
    if (state.pane !== 'quote' || !state.built) return;
    const q = buildCladdingQuote(state.built, state.quote);
    const cell = (part) => (!part ? '' : `<span class="${part.value === null ? 'clad-unpriced' : ''}" title="${escapeHtml(part.note || '')}">${money(part.value)}</span>`);
    const groups = [];
    for (const l of q.lines) {
      if (groups.at(-1)?.name !== l.group) groups.push({ name: l.group, lines: [] });
      groups.at(-1).lines.push(l);
    }
    const sum = (ls, f) => ls.reduce((n, l) => n + (f(l) || 0), 0);
    const rows = groups
      .map((g) => {
        const open = openQuoteGroups.has(g.name);
        const unpriced = g.lines.some((l) => l.material?.value === null || l.labour?.value === null);
        const head = `<tr class="clad-group-row clad-group-toggle${open ? ' open' : ''}" data-qgroup="${escapeHtml(g.name)}" title="Kliknij, żeby ${open ? 'zwinąć' : 'rozwinąć'}"><td>${open ? '▾' : '▸'} ${escapeHtml(g.name)} <small>(${g.lines.length} poz.)${unpriced ? ' <span class="clad-unpriced">— są pozycje bez ceny</span>' : ''}</small></td><td></td><td>${money(sum(g.lines, (l) => l.material?.value))}</td><td>${money(sum(g.lines, (l) => l.labour?.value))}</td><td><b>${money(sum(g.lines, (l) => l.total))}</b></td></tr>`;
        const body = open ? g.lines.map((l) => `<tr><td>${escapeHtml(l.name)}<div class="clad-dims">${escapeHtml(l.dims)}</div></td><td>${l.qty} ${escapeHtml(l.unit)}</td><td>${cell(l.material)}</td><td>${cell(l.labour)}</td><td><b>${money(l.total)}</b></td></tr>`).join('') : '';
        return head + body;
      })
      .join('');
    const t = q.totals;
    $('.clad-quote').innerHTML = `<table class="clad-table clad-quote-table"><thead><tr><th>Element</th><th>ilość</th><th>materiał</th><th>robocizna</th><th>razem</th></tr></thead><tbody>${rows}</tbody></table>
      <table class="clad-table clad-totals"><tbody>
        <tr><td>Materiał netto</td><td>${money(t.materialNet)} zł</td></tr>
        <tr><td>Robocizna netto</td><td>${money(t.labourNet)} zł</td></tr>
        <tr><td><b>Razem netto</b></td><td><b>${money(t.net)} zł</b></td></tr>
        <tr><td>VAT ${t.vatPct}%</td><td>${money(t.vat)} zł</td></tr>
        <tr><td><b>Razem brutto</b></td><td><b>${money(t.gross)} zł</b></td></tr>
      </tbody></table>
      ${q.unpriced ? `<div class="clad-finding warning">${q.unpriced} pozycji bez ceny (—) — uzupełnij stawki w cenniku poniżej (najedź na „—”, żeby zobaczyć, czego brakuje).</div>` : ''}`;
    renderRates();
    renderExtraElements();
  }
  // the job's extra elements (user request 2026-12-08): outside the model and the price list — material and
  // installation per unit typed by hand; the offer's notes name them as not shown in the visualisation
  function renderExtraElements() {
    const xs = state.quote.extraElements || [];
    // (two lines per element — the right panel is narrow: the name, then quantity / unit / prices)
    const num = (f, v, title, w = 64) => `<input type="number" min="0" step="${f === 'qty' ? 0.5 : 1}" data-xel-f="${f}" value="${v || (f === 'qty' ? 0 : '')}" placeholder="0" title="${title}" style="width:${w}px" />`;
    const row = (x) => `<div class="clad-xel" data-xel="${escapeHtml(x.id)}" style="border-top:1px solid #e3e3e3;padding:6px 0">
        <div style="display:flex;gap:4px"><input type="text" data-xel-f="name" value="${escapeHtml(x.name)}" placeholder="nazwa, np. Płyta MDF 18 mm pod schodami" style="flex:1;min-width:0" /><button type="button" data-xel-del title="Usuń element">✕</button></div>
        <div style="display:flex;flex-wrap:wrap;gap:4px 8px;align-items:center;margin-top:4px">
          <span>ilość ${num('qty', x.qty, 'Ilość', 56)} <select data-xel-f="unit" title="Jednostka">${EXTRA_ELEMENT_UNITS.map((u) => `<option${u === x.unit ? ' selected' : ''}>${u}</option>`).join('')}</select></span>
          <span>materiał ${num('materialPrice', x.materialPrice, 'Materiał — cena netto za jednostkę [zł]')} zł</span>
          <span>montaż ${num('labourPrice', x.labourPrice, 'Montaż — cena netto za jednostkę [zł]')} zł</span>
          <span class="clad-dims">za ${escapeHtml(x.unit)}</span>
        </div></div>`;
    const note = extraElementsNote(state.quote);
    $('.clad-extra-elements').innerHTML = `${xs.map(row).join('')}
      <div class="clad-actions"><button type="button" data-xel-add>+ Dodaj element</button></div>
      <div class="clad-hint">Element, którego nie ma w cenniku ani na wizualizacji (np. płyta MDF): cena materiału i montażu wpisana ręcznie, za jednostkę. W kosztorysie grupa „Elementy dodatkowe”; w ofercie w uwagach dopisuje się: ${note ? `„${escapeHtml(note)}”` : '„Element dodatkowy niewidoczny na wizualizacji: …”'}</div>`;
  }
  $('.clad-extra-elements').addEventListener('change', (ev) => {
    const el = ev.target;
    const id = el.closest?.('[data-xel]')?.dataset.xel;
    const x = (state.quote.extraElements || []).find((r) => r.id === id);
    if (!x || !el.dataset.xelF) return;
    x[el.dataset.xelF] = el.type === 'number' ? Number(el.value) || 0 : el.value;
    quoteChanged();
  });
  $('.clad-extra-elements').addEventListener('click', (ev) => {
    const b = ev.target.closest?.('button');
    if (!b) return;
    if (b.dataset.xelAdd !== undefined) {
      state.quote.extraElements = [...(state.quote.extraElements || []), { id: `x${Date.now().toString(36)}`, name: '', qty: 1, unit: 'szt.', materialPrice: 0, labourPrice: 0 }];
      quoteChanged();
      [...rootEl.querySelectorAll('.clad-extra-elements [data-xel-f="name"]')].pop()?.focus();
    } else if (b.dataset.xelDel !== undefined) {
      const id = b.closest('[data-xel]').dataset.xel;
      state.quote.extraElements = state.quote.extraElements.filter((r) => r.id !== id);
      quoteChanged();
    }
  });
  $('.clad-quote').addEventListener('click', (ev) => {
    const row = ev.target.closest?.('[data-qgroup]');
    if (!row) return;
    const g = row.dataset.qgroup;
    if (openQuoteGroups.has(g)) openQuoteGroups.delete(g);
    else openQuoteGroups.add(g);
    renderQuote();
  });
  function renderRates() {
    const s = state.quote;
    const bp = s.boardPricing || createDefaultBoardPricing();
    const species = (bp.table?.speciesMultipliers || []).map((r) => `${r.species}|${r.cls}`);
    const rateRow = (r) =>
      `<tr><td>${escapeHtml(r.label)}${r.id.startsWith('own-') ? ` <button type="button" data-own-del="${r.id}" title="Usuń pozycję">✕</button>` : ''}</td>${r.id.startsWith('own-') ? `<td><input type="number" data-own-qty="${r.id}" value="${r.qty ?? 1}" /></td>` : '<td></td>'}<td><input type="number" min="0" step="1" data-rate="${r.id}" value="${r.rate || ''}" placeholder="0" /></td><td>zł/${UNIT_LABELS[r.unit]}</td></tr>`;
    $('.clad-rates').innerHTML = `
      <label class="clad-field">VAT <select data-q="withInstallation"><option value="1" ${s.withInstallation ? 'selected' : ''}>z montażem — 8%</option><option value="0" ${!s.withInstallation ? 'selected' : ''}>sam materiał — 23%</option></select></label>
      <label class="clad-field">Drewno <select data-q="species">${species.map((k) => `<option value="${escapeHtml(k)}" ${k === `${bp.species}|${bp.cls}` ? 'selected' : ''}>${escapeHtml(k.replace('|', ', '))}</option>`).join('')}</select></label>
      <label class="clad-field">Pomiar w cenie <input type="checkbox" data-lump="measure" ${s.lumps.measure ? 'checked' : ''} /></label>
      <label class="clad-field">Transport w cenie <input type="checkbox" data-lump="transport" ${s.lumps.transport ? 'checked' : ''} /></label>
      <label class="clad-field">Deska podłogowa [zł/m²] <input type="number" min="0" data-q="floorboardPerM2" value="${s.floorboardPerM2 || ''}" placeholder="0" /></label>
      <label class="clad-field">Płyta OSB [zł/m²] <input type="number" min="0" data-q="osbPerM2" value="${s.osbPerM2 || ''}" placeholder="0" /></label>
      <label class="clad-field">Listwa przyścienna [zł/mb] <input type="number" min="0" data-q="skirtingPerMb" value="${s.skirtingPerMb || ''}" placeholder="0" /></label>
      <label class="clad-field">Obce pióro (podstopnice dywanowe) [zł/mb] <input type="number" min="0" data-q="looseTonguePerMb" value="${s.looseTonguePerMb}" /></label>
      <label class="clad-field">Kanały i obróbka krawędzi <input type="checkbox" data-q-check="edgeChannels" ${s.edgeChannels ? 'checked' : ''} /></label>
      <label class="clad-field">— cena [zł/stopień] <input type="number" min="0" data-q="edgeChannelsPerTread" value="${s.edgeChannelsPerTread}" /></label>
      <div class="clad-subhead">Harfa (balustrada od stopni do sufitu)</div>
      <label class="clad-field">Rurka metalowa [zł/mb] <input type="number" min="0" data-q="harpTubePerMb" value="${s.harpTubePerMb || ''}" placeholder="0" /></label>
      <label class="clad-field">Tralka drewniana harfy [zł/mb] <input type="number" min="0" data-q="harpBalusterPerMb" value="${s.harpBalusterPerMb || ''}" placeholder="0" /></label>
      <label class="clad-field">Uchwyt rurki na boku [zł/szt.] <input type="number" min="0" data-q="harpBracketPerPiece" value="${s.harpBracketPerPiece || ''}" placeholder="0" /></label>
      <label class="clad-field">Rurka kwadratowa harfy z oczkiem [zł/mb] <input type="number" min="0" data-q="harpLoopTubePerMb" value="${s.harpLoopTubePerMb || ''}" placeholder="0" /></label>
      <label class="clad-field">Oczko harfy — dopłata [zł/szt.] <input type="number" min="0" data-q="harpLoopPerPiece" value="${s.harpLoopPerPiece || ''}" placeholder="0" /></label>
      <label class="clad-field">Listwa montażowa na suficie [zł/mb] <input type="number" min="0" data-q="harpStripPerMb" value="${s.harpStripPerMb || ''}" placeholder="0" /></label>
      <div class="clad-subhead">Tralki metalowe z oczkiem</div>
      <label class="clad-field">Tralka metalowa prosta [zł/szt.] <input type="number" min="0" data-q="metalBalusterPerPiece" value="${s.metalBalusterPerPiece || ''}" placeholder="0" /></label>
      <label class="clad-field">Tralka metalowa z oczkiem [zł/szt.] <input type="number" min="0" data-q="metalLoopBalusterPerPiece" value="${s.metalLoopBalusterPerPiece || ''}" placeholder="0" /></label>
      <div class="clad-subhead">Wspólny cennik (jak w schodach samonośnych)</div>
      ${SHARED_PRICES.map(([id, label, unit]) => `<label class="clad-field">${label} [zł/${unit}] <input type="number" min="0" data-price="${id}" value="${priceValue(s, id) || ''}" placeholder="0" /></label>`).join('')}
      <div class="clad-subhead">Słupy — cena wg przekroju (najmniejszy przekrój ≥ słupa)</div>
      <table class="clad-table clad-posts-table"><thead><tr><th>przekrój [mm]</th><th>cena [zł]</th><th>za</th><th></th></tr></thead><tbody>${(bp.postPrices || []).map((r, k) => `<tr><td><input type="number" data-post="${k}" data-post-f="sectionMm" value="${r.sectionMm}" /></td><td><input type="number" data-post="${k}" data-post-f="price" value="${r.price}" /></td><td><select data-post="${k}" data-post-f="unit"><option value="szt" ${r.unit === 'szt' ? 'selected' : ''}>szt.</option><option value="mb" ${r.unit === 'mb' ? 'selected' : ''}>mb</option></select></td><td><button type="button" data-post-del="${k}">✕</button></td></tr>`).join('')}</tbody></table>
      <div class="clad-actions"><button type="button" data-post-add>+ Przekrój słupa</button></div>
      <div class="clad-subhead">Noski (antresola, podest, fajka) — cena wg głębokości (najmniejsza głębokość ≥ noska)</div>
      <table class="clad-table clad-posts-table"><thead><tr><th>głębokość do [mm]</th><th>cena [zł]</th><th>za</th><th></th></tr></thead><tbody>${(s.nosingPrices || []).map((r, k) => `<tr><td><input type="number" data-nosing="${k}" data-nosing-f="depthMm" value="${r.depthMm}" /></td><td><input type="number" data-nosing="${k}" data-nosing-f="price" value="${r.price}" /></td><td><select data-nosing="${k}" data-nosing-f="unit"><option value="szt" ${r.unit === 'szt' ? 'selected' : ''}>szt.</option><option value="mb" ${r.unit === 'mb' ? 'selected' : ''}>mb</option></select></td><td><button type="button" data-nosing-del="${k}">✕</button></td></tr>`).join('')}</tbody></table>
      <div class="clad-actions"><button type="button" data-nosing-add>+ Głębokość noska</button></div>
      <div class="clad-hint">${(s.nosingPrices || []).length ? 'Nosek głębszy niż wszystkie wiersze — bez ceny (dopisz wiersz).' : 'Pusta tabela — noski liczone z cennika desek (jak dotąd).'}</div>
      <div class="clad-subhead">Zasilacze LED — cena wg mocy (najmniejszy wystarczający)</div>
      <table class="clad-table clad-posts-table"><thead><tr><th>moc [W]</th><th>cena [zł]</th></tr></thead><tbody>${(bp.ledSupplyPrices || []).map((r, k) => `<tr><td><input type="number" data-supply="${k}" data-supply-f="powerW" value="${r.powerW}" /></td><td><input type="number" data-supply="${k}" data-supply-f="price" value="${r.price}" /></td></tr>`).join('')}</tbody></table>
      <table class="clad-table clad-rates-table"><thead><tr><th>Robocizna</th><th>ilość</th><th>stawka</th><th></th></tr></thead><tbody>${s.labour.map(rateRow).join('')}</tbody></table>
      <div class="clad-actions"><button type="button" data-own-add>+ Pozycja własna</button><button type="button" data-pricelist-save title="Ten sam plik co „Zapisz cały cennik” w schodach samonośnych">💾 Zapisz cały cennik</button><button type="button" data-pricelist-all title="Plik „Zapisz cały cennik” (albo projekt) — także z modułu samonośnego: deski, gatunki, słupy, tralki, poręcze, szkło, LED…">📂 Wczytaj cały cennik</button></div>
      <div class="clad-hint">Materiał stopni, podestów, podstopnic i nosków liczy się z cennika desek (jak w module samonośnym; ${escapeHtml(s.boardPricing ? 'wczytany cennik' : 'domyślny cennik DREWEX')}). Stawka 0 = bez ceny.</div>`;
  }
  const quoteChanged = () => {
    state.quote = sanitizeQuoteSettings(state.quote);
    renderQuote();
    renderOffer();
  };
  // the shared material prices shown here (material id, label, unit) — the rest of the list travels with the file
  const SHARED_PRICES = [
    ['railing-handrail', 'Poręcz', 'mb'],
    ['railing-handrail-socha', 'Poręcz Socha', 'mb'],
    ['railing-post-socha', 'Słup Socha (zamiast cennika słupów)', 'szt.'],
    ['railing-baluster', 'Tralka', 'szt.'],
    ['railing-glass', 'Szkło VSG', 'm²'],
    ['railing-glass-fixing', 'Uchwyt / rotula szyby', 'szt.'],
    ['railing-wall-bracket', 'Wspornik poręczy ściennej', 'szt.'],
    ['led-strip', 'Taśma LED', 'mb'],
    ['led-profile', 'Profil LED', 'mb'],
  ];
  const priceValue = (s, id) => s.priceList.find((p) => p.materialId === id)?.price;
  const download = (text, name) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $('.clad-rates').addEventListener('change', (ev) => {
    const el = ev.target;
    const s = state.quote;
    if (el.dataset.rate) s.labour.find((r) => r.id === el.dataset.rate).rate = Number(el.value) || 0;
    else if (el.dataset.ownQty) s.labour.find((r) => r.id === el.dataset.ownQty).qty = Number(el.value) || 0;
    else if (el.dataset.price) s.priceList.find((p) => p.materialId === el.dataset.price).price = Number(el.value) || 0;
    else if (el.dataset.supply !== undefined) s.boardPricing.ledSupplyPrices[Number(el.dataset.supply)][el.dataset.supplyF] = Number(el.value) || 0;
    else if (el.dataset.nosing !== undefined) {
      const row = s.nosingPrices[Number(el.dataset.nosing)];
      row[el.dataset.nosingF] = el.dataset.nosingF === 'unit' ? el.value : Number(el.value) || 0;
    } else if (el.dataset.post !== undefined) {
      const row = s.boardPricing.postPrices[Number(el.dataset.post)];
      row[el.dataset.postF] = el.dataset.postF === 'unit' ? el.value : Number(el.value) || 0;
    }
    else if (el.dataset.lump) s.lumps[el.dataset.lump] = el.checked;
    else if (el.dataset.qCheck) s[el.dataset.qCheck] = el.checked;
    else if (el.dataset.q === 'withInstallation') s.withInstallation = el.value === '1';
    else if (el.dataset.q === 'species') {
      const [species, cls] = el.value.split('|');
      s.boardPricing = { ...(s.boardPricing || createDefaultBoardPricing()), species, cls };
    } else if (el.dataset.q) s[el.dataset.q] = Number(el.value) || 0;
    quoteChanged();
  });
  const priceListInput = $('.clad-pricelist-file');
  // the WHOLE price list (the self-supporting file format): the general list, the board pricing with the posts
  const priceListAllInput = $('.clad-pricelist-all-file');
  priceListAllInput.addEventListener('change', () => {
    const file = priceListAllInput.files?.[0];
    priceListAllInput.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        // a concrete PROJECT file: its whole quote settings' prices (the shared part + the module's)
        const source = data?._type === 'schody3d-beton' ? { _type: 'schody3d-cennik', ...(data.quote || {}) } : data;
        const read = applyPriceListFile(state.quote, source);
        const block = data?._type === 'schody3d-beton' ? claddingPricesOf(sanitizeQuoteSettings(data.quote)) : data?.cladding;
        if (block) state.quote = applyCladdingPrices(state.quote, block);
        quoteChanged();
        meta(`Wczytano cennik: ${read.prices} cen, ${read.boards} wierszy desek, ${read.posts} przekrojów słupów${block ? `, robocizna (${block.labour?.length || 0} stawek)` : ' — bez robocizny (plik z modułu samonośnego)'}`);
      } catch (e) {
        window.alert(`Nie można wczytać cennika: ${e.message}`);
      }
    };
    reader.readAsText(file);
  });
  $('.clad-rates').addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.ownAdd !== undefined) {
      const label = window.prompt('Nazwa pozycji (np. „Demontaż starych stopni”):');
      if (!label) return;
      const unit = window.prompt(`Jednostka (${Object.values(LABOUR_UNITS).join(' / ')}):`, 'szt') || 'szt';
      state.quote.labour.push({ id: `own-${Date.now().toString(36)}`, label, unit, rate: 0, qty: 1 });
      quoteChanged();
    } else if (b.dataset.ownDel) {
      state.quote.labour = state.quote.labour.filter((r) => r.id !== b.dataset.ownDel);
      quoteChanged();
    } else if (b.dataset.pricelistLoad !== undefined) {
      priceListInput.click();
    } else if (b.dataset.postAdd !== undefined) {
      state.quote.boardPricing.postPrices.push({ sectionMm: 120, price: 0, unit: 'szt' });
      quoteChanged();
    } else if (b.dataset.nosingAdd !== undefined) {
      state.quote.nosingPrices = [...(state.quote.nosingPrices || []), { depthMm: 170, price: 0, unit: 'szt' }];
      quoteChanged();
    } else if (b.dataset.nosingDel !== undefined) {
      state.quote.nosingPrices.splice(Number(b.dataset.nosingDel), 1);
      quoteChanged();
    } else if (b.dataset.postDel !== undefined) {
      state.quote.boardPricing.postPrices.splice(Number(b.dataset.postDel), 1);
      quoteChanged();
    } else if (b.dataset.pricelistSave !== undefined) {
      // (the shared file + the module's own block: the labour rates and prices — labour.js claddingPricesOf)
      download(JSON.stringify({ ...priceListToFile(state.quote), cladding: claddingPricesOf(state.quote) }, null, 2), 'cennik-schody.json');
    } else if (b.dataset.pricelistAll !== undefined) {
      priceListAllInput.click();
    }
  });
  priceListInput.addEventListener('change', () => {
    const file = priceListInput.files?.[0];
    priceListInput.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        // the shared reader fills a settings object like the self-supporting one; the module keeps its board pricing
        const tmp = { priceList: [], wasteFactors: {}, boardPricing: createDefaultBoardPricing() };
        const read = applyPriceListFile(tmp, reader.result);
        state.quote.boardPricing = tmp.boardPricing;
        quoteChanged();
        meta(`Wczytano cennik desek (${read.boards} wierszy)`);
      } catch (e) {
        window.alert(`Nie można wczytać cennika: ${e.message}`);
      }
    };
    reader.readAsText(file);
  });

  // --- the offer (stage 6): the quote as the client's offer — the SHARED offer document (offer/offerDocument.js) ---
  const COMPANY_KEY = 'stair3d.company'; // the same company data as the self-supporting offer (this browser)
  // (as offer/offerModel.js createDefaultCompany: + the offer's handler and the opening hours — the modern offer)
  const COMPANY_FIELDS = { name: '', address: '', nip: '', phone: '', email: '', www: '', contactName: '', contactPhone: '', contactEmail: '', hours: '' };
  const readCompany = () => {
    try {
      const c = JSON.parse(localStorage.getItem(COMPANY_KEY) || 'null') || {};
      return { ...COMPANY_FIELDS, ...Object.fromEntries(Object.entries(c).filter(([, v]) => typeof v === 'string')) };
    } catch {
      return { ...COMPANY_FIELDS };
    }
  };
  let company = readCompany();
  // the modern hero's own picture (an AI render from the presentation, or a file) — this session only (test, 2026-11-06)
  let aiHero = null;
  // the frames chosen in the presentation for the offer's last page (the shared app/offerFramesPanel.js) — session only
  let offerGallery = [];
  const readLogo = () => {
    try {
      const l = JSON.parse(localStorage.getItem('stair3d.presentationLogo') || 'null');
      return typeof l?.dataUrl === 'string' && /^data:image\/(png|jpeg|webp|gif|svg\+xml);/.test(l.dataUrl) ? l.dataUrl : null;
    } catch {
      return null;
    }
  };
  function renderOffer() {
    if (state.pane !== 'offer' || !state.built) return;
    const o = state.offer;
    const { q, floor } = offerQuote();
    const offer = buildCladdingOffer(q, o);
    const field = (path, label, value, type = 'text') => `<label class="clad-field">${label} <input type="${type}" data-offer="${path}" value="${escapeHtml(String(value ?? ''))}" /></label>`;
    const rowHtml = (r) => `<tr class="${r.hidden ? 'clad-hidden-row' : ''}"><td><input type="checkbox" data-line-show="${escapeHtml(r.id)}" ${r.hidden ? '' : 'checked'} title="w ofercie" /></td><td><input type="text" data-line-label="${escapeHtml(r.id)}" value="${escapeHtml(r.label)}" /></td><td class="n">${money(r.net)}</td></tr>`;
    const extraHtml = (x, k) => `<tr><td><button type="button" data-extra-del="${k}">✕</button></td><td><input type="text" data-extra="${k}" data-extra-f="label" value="${escapeHtml(x.label)}" /> <input type="number" data-extra="${k}" data-extra-f="qty" value="${x.qty}" class="clad-small" /> <input type="text" data-extra="${k}" data-extra-f="unit" value="${escapeHtml(x.unit)}" class="clad-small" /> × <input type="number" data-extra="${k}" data-extra-f="unitNet" value="${x.unitNet}" class="clad-small" /> zł</td><td class="n">${money(x.qty * x.unitNet)}</td></tr>`;
    $('.clad-offer').innerHTML = `
      ${field('client.name', 'Klient', o.client.name)}${field('client.address', 'Adres', o.client.address)}${field('client.phone', 'Telefon', o.client.phone)}${field('client.email', 'E-mail', o.client.email)}
      <label class="clad-field">Nr oferty <span><input type="text" data-offer="offerNumber" value="${escapeHtml(o.offerNumber)}" /><button type="button" data-offer-number title="Zaproponuj numer">#</button></span></label>
      ${field('validityDays', 'Ważna [dni]', o.validityDays, 'number')}
      <label class="clad-field">Styl oferty <select data-offer="offerStyle"><option value="classic" ${o.offerStyle !== 'modern' ? 'selected' : ''}>klasyczny</option><option value="modern" ${o.offerStyle === 'modern' ? 'selected' : ''}>nowoczesny</option></select></label>
      ${o.offerStyle === 'modern' ? `${field('offerEyebrow', 'Nadtytuł', o.offerEyebrow)}${field('offerTitle', 'Tytuł', o.offerTitle)}${field('offerSubtitle', 'Podtytuł', o.offerSubtitle)}${field('leadTime', 'Termin realizacji', o.leadTime)}${field('leadTimeNote', 'Opis terminu', o.leadTimeNote)}<label class="clad-field">Cena zawiera dostawę <input type="checkbox" data-offer="deliveryIncluded" ${o.deliveryIncluded ? 'checked' : ''} /></label><label class="clad-field">Kod QR z kontaktem <input type="checkbox" data-offer="showContactQr" ${o.showContactQr ? 'checked' : ''} /></label><div class="clad-field">Obraz po lewej: <b>${aiHero ? `${{ ai: 'obraz AI', frame: 'kadr z prezentacji' }[aiHero.source] || 'obraz z pliku'} (${aiHero.full ? 'cała wysokość' : `środek ${HERO_BOX_MM.width} × ${HERO_BOX_MM.height}`})` : 'wizualizacja 3D'}</b> <button type="button" data-hero-file title="Własny obraz (np. zdjęcie realizacji) zamiast wizualizacji">Z pliku…</button>${aiHero ? ' <button type="button" data-hero-remove>Wróć do wizualizacji 3D</button>' : ''}<input type="file" accept="image/*" data-hero-input hidden /></div><div class="clad-hint">Obraz AI: 🎬 Prezentacja → „✨ Obraz AI do oferty” (test); kadr z widoku 3D: „🖼 Kadry do oferty”.</div><div class="clad-hint">Strona 1 — oferta z wizualizacją w pionie, strona 2 — dane techniczne. Pusty nadtytuł = „Schody drewniane [z montażem]”, pusty tytuł = „Schody drewniane na betonie — materiał”.</div>` : ''}
      <label class="clad-field">Pozycje w ofercie <select data-offer="mode">${Object.entries(OFFER_MODES).map(([k, l]) => `<option value="${k}" ${o.mode === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      ${field('discountPct', 'Rabat [%] (wliczony w ceny pozycji)', o.discountPct, 'number')}
      ${field('materialAdjustPct', 'Materiał ± [%] (+ narzut, − obniżka)', o.materialAdjustPct, 'number')}${field('labourAdjustPct', 'Montaż ± [%] (+ narzut, − obniżka)', o.labourAdjustPct, 'number')}
      ${o.materialAdjustPct || o.labourAdjustPct ? `<div class="clad-hint">Wliczone w ceny pozycji (przed rabatem; pozycje dodatkowe bez zmian): materiał ${money(q.totals.materialNet)} → ${money(q.totals.materialNet * (1 + o.materialAdjustPct / 100))} zł, montaż ${money(q.totals.labourNet)} → ${money(q.totals.labourNet * (1 + o.labourAdjustPct / 100))} zł. Kosztorys pokazuje ceny bez korekty.</div>` : ''}
      <label class="clad-field">Tabela wygody i przepisów <input type="checkbox" data-offer="showComfort" ${o.showComfort ? 'checked' : ''} /></label>
      <div class="clad-field">Wizualizacje — osobna strona (do 6 kadrów): <b>${offerGallery.length ? `${offerGallery.length} ${offerGallery.length === 1 ? 'kadr' : offerGallery.length < 5 ? 'kadry' : 'kadrów'}` : 'brak (🎬 Prezentacja → „🖼 Kadry do oferty”)'}</b>${offerGallery.length ? ' <button type="button" data-gallery-clear>Wyczyść</button>' : ''}</div>
      ${floor ? `<label class="clad-field">Dolicz piętro „${escapeHtml(floor.name)}” <input type="checkbox" data-offer="includeLinkedFloor" ${o.includeLinkedFloor ? 'checked' : ''} /></label><div class="clad-hint">${floor.error ? `Nie da się wycenić piętra: ${escapeHtml(floor.error)}` : floor.blocked ? 'Jego kosztorys jest zablokowany przez błędy walidacji — nie zostanie doliczony (rozwiąż je w jego projekcie).' : state.floor.reference.other?.kind === 'cladding' ? 'Wycenione cennikiem (i robocizną) tego projektu, pozycje razem z tymi; w danych technicznych jego rzut i parametry.' : 'Schody samonośne (inny typ) — wycenione własnym cennikiem z ich projektu (z CNC + projekt i montażem), pozycje razem z tymi; w danych technicznych ich rzut i parametry.'}</div>` : ''}
      <table class="clad-table clad-offer-rows"><thead><tr><th></th><th>pozycja (nazwę można zmienić)</th><th>netto</th></tr></thead><tbody>${offer.rows.map(rowHtml).join('')}${o.extras.map(extraHtml).join('')}</tbody></table>
      <div class="clad-actions"><button type="button" data-extra-add>+ Pozycja dodatkowa</button></div>
      <label class="clad-field clad-notes">Wstęp (drukowany na początku oferty) <textarea data-offer="intro" rows="4" placeholder="np. krótki opis schodów — albo „✨ Tekst oferty i mail (AI)”">${escapeHtml(o.intro)}</textarea></label>
      <div class="clad-actions"><button type="button" data-ai-text title="AI (Google Gemini) pisze wstęp oferty, tytuł i mail do klienta z danych tej oferty — bez danych klienta">✨ Tekst oferty i mail (AI)</button></div>
      <label class="clad-field clad-notes">Uwagi w ofercie <textarea data-offer="notes" rows="3">${escapeHtml(o.notes)}</textarea></label>
      ${extraElementsNote(state.quote) ? `<div class="clad-hint">Dopisane w uwagach oferty (elementy dodatkowe z kosztorysu): „${escapeHtml(extraElementsNote(state.quote))}”</div>` : ''}
      <table class="clad-table clad-totals"><tbody><tr><td>Razem netto</td><td>${money(offer.totals.net)} zł</td></tr><tr><td>VAT ${offer.totals.vatRatePct}%</td><td>${money(offer.totals.vat)} zł</td></tr><tr><td><b>Razem brutto</b></td><td><b>${money(offer.totals.gross)} zł</b></td></tr></tbody></table>
      ${q.unpriced ? `<div class="clad-finding warning">${q.unpriced} pozycji kosztorysu jest bez ceny — oferta ich nie liczy (zakładka Kosztorys).</div>` : ''}
      <div class="clad-actions"><button type="button" data-print-offer>📄 Drukuj ofertę (PDF)</button><button type="button" data-print-estimate>🧾 Drukuj kosztorys</button></div>
      <div class="clad-subhead">📦 Model 3D dla klienta (bez cen i parametrów projektu)</div>
      <div class="clad-actions"><button type="button" data-client-model="html" title="Jeden plik HTML: przeglądarka 3D z widokami, ścianami i stropem, miarką, logo i danymi schodów — otwiera się w każdej przeglądarce, także na telefonie, bez internetu">HTML (przeglądarka)</button><button type="button" data-client-model="glb" title="Sam model: Windows (Podgląd 3D), Android, dowolny program 3D">GLB</button><button type="button" data-client-model="usdz" title="Sam model dla iPhone / iPad: podgląd 3D i AR („schody w pokoju”)">USDZ (iPhone)</button></div>
      <div class="clad-hint clad-client-status"></div>`;
    const c = company;
    const cf = (k, label) => `<label class="clad-field">${label} <input type="text" data-company="${k}" value="${escapeHtml(c[k] || '')}" /></label>`;
    $('.clad-company').innerHTML = `${cf('name', 'Nazwa')}${cf('address', 'Adres')}${cf('nip', 'NIP')}${cf('phone', 'Telefon')}${cf('email', 'E-mail')}${cf('www', 'WWW')}<div class="clad-subhead">Opiekun oferty (styl nowoczesny)</div>${cf('contactName', 'Imię i nazwisko')}${cf('contactPhone', 'Telefon')}${cf('contactEmail', 'E-mail')}<label class="clad-field clad-notes">Godziny otwarcia <textarea data-company="hours" rows="2" placeholder="pn–pt 7:00–16:00&#10;sob. 7:00–14:00">${escapeHtml(c.hours || '')}</textarea></label><div class="clad-hint">Te same dane co w ofercie schodów samonośnych; logo — z trybu Prezentacji.</div>`;
  }
  const offerChanged = () => {
    state.offer = sanitizeCladdingOffer(state.offer);
    renderOffer();
  };
  $('.clad-offer').addEventListener('change', (ev) => {
    const el = ev.target;
    const o = state.offer;
    if (el.matches('[data-hero-input]')) {
      const f = el.files?.[0];
      if (!f) return;
      const r = new FileReader();
      r.onload = () => {
        aiHero = { img: String(r.result), full: true, source: 'file' };
        renderOffer();
      };
      r.readAsDataURL(f);
      return;
    }
    if (el.dataset.offer) {
      const path = el.dataset.offer.split('.');
      const v = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value;
      if (path.length === 2) o[path[0]] = { ...o[path[0]], [path[1]]: v };
      else o[path[0]] = v;
    } else if (el.dataset.lineShow) {
      o.lineEdits = { ...o.lineEdits, [el.dataset.lineShow]: { ...(o.lineEdits[el.dataset.lineShow] || {}), hidden: !el.checked } };
    } else if (el.dataset.lineLabel) {
      o.lineEdits = { ...o.lineEdits, [el.dataset.lineLabel]: { ...(o.lineEdits[el.dataset.lineLabel] || {}), label: el.value } };
    } else if (el.dataset.extra !== undefined) {
      const x = o.extras[Number(el.dataset.extra)];
      x[el.dataset.extraF] = el.type === 'number' ? Number(el.value) : el.value;
    }
    offerChanged();
  });
  $('.clad-offer').addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.offerNumber !== undefined) {
      state.offer.offerNumber = suggestOfferNumber();
      offerChanged();
    } else if (b.dataset.aiText !== undefined) {
      aiTextPanel.toggle();
    } else if (b.dataset.extraAdd !== undefined) {
      state.offer.extras.push({ id: `extra-${Date.now().toString(36)}`, label: 'Pozycja dodatkowa', qty: 1, unit: 'szt.', unitNet: 0 });
      offerChanged();
    } else if (b.dataset.extraDel !== undefined) {
      state.offer.extras.splice(Number(b.dataset.extraDel), 1);
      offerChanged();
    } else if (b.dataset.printOffer !== undefined) {
      printOffer();
    } else if (b.dataset.heroFile !== undefined) {
      b.parentElement.querySelector('[data-hero-input]').click();
    } else if (b.dataset.heroRemove !== undefined) {
      aiHero = null;
      renderOffer();
    } else if (b.dataset.galleryClear !== undefined) {
      offerGallery = [];
      renderOffer();
    } else if (b.dataset.printEstimate !== undefined) {
      printHtml(buildEstimateHTML({ quote: buildCladdingQuote(state.built, state.quote), projectName: state.projectName }));
    } else if (b.dataset.clientModel) {
      const status = $('.clad-client-status');
      status.textContent = 'Przygotowuję model…';
      clientModel(b.dataset.clientModel)
        .then(() => (status.textContent = ''))
        .catch((e) => (status.textContent = `Nie udało się: ${e.message}`));
    }
  });
  $('.clad-company').addEventListener('change', (ev) => {
    const k = ev.target.dataset.company;
    if (!k) return;
    company = { ...company, [k]: ev.target.value };
    try {
      localStorage.setItem(COMPANY_KEY, JSON.stringify(company));
    } catch {
      /* no storage — kept until the tab is closed */
    }
  });
  // the offer's 3D picture: the module's own scene in the standard iso view (created if the 3D was never opened)
  // the modern offer asks for its strip (the sheet's whole height) on its own background (scene/offerFraming.js, `fill`
  // half way between the whole stair and the strip's height — user decision 2026-11-06): a studio picture — no grid /
  // axes / walls / linked floor, the slab with its opening kept (when shown), the floor only as its shadow
  function offerImage3D({ width = 1600, height = 1000, background = null, fit = false, fill = 'contain' } = {}) {
    if (!sceneApi) {
      const prev = state.view;
      setView('3d');
      setView(prev);
    }
    if (!sceneApi || !root) return null;
    const box = new THREE.Box3().setFromObject(root);
    let center = box.getCenter(new THREE.Vector3());
    let radius = Math.max(1000, box.getSize(new THREE.Vector3()).length() / 2);
    if (!background) return sceneApi.renderViewImage({ width, height, view: 'iso', center, radius }).toDataURL('image/jpeg', 0.9);
    const room = root.getObjectByName('Room');
    const switched = [
      [sceneApi.helpers.grid, false],
      [sceneApi.helpers.axes, false],
      [sceneApi.helpers.ground, false],
      [sceneApi.helpers.shadowCatcher, true],
      ...(room ? room.children.filter((c) => c.name !== 'Slab').map((c) => [c, false]) : []),
      ...(state.floor?.group ? [[state.floor.group, false]] : []),
    ];
    const was = switched.map(([o]) => o.visible);
    switched.forEach(([o, v]) => (o.visible = v));
    const backgroundWas = sceneApi.scene.background;
    sceneApi.setBackground(background);
    try {
      if (fit) {
        // (the stair only: the box without the room / the linked floor)
        const stairBox = new THREE.Box3();
        for (const c of root.children) if (c.visible && c.name !== 'Room') stairBox.expandByObject(c);
        ({ center, radius } = fitViewToBox(stairBox, { aspect: width / height, fovDeg: sceneApi.camera.fov, fill }));
      }
      return sceneApi.renderViewImage({ width, height, view: 'iso', center, radius }).toDataURL('image/jpeg', 0.92);
    } finally {
      switched.forEach(([o], i) => (o.visible = was[i]));
      sceneApi.scene.background = backgroundWas;
    }
  }
  // the model 3D for the client (export/clientModel.js + the shared export/clientModelExport.js and its viewer)
  async function clientModel(kind) {
    const scene = claddingClientScene(state.built);
    const name = `${(state.projectName || 'schody-na-beton').replace(/[^\p{L}\p{N}_ -]+/gu, '').trim() || 'schody-na-beton'}_model_3d`;
    const binary = (data, file, type) => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([data], { type }));
      a.download = file;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
    if (kind === 'usdz') return binary(await sceneToUSDZ(scene), `${name}.usdz`, 'model/vnd.usdz+zip');
    const glb = await sceneToGLB(scene);
    if (kind === 'glb') return binary(glb, `${name}.glb`, 'model/gltf-binary');
    const { default: runtime } = await import('virtual:client-viewer-runtime');
    const html = clientViewerHTML({ glbBase64: arrayBufferToBase64(glb), title: state.projectName || 'Schody na beton', logo: readLogo(), facts: claddingClientFacts(state.built, state.quote), runtime });
    downloadTextFile(html, `${name}.html`, 'text/html');
  }
  // the linked floor counted into the offer (user decisions 2026-11-07: THIS project's prices — its whole quote settings
  // for a concrete floor, its price list / board pricing for a self-supporting one priced by the app — all the items in
  // one list, the technical page for both floors): {name, quote?, blocked?, facts, planSvg} or null
  function linkedFloorPart() {
    const ref = state.floor?.reference;
    if (!ref || ref.error || !ref.other) return null;
    const name = ref.name || (ref.level === 'above' ? 'piętro wyżej' : 'piętro niżej');
    try {
      if (ref.other.kind === 'cladding') {
        const p = claddingFloorOfferPart(ref.ref.file, { quoteSettings: state.quote });
        return { name, quote: p.quote, facts: p.facts, planSvg: p.planSvg };
      }
      if (!host.priceLinkedStair) return null;
      // (another kind of stair: priced from its own file by the app — user decision 2026-11-07)
      const p = host.priceLinkedStair(ref);
      if (!p) return null;
      return { name, blocked: !!p.blocked, quote: p.blocked ? null : quoteFromOfferLines(p.lines, buildCladdingQuote(state.built, state.quote).totals.vatPct), facts: p.facts, planSvg: p.planSvg };
    } catch (e) {
      return { name, error: e.message };
    }
  }
  /** The offer's quote: this floor's, plus the linked floor's when counted in. */
  function offerQuote() {
    const q = buildCladdingQuote(state.built, state.quote);
    const floor = linkedFloorPart();
    const counted = state.offer.includeLinkedFloor && floor?.quote ? floor : null;
    return { q: counted ? mergeQuotes(q, counted.quote, counted.name) : q, floor, counted };
  }
  // „✨ Tekst oferty i mail (AI)” — the shared panel (user request 2026-11-26): the intro, the title, the e-mail
  const aiTextPanel = createAiOfferTextPanel({
    getContext: () => {
      if (!state.built) return null;
      const { q } = offerQuote();
      return { kind: 'cladding', facts: claddingOfferFacts(state.built, state.quote), offer: buildCladdingOffer(q, state.offer), settings: { ...state.offer, notes: offerNotes(state.offer.notes, state.quote) }, company };
    },
    onApply: (patch) => {
      Object.assign(state.offer, patch);
      offerChanged();
    },
  });
  function printOffer() {
    const { q, counted } = offerQuote();
    const offer = buildCladdingOffer(q, state.offer);
    if (!offer.lines.length) {
      window.alert('Brak pozycji z ceną — uzupełnij cennik w zakładce Kosztorys.');
      return;
    }
    const facts = claddingOfferFacts(state.built, state.quote);
    const modern = state.offer.offerStyle === 'modern';
    // (the extra elements of the quote named in the notes — not shown in the visualisation)
    const settings = { ...state.offer, notes: offerNotes(state.offer.notes, state.quote) };
    const input = {
      offer,
      facts,
      // (the modern hero over the sheet's whole height — user decision 2026-11-06)
      settings: modern ? { ...settings, heroFull: aiHero ? aiHero.full : true } : settings,
      company,
      logoDataUrl: readLogo(),
      image3d: modern && aiHero ? aiHero.img : modern ? offerImage3D({ width: 960, height: Math.round((960 * HERO_FULL_MM.height) / HERO_FULL_MM.width), background: HERO_BACKGROUND, fit: true, fill: 0.5 }) : offerImage3D(),
      planSvg: renderCladdingPlanSVG(state.built, { clientView: true }),
      projectName: state.projectName,
      floors: counted ? [{ name: counted.name, facts: counted.facts, planSvg: counted.planSvg }] : [],
      gallery: offerGallery,
    };
    printHtml(modern ? buildModernOfferHTML(input) : buildOfferHTML(input));
  }
  rootEl.querySelectorAll('[data-pane="offer"]').forEach((b) => b.addEventListener('click', () => renderOffer()));

  // --- the stair on the next floor (a self-supporting or a concrete project file) ---------------------------------
  const floorEl = $('.clad-floor');
  const floorFile = $('.clad-floor-file');
  let floorLevel = 'above';
  if (!host.linkFloor) $('.clad-floor-box').hidden = true;
  function renderFloorPanel() {
    const ref = state.config.referenceFloor;
    if (!ref) {
      floorEl.innerHTML = `<div class="clad-actions"><button type="button" data-floor-load="above">Wczytaj piętro wyżej…</button><button type="button" data-floor-load="below">Wczytaj piętro niżej…</button></div><div class="clad-hint">Projekt schodów samonośnych albo na beton (plik .json). Pokazany w 3D i na planie, sprawdzana skrajnia między biegami.</div>`;
      return;
    }
    const n = (f, label) => `<label class="clad-field">${label} <input type="number" data-floor="${f}" value="${r0(ref[f])}" /></label>`;
    floorEl.innerHTML = `<div><b>${escapeHtml(ref.name || 'piętro')}</b> — ${ref.level === 'above' ? 'wyżej' : 'niżej'}</div>
      ${n('dxMm', 'Przesunięcie X [mm]')}${n('dyMm', 'Przesunięcie Y [mm]')}
      <label class="clad-field">Obrót <select data-floor="rotationDeg">${[0, 90, 180, 270].map((d) => `<option value="${d}" ${d === ref.rotationDeg ? 'selected' : ''}>${d}°</option>`).join('')}</select></label>
      <label class="clad-field">Lustro <input type="checkbox" data-floor="mirror" ${ref.mirror ? 'checked' : ''} /></label>
      <div class="clad-actions"><button type="button" data-floor-remove>Usuń piętro</button></div>`;
  }
  floorEl.addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.floorLoad) {
      floorLevel = b.dataset.floorLoad;
      floorFile.click();
    } else if (b.dataset.floorRemove !== undefined) {
      change((c) => (c.referenceFloor = null));
    }
  });
  floorEl.addEventListener('change', (ev) => {
    const f = ev.target.dataset.floor;
    if (!f) return;
    change((c) => {
      c.referenceFloor = { ...c.referenceFloor, [f]: f === 'mirror' ? ev.target.checked : Number(ev.target.value) };
    });
  });
  floorFile.addEventListener('change', () => {
    const file = floorFile.files?.[0];
    floorFile.value = '';
    if (!file || !host.readFloorFile) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const { name, file: data } = host.readFloorFile(reader.result, file.name);
        change((c) => (c.referenceFloor = { name, level: floorLevel, file: data, dxMm: 0, dyMm: 0, rotationDeg: 0, mirror: false }));
      } catch (e) {
        window.alert(`Nie udało się wczytać piętra: ${e.message}`);
      }
    };
    reader.readAsText(file);
  });
  // the link: built on every rebuild (the shared check — its findings join the module's, its stair shown)
  function linkFloor() {
    state.floor = null;
    if (!state.config.referenceFloor || !host.linkFloor) return;
    try {
      state.floor = host.linkFloor(claddingAsFloor(state.built));
    } catch (e) {
      state.floor = { reference: { error: e.message, diagnostics: [] }, group: null };
    }
  }

  // the cover stringers and the balustrade: per flight and side (a walled side gets neither — the skirting there)
  const sidesEl = $('.clad-sides');
  function renderSides() {
    const n = state.built?.concrete.flights ?? 1;
    const c = state.config;
    // (a side may be walled on some steps only: the cover stringer / balustrade go along its open stretches, the wall
    // handrail along its walled ones — each offered where the side has such a stretch)
    const runsOf = (f, side) => (state.built?.sideRuns || []).filter((r) => r.key.flight === f && r.key.side === side);
    const has = (f, side, atWall) => runsOf(f, side).some((r) => r.walled === atWall);
    const box = (field, f, side, atWall = false) => `<label><input type="checkbox" data-side-field="${field}" data-side="${f}:${side}" ${c[field]?.[f]?.[side] ? 'checked' : ''} ${!has(f, side, atWall) ? `disabled title="${atWall ? 'tylko przy ścianie' : 'cała strona przy ścianie'}"` : ''}/> ${side === 'left' ? 'L' : 'P'}</label>`;
    // the balustrade per side: on / off, its own infill and the steps it runs along (user request 2026-11-18)
    const railCell = (f, side) => {
      const on = !!c.railingSides?.[f]?.[side];
      if (!on) return `<div class="clad-rail-side">${box('railingSides', f, side)}</div>`;
      const own = c.railingInfillSides?.[f]?.[side] || '';
      const nums = runsOf(f, side).filter((r) => !r.walled && !r.end).flatMap((r) => r.pieces.map((p) => p.element.index + 1));
      // its pieces (user report 2026-11-23: a straight flight with a landing — 1–9, then 11 to the end)
      const ranges = railingRangesOf(c, { flight: Number(f), side });
      const infill = `<select class="clad-small" data-infill-side="${f}:${side}" title="Wypełnienie balustrady na tym boku"><option value="" ${own ? '' : 'selected'}>jak domyślne (${escapeHtml(RAILING_INFILLS[c.railingInfill])})</option>${Object.entries(RAILING_INFILLS).map(([k, l]) => `<option value="${k}" ${own === k ? 'selected' : ''}>${escapeHtml(l)}</option>`).join('')}</select>`;
      const num = (i, k, ph, title) => `<input type="number" min="1" step="1" class="clad-small clad-range" data-range-side="${f}:${side}" data-range-i="${i}" data-range-f="${k}" value="${ranges[i][k] ?? ''}" placeholder="${ph ?? ''}" title="${title}" />`;
      const lo = nums.length ? Math.min(...nums) : '';
      const hi = nums.length ? Math.max(...nums) : '';
      const pieces = ranges.map((_, i) => `<span class="clad-range-wrap">${ranges.length > 1 ? `odc. ${i + 1}: ` : ''}stopnie ${num(i, 'from', lo, 'Od stopnia nr (jak na planie) — puste = od początku')}–${num(i, 'to', hi, 'Do stopnia nr (jak na planie) — puste = do końca')}${ranges.length > 1 ? ` <button type="button" class="clad-small" data-range-del="${f}:${side}:${i}" title="Usuń ten odcinek balustrady">×</button>` : ''}</span>`).join(' ');
      const add = `<button type="button" class="clad-small" data-range-add="${f}:${side}" title="Kolejny odcinek balustrady na tym boku (np. przerwa na podeście: 1–9 i 11–16)">+ odcinek</button>`;
      // the side reaching the stair's exit: its last post on the floor above (user request 2026-11-18)
      const last = state.built?.concrete.elements.at(-1);
      const atExit = runsOf(f, side).some((r) => !r.walled && !r.end && r.pieces.at(-1)?.element === last && !r.pieces.at(-1)?.flat);
      const floor = atExit ? ` <label class="clad-range-wrap" title="Balustrada przechodzi za ostatni stopień, ostatni słup stoi na podłodze piętra (na nosku antresoli)"><input type="checkbox" data-floor-side="${f}:${side}" ${c.railingEndOnFloorSides?.[f]?.[side] ? 'checked' : ''} /> ostatni słup na podłodze</label>` : '';
      return `<div class="clad-rail-side">${box('railingSides', f, side)} ${infill} ${pieces} ${add}${floor}</div>`;
    };
    // the skirting per walled side (user request 2026-12-07 — „listwa po lewej stronie przy ścianie”)
    const skirtBox = (f, side) => `<label><input type="checkbox" data-skirt-side="${f}:${side}" ${has(f, side, true) && skirtedSide(c, { flight: f, side }) ? 'checked' : ''} ${!has(f, side, true) ? 'disabled title="tylko przy ścianie"' : ''}/> ${side === 'left' ? 'L' : 'P'}</label>`;
    sidesEl.innerHTML =
      `<table class="clad-table"><thead><tr><th></th><th>wanga obiciowa</th><th>balustrada</th><th>poręcz przyścienna</th><th>listwa</th></tr></thead><tbody>` +
      Array.from({ length: n }, (_, f) => `<tr><td>Bieg ${f + 1}</td><td>${box('coverStringers', f, 'left')} ${box('coverStringers', f, 'right')}</td><td>${railCell(f, 'left')}${railCell(f, 'right')}</td><td>${box('wallRails', f, 'left', true)} ${box('wallRails', f, 'right', true)}</td><td>${skirtBox(f, 'left')} ${skirtBox(f, 'right')}</td></tr>`).join('') +
      `</tbody></table><div class="clad-hint">L / P = strona lewa / prawa patrząc w górę biegu. Przy ścianie — listwa przyścienna (jej wymiary i rodzaj w „Wykończenie → Listwy i wangi obiciowe”) i poręcz przyścienna na uchwytach (ustawienia w „Poręcz przyścienna”).</div>`;
  }
  // a side's balustrade pieces (railingRangeSides[f][side] = [{from?, to?}, …]) edited as a list
  function editRanges(f, side, edit) {
    change((c) => {
      const all = { ...(c.railingRangeSides || {}) };
      const sides = { ...(all[f] || {}) };
      const list = railingRangesOf(c, { flight: Number(f), side }).map((r) => ({ ...(r.from ? { from: r.from } : {}), ...(r.to ? { to: r.to } : {}) }));
      edit(list);
      sides[side] = list;
      all[f] = sides;
      c.railingRangeSides = all;
    });
  }
  sidesEl.addEventListener('click', (ev) => {
    const { rangeAdd, rangeDel } = ev.target.dataset;
    if (rangeAdd) {
      const [f, side] = rangeAdd.split(':');
      // the next piece: the last one without an end ends before the first landing after its start and the new one
      // starts past it (user report 2026-11-23: 1–9, the landing, 11 to the end); no landing — half way; the new piece
      // starts one step after the last one's end (the user corrects both)
      editRanges(f, side, (list) => {
        const els = state.built.concrete.elements.filter((e) => e.flight === Number(f));
        const nums = els.map((e) => e.index + 1);
        const lo = Math.min(...nums);
        const hi = Math.max(...nums);
        const last = list[list.length - 1];
        const from = last.from || lo;
        if (!last.to) {
          const landing = els.find((e) => e.kind === 'landing' && e.index + 1 > from && e.index + 1 < hi);
          if (landing) {
            last.to = landing.index;
            list.push({ from: landing.index + 2 });
            return;
          }
          last.to = Math.max(from, Math.floor((from + hi) / 2));
        }
        list.push({ from: Math.min(hi, last.to + 2) });
      });
    } else if (rangeDel) {
      const [f, side, i] = rangeDel.split(':');
      editRanges(f, side, (list) => list.splice(Number(i), 1));
    }
  });
  sidesEl.addEventListener('change', (ev) => {
    const { infillSide, rangeSide, rangeF, rangeI, floorSide, skirtSide } = ev.target.dataset;
    if (skirtSide) {
      // (from „every walled side” to a list: the sides that had it keep it, this one switched)
      const [f, side] = skirtSide.split(':');
      change((c) => {
        const runs = state.built?.sideRuns || [];
        const all = {};
        if (!c.skirtingSides && c.skirtingEnabled) for (const r of runs) if (r.walled) (all[r.key.flight] ||= {})[r.key.side] = true;
        for (const [k, v] of Object.entries(c.skirtingSides || {})) all[k] = { ...(all[k] || {}), ...v };
        all[f] = { ...(all[f] || {}), [side]: ev.target.checked };
        c.skirtingSides = all;
        if (ev.target.checked) c.skirtingEnabled = true;
      });
      return;
    }
    if (floorSide) {
      const [f, side] = floorSide.split(':');
      change((c) => {
        const all = { ...(c.railingEndOnFloorSides || {}) };
        const sides = { ...(all[f] || {}) };
        if (ev.target.checked) sides[side] = true;
        else delete sides[side];
        all[f] = sides;
        c.railingEndOnFloorSides = all;
      });
      return;
    }
    if (infillSide) {
      const [f, side] = infillSide.split(':');
      change((c) => {
        const all = { ...(c.railingInfillSides || {}) };
        const sides = { ...(all[f] || {}) };
        if (ev.target.value) sides[side] = ev.target.value;
        else delete sides[side];
        all[f] = sides;
        c.railingInfillSides = all;
      });
      return;
    }
    if (rangeSide) {
      const [f, side] = rangeSide.split(':');
      const v = Math.round(Number(ev.target.value));
      editRanges(f, side, (list) => {
        const r = list[Number(rangeI) || 0];
        if (ev.target.value === '' || !(v >= 1)) delete r[rangeF];
        else r[rangeF] = v;
      });
      return;
    }
    const field = ev.target.dataset.sideField;
    if (!field) return;
    const [f, side] = ev.target.dataset.side.split(':');
    change((c) => {
      c[field] = { ...(c[field] || {}) };
      c[field][f] = { ...(c[field][f] || {}), [side]: ev.target.checked };
    });
  });

  // the wall handrails one by one (user request 2026-11-13: „generują się jak chcą”): per walled stretch on / off, cut
  // back from either end, its own height, the ends into the wall — also on the plan („▮ Słupy”: drag an end, click)
  const editWallRail = (runId, fn, opts) =>
    change((c) => {
      const all = { ...(c.wallRailEdits || {}) };
      const e = { ...(all[runId] || {}) };
      fn(e);
      all[runId] = e;
      c.wallRailEdits = all;
    }, opts);
  const wallRailsEl = $('.clad-wall-rails');
  function renderWallRails() {
    const b = state.built?.balustrade;
    const rails = b?.wallRails || [];
    const spots = b?.wallRailSpots || [];
    const c = state.config;
    if (!rails.length && !spots.length) {
      wallRailsEl.innerHTML = '';
      return;
    }
    const num = (run, f, v, title, ph = '0') => `<label title="${title}">${f === 'heightMm' ? 'wys.' : f === 'fromMm' ? 'od pocz. −' : 'od końca −'}<input type="number" min="0" step="10" class="clad-small" data-wr="${escapeHtml(run)}" data-wr-f="${f}" value="${v ?? ''}" placeholder="${ph}" /></label>`;
    const row = (w) => {
      const e = c.wallRailEdits?.[w.runId] || {};
      return `<div class="clad-row clad-wall-rail-row"><label><input type="checkbox" data-wr="${escapeHtml(w.runId)}" data-wr-f="on" checked /> ${escapeHtml(w.label)}</label>
        ${num(w.runId, 'fromMm', e.fromMm, 'Skrócona od początku (dołu) o [mm] — albo przeciągnij jej koniec na planie w trybie „▮ Słupy”')}
        ${num(w.runId, 'toMm', e.toMm, 'Skrócona od końca (góry) o [mm]')}
        ${num(w.runId, 'heightMm', e.heightMm, 'Wysokość nad noskami [mm] (puste = jak w ustawieniach)', String(c.wallRailHeightMm))}
        <label title="Końce zawinięte do ściany"><select data-wr="${escapeHtml(w.runId)}" data-wr-f="return"><option value="" ${e.return === undefined ? 'selected' : ''}>końce: jak w ustawieniach</option><option value="1" ${e.return === true ? 'selected' : ''}>końce zawinięte</option><option value="0" ${e.return === false ? 'selected' : ''}>końce proste</option></select></label>
        <span class="clad-hint">${Math.round(w.lengthMm)} mm, ${w.brackets.length} uchwyty</span></div>`;
    };
    wallRailsEl.innerHTML =
      '<div class="clad-subhead">Poręcze przyścienne</div>' +
      rails.map(row).join('') +
      spots.map((w) => `<div class="clad-row"><label><input type="checkbox" data-wr="${escapeHtml(w.runId)}" data-wr-f="on" /> ${escapeHtml(w.label)} — bez poręczy</label></div>`).join('') +
      '<div class="clad-hint">Każdy odcinek przy ścianie osobno: włącz / wyłącz, skróć od dołu / góry, własna wysokość, końce. Na planie w trybie „▮ Słupy”: przeciągnij kółko na końcu poręczy (przyciąga do krawędzi stopni), klik na poręczy = usuń, klik na przerywanej linii przy ścianie = dodaj.</div>';
  }
  wallRailsEl.addEventListener('change', (ev) => {
    const runId = ev.target.dataset.wr;
    const f = ev.target.dataset.wrF;
    if (!runId || !f) return;
    const v = ev.target.value;
    editWallRail(runId, (e) => {
      if (f === 'on') e.on = ev.target.checked;
      else if (f === 'return') {
        if (v === '') delete e.return;
        else e.return = v === '1';
      } else if (v === '' || !Number.isFinite(Number(v))) delete e[f];
      else e[f] = Math.max(0, Math.round(Number(v)));
    });
  });

  // the walls (user request 2026-11-05): a LIST — each a flight's side from one step to another with its type
  // (wallEdits.js); also edited on the plan („▥ Ściany”: a click on a step's side). A walled side gets no side nosing.
  const wallsEl = $('.clad-walls');
  let newWallType = 'full';
  function renderWalls() {
    const n = state.built?.concrete.flights ?? 1;
    const list = wallListOf(state.config);
    const cells = state.built ? wallCells(state.built.concrete) : [];
    const opt = (v, l, cur) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${l}</option>`;
    const row = (w, k) => {
      const [a, b] = wallRange(w, cells);
      const heighted = w.type === 'low' || w.type === 'above';
      return `<div class="clad-row clad-wall-row" data-w="${k}">
        <select data-wf="flight" title="Bieg">${Array.from({ length: n }, (_, f) => opt(f, `bieg ${f + 1}`, w.flight)).join('')}</select>
        <select data-wf="side" title="Strona patrząc w górę">${opt('left', 'L', w.side)}${opt('right', 'P', w.side)}</select>
        <select data-wf="type" class="clad-wall-type">${WALL_TYPES.map((t) => opt(t, WALL_TYPE_LABELS[t], w.type)).join('')}</select>
        <label title="Od stopnia nr (puste = od początku boku)">od <input type="number" min="1" class="clad-small" data-wf="from" value="${w.from === null ? '' : w.from + 1}" placeholder="${a + 1}" /></label>
        <label title="Początek przesunięty w głąb tego stopnia [mm] (+ = w górę biegu) — albo przeciągnij go na planie">+<input type="number" class="clad-small" data-wf="fromOffsetMm" value="${w.fromOffsetMm || ''}" placeholder="0" /></label>
        <label title="Do stopnia nr (puste = do końca boku)">do <input type="number" min="1" class="clad-small" data-wf="to" value="${w.to === null ? '' : w.to + 1}" placeholder="${b + 1}" /></label>
        <label title="Koniec przesunięty od końca tego stopnia [mm] (− = krócej, np. −135 = ściana kończy się 135 mm przed końcem stopnia) — albo przeciągnij go na planie">±<input type="number" class="clad-small" data-wf="toOffsetMm" value="${w.toOffsetMm || ''}" placeholder="0" /></label>
        ${heighted ? `<label title="Wysokość nad noskami [mm] (0 = do stropu)">wys. <input type="number" min="0" class="clad-small" data-wf="heightAboveMm" value="${w.heightAboveMm}" /></label>` : ''}
        <button type="button" data-wdel="${k}" title="Usuń ścianę">✕</button></div>`;
    };
    wallsEl.innerHTML =
      (list.length ? list.map(row).join('') : '<div class="clad-hint">Brak ścian — schody wolne z obu stron.</div>') +
      `<div class="clad-actions"><button type="button" data-wadd>+ Dodaj ścianę</button><label title="Typ ściany dodawanej kliknięciem na planie (tryb „▥ Ściany”)">z planu: <select data-new-wall-type>${WALL_TYPES.map((t) => opt(t, WALL_TYPE_LABELS[t], newWallType)).join('')}</select></label></div>` +
      '<div class="clad-hint">Każda ściana: bieg, strona (L / P patrząc w górę), typ i zakres stopni (numery jak na planie; puste = cały bok). Na planie tryb „▥ Ściany”: klik na boku stopnia = ściana tam albo nie, prawy klik = inny typ. Pełna — od podłogi do stropu; od podłogi do wysokości nad noskami; od płyty schodów w górę — tylko nad biegiem, pod nim otwarte; pod biegiem — pod krawędzią do spodu betonu (bok nad nią otwarty). Przy ścianie obok schodów stopień nie ma noska bocznego (typ CZ / L / P). Ściana między rozsuniętymi biegami — przy podeście z zawrotem.</div>';
  }
  const editWalls = (fn) =>
    change((c) => {
      const list = wallListOf(c);
      fn(list);
      c.wallList = list;
    });
  wallsEl.addEventListener('change', (ev) => {
    if (ev.target.dataset.newWallType !== undefined) {
      newWallType = ev.target.value;
      return;
    }
    const f = ev.target.dataset.wf;
    const k = Number(ev.target.closest('[data-w]')?.dataset.w);
    if (!f || !Number.isFinite(k)) return;
    const v = ev.target.value;
    editWalls((list) => {
      const w = list[k];
      if (!w) return;
      if (f === 'flight') w.flight = Number(v);
      else if (f === 'side') w.side = v;
      else if (f === 'type') {
        w.type = v;
        if (v === 'low' || v === 'above') w.heightAboveMm = w.heightAboveMm ?? (v === 'low' ? 900 : 0);
        else delete w.heightAboveMm;
      } else if (f === 'from' || f === 'to') w[f] = v === '' ? null : Math.max(0, Math.round(Number(v)) - 1);
      else if (f === 'heightAboveMm') w.heightAboveMm = Math.max(0, Number(v) || 0);
      else if (f === 'fromOffsetMm' || f === 'toOffsetMm') {
        const n = Math.round(Number(v) || 0);
        if (n) {
          w[f] = n;
          // (an offset needs its step: an open end becomes the side's first / last step)
          const [a, b] = wallRange(w, wallCells(state.built.concrete));
          if (f === 'fromOffsetMm' && w.from === null) w.from = a;
          if (f === 'toOffsetMm' && w.to === null) w.to = b;
        } else delete w[f];
      }
    });
  });
  wallsEl.addEventListener('click', (ev) => {
    if (ev.target.dataset.wadd !== undefined) editWalls((list) => list.push(newWall(0, 'left', newWallType)));
    else if (ev.target.dataset.wdel !== undefined) editWalls((list) => list.splice(Number(ev.target.dataset.wdel), 1));
  });

  // --- colours and finishes (presentation — not the config, not in undo; saved in the project file) ---------------
  const COLOR_ELEMENTS = [
    ['tread', 'Stopnie, podesty, noski'],
    ['riser', 'Podstopnice'],
    ['stringer', 'Listwy i wangi obiciowe'],
    ['baluster', 'Tralki'],
    ['railing', 'Poręcz'],
    ['post', 'Słupy'],
  ];
  const colorsEl = $('.clad-colors');
  function renderColors() {
    const a = state.appearance;
    const presetOf = (hex) => COLOR_PRESETS.find((p) => p.hex.toLowerCase() === hex)?.id ?? '';
    colorsEl.innerHTML =
      `<table class="clad-table clad-colors-table"><tbody>` +
      COLOR_ELEMENTS.map(([k, label]) => `<tr><td>${label}</td><td><select data-color-preset="${k}"><option value="">— własny —</option>${COLOR_PRESETS.map((p) => `<option value="${p.id}" ${presetOf(a[k]) === p.id ? 'selected' : ''}>${p.label}</option>`).join('')}</select></td><td><input type="color" data-color="${k}" value="${a[k]}" /></td><td><select data-finish="${k}">${Object.values(FINISHES).map((f) => `<option value="${f}" ${a[finishKey(k)] === f ? 'selected' : ''}>${FINISH_LABELS_PL[f]}</option>`).join('')}</select></td></tr>`).join('') +
      `<tr><td>Uchwyty szkła</td><td><select data-color-metal="glassFixing">${METAL_PRESETS.map((p) => `<option value="${p.hex}" ${a.glassFixing === p.hex ? 'selected' : ''}>${p.label}</option>`).join('')}</select></td><td></td><td></td></tr>` +
      `</tbody></table><div class="clad-hint">Tylko wygląd (widok 3D, oferta, zdjęcia) — nie zmienia wyceny.</div>`;
  }
  colorsEl.addEventListener('change', (ev) => {
    const el = ev.target;
    const a = { ...state.appearance };
    if (el.dataset.colorPreset) {
      const p = COLOR_PRESETS.find((x) => x.id === el.value);
      if (p) a[el.dataset.colorPreset] = p.hex;
    } else if (el.dataset.color) a[el.dataset.color] = el.value;
    else if (el.dataset.finish) a[finishKey(el.dataset.finish)] = el.value;
    else if (el.dataset.colorMetal) a[el.dataset.colorMetal] = el.value;
    state.appearance = sanitizeAppearance(a);
    setCladdingAppearance(state.appearance);
    renderColors();
  });
  setCladdingAppearance(state.appearance);

  // --- the selected step ---------------------------------------------------------------------------------------
  function renderStepEditor() {
    const box = $('.clad-step');
    if (state.selectedPost && renderPostEditor(box)) return;
    const i = state.selected;
    const el = i === null ? null : state.built?.concrete.elements[i];
    if (!el) {
      box.innerHTML = `<h3>Stopień</h3><div class="clad-hint">Kliknij stopień na planie albo w tabeli, żeby zmienić jego własne wymiary i noski.</div>`;
      return;
    }
    const own = state.config.stepOverrides[i] || {};
    const base = expandSequence({ ...state.config, stepOverrides: {} })[i];
    const tri = (f, label) => {
      const v = own[f];
      return `<label class="clad-field">${label} <select data-o="${f}"><option value="" ${v === undefined ? 'selected' : ''}>jak wszystkie</option><option value="1" ${v === true ? 'selected' : ''}>tak</option><option value="0" ${v === false ? 'selected' : ''}>nie</option></select></label>`;
    };
    const numO = (f, label) => `<label class="clad-field">${label} <input type="number" data-o="${f}" value="${own[f] ?? ''}" placeholder="${r0(base[f])}" /></label>`;
    box.innerHTML = `
      <h3>${el.kind === 'landing' ? 'Podest' : 'Stopień'} nr ${i + 1}${el.overridden ? ' <em class="clad-badge">własne wymiary</em>' : ''}</h3>
      <div class="clad-hint">Puste pole = wymiar z grupy (${r0(base.riseMm)} / ${r0(base.goingMm)} / ${r0(base.widthMm)}).</div>
      ${numO('riseMm', 'Wysokość betonu [mm]')}
      ${el.kind === 'step' ? numO('goingMm', 'Głębokość betonu [mm]') : ''}
      ${el.kind === 'step' ? numO('widthMm', 'Szerokość betonu [mm]') : ''}
      ${sideTypeSelect(own, state.built.cladding.treads.find((t) => t.index === i)?.sideType)}
      ${tri('riser', 'Podstopnica')}
      <label class="clad-field">Profil krawędzi <select data-o="profile"><option value="" ${own.profile === undefined ? 'selected' : ''}>jak wszystkie</option>${Object.entries(EDGE_PROFILE_LABELS).map(([k, l]) => `<option value="${k}" ${own.profile === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      ${el.kind === 'step' ? starterBlock(own.starter) : ''}
      <div class="clad-actions"><button type="button" data-reset>Przywróć wymiary z grupy</button></div>`;
  }
  // the tread's type by its side nosings: auto (from the walls and the panel) or the user's own L / P / CZ / PL
  function sideTypeSelect(own, current) {
    const set = typeof own.nosingLeft === 'boolean' || typeof own.nosingRight === 'boolean';
    const chosen = set ? (own.nosingLeft && own.nosingRight ? 'PL' : own.nosingLeft ? 'L' : own.nosingRight ? 'P' : 'CZ') : '';
    return `<label class="clad-field">Typ stopnia (nosek boczny) <select data-o="sideType"><option value="" ${!set ? 'selected' : ''}>auto (wg ścian)${!set && current ? ` — teraz ${current}` : ''}</option>${Object.entries(TREAD_SIDE_TYPES).map(([k, l]) => `<option value="${k}" ${chosen === k ? 'selected' : ''}>${k} — ${l}</option>`).join('')}</select></label>`;
  }
  // --- the selected balustrade post (user request 2026-11-23, as the self-supporting Inspektor): its section, its height
  // over the handrail (0 = flush with the handrail's top), its cap — railingPostOverrides[post id]; a click on a post in
  // the „▮ Słupy” mode selects it
  const postById = (id) => {
    for (const sec of state.built?.balustrade?.sections || []) {
      const p = sec.posts.find((x) => x.id === id);
      if (p) return { sec, p };
    }
    return null;
  };
  function postName(sec, p) {
    const where = sec.kind === 'antresola' ? 'antresola' : `bieg ${sec.key.flight + 1}, ${sec.key.side === 'left' ? 'lewa' : 'prawa'}`;
    const which = p.id.endsWith(':start') ? 'pierwszy' : p.id.endsWith(':end') ? 'ostatni' : p.id.includes(':m-') ? 'dodany ręcznie' : 'pośredni';
    return `Słup ${which} — ${where}`;
  }
  function renderPostEditor(box) {
    const hit = postById(state.selectedPost);
    if (!hit) {
      state.selectedPost = null;
      return false;
    }
    const { sec, p } = hit;
    const o = state.config.railingPostOverrides?.[p.id] || {};
    const c = state.config;
    const flag = (k) => (o[k] !== undefined ? ' <span class="clad-own" title="własna wartość tego słupa">✎</span>' : '');
    box.innerHTML = `<h3>${escapeHtml(postName(sec, p))}</h3>
      <label class="clad-field">Przekrój [mm]${flag('sizeMm')} <input type="number" min="40" max="250" step="1" data-po="sizeMm" value="${Math.round(p.size)}" /></label>
      <label class="clad-field">Nad poręczą [mm]${flag('aboveMm')} <input type="number" min="-300" max="500" step="5" data-po="aboveMm" value="${Math.round(p.aboveMm)}" title="Ile góra słupa wystaje ponad górę poręczy; 0 = równo z poręczą" /></label>
      <div class="clad-actions"><button type="button" data-po-flush title="Góra słupa równo z górą poręczy, bez czapki">Równo z poręczą</button></div>
      ${p.id.endsWith(':start') || p.id.endsWith(':end') ? `<label class="clad-field">Poręcz przechodzi w słup (na skos)${flag('mitre')} <select data-po="mitre"><option value="" ${o.mitre === undefined ? 'selected' : ''}>jak wszystkie (${c.postHandrailJoint === 'both' || (c.postHandrailJoint === 'start' && p.id.endsWith(':start')) ? 'tak' : 'nie'})</option><option value="1" ${o.mitre === true ? 'selected' : ''}>tak</option><option value="0" ${o.mitre === false ? 'selected' : ''}>nie</option></select></label>` : ''}
      <label class="clad-field">Typ słupa${flag('style')} <select data-po="style"><option value="" ${o.style === undefined ? 'selected' : ''}>jak balustrada (${c.railingStyle === 'socha' ? 'Socha' : 'zwykły'})</option><option value="standard" ${o.style === 'standard' ? 'selected' : ''}>zwykły</option><option value="socha" ${o.style === 'socha' ? 'selected' : ''}>Socha</option></select></label>
      <label class="clad-field">Czapka${flag('cap')} <select data-po="cap">${Object.entries(POST_CAP_LABELS).map(([k, l]) => `<option value="${k}" ${p.cap === k ? 'selected' : ''}>${escapeHtml(l)}</option>`).join('')}</select></label>
      <div class="clad-hint">Wysokość słupa: ${Math.round(p.topZ - p.bottomZ)} mm. Domyślne dla wszystkich słupów: przekrój ${Math.round(c.postSizeMm)} mm, ${Math.round(c.postAboveHandrailMm)} mm nad poręczą, czapka ${escapeHtml(POST_CAP_LABELS[c.postCap])} (folder „Balustrada”).</div>
      <div class="clad-actions"><button type="button" data-po-reset ${Object.keys(o).length ? '' : 'disabled'}>Jak wszystkie słupy</button> <button type="button" data-po-remove>Usuń słup</button> <button type="button" data-po-close>Zamknij</button></div>`;
    return true;
  }
  function editPost(edit) {
    const id = state.selectedPost;
    change((c) => {
      const all = { ...(c.railingPostOverrides || {}) };
      const o = { ...(all[id] || {}) };
      edit(o);
      if (Object.keys(o).length) all[id] = o;
      else delete all[id];
      c.railingPostOverrides = all;
    });
  }
  function removePost(sectionId, pid) {
    change((c) => {
      const e = (c.railingPostEdits[sectionId] ||= { added: [], removed: [] });
      const m = pid.split(':m-')[1];
      if (m !== undefined) e.added = e.added.filter((x) => x.id !== m);
      else e.removed = [...new Set([...e.removed, pid])];
    });
  }
  $('.clad-step').addEventListener('change', (ev) => {
    const f = ev.target.dataset.po;
    if (!f || !state.selectedPost) return;
    const v = ev.target.value;
    editPost((o) => {
      if (f === 'cap') o.cap = v;
      else if (f === 'style') {
        if (v === '') delete o.style;
        else o.style = v;
      }
      else if (f === 'mitre') {
        if (v === '') delete o.mitre;
        else o.mitre = v === '1';
      }
      else if (v === '' || !Number.isFinite(Number(v))) delete o[f];
      else o[f] = Number(v);
    });
  });
  $('.clad-step').addEventListener('click', (ev) => {
    if (!state.selectedPost) return;
    const d = ev.target.dataset;
    if (d.poFlush !== undefined) editPost((o) => Object.assign(o, { aboveMm: 0, cap: 'none' }));
    else if (d.poReset !== undefined) editPost((o) => Object.keys(o).forEach((k) => delete o[k]));
    else if (d.poRemove !== undefined) {
      const hit = postById(state.selectedPost);
      state.selectedPost = null;
      if (hit) removePost(hit.sec.id, hit.p.id);
    } else if (d.poClose !== undefined) {
      state.selectedPost = null;
      renderPlan();
      renderStepEditor();
    }
  });
  // a starter step: widened past the concrete on its sides, rounded, bowed (starterProfile.js)
  function starterBlock(s) {
    const on = !!s;
    const n = (f, label) => `<label class="clad-field">${label} <input type="number" min="0" data-starter="${f}" value="${on ? s[f] || 0 : 0}" ${on ? '' : 'disabled'} /></label>`;
    return `<div class="clad-starter"><label class="clad-field"><b>Stopień zapraszający</b> <input type="checkbox" data-starter-on ${on ? 'checked' : ''} /></label>
      ${n('leftMm', 'Poszerzenie z lewej [mm]')}${n('rightMm', 'Poszerzenie z prawej [mm]')}${n('radiusMm', 'Zaokrąglenie narożników R [mm]')}${n('bowMm', 'Łuk z przodu (strzałka) [mm]')}
      <div class="clad-hint">Poszerzenie poza beton; pod nim podparcie, podstopnica gięta po obrysie.</div></div>`;
  }
  $('.clad-step').addEventListener('change', (ev) => {
    const i = state.selected;
    if (i === null) return;
    if (ev.target.dataset.starterOn !== undefined || ev.target.dataset.starter) {
      change((c) => {
        const o = { ...(c.stepOverrides[i] || {}) };
        if (ev.target.dataset.starterOn !== undefined) {
          if (ev.target.checked) o.starter = { leftMm: 300, rightMm: 0, radiusMm: 200, bowMm: 0 };
          else delete o.starter;
        } else o.starter = { ...(o.starter || {}), [ev.target.dataset.starter]: Number(ev.target.value) || 0 };
        if (Object.keys(o).length) c.stepOverrides[i] = o;
        else delete c.stepOverrides[i];
      });
      return;
    }
    const f = ev.target.dataset.o;
    if (!f) return;
    change((c) => {
      const o = { ...(c.stepOverrides[i] || {}) };
      const v = ev.target.value;
      if (f === 'sideType') {
        // (auto = no own side nosings; L / P / CZ / PL = both set)
        delete o.nosingLeft;
        delete o.nosingRight;
        if (v) {
          o.nosingLeft = v === 'L' || v === 'PL';
          o.nosingRight = v === 'P' || v === 'PL';
        }
      } else if (v === '') delete o[f];
      else if (f === 'nosingLeft' || f === 'nosingRight' || f === 'riser') o[f] = v === '1';
      else if (f === 'profile') o[f] = v;
      else o[f] = Number(v);
      if (Object.keys(o).length) c.stepOverrides[i] = o;
      else delete c.stepOverrides[i];
    });
  });
  $('.clad-step').addEventListener('click', (ev) => {
    if (ev.target.dataset.reset === undefined || state.selected === null) return;
    change((c) => delete c.stepOverrides[state.selected]);
  });

  // --- heights and findings ------------------------------------------------------------------------------------
  function renderReport() {
    const { heights } = state.built.cladding;
    const warned = new Set(state.built.diagnostics.map((d) => d.elementId));
    const typeOf = new Map(state.built.cladding.treads.map((t) => [t.index, t.sideType]));
    const rows = heights
      .map((h) => {
        const id = h.kind === 'exit' ? 'exit' : `${h.kind}-${h.index}`;
        const blondel = h.goingMm ? r0(2 * h.finishedRiseMm + h.goingMm) : '';
        return `<tr class="${warned.has(id) ? 'warn' : ''}${h.index === state.selected ? ' sel' : ''}" data-row="${h.kind === 'exit' ? '' : h.index}"><td>${escapeHtml(h.kind === 'exit' ? 'wyjście' : h.kind === 'landing' ? `P${h.index + 1}` : String(h.index + 1))}</td><td>${r0(h.concreteRiseMm)}</td><td><b>${r0(h.finishedRiseMm)}</b></td><td>${h.goingMm ? r0(h.goingMm) : ''}</td><td>${blondel}</td><td title="${escapeHtml(TREAD_SIDE_TYPES[typeOf.get(h.index)] || '')}">${h.kind === 'exit' ? '' : typeOf.get(h.index) || ''}</td></tr>`;
      })
      .join('');
    $('.clad-heights').innerHTML = `<table class="clad-table"><thead><tr><th>nr</th><th>beton</th><th>gotowa</th><th>głęb.</th><th>2h+s</th><th title="Nosek boczny: L — z lewej, P — z prawej, CZ — czołowy (między ścianami, bez noska bocznego), PL — z obu stron">typ</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="clad-hint">Wysokość gotowa = od posadzki / stopnia niżej do wierzchu stopnia drewnianego [mm]. Wysokość całkowita: ${r0(state.built.totalRise)} mm.</div>`;
    const ref = state.floor?.reference;
    const diags = [...state.built.diagnostics, ...(ref?.diagnostics || []), ...(ref?.error ? [{ severity: 'WARNING', message: ref.error }] : [])];
    $('.clad-findings').innerHTML = diags.length ? diags.map((d) => `<div class="clad-finding ${d.severity.toLowerCase()}">${escapeHtml(d.message)}</div>`).join('') : '<div class="clad-hint">Brak uwag.</div>';
  }
  $('.clad-heights').addEventListener('click', (ev) => {
    const row = ev.target.closest('tr[data-row]');
    if (!row || row.dataset.row === '') return;
    select(Number(row.dataset.row));
  });

  function select(i) {
    state.selected = state.selected === i ? null : i;
    state.selectedPost = null;
    renderPlan();
    renderStepEditor();
    renderReport();
  }

  // --- plan (pan / zoom / click) -------------------------------------------------------------------------------
  let viewport = null;
  const panelSize = () => ({ w: planEl.clientWidth || 800, h: planEl.clientHeight || 600 });
  function fitPlan() {
    const { w, h } = panelSize();
    viewport = fitToBounds(claddingPlanBounds(state.built), w, h, 400);
  }
  let planMode = 'select';
  const MODE_HINTS = {
    select: 'kółko = zoom, przeciągnij = przesuń, dwuklik = dopasuj, klik = stopień',
    posts: 'SŁUPY: klik na linii balustrady = dodaj słup, klik na słupie = jego ustawienia (przekrój, wysokość, czapka), prawy klik na słupie = usuń, klik na przerywanym = przywróć; poręcz przyścienna — przeciągnij kółko na jej końcu (skróć), klik na niej = usuń, klik na przerywanej linii przy ścianie = dodaj',
    opening: 'OTWÓR: przeciągnij narożnik, klik na kwadracie = nowy narożnik, prawy klik na narożniku = usuń, klik na krawędzi = balustrada antresoli tak / nie',
    trim: 'FAJKA: klik na krawędzi otworu = obróbka (nosek + deska na stropie) tak / nie; zielona — z fajką, szara — bez, pomarańczowa — wyjście ze schodów (tam nosek antresoli; klik = nosek na całej krawędzi otworu / na szerokość schodów). Wymiary — w „Wykończenie → Obróbka otworu (fajka)”',
    walls: 'ŚCIANY: przeciągnij kółko na końcu ściany wzdłuż boku (przyciąga do krawędzi stopni, co 10 mm — ściana może kończyć się w połowie stopnia), klik na boku stopnia = ściana tam albo nie (nowa — typ „z planu” w „Ściany przy biegach”), prawy klik = następny typ; ciemna pełna, brązowa od podłogi do wysokości, niebieska od płyty schodów w górę, fioletowa przerywana pod biegiem, szara przerywana — bez ściany',
    measure: 'MIARKA: klik = początek, drugi klik = koniec (przyciąga do punktów w promieniu 10 px), prawy klik = usuń ostatni wymiar, Esc = przerwij',
  };
  // the plan's tape measure — view state only (never the config / the project): the measures (plan mm) and the one
  // being drawn; they go when the mode is left
  let planMeasures = [];
  let measureDraft = null;
  // (the SVG is fitted "meet": the larger of the two scales)
  const mmPerPx = () => (viewport ? Math.max(viewport.width / panelSize().w, viewport.height / panelSize().h) : 1);
  const measurePoint = (p) => snapMeasurePoint(p, claddingMeasureRefs(state.built), 10 * mmPerPx());
  rootEl.querySelectorAll('[data-plan-mode]').forEach((b) =>
    b.addEventListener('click', () => {
      if (planMode === 'measure' && b.dataset.planMode !== 'measure') {
        planMeasures = [];
        measureDraft = null;
      }
      planMode = b.dataset.planMode;
      rootEl.querySelectorAll('[data-plan-mode]').forEach((x) => x.classList.toggle('active', x === b));
      if (state.view !== 'plan') setView('plan');
      else renderPlan();
    })
  );
  function renderPlan() {
    if (!viewport) fitPlan();
    planEl.innerHTML = renderCladdingPlanSVG(state.built, { viewport, selectedIndex: state.selected, selectedPost: state.selectedPost, otherFloor: state.floor?.reference?.planDrawing ?? null, mode: planMode, measures: planMeasures, measureDraft, mmPerPx: mmPerPx(), openingDrag }) + `<div class="clad-plan-hint">${MODE_HINTS[planMode]}</div>`;
  }
  // a corner of the opening being dragged (its guides — renderer option `openingDrag`), and what it snaps to besides
  // the opening's own corners: the concrete's and the cladding's corners, the walls' corners
  let openingDrag = null;
  const openingSnapPoints = () => [...(state.built.concrete?.elements || []).flatMap((e) => e.outline || []), ...(state.built.cladding?.treads || []).flatMap((t) => t.outline || []), ...(state.built.walls || []).flatMap((w) => w.outline || [])];
  // the opening as drawn by hand (the derived one taken over on the first edit)
  const manualOpening = (c) => (c.openingManual ||= (state.built.slab?.opening || []).map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })));
  const sectionById = (id) => state.built.balustrade?.sections.find((s) => s.id === id);
  // a click of the plan's edit modes (no drag)
  function planClick(target, p) {
    if (planMode === 'trim') {
      // (the exit edge: the antresola nosing along the opening's whole edge or the stair's width — user request 2026-12-08)
      if (target.closest?.('.clad-trim-exit')) {
        change((c) => {
          c.exitNosing = true;
          c.exitNosingFullEdge = !c.exitNosingFullEdge;
        });
        return true;
      }
      const edge = target.closest?.('.clad-trim-edge');
      if (!edge) return false;
      const k = Number(edge.dataset.trimEdge);
      change((c) => {
        if (!c.openingTrimEnabled) {
          // (the first click switches the trim on — on this edge only)
          c.openingTrimEnabled = true;
          const n = state.built.slab?.opening?.length || 0;
          c.openingTrimEdges = Object.fromEntries(Array.from({ length: n }, (_, i) => [i, i === k]));
        } else c.openingTrimEdges = { ...c.openingTrimEdges, [k]: c.openingTrimEdges?.[k] === false };
      });
      return true;
    }
    if (planMode === 'walls') {
      const cell = target.closest?.('.clad-wall-cell');
      if (!cell) return false;
      const [index, flight, side] = cell.dataset.cell.split(':');
      editWalls((list) => {
        const next = toggleWallCell(list, wallCells(state.built.concrete), { index: Number(index), flight: Number(flight), side }, newWallType);
        list.splice(0, list.length, ...next);
      });
      return true;
    }
    if (planMode === 'measure') {
      const q = measurePoint(p);
      if (!measureDraft) measureDraft = { a: q, cursor: q };
      else {
        planMeasures = [...planMeasures, { a: measureDraft.a, b: q }];
        measureDraft = null;
      }
      renderPlan();
      return true;
    }
    if (planMode === 'posts') {
      // a wall handrail: a click on it = none there, on a dashed walled stretch = one there (user request 2026-11-13)
      const wallRailHit = target.closest?.('.clad-wall-rail-line, .clad-wall-rail-spot');
      if (wallRailHit) {
        const runId = wallRailHit.dataset.run;
        const on = wallRailHit.classList.contains('clad-wall-rail-spot');
        editWallRail(runId, (e) => (e.on = on));
        return true;
      }
      const post = target.closest?.('.clad-post');
      const ghost = target.closest?.('.clad-post-ghost');
      const line = target.closest?.('.clad-rail-line');
      const id = (post || ghost || line)?.dataset.section;
      if (!id) return false;
      if (post) {
        // (a click selects the post — its own size / height / cap in the panel; a right-click removes it)
        state.selectedPost = state.selectedPost === post.dataset.post ? null : post.dataset.post;
        state.selected = null;
        renderPlan();
        renderStepEditor();
        // (the panel with it: the „Pomiar” tab)
        if (state.selectedPost && state.pane !== 'measure') rootEl.querySelector('[data-pane="measure"]')?.click();
        return true;
      }
      change((c) => {
        const e = (c.railingPostEdits[id] ||= { added: [], removed: [] });
        if (ghost) e.removed = e.removed.filter((x) => x !== ghost.dataset.ghost);
        else {
          const near = sNearest(sectionById(id), p);
          if (near) e.added = [...e.added, { id: Date.now().toString(36), s: Math.round(near.s) }];
        }
      });
      return true;
    }
    if (planMode === 'opening') {
      const edge = target.closest?.('.clad-opening-edge');
      const mid = target.closest?.('.clad-opening-mid');
      if (mid) {
        const k = Number(mid.dataset.mid);
        change((c) => {
          const o = manualOpening(c);
          const a = o[k];
          const b = o[(k + 1) % o.length];
          o.splice(k + 1, 0, { x: Math.round((a.x + b.x) / 2), y: Math.round((a.y + b.y) / 2) });
        });
        return true;
      }
      if (edge) {
        const k = edge.dataset.edge;
        change((c) => (c.railingAntresolaEdges = { ...c.railingAntresolaEdges, [k]: c.railingAntresolaEdges[k] === false }));
        return true;
      }
    }
    return false;
  }
  planEl.addEventListener('contextmenu', (ev) => {
    // a balustrade's end back where it was laid out
    const trimHit = planMode === 'posts' ? ev.target.closest?.('.clad-rail-trim') : null;
    if (trimHit) {
      ev.preventDefault();
      change((c) => {
        const all = { ...(c.railingEndEdits || {}) };
        const e = { ...(all[trimHit.dataset.section] || {}) };
        delete e[trimHit.dataset.end === 'start' ? 'fromMm' : 'toMm'];
        all[trimHit.dataset.section] = e;
        c.railingEndEdits = all;
      });
      return;
    }
    const postHit = planMode === 'posts' ? ev.target.closest?.('.clad-post') : null;
    if (postHit) {
      ev.preventDefault();
      if (state.selectedPost === postHit.dataset.post) state.selectedPost = null;
      removePost(postHit.dataset.section, postHit.dataset.post);
      return;
    }
    const wallCell = planMode === 'walls' ? ev.target.closest?.('.clad-wall-cell') : null;
    if (wallCell) {
      // the next type of the wall at that step (the whole wall)
      ev.preventDefault();
      const [index, flight, side] = wallCell.dataset.cell.split(':').map((x, i) => (i < 2 ? Number(x) : x));
      const cells = wallCells(state.built.concrete);
      editWalls((list) => {
        const w = [...list].reverse().find((x) => {
          if (x.flight !== flight || x.side !== side) return false;
          const [a, b] = wallRange(x, cells);
          return index >= a && index <= b;
        });
        if (!w) return;
        w.type = WALL_TYPES[(WALL_TYPES.indexOf(w.type) + 1) % WALL_TYPES.length];
        if (w.type === 'low' || w.type === 'above') w.heightAboveMm = w.type === 'low' ? 900 : 0;
        else delete w.heightAboveMm;
      });
      return;
    }
    if (planMode === 'measure') {
      ev.preventDefault();
      if (measureDraft) measureDraft = null;
      else planMeasures = planMeasures.slice(0, -1);
      renderPlan();
      return;
    }
    const v = ev.target.closest?.('.clad-opening-vertex');
    if (planMode !== 'opening' || !v) return;
    ev.preventDefault();
    change((c) => {
      const o = manualOpening(c);
      if (o.length > 3) o.splice(Number(v.dataset.vertex), 1);
    });
  });
  planEl.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    const rect = planEl.getBoundingClientRect();
    const { w, h } = panelSize();
    viewport = zoomAt(viewport, ev.clientX - rect.left, ev.clientY - rect.top, w, h, ev.deltaY < 0 ? 1.15 : 1 / 1.15);
    renderPlan();
  }, { passive: false });
  let drag = null;
  // a screen point → the plan (mm, y up)
  const planAt = (ev) => {
    const rect = planEl.getBoundingClientRect();
    const { w, h } = panelSize();
    return { x: viewport.x + ((ev.clientX - rect.left) / w) * viewport.width, y: -(viewport.y + ((ev.clientY - rect.top) / h) * viewport.height) };
  };
  planEl.addEventListener('pointerdown', (ev) => {
    if (ev.button === 2) return;
    const handle = ev.target.closest?.('.clad-edge-handle');
    const vertex = planMode === 'opening' ? ev.target.closest?.('.clad-opening-vertex') : null;
    const wallEnd = planMode === 'walls' ? ev.target.closest?.('.clad-wall-end') : null;
    const railEnd = planMode === 'posts' ? ev.target.closest?.('.clad-wall-rail-end') : null;
    const railTrim = planMode === 'posts' ? ev.target.closest?.('.clad-rail-trim') : null;
    drag = {
      railTrim: railTrim ? { id: railTrim.dataset.section, end: railTrim.dataset.end } : null,
      wallRail: railEnd ? { runId: railEnd.dataset.run, end: railEnd.dataset.end } : null, x: ev.clientX, y: ev.clientY, moved: false, target: ev.target, at: planAt(ev), vertex: vertex ? Number(vertex.dataset.vertex) : null, wallEnd: wallEnd ? { k: Number(wallEnd.dataset.wallEnd.split(':')[0]), end: wallEnd.dataset.wallEnd.split(':')[1] } : null, handle: handle ? { zone: Number(handle.dataset.zone), edge: Number(handle.dataset.edge), end: handle.dataset.end } : null };
    planEl.setPointerCapture(ev.pointerId);
  });
  planEl.addEventListener('pointermove', (ev) => {
    if (!drag && planMode === 'measure' && measureDraft) {
      measureDraft = { ...measureDraft, cursor: measurePoint(planAt(ev)) };
      renderPlan();
      return;
    }
    if (!drag) return;
    if (drag.vertex !== null && drag.vertex !== undefined) {
      // an opening corner dragged: square to the other corners / the stair's corners within 10 px (a guide shown),
      // else 10 mm steps; its two edges' lengths shown (user request 2026-12-08 — openingEdit.js)
      const p = planAt(ev);
      drag.moved = true;
      const o0 = state.config.openingManual || (state.built.slab?.opening || []).map((q) => ({ x: Math.round(q.x), y: Math.round(q.y) }));
      const snap = snapOpeningCorner(o0, drag.vertex, p, { tolMm: 10 * mmPerPx(), points: openingSnapPoints() });
      openingDrag = { vertex: drag.vertex, guides: snap.guides };
      change(
        (c) => {
          const o = manualOpening(c);
          o[drag.vertex] = snap.point;
        },
        { record: false }
      );
      return;
    }
    if (drag.railTrim) {
      // a balustrade's end dragged along its line (user request 2026-12-03): snapped to the steps' edges / the antresola's
      // corners within 12 px, else 10 mm; the edit = shorter (+) / longer (−) than as laid out
      const sec = (state.built.balustrade?.sections || []).find((x) => x.id === drag.railTrim.id);
      if (!sec?.axis) return;
      let s = sNearest({ path: sec.axis }, planAt(ev)).s;
      const near = (sec.snaps || []).reduce((best, e) => (Math.abs(e - s) < Math.abs(best - s) ? e : best), Infinity);
      s = Math.abs(near - s) <= 12 * mmPerPx() ? near : Math.round(s / 10) * 10;
      drag.moved = true;
      change(
        (c) => {
          const all = { ...(c.railingEndEdits || {}) };
          const e = { ...(all[sec.id] || {}) };
          if (drag.railTrim.end === 'start') e.fromMm = Math.round(s - sec.base.s0);
          else e.toMm = Math.round(sec.base.s1 - s);
          all[sec.id] = e;
          c.railingEndEdits = all;
        },
        { record: false }
      );
      return;
    }
    if (drag.wallRail) {
      // a wall handrail's end dragged along its wall (snapped to the steps' edges within 12 px, else 10 mm)
      const run = (state.built.sideRuns || []).find((r) => r.id === drag.wallRail.runId);
      const rail = (state.built.balustrade?.wallRails || []).find((w) => w.runId === drag.wallRail.runId);
      if (!run || !rail) return;
      const p = planAt(ev);
      let s = (p.x - run.frame.o.x) * run.frame.f.x + (p.y - run.frame.o.y) * run.frame.f.y;
      const edges = run.pieces.flatMap((q) => [q.s0, q.s1]);
      const near = edges.reduce((best, e) => (Math.abs(e - s) < Math.abs(best - s) ? e : best), Infinity);
      s = Math.abs(near - s) <= 12 * mmPerPx() ? near : Math.round(s / 10) * 10;
      drag.moved = true;
      editWallRail(
        drag.wallRail.runId,
        (e) => {
          if (drag.wallRail.end === 'start') e.fromMm = Math.max(0, Math.round(s - rail.runS0));
          else e.toMm = Math.max(0, Math.round(rail.runS1 - s));
        },
        { record: false }
      );
      return;
    }
    if (drag.wallEnd) {
      // a wall's end dragged along its side (snapped to the steps' edges within 12 px, else 10 mm)
      const list = wallListOf(state.config);
      const w = list[drag.wallEnd.k];
      if (!w) return;
      const cells = wallCells(state.built.concrete);
      const s = sideSAt(cells, w.flight, w.side, planAt(ev));
      const res = state.built.wallEntries.find((x) => x.id === w.id);
      const other = drag.wallEnd.end === 'start' ? res?.sB : res?.sA;
      drag.moved = true;
      change(
        (c) => {
          const l = wallListOf(c);
          l[drag.wallEnd.k] = moveWallEnd(l[drag.wallEnd.k], cells, drag.wallEnd.end, s, { snapMm: 12 * mmPerPx(), other });
          c.wallList = l;
        },
        { record: false }
      );
      return;
    }
    if (drag.handle) {
      // an edge end slides along its wall / dusza line; the number = mm from that line's corner (whole mm)
      const zone = state.built.concrete.zones[drag.handle.zone];
      if (!zone) return;
      const s = Math.round(signedOnZoneLine(zone, drag.handle.end, planAt(ev)));
      const k = drag.handle.edge - 1;
      const end = drag.handle.end;
      drag.moved = true;
      change(
        (c) => {
          const g = c.sequence[zone.groupIndex];
          g.edges = Array.from({ length: g.count - 1 }, (_, j) => g.edges?.[j] ?? null);
          g.edges[k] = { ...(g.edges[k] || {}), [`${end}Mm`]: s };
        },
        { record: false }
      );
      return;
    }
    const dx = ev.clientX - drag.x;
    const dy = ev.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true;
    const { w, h } = panelSize();
    viewport = panBy(viewport, dx, dy, w, h);
    drag.x = ev.clientX;
    drag.y = ev.clientY;
    renderPlan();
  });
  planEl.addEventListener('pointerup', () => {
    if (openingDrag) {
      openingDrag = null;
      renderPlan(); // (the guides off)
    }
    if ((drag?.handle || drag?.wallEnd || drag?.wallRail || drag?.railTrim || (drag?.vertex !== null && drag?.vertex !== undefined)) && drag.moved) {
      commitHistory();
      renderSequence();
    } else if (drag && !drag.moved) {
      if (!planClick(drag.target, drag.at)) {
        const idx = drag.target?.closest?.('[data-index]')?.dataset.index;
        if (idx !== undefined && planMode === 'select') select(Number(idx));
      }
    }
    drag = null;
  });
  planEl.addEventListener('dblclick', () => {
    fitPlan();
    renderPlan();
  });
  new ResizeObserver(() => {
    if (active && state.view === 'plan' && state.built) {
      fitPlan();
      renderPlan();
    }
  }).observe(planEl);

  // --- 3D ------------------------------------------------------------------------------------------------------
  let sceneApi = null;
  let measure3d = null;
  let personTool = null; // the 180 cm figures (the shared scene/personTool.js) — a view tool, part of the photos
  let root = null;
  let framed = false;
  function render3D() {
    if (state.view !== '3d') return;
    if (!sceneApi) {
      sceneApi = createScene(view3dEl);
      // the 3D tape measure (the shared scene/measureTool.js): on the stair as shown, a view tool only
      measure3d = createMeasureTool({ scene: sceneApi.scene, getCamera: () => sceneApi.getCamera(), domElement: sceneApi.renderer.domElement, getTargets: () => [root] });
      sceneApi.addFrameHook(() => measure3d.update());
      personTool = createPersonTool({
        scene: sceneApi.scene,
        getCamera: () => sceneApi.getCamera(),
        domElement: sceneApi.renderer.domElement,
        getTargets: () => [root],
        getGroundY: () => state.config.floorFinishBottomMm || 0,
        isBlocked: () => measure3d.active,
        onChange: ({ placing, count }) => {
          tools3dEl.querySelector('[data-person="toggle"]').classList.toggle('active', placing);
          for (const key of ['turn', 'remove']) tools3dEl.querySelector(`[data-person="${key}"]`).hidden = count === 0;
        },
      });
      sceneApi.addFrameHook(() => personTool.update());
      let down = null;
      sceneApi.renderer.domElement.addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY }));
      sceneApi.renderer.domElement.addEventListener('click', (e) => {
        if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return;
        if (!personTool.click(e)) measure3d.click(e);
      });
    }
    if (root) {
      sceneApi.scene.remove(root);
      root.traverse((o) => o.geometry?.dispose?.());
    }
    root = renderCladdingStair(state.built);
    if (state.floor?.group) {
      state.floor.group.position.y += state.config.floorFinishBottomMm;
      root.add(state.floor.group);
    }
    sceneApi.scene.add(root);
    applyPresentation();
    personTool.settle();
    const box = new THREE.Box3().setFromObject(root);
    sceneApi.fitShadowToBox(box);
    if (!framed) {
      frame3D();
      framed = true;
    }
  }
  // the whole stair in the iso view
  function frame3D() {
    if (!sceneApi || !root) return;
    // (in the presentation the hidden slab / walls do not count)
    const box = new THREE.Box3();
    for (const c of root.children) if (!(present.on && c.name === 'Room')) box.expandByObject(c);
    if (box.isEmpty()) return;
    sceneApi.frameView('iso', box.getCenter(new THREE.Vector3()), Math.max(1000, box.getSize(new THREE.Vector3()).length() / 2));
  }
  // --- the presentation mode (user request 2026-11-05): the 3D only, no grid / axes / editing aids, the slab hidden
  // by default, the company logo (the shared app/presentation.js — the same logo as the self-supporting one) on screen
  // and on „Zapisz zdjęcie” (the shared captureImage at 2×). View state only — not the config, not in undo.
  const appEl = $('.clad-app');
  const presentBar = $('.clad-present-bar');
  const present = { on: false, slab: false, walls: true, viewBefore: 'plan' };
  const logo = createPresentationLogo({
    hostEl: $('.clad-main'),
    viewportEl: view3dEl,
    onStatus: (settings, message) => {
      presentBar.querySelector('[data-present="corner"]').value = settings.corner;
      presentBar.querySelector('[data-present="size"]').value = settings.sizePct;
      presentBar.querySelector('[data-present="logo-remove"]').hidden = !settings.dataUrl;
      presentBar.querySelector('.clad-present-status').textContent = message || (settings.dataUrl ? '' : 'bez logo');
    },
  });
  // „✨ Obraz AI do oferty” (the shared app/aiRenderPanel.js — test, 2026-11-06)
  const aiPanel = createAiRenderPanel({
    hostEl: $('.clad-main'),
    viewportEl: view3dEl,
    getSceneApi: () => sceneApi,
    getFacts: () => claddingFacts(state.built, state.quote),
    getAbsent: () => claddingAiAbsent(state.built),
    onUse: (img, { full }) => {
      aiHero = { img, full, source: 'ai' };
      renderOffer();
    },
    getUsed: () => aiHero,
  });
  // „🖼 Kadry do oferty” (user request 2026-11-07)
  const framesPanel = createOfferFramesPanel({
    hostEl: $('.clad-main'),
    viewportEl: view3dEl,
    getSceneApi: () => sceneApi,
    getGallery: () => offerGallery,
    onGallery: (list) => {
      offerGallery = [...list];
      renderOffer();
    },
    onHero: (img, { full }) => {
      aiHero = { img, full, source: 'frame' };
      renderOffer();
    },
    onOpen: () => aiPanel.close(),
  });
  // the 3D view's layers (user request 2026-11-05, as the self-supporting HUD's „Warstwy”): view state only, not the
  // config / the project; remembered in this browser
  const LAYERS = [
    ['Concrete', 'Beton'],
    ['Treads', 'Stopnie, podesty, noski, fajki'],
    ['Risers', 'Podstopnice'],
    ['Finish', 'Listwy i wangi obiciowe'],
    ['Railing', 'Balustrada i poręcze'],
    ['LedLighting', 'Oświetlenie LED'],
    ['walls', 'Ściany'],
    ['slab', 'Strop'],
    ['floor', 'Piętro wyżej / niżej'],
    ['floorSlab', '— jego strop'],
    ['floorWalls', '— jego ściany'],
  ];
  const layers = (() => {
    // (the linked floor's walls off by default — they hide the stairs; user request 2026-11-06)
    const all = { ...Object.fromEntries(LAYERS.map(([k]) => [k, true])), floorWalls: false };
    try {
      return { ...all, ...JSON.parse(localStorage.getItem('stair3d.claddingLayers') || '{}') };
    } catch {
      return all;
    }
  })();
  const layersEl = $('.clad-3d-layers');
  layersEl.querySelector('.clad-3d-layer-list').innerHTML = LAYERS.map(([k, l]) => `<label><input type="checkbox" data-layer="${k}" ${layers[k] ? 'checked' : ''} /> ${l}</label>`).join('');
  layersEl.addEventListener('change', (ev) => {
    const k = ev.target.dataset.layer;
    if (!k) return;
    layers[k] = ev.target.checked;
    try {
      localStorage.setItem('stair3d.claddingLayers', JSON.stringify(layers));
    } catch {
      /* the view still follows */
    }
    applyPresentation();
  });
  function applyPresentation() {
    if (!sceneApi) return;
    const technical = !present.on;
    sceneApi.helpers.grid.visible = technical;
    sceneApi.helpers.axes.visible = technical;
    sceneApi.helpers.ground.visible = !technical;
    sceneApi.helpers.shadowCatcher.visible = technical;
    // the layers (+ the presentation's own slab / walls switches)
    for (const c of root?.children || []) if (c.name in layers) c.visible = layers[c.name];
    if (state.floor?.group) {
      state.floor.group.visible = layers.floor;
      const slab = state.floor.group.getObjectByName('ReferenceSlab');
      const walls = state.floor.group.getObjectByName('ReferenceWalls');
      if (slab) slab.visible = layers.floorSlab;
      if (walls) walls.visible = layers.floorWalls;
    }
    const room = root?.getObjectByName('Room');
    room?.traverse((o) => {
      if (!o.isMesh) return;
      const slab = o.name === 'Slab' || o.name === 'SlabFinish';
      o.visible = roomPartVisible(slab, layers, present);
    });
  }
  function setPresentation(on) {
    present.on = on;
    appEl.classList.toggle('clad-present', on);
    if (on) {
      present.viewBefore = state.view;
      setView('3d');
      logo.apply();
    } else {
      setView(present.viewBefore);
      aiPanel.close();
      framesPanel.close();
    }
    applyPresentation();
    // the canvas follows its box (the side panels hidden / back), then the stair is framed again
    window.dispatchEvent(new Event('resize'));
    requestAnimationFrame(() => frame3D());
  }
  $('[data-act="present"]').addEventListener('click', () => setPresentation(true));
  presentBar.addEventListener('click', (ev) => {
    const act = ev.target.closest('[data-present]')?.dataset.present;
    if (act === 'exit') setPresentation(false);
    else if (act === 'photo' && sceneApi) savePresentationSnapshot({ sceneApi, logo, projectName: state.projectName || 'schody-na-beton' });
    else if (act === 'ai') {
      framesPanel.close();
      aiPanel.toggle();
    } else if (act === 'frames') framesPanel.toggle();
    else if (act === 'logo') presentBar.querySelector('[data-present="logo-file"]').click();
    else if (act === 'logo-remove') logo.remove();
  });
  presentBar.addEventListener('change', (ev) => {
    const el = ev.target;
    const act = el.dataset.present;
    if (act === 'slab' || act === 'walls') {
      present[act] = el.checked;
      applyPresentation();
    } else if (act === 'corner') logo.update({ corner: el.value });
    else if (act === 'logo-file' && el.files?.[0]) {
      logo.loadFile(el.files[0]);
      el.value = '';
    }
  });
  presentBar.querySelector('[data-present="size"]').addEventListener('input', (ev) => logo.update({ sizePct: Number(ev.target.value) }));

  function setView(view) {
    state.view = view;
    rootEl.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
    planEl.hidden = view !== 'plan';
    view3dEl.hidden = view !== '3d';
    tools3dEl.hidden = view !== '3d';
    layersEl.hidden = view !== '3d';
    if (view === 'plan') renderPlan();
    else render3D();
  }
  rootEl.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));
  const tools3dEl = $('.clad-3d-tools');
  tools3dEl.addEventListener('click', (ev) => {
    const person = ev.target.closest('[data-person]')?.dataset.person;
    if (person && personTool) {
      if (person === 'turn') personTool.turn();
      else if (person === 'remove') personTool.remove();
      else {
        measure3d.setActive(false);
        tools3dEl.querySelector('[data-measure3d="toggle"]').classList.remove('active');
        personTool.setActive(!personTool.active);
      }
      return;
    }
    const act = ev.target.closest('[data-measure3d]')?.dataset.measure3d;
    if (!measure3d || !act) return;
    if (act === 'clear') measure3d.clear();
    else {
      if (personTool.active) personTool.setActive(false);
      measure3d.setActive(!measure3d.active);
      tools3dEl.querySelector('[data-measure3d="toggle"]').classList.toggle('active', measure3d.active);
    }
  });

  // --- rebuild -------------------------------------------------------------------------------------------------
  function rebuild() {
    state.built = buildCladdingStair(state.config);
    importPanel?.refresh();
    linkFloor();
    if (state.selected !== null && state.selected >= state.built.concrete.elements.length) state.selected = null;
    if (state.view === 'plan') renderPlan();
    else render3D();
    renderStepEditor();
    renderReport();
    renderWalls();
    renderSides();
    renderWallRails();
    renderColors();
    renderFloorPanel();
    renderQuote();
    renderOffer();
  }
  // „📋 Rozpoznaj z wyceny” (user request 2026-12-07): the sheet → the project (undoable), its colours as named
  importPanel = createImportPanel({
    getConfig: () => state.config,
    getBuilt: () => state.built,
    onApply: (r) => {
      change((c) => {
        for (const k of Object.keys(c)) delete c[k];
        Object.assign(c, r.config);
      });
      state.selected = null;
      state.selectedPost = null;
      if (r.appearance) {
        state.appearance = sanitizeAppearance({ ...state.appearance, ...r.appearance });
        setCladdingAppearance(state.appearance);
      }
      refreshAll();
    },
  });
  $('[data-act="import-sheet"]').addEventListener('click', () => importPanel.toggle());
  function refreshAll() {
    renderSequence();
    gui.controllersRecursive().forEach((c) => c.updateDisplay());
    syncDecoPrice();
    rebuild();
  }

  // --- project file --------------------------------------------------------------------------------------------
  const meta = (text) => ($('.clad-meta').textContent = text);
  $('[data-act="new"]').addEventListener('click', () => {
    if (!window.confirm('Nowy projekt schodów na beton? Niezapisane zmiany przepadną.')) return;
    state.config = createDefaultCladdingConfig();
    state.projectName = '';
    state.notes = '';
    nameInput.value = '';
    state.selected = null;
    viewport = null;
    framed = false;
    history = createHistory(state.config);
    syncHistoryButtons();
    refreshAll();
    meta('');
  });
  $('[data-act="save"]').addEventListener('click', () => {
    const file = claddingProjectToFile({ config: state.config, projectName: state.projectName, notes: state.notes, quote: state.quote, offer: state.offer, appearance: state.appearance });
    const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${(state.projectName || 'schody-na-beton').replace(/[^\p{L}\p{N}_ -]+/gu, '').trim() || 'schody-na-beton'}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    meta(`Zapisano ${new Date().toLocaleTimeString('pl-PL')}`);
  });
  $('[data-act="load"]').addEventListener('click', () => fileInput.click());
  // export (export/claddingDxf.js, claddingMeshExport.js + the shared OBJ / DAE writers): the cladding only
  const fileBase = () => (state.projectName || 'schody-na-beton').replace(/[^\p{L}\p{N}_ -]+/gu, '').trim() || 'schody-na-beton';
  $('[data-act="dxf"]').addEventListener('click', () => {
    const dxf = buildCladdingDXF(state.built, { projectName: state.projectName });
    if (!dxf) return meta('Brak elementów do eksportu');
    downloadTextFile(dxf, `${fileBase()}-okladzina.dxf`, 'application/dxf');
  });
  $('[data-act="order"]').addEventListener('click', () => printHtml(productionOrderHTML(buildProductionOrder(state.built, state.quote), { projectName: state.projectName })));
  $('[data-act="cutlist"]').addEventListener('click', () => {
    const bp = state.quote.boardPricing || {};
    downloadTextFile(cutListToCSV(buildCutList(state.built, { species: bp.species, cls: bp.cls }), { projectName: state.projectName }), `${fileBase()}-formatki.csv`, 'text/csv;charset=utf-8');
  });
  // the 3D with the concrete as its own group „Beton” (user request 2026-11-05)
  $('[data-act="dae"]').addEventListener('click', () => downloadTextFile(buildCladdingDAE(claddingExportRoot(renderCladdingStair(state.built))), `${fileBase()}.dae`, 'model/vnd.collada+xml'));
  $('[data-act="obj"]').addEventListener('click', () => downloadTextFile(buildCladdingOBJ(claddingExportRoot(renderCladdingStair(state.built))), `${fileBase()}.obj`, 'text/plain'));
  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const loaded = parseCladdingProjectFile(reader.result);
        state.config = loaded.config;
        state.quote = loaded.quote;
        state.offer = loaded.offer;
        state.appearance = loaded.appearance;
        setCladdingAppearance(state.appearance);
        state.projectName = loaded.projectName;
        state.notes = loaded.notes;
        nameInput.value = loaded.projectName;
        state.selected = null;
        viewport = null;
        framed = false;
        history = createHistory(state.config);
        syncHistoryButtons();
        refreshAll();
        meta(`Wczytano ${file.name}`);
      } catch (e) {
        window.alert(`Nie można wczytać pliku: ${e.message}`);
      }
      fileInput.value = '';
    };
    reader.readAsText(file);
  });
  nameInput.addEventListener('input', () => (state.projectName = nameInput.value));
  $('[data-act="undo"]').addEventListener('click', () => restore(undo(history)));
  $('[data-act="redo"]').addEventListener('click', () => restore(redo(history)));
  window.addEventListener('keydown', (e) => {
    if (!active) return;
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    const key = e.key.toLowerCase();
    if (key === 'escape' && measureDraft) {
      measureDraft = null;
      renderPlan();
      return;
    }
    if (key === 'escape' && personTool?.active) {
      personTool.setActive(false);
      return;
    }
    if (key === 'escape' && measure3d?.active) {
      measure3d.setActive(false);
      tools3dEl.querySelector('[data-measure3d="toggle"]').classList.remove('active');
      return;
    }
    if (key === 'escape' && present.on) {
      setPresentation(false);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && key === 'z') {
      e.preventDefault();
      restore(undo(history));
    } else if ((e.ctrlKey || e.metaKey) && (key === 'y' || (e.shiftKey && key === 'z'))) {
      e.preventDefault();
      restore(redo(history));
    }
  });

  renderSequence();
  syncHistoryButtons();
  rebuild();

  return {
    setActive(on) {
      active = on;
      if (on) {
        viewport = null;
        setView(state.view);
      }
    },
    // for tests / debugging in the browser
    getState: () => state,
  };
}
