import GUI from 'lil-gui';
import { CONSTRUCTION_TYPE_LABELS_PL } from '../geometry/stringerModel.js';
import { stateBadgeElement, setStateBadge, stateBadgeHTML } from './valueState.js';
import { stepIndexFromElementId } from './selection.js';
import { APPEARANCE_ELEMENTS, COLOR_PRESETS, FINISHES, FINISH_LABELS_PL, finishKey, METAL_ELEMENTS, METAL_PRESETS } from '../scene/appearance.js';
import { OMEGA_DEFAULTS } from '../geometry/omegaHandrail.js';
import { HANDRAIL_PRESETS, sanitizeRailingSections } from '../geometry/railingSolver.js';
import { stairwellDrivenFields } from '../geometry/stairwellFit.js';
import { floorDrivenFields } from '../geometry/floors.js';
import { TIMBER_STRENGTH_CLASSES } from '../structural/timberClasses.js';
import { OPENING_ALIGN_TARGETS, alignedOpeningOffsets, MAX_TREADS_PER_LEG } from '../config/schema.js';
import { OPENING_SHAPES, sanitizeOpeningPolygon, openingPolygonIssue, alignedOpeningPolygon } from '../geometry/ceilingOpening.js';
import { escapeHtml } from '../util/format.js';
import { sideShort, sideGenitive } from '../util/sideNames.js';
import { stairwellMeasureLine, wellSideLetters, wellSideState } from '../geometry/stairwell.js';
import { applyWallEdit } from '../geometry/stairwellWallEdits.js';
import { guardWheel, setupAccordion, makeCollapsible } from './panelBehaviour.js';

const AUTO_BADGE = stateBadgeHTML('auto');

// Dopina przycisk kłódki do wiersza kontrolki lil-gui — realizuje wymaganie 13 (blokowanie
// wybranych parametrów). Blokada to WYŁĄCZNIE wyłączenie kontrolki w UI (config.lockedFields,
// patrz config/schema.js) — nie jest to ograniczenie solvera ani reguła walidacji.
// A field the stairwell fit derives (stairwellDrivenFields) is shown as AUTO and disabled, like a locked one, but
// its lock button stays usable. `syncs` collects every row's sync so a refresh can re-apply both states.
function makeLockable(controller, config, fieldName, syncs) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'lock-toggle';
  btn.title = 'Zablokuj/odblokuj to pole przed przypadkową zmianą';
  // Znacznik stanu wartości (etap 10, sekcja 3): AUTO = pole nie jest zablokowane, wartość może
  // być swobodnie zmieniana; USER = użytkownik świadomie zablokował (ustalił) tę wartość.
  const badge = stateBadgeElement('auto');
  const sync = () => {
    const locked = config.lockedFields.includes(fieldName);
    const fromFloors = floorDrivenFields(config).includes(fieldName);
    const driven = fromFloors || stairwellDrivenFields(config).includes(fieldName);
    btn.textContent = locked ? '🔒' : '🔓';
    btn.classList.toggle('locked', locked);
    setStateBadge(badge, locked && !driven ? 'user' : 'auto');
    controller.disable(locked || driven);
    controller.domElement.title = fromFloors ? 'Wyliczane: wysokość surowa − posadzka na dole + posadzka na górze' : driven ? 'Wyliczane z wymiarów klatki (Klatka schodowa → Dopasuj do klatki)' : controller.baseTitle || '';
  };
  if (syncs) syncs.push(sync);
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const idx = config.lockedFields.indexOf(fieldName);
    if (idx >= 0) config.lockedFields.splice(idx, 1);
    else config.lockedFields.push(fieldName);
    sync();
  });
  controller.domElement.appendChild(badge);
  controller.domElement.appendChild(btn);
  sync();
  return controller;
}

export function createUI({
  config,
  onChange,
  onCommit,
  onReset,
  viewState,
  onViewChange,
  exportHandlers = {},
  onExportPlan2D,
  onTogglePlan2D,
  onResetEdgeOverrides,
  onSaveProject,
  onLoadProject,
  exportSelection,
  onUndo,
  onRedo,
  onFitPlanView,
  appearance,
  onAppearanceChange,
  getPlanBounds,
  onStartOpeningDraw,
  onFindStairwellVariants,
  onFreezeDerivedOpening,
  onRailingOuterFromWalls,
  getWalls,
  onWallEdit,
  onWallMode,
  getFreeWalls,
  getWallSegments,
  getWallOpenings,
  onFreeWallEdit,
  onStartWallDraw,
  onLoadReference,
  onSwapReference,
  getReference,
  onGenerateStair,
  container,
}) {
  // `container` — lewy panel workspace'u (patrz workspace.js); bez niego lil-gui przykleiłby się
  // do rogu body (stary układ). Grupy poniżej odpowiadają sekcjom specyfikacji etapu 10:
  // OGÓLNE / GEOMETRIA BIEGU / KONSTRUKCJA / MATERIAŁY.
  const gui = new GUI({ title: 'Parametry schodów', container });

  // Pole jest "na żywo" podczas przeciągania suwaka (onChange -> tylko przebudowa, bez
  // wpisu do historii) i "zatwierdzane" dopiero po puszczeniu (onFinishChange -> wpis do
  // historii cofania — wymaganie 12: historia na poziomie modelu, nie każdego drgnięcia
  // suwaka). Dla pól nie-suwakowych (przyciski, dropdown) oba zdarzenia i tak trafiają razem.
  function live(controller) {
    return controller.onChange(onChange).onFinishChange(onCommit || onChange);
  }
  const lockSyncs = [];
  function lockable(controller, fieldName) {
    return makeLockable(live(controller), config, fieldName, lockSyncs);
  }

  if (onUndo || onRedo) {
    const history = gui.addFolder('Historia (Ctrl+Z / Ctrl+Y)');
    if (onUndo) history.add({ undo: onUndo }, 'undo').name('↶ Cofnij');
    if (onRedo) history.add({ redo: onRedo }, 'redo').name('↷ Ponów');
  }

  if (onSaveProject) {
    gui.add({ save: onSaveProject }, 'save').name('💾 Zapisz projekt (JSON)');
  }
  if (onLoadProject) {
    gui.add({ load: onLoadProject }, 'load').name('📂 Wczytaj projekt (JSON)');
  }

  if (onReset) gui.add({ reset: onReset }, 'reset').name('↺ Resetuj ustawienia');

  const stairFolder = gui.addFolder('1. Schody');
  // a new project waits for its parameters (config.stairPending): the stair appears on this button, live from then on
  const generateCtrl = onGenerateStair ? stairFolder.add({ generate: onGenerateStair }, 'generate').name('▶ Generuj schody') : null;
  // S: like U, but the second turn goes the other way (planLayout.js reverseSecond) — "Kierunek skrętu" is the FIRST turn
  const stairTypeCtrl = live(stairFolder.add(config, 'stairType', ['straight', 'L', 'U', 'S'])).name('Typ schodów');
  live(stairFolder.add(config, 'turnDirection', ['right', 'left'])).name('Kierunek skrętu (S: pierwszego)');
  live(stairFolder.add(config, 'stairConstruction', { 'Na wangach': 'stringers', 'Wspornikowe (profile w ścianie)': 'cantilever', 'Metalowa: wanga na profilu': 'metal-profile', 'Metalowa: płaskowniki w zęby': 'metal-flat' })).name('Konstrukcja schodów');
  // part of the stair on a concrete flight (geometry/concreteStair.js): from tread no. … up, cladding on concrete
  const concreteProxy = {
    get from() {
      return config.concreteFromTread ?? (Number(config.treadsLegA) || 0) + 1;
    },
    set from(v) {
      config.concreteFromTread = v;
    },
    get to() {
      return config.concreteToTread ?? Math.max(1, Number(config.treadsLegA) || 0);
    },
    set to(v) {
      config.concreteToTread = v;
    },
  };
  const concreteOn = live(stairFolder.add(config, 'concreteEnabled')).name('Część schodów na biegu betonowym');
  concreteOn.domElement.title = 'Część schodów leży na wylanym biegu betonowym (stopnie drewniane na betonie); reszta — schody drewniane na wangach, wangi dochodzą do betonu (albo stoją na nim). Tylko dla konstrukcji „Na wangach”.';
  const concretePart = live(stairFolder.add(config, 'concretePart', { 'górna (od stopnia do wyjścia)': 'upper', 'dolna (od posadzki do stopnia)': 'lower' })).name('Która część na betonie');
  const concreteFrom = live(stairFolder.add(concreteProxy, 'from', 1, 40, 1)).name('Beton od stopnia nr');
  const concreteTo = live(stairFolder.add(concreteProxy, 'to', 1, 40, 1)).name('Beton do stopnia nr');
  const concreteSlab = live(stairFolder.add(config, 'concreteSlabThicknessMm', 80, 300, 5)).name('Grubość płyty betonowej [mm]');
  // a wall under the concrete flight along its edge, floor to soffit (concreteStair.js)
  const concreteWall = live(stairFolder.add(config, 'concreteWallSide', { 'brak': 'none', 'po stronie wewn. (duszy)': 'inner', 'po stronie zewn.': 'outer', 'po obu stronach': 'both' })).name('Ściana przy biegu betonowym');
  concreteWall.domElement.title = 'Ściana wzdłuż krawędzi biegu betonowego: od posadzki do spodu biegu (nie ściana klatki — ta idzie do stropu), a z „Ściana także nad biegiem” — na całą wysokość.';
  const wallProxy = {
    get t() {
      return config.concreteWallThicknessMm ?? config.freeWallThicknessMm ?? 120;
    },
    set t(v) {
      config.concreteWallThicknessMm = v;
    },
  };
  const concreteWallT = live(stairFolder.add(wallProxy, 't', 60, 400, 5)).name('Grubość ściany [mm]');
  const concreteWallAbove = live(stairFolder.add(config, 'concreteWallAbove')).name('Ściana także nad biegiem (stopnie do ściany)');
  concreteWallAbove.domElement.title = 'Bieg betonowy idzie między ścianami: ściana stoi nad biegiem, a stopnie i podstopnie na betonie dochodzą tylko do niej (krótsze o jej grubość). Nad podestem ściany nie ma (tylko pod nim).';
  const concreteWallH = live(stairFolder.add(config, 'concreteWallAboveHeightMm', 0, 2500, 10)).name('Wysokość ściany nad biegiem [mm] (0 = do stropu)');
  concreteWallH.domElement.title = 'Wysokość ściany ponad linią nosków stopni (równolegle do biegu) — np. murek pod poręcz. 0 = ściana do stropu.';
  const railProxy = {
    get mode() {
      const v = config.concreteWallHandrail;
      return v === true ? 'top' : v === 'wall' || v === 'top' ? v : 'none';
    },
    set mode(v) {
      config.concreteWallHandrail = v;
    },
  };
  const concreteWallRail = live(stairFolder.add(railProxy, 'mode', { 'brak': 'none', 'na uchwytach przy ścianie': 'wall', 'leżąca na murku': 'top' })).name('Poręcz przy ścianie nad biegiem');
  concreteWallRail.domElement.title = 'Na uchwytach: poręcz przyścienna wzdłuż lica ściany (odstęp i rozstaw uchwytów jak przy poręczy przyściennej, wysokość jak balustrada — folder 9). Leżąca na murku: na wierzchu murka (tylko gdy podana jest wysokość ściany). W kosztorysie jak poręcz (cena za mb) + uchwyty.';
  const concreteRailing = live(stairFolder.add(config, 'concreteRailingEnabled')).name('Balustrada także na biegu betonowym');
  concreteRailing.domElement.title = 'Odcinki balustrady (folder 9) biegną dalej po stopniach na betonie: słupki i tralki stoją tam na stopniach drewnianych na betonie (jak przy wandze nakładanej). Wyłączone — balustrada tylko na części drewnianej.';
  const syncConcrete = () => {
    const on = !!config.concreteEnabled && (config.stairConstruction || 'stringers') === 'stringers';
    concreteOn.show((config.stairConstruction || 'stringers') === 'stringers');
    concretePart.show(on);
    concreteFrom.show(on && config.concretePart !== 'lower').updateDisplay();
    concreteTo.show(on && config.concretePart === 'lower').updateDisplay();
    concreteSlab.show(on);
    concreteRailing.show(on);
    concreteWall.show(on);
    concreteWallT.show(on && (config.concreteWallSide || 'none') !== 'none').updateDisplay();
    // (always offered with the concrete part — it was hidden until a side was chosen, user report 2026-11-02)
    concreteWallAbove.show(on);
    concreteWallH.show(on && !!config.concreteWallAbove);
    concreteWallRail.show(on && !!config.concreteWallAbove).updateDisplay();
  };
  syncConcrete();
  lockSyncs.push(syncConcrete);
  // (its rows appear / go as soon as the switch or the construction changes)
  // ticking the wall above with no side chosen puts it on the outer side (the side can be changed)
  concreteWallAbove.onChange((v) => {
    if (v && (config.concreteWallSide || 'none') === 'none') {
      config.concreteWallSide = 'outer';
      concreteWall.updateDisplay();
    }
    onChange(v);
    syncConcrete();
  });
  for (const c of [concreteOn, concretePart, concreteWall, concreteWallH, stairFolder.controllers.find((c) => c.property === 'stairConstruction')]) {
    c.onChange((v) => {
      onChange(v);
      syncConcrete();
    });
  }


  const building = gui.addFolder('2. Budynek');
  // floors raw / finished (geometry/floors.js): the raw height measured on site + the floor finishes give the stair's
  // rise (AUTO below); a project without a raw height shows the one that matches its rise, and editing it switches over
  const floorsProxy = {
    get raw() {
      return config.rawStoreyHeightMm ?? (Number(config.totalRise) || 0) + (Number(config.floorFinishBottomMm) || 0) - (Number(config.floorFinishTopMm) || 0);
    },
    set raw(v) {
      config.rawStoreyHeightMm = v;
    },
  };
  live(building.add(floorsProxy, 'raw', 2000, 3800, 1)).name('Wys. kondygnacji SUROWA [mm]');
  live(building.add(config, 'floorFinishBottomMm', 0, 200, 1)).name('Posadzka na dole [mm]');
  live(building.add(config, 'floorFinishTopMm', 0, 200, 1)).name('Posadzka na górze [mm]');
  lockable(building.add(config, 'totalRise', 2000, 3600, 1).name('Wys. schodów (podłoga–podłoga gotowa) [mm]'), 'totalRise');
  lockable(building.add(config, 'ceilingThickness', 150, 400, 10).name('Grubość stropu (surowego) [mm]'), 'ceilingThickness');
  lockable(building.add(config, 'minHeadroom', 1900, 2200, 10).name('Min. skrajnia [mm]'), 'minHeadroom');

  // The stairwell as side lengths (geometry/stairwell.js, model v3): A along flight A (first front edge → corner),
  // B along flight B (U: wall to wall), C along flight C (corner → last back edge); each FIXED (exact) or FREE (follows
  // from the tread counts); a side may run along a wall. The variant search (folder 5) solves it; findings
  // STAIRWELL-SIDE-FIXED; the opening (folder 4) is then given from the walls.
  // the stair on the next floor (geometry/referenceStair.js; user decisions 2026-10-28): the other floor's own project
  // file loaded as a reference — placed (shift, rotation, mirror), shown, the passage under the upper stair checked;
  // "Zamień" makes it the project being edited (this one becomes its reference)
  if (onLoadReference) {
    const refFolder = building.addFolder('Bieg na sąsiednim piętrze (z pliku)');
    const ref = () => config.referenceStair;
    const set = (key, value) => {
      if (!ref()) return;
      config.referenceStair = { ...ref(), [key]: value };
      onChange();
    };
    const refProxy = {
      get name() {
        const r = ref();
        return r ? `${r.level === 'above' ? 'wyżej' : 'niżej'}: ${r.name}` : '— brak —';
      },
      set name(v) {},
      get dx() { return ref()?.dxMm ?? 0; },
      set dx(v) { set('dxMm', v); },
      get dy() { return ref()?.dyMm ?? 0; },
      set dy(v) { set('dyMm', v); },
      get rotation() { return ref()?.rotationDeg ?? 0; },
      set rotation(v) { set('rotationDeg', Number(v)); },
      get mirror() { return !!ref()?.mirror; },
      set mirror(v) { set('mirror', !!v); },
      above: () => onLoadReference('above'),
      below: () => onLoadReference('below'),
      swap: () => onSwapReference?.(),
      remove: () => {
        config.referenceStair = null;
        onChange();
        (onCommit || onChange)();
        refreshUI(gui);
      },
    };
    refFolder.add(refProxy, 'above').name('📂 Wczytaj bieg WYŻEJ (plik projektu)');
    refFolder.add(refProxy, 'below').name('📂 Wczytaj bieg NIŻEJ (plik projektu)');
    refFolder.add(refProxy, 'name').name('Wczytany bieg').disable();
    refFolder.add(refProxy, 'dx', -20000, 20000, 1).name('Przesunięcie X [mm]').onFinishChange(() => (onCommit || onChange)());
    refFolder.add(refProxy, 'dy', -20000, 20000, 1).name('Przesunięcie Y [mm]').onFinishChange(() => (onCommit || onChange)());
    refFolder.add(refProxy, 'rotation', { '0°': 0, '90°': 90, '180°': 180, '270°': 270 }).name('Obrót').onFinishChange(() => (onCommit || onChange)());
    refFolder.add(refProxy, 'mirror').name('Lustrzane odbicie').onFinishChange(() => (onCommit || onChange)());
    refFolder.add(refProxy, 'swap').name('⇅ Zamień — edytuj tamten bieg');
    refFolder.add(refProxy, 'remove').name('✕ Usuń bieg z sąsiedniego piętra');
    const info = document.createElement('div');
    info.className = 'railing-sections';
    const renderInfo = () => {
      const r = getReference?.();
      if (!r) {
        info.textContent = 'Wczytaj plik projektu schodów z piętra wyżej (albo niżej): program pokaże je nad (pod) tymi schodami i sprawdzi, czy idąc dolnym biegiem nie uderzysz głową w górny. Punkt (0, 0) wczytanego biegu = początek jego pierwszego stopnia; ustaw przesunięcie i obrót.';
        return;
      }
      if (r.error) {
        info.textContent = r.error;
        return;
      }
      const worst = r.clearances.length ? Math.min(...r.clearances.map((c) => c.clearanceMm)) : null;
      info.textContent = worst === null
        ? 'Biegi nie nachodzą na siebie nad otworem w stropie — nic do sprawdzenia.'
        : `Najmniejsza skrajnia na dolnym biegu pod górnym: ${Math.round(worst)} mm (min. ${r.minHeadroom} mm)${r.clashes.length ? ` — za nisko w ${r.clashes.length} miejscach (Walidacja)` : ' — OK'}.`;
    };
    renderInfo();
    refFolder.$children.appendChild(info);
    gui.syncReference = renderInfo; // main.js calls it after every rebuild
    lockSyncs.push(renderInfo);
  }

  const well = gui.addFolder('3. Klatka schodowa');
  live(well.add(config, 'stairwellRoomEnabled')).name('Wymiary klatki: włączone');
  // an S has a dusza on each line: its sides may be measured along either (stairwell.js stairwellMeasureLine — by
  // default the line most of its walls stand along); shown for an S only, right under the switch
  // (choosing a side also MOVES the walls there — stairwellWallEdits.js 'to-line', user report 2026-10-23: the switch
  // only changed where the sides were measured, the walls of the wall list stayed on the other side of the stair)
  const wallHandCtrl = well.add(config, 'stairwellWallHand', { 'tam, gdzie większość ścian (AUTO)': '', 'po lewej (patrząc w górę biegu A)': 'left', 'po prawej (patrząc w górę biegu A)': 'right' }).name('S: ściany klatki i boki A/B/C');
  wallHandCtrl.onChange(() => {
    if ((config.stairwellWallHand === 'left' || config.stairwellWallHand === 'right') && Array.isArray(config.stairwellWallList)) {
      config.stairwellWallList = applyWallEdit(config.stairwellWallList, { action: 'to-line', line: stairwellMeasureLine(config) });
      renderWalls();
    }
    onChange();
  }).onFinishChange(() => (onCommit || onChange)());
  const stateCtrls = [];
  for (const [s, hint] of [['A', 'od wejścia do narożnika'], ['B', 'L: do wyjścia, U: ściana–ściana, S: wzdłuż biegu B'], ['C', 'U i S: do krawędzi stropu']]) {
    live(well.add(config, `stairwellSide${s}Mm`, 0, 12000, 1)).name(`Bok ${s} [mm] (${hint})`);
    // the side's state (stairwell.js wellSideState, user decision 2026-10-23): swobodny / sztywny / główny — one main:
    // choosing it makes any other main side rigid; `…Fixed` kept in step for older readers
    config[`stairwellSide${s}State`] = wellSideState(config, s);
    const stateCtrl = well.add(config, `stairwellSide${s}State`, { 'swobodny (wynika ze schodów)': 'free', 'sztywny (dokładnie ten wymiar)': 'rigid', 'główny (dokładny + wyznacza głębokość stopnia)': 'main' }).name(`Bok ${s}: stan`);
    const onState = () => {
      const v = config[`stairwellSide${s}State`];
      if (v === 'main') for (const x of ['A', 'B', 'C']) if (x !== s && config[`stairwellSide${x}State`] === 'main') config[`stairwellSide${x}State`] = 'rigid';
      for (const x of ['A', 'B', 'C']) config[`stairwellSide${x}Fixed`] = wellSideState(config, x) !== 'free';
      stateCtrls.forEach((c) => c.updateDisplay());
    };
    stateCtrl.onChange(() => {
      onState();
      onChange();
    }).onFinishChange(() => (onCommit || onChange)());
    stateCtrls.push(stateCtrl);
  }
  live(well.add(config, 'stairwellWallGapMm', 0, 100, 1)).name('Odstęp wangi od ściany [mm]');
  // the walls (the wall editor, stairwell.js stairwellWallList): one row per wall — its side, the side of the stair
  // it stands on, from / to in mm from the side's corner (A: back from the corner toward the entry; B, C: on from the
  // corner; empty "do" = to the side's far end); the same walls are drawn / stretched / removed on the plan ("▥ Ściany")
  const wallsBox = document.createElement('div');
  wallsBox.className = 'railing-sections stairwell-walls';
  function renderWalls() {
    wallsBox.innerHTML = '';
    if (!getWalls || !onWallEdit) return;
    const title = document.createElement('div');
    title.className = 'railing-sections-title';
    title.textContent = 'Ściany (od–do w mm od narożnika boku; A: od narożnika w stronę wejścia; puste „do” = do końca boku)';
    wallsBox.appendChild(title);
    const letters = wellSideLetters(config.stairType);
    for (const w of getWalls()) {
      const row = document.createElement('div');
      row.className = 'railing-section-row';
      const side = document.createElement('select');
      side.title = 'bok';
      letters.forEach((s) => side.add(new Option(s, s, false, w.side === s)));
      side.addEventListener('change', () => onWallEdit({ action: 'set', id: w.id, side: side.value }));
      const line = document.createElement('select');
      line.title = 'po której stronie schodów';
      ['outer', 'inner'].forEach((value) => line.add(new Option(sideShort(value, config), value, false, w.line === value)));
      line.addEventListener('change', () => onWallEdit({ action: 'set', id: w.id, line: line.value }));
      const from = document.createElement('input');
      from.type = 'number';
      from.min = '0';
      from.step = '10';
      from.title = 'od [mm] (od narożnika boku)';
      from.value = String(Math.round(w.from));
      from.addEventListener('change', () => onWallEdit({ action: 'set', id: w.id, from: Number(from.value) }));
      const to = document.createElement('input');
      to.type = 'number';
      to.min = '0';
      to.step = '10';
      to.placeholder = 'koniec';
      to.title = 'do [mm] (puste = do końca boku)';
      to.value = w.to === null ? '' : String(Math.round(w.to));
      to.addEventListener('change', () => onWallEdit({ action: 'set', id: w.id, to: to.value === '' ? null : Number(to.value) }));
      const len = document.createElement('span');
      len.className = 'wall-length';
      len.textContent = Number.isFinite(w.lengthMm) ? ` ${Math.round(w.lengthMm)}` : ' —';
      len.title = 'długość ściany [mm]';
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = '✕';
      remove.title = 'Usuń ścianę';
      remove.addEventListener('click', () => onWallEdit({ action: 'remove', id: w.id }));
      row.append(side, line, from, document.createTextNode('–'), to, len, remove);
      wallsBox.appendChild(row);
    }
    const add = document.createElement('button');
    add.type = 'button';
    add.textContent = '+ Dodaj ścianę';
    add.title = 'Nowa ściana na całym boku A po stronie zewn. — zmień bok / stronę / zakres w wierszu albo na planie';
    add.addEventListener('click', () => onWallEdit({ action: 'add', side: letters[0], line: 'outer' }));
    wallsBox.appendChild(add);
    if (onWallMode) {
      const plan = document.createElement('button');
      plan.type = 'button';
      plan.textContent = '▥ Edytuj ściany na planie';
      plan.addEventListener('click', () => onWallMode());
      wallsBox.appendChild(plan);
    }
  }
  renderWalls();
  well.$children.appendChild(wallsBox);
  // free walls drawn on the plan and the doors / windows in any wall (geometry/walls.js; user decisions 2026-10-28)
  const freeBox = document.createElement('div');
  freeBox.className = 'railing-sections free-walls';
  const num = (value, title, step = 10, min = 0) => {
    const el = document.createElement('input');
    el.type = 'number';
    el.min = String(min);
    el.step = String(step);
    el.title = title;
    el.value = String(Math.round(value));
    return el;
  };
  const removeButton = (title, fn) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = '✕';
    b.title = title;
    b.addEventListener('click', fn);
    return b;
  };
  function renderFreeWalls() {
    freeBox.innerHTML = '';
    if (!getFreeWalls || !onFreeWallEdit) return;
    const title = document.createElement('div');
    title.className = 'railing-sections-title';
    title.textContent = 'Ściany dowolne (rysowane na planie: punkty = lico ściany; grubość [mm], mur po lewej / prawej kierunku rysowania)';
    freeBox.appendChild(title);
    getFreeWalls().forEach((w, i) => {
      const row = document.createElement('div');
      row.className = 'railing-section-row';
      const name = document.createElement('span');
      name.textContent = `${i + 1}. ${w.segments.length} odc.${w.closed ? ', zamknięta' : ''} `;
      const t = num(w.thicknessMm, 'grubość ściany [mm]', 10, 10);
      t.addEventListener('change', () => onFreeWallEdit({ action: 'set', id: w.id, patch: { thicknessMm: Number(t.value) } }));
      const side = document.createElement('select');
      side.title = 'po której stronie lica jest mur (patrząc w kierunku rysowania)';
      [['left', 'mur z lewej'], ['right', 'mur z prawej']].forEach(([v, l]) => side.add(new Option(l, v, false, w.side === v)));
      side.addEventListener('change', () => onFreeWallEdit({ action: 'set', id: w.id, patch: { side: side.value } }));
      row.append(name, t, side, removeButton('Usuń ścianę (z jej drzwiami i oknami)', () => onFreeWallEdit({ action: 'remove', id: w.id })));
      freeBox.appendChild(row);
    });
    if (onStartWallDraw) {
      const draw = document.createElement('button');
      draw.type = 'button';
      draw.textContent = '✏ Rysuj ścianę na planie';
      draw.addEventListener('click', () => onStartWallDraw());
      freeBox.appendChild(draw);
    }
    // doors and windows: in any wall segment, the offset from the segment's start along it
    const segments = getWallSegments ? getWallSegments() : [];
    const title2 = document.createElement('div');
    title2.className = 'railing-sections-title';
    title2.textContent = 'Drzwi i okna (ściana, odsunięcie od początku ściany, szerokość × wysokość, parapet okna [mm])';
    freeBox.appendChild(title2);
    for (const o of getWallOpenings ? getWallOpenings() : []) {
      const row = document.createElement('div');
      row.className = 'railing-section-row';
      const type = document.createElement('select');
      [['door', 'drzwi'], ['window', 'okno']].forEach(([v, l]) => type.add(new Option(l, v, false, o.type === v)));
      type.addEventListener('change', () => onFreeWallEdit({ action: 'set-opening', id: o.id, patch: { type: type.value } }));
      const seg = document.createElement('select');
      seg.title = 'ściana';
      if (!o.valid) seg.add(new Option('— brak ściany —', o.segmentId, false, true));
      segments.forEach((sg) => seg.add(new Option(`${sg.label} (${Math.round(sg.length)})`, sg.id, false, sg.id === o.segmentId)));
      seg.addEventListener('change', () => onFreeWallEdit({ action: 'set-opening', id: o.id, patch: { segmentId: seg.value } }));
      const off = num(o.offsetMm, 'odsunięcie od początku ściany [mm]');
      off.addEventListener('change', () => onFreeWallEdit({ action: 'set-opening', id: o.id, patch: { offsetMm: Number(off.value) } }));
      const w = num(o.widthMm, 'szerokość [mm]', 10, 100);
      w.addEventListener('change', () => onFreeWallEdit({ action: 'set-opening', id: o.id, patch: { widthMm: Number(w.value) } }));
      const h = num(o.heightMm, 'wysokość [mm]', 10, 100);
      h.addEventListener('change', () => onFreeWallEdit({ action: 'set-opening', id: o.id, patch: { heightMm: Number(h.value) } }));
      row.append(type, seg, off, w, document.createTextNode('×'), h);
      if (o.type === 'window') {
        const sill = num(o.sillMm, 'parapet — wysokość dolnej krawędzi okna nad podłogą [mm]');
        sill.addEventListener('change', () => onFreeWallEdit({ action: 'set-opening', id: o.id, patch: { sillMm: Number(sill.value) } }));
        row.append(sill);
      }
      if (o.valid && !o.fits) row.title = 'nie mieści się w ścianie';
      row.append(removeButton('Usuń', () => onFreeWallEdit({ action: 'remove-opening', id: o.id })));
      freeBox.appendChild(row);
    }
    if (segments.length) {
      for (const [type, label] of [['door', '+ Dodaj drzwi'], ['window', '+ Dodaj okno']]) {
        const add = document.createElement('button');
        add.type = 'button';
        add.textContent = label;
        add.addEventListener('click', () => onFreeWallEdit({ action: 'add-opening', opening: { type, segmentId: segments[0].id, offsetMm: 100 } }));
        freeBox.appendChild(add);
      }
    } else {
      const none = document.createElement('div');
      none.className = 'railing-sections-title';
      none.textContent = 'Drzwi i okna — najpierw ściana (klatki albo dowolna).';
      freeBox.appendChild(none);
    }
  }
  renderFreeWalls();
  well.$children.appendChild(freeBox);
  live(well.add(config, 'freeWallThicknessMm', 50, 500, 10)).name('Grubość nowej ściany dowolnej [mm]');
  live(well.add(config, 'doorClearDepthMm', 300, 2000, 10)).name('Wolne miejsce przed drzwiami [mm]');
  // the fixed sides are kept on every change (stairwellFit.js solveFixedSides): the going and — unless set by hand —
  // the counts are AUTO; with the counts by hand only the going follows the key side (e.g. 4 or 5 straight in C)
  live(well.add(config, 'stairwellManualCounts')).name('Liczby stopni ustawiam ręcznie (AUTO tylko głębokość)');

  const ceiling = gui.addFolder('4. Otwór w stropie');
  // Given (the shape below) or DERIVED from the stair — the opening the treads need for their headroom
  // (geometry/ceilingOpening.js requiredOpeningRelative); "Zapisz…" freezes the derived one as a given polygon.
  live(ceiling.add(config, 'openingMode', { 'zadany (prostokąt / wielokąt)': 'given', 'wyznaczany ze schodów': 'derived' })).name('Otwór');
  if (onFreezeDerivedOpening) ceiling.add({ freeze: onFreezeDerivedOpening }, 'freeze').name('⇩ Zapisz wyznaczony otwór jako zadany');
  // Kształt: prostokąt z suwaków poniżej albo wielokąt narysowany na planie 2D (geometry/ceilingOpening.js).
  live(ceiling.add(config, 'openingShape', { 'prostokąt (suwaki)': OPENING_SHAPES.RECT, 'wielokąt (rysowany na planie 2D)': OPENING_SHAPES.POLYGON })).name('Kształt otworu');
  if (onStartOpeningDraw) ceiling.add({ draw: onStartOpeningDraw }, 'draw').name('✏ Rysuj otwór na planie 2D');
  lockable(ceiling.add(config, 'openingLength', 800, 6000, 1).name('Otwór: długość (Y) [mm]'), 'openingLength');
  lockable(ceiling.add(config, 'openingWidth', 700, 6000, 1).name('Otwór: szerokość (X) [mm]'), 'openingWidth');
  lockable(ceiling.add(config, 'openingOffsetX', -6000, 6000, 1).name('Otwór: od ściany A / rzutu (X) [mm]'), 'openingOffsetX');
  lockable(ceiling.add(config, 'openingOffsetY', -6000, 6000, 1).name('Otwór: od ściany końcowej / rzutu (Y) [mm]'), 'openingOffsetY');
  // Dosunięcie otworu do narożnika/boku rzutu schodów (alignedOpeningOffsets) — zmienia tylko offsety w config,
  // więc cofanie i plik projektu działają jak przy suwakach. Pole zablokowane (kłódka) nie jest ruszane.
  const alignProxy = {
    target: OPENING_ALIGN_TARGETS[0].id,
    apply() {
      const bounds = getPlanBounds && getPlanBounds();
      if (!bounds) return;
      const poly = sanitizeOpeningPolygon(config.openingPolygon);
      if (config.openingShape === OPENING_SHAPES.POLYGON && !openingPolygonIssue(poly)) {
        // narysowany wielokąt: przesuwany w całości, tak by bok jego obwiedni leżał na boku rzutu
        config.openingPolygon = alignedOpeningPolygon(poly, bounds, OPENING_ALIGN_TARGETS.find((t) => t.id === alignProxy.target));
      } else {
        const next = alignedOpeningOffsets(config, bounds, alignProxy.target);
        const locked = config.lockedFields || [];
        for (const key of ['openingOffsetX', 'openingOffsetY']) if (!locked.includes(key)) config[key] = next[key];
      }
      refreshUI(gui);
      onChange();
      (onCommit || onChange)();
    },
  };
  ceiling.add(alignProxy, 'target', Object.fromEntries(OPENING_ALIGN_TARGETS.map((t) => [t.label, t.id]))).name('Dosuń otwór do');
  ceiling.add(alignProxy, 'apply').name('⇲ Dosuń otwór');
  // the opening's wooden trim — "fajka" / nosek (geometry/openingTrimModel.js): on the free edges, each edge on / off
  // on the plan ("▬ Fajka"); the nose's height defaults to the tread thickness (up to the slab's, to cover its edge)
  live(ceiling.add(config, 'openingTrimEnabled')).name('Obróbka otworu (fajka): włączona');
  live(ceiling.add(config, 'openingTrimNoseWidthMm', 0, 100, 1)).name('Fajka: nosek wystaje [mm]');
  const trimProxy = {
    get noseHeight() {
      return config.openingTrimNoseHeightMm ?? config.treadThickness;
    },
    set noseHeight(v) {
      config.openingTrimNoseHeightMm = v;
    },
    // (by default the top floor finish — geometry/floors.js; editing it sets the board's own thickness)
    get boardThickness() {
      return config.openingTrimBoardThicknessMm ?? ((Number(config.floorFinishTopMm) || 0) > 0 ? Number(config.floorFinishTopMm) : 15);
    },
    set boardThickness(v) {
      config.openingTrimBoardThicknessMm = v;
    },
  };
  live(ceiling.add(trimProxy, 'noseHeight', 10, 600, 1)).name('Fajka: wysokość noska [mm]');
  live(ceiling.add(trimProxy, 'boardThickness', 5, 60, 1)).name('Fajka: grubość deski na stropie [mm]');
  live(ceiling.add(config, 'openingTrimBoardDepthMm', 0, 400, 5)).name('Fajka: deska w głąb stropu [mm]');

  const steps = gui.addFolder('5. Bieg i stopnie');
  // the variant list (designer/stairwellVariants.js) — shown above the parameters, "Zastosuj" per variant
  if (onFindStairwellVariants) steps.add({ find: onFindStairwellVariants }, 'find').name('🔎 Szukaj wariantów schodów w klatce');
  lockable(steps.add(config, 'stairWidth', 700, 1400, 1).name('Szerokość biegu [mm]'), 'stairWidth');
  lockable(steps.add(config, 'treadGoing', 150, 320, 5).name('Głębokość stopnia [mm]'), 'treadGoing');
  // L/U can start straight away with winders (0 straight treads before the first turn); a straight stair
  // needs at least one tread, so the minimum follows the stair type.
  const legACtrl = lockable(steps.add(config, 'treadsLegA', 0, MAX_TREADS_PER_LEG, 1).name('Proste (odc. A)'), 'treadsLegA');
  const syncLegAMin = () => {
    const min = config.stairType === 'straight' ? 1 : 0;
    legACtrl.min(min);
    if (config.treadsLegA < min) config.treadsLegA = min;
    legACtrl.updateDisplay();
  };
  stairTypeCtrl.onChange((value) => {
    syncLegAMin();
    onChange(value);
  });
  syncLegAMin();
  live(steps.add(config, 'turn1Type', ['winder', 'landing'])).name('Zakręt 1: typ');
  lockable(steps.add(config, 'windersPerTurn', 2, 6, 1).name('Zabiegowe (każdy skręt)'), 'windersPerTurn');
  lockable(steps.add(config, 'treadsLegB', 0, MAX_TREADS_PER_LEG, 1).name('Proste (odc. B)'), 'treadsLegB');
  live(steps.add(config, 'turn2Type', ['winder', 'landing'])).name('Zakręt 2: typ (U, S)');
  live(steps.add(config, 'mergeLandings')).name('1 duży podest (oba zakręty = landing)');
  // the landing's depth along the flight entering it (planLayout.js buildLandingLocal; null = the stair's width)
  const landingProxy = {
    get d() {
      return config.landingDepthMm ?? config.stairWidth;
    },
    set d(v) {
      config.landingDepthMm = v;
    },
  };
  const landingDepth = live(steps.add(landingProxy, 'd', 500, 2500, 1)).name('Głębokość podestu [mm]');
  // a U with landings: flight C's own width, flights A and C apart on one big landing (planLayout.js)
  const widthCProxy = {
    get w() {
      return config.stairWidthC ?? config.stairWidth;
    },
    set w(v) {
      config.stairWidthC = v;
    },
  };
  const widthBProxy = {
    get w() {
      return config.stairWidthB ?? config.stairWidth;
    },
    set w(v) {
      config.stairWidthB = v;
    },
  };
  live(steps.add(widthBProxy, 'w', 500, 2000, 1)).name('Szerokość biegu B [mm] (L: wyjściowego)').domElement.title = 'Bieg B (w L — bieg po skręcie, w U — między skrętami) może mieć inną szerokość niż bieg A („Szerokość biegu” to szerokość biegu A). Zabiegi na skręcie z A do B leżą wtedy na prostokącie A × B (np. 900 × 1080, żeby ostatni zabieg zszedł się z podestem 1080). Przy B = 0 to szerokość wyjścia ze strefy zabiegów. W U z jedną klatką zabiegową 180° — głębokość zakrętu: od końca duszy (murka między biegami) do ściany końcowej.';
  live(steps.add(widthCProxy, 'w', 500, 2000, 1)).name('Szerokość biegu C [mm] (U)').domElement.title = 'Bieg C może mieć inną szerokość niż bieg A (pole „Szerokość biegu” to szerokość biegu A). Zabiegi lub podest drugiego skrętu dopasowują się (prostokąt B × C). Także w jednej klatce zabiegowej 180° (bok B klatki = A + odstęp + C).';
  // (AUTO from a rigid stairwell side B — stairwellFit.js landingUGapFor; its own help kept as the row's base title)
  const flightGapCtl = lockable(steps.add(config, 'uFlightGapMm', 0, 3000, 1).name('Odstęp między biegami A i C [mm] (U z podestami)'), 'uFlightGapMm');
  flightGapCtl.baseTitle = 'Odległość między liniami dusz biegów A i C (np. ściana między nimi). Duży podest: ma wtedy szerokość A + odstęp + C, jego wolną krawędź między biegami niesie wanga. Dwa półpodesty: bieg B daje (liczba stopni B × głębokość stopnia) tego odstępu, resztę dokładają po równo oba półpodesty (wydłużone wzdłuż biegu B); mniejsza wartość nic nie zmienia. Przy sztywnym boku B klatki (duży podest albo dwa półpodesty bez stopnia między nimi) odstęp wynika z boku B: B − szerokość A − szerokość C (AUTO) — żeby wyszło 0 (biegi razem, jeden słup), poszerz biegi.';
  flightGapCtl.domElement.title = flightGapCtl.baseTitle;
  live(steps.add(config, 'uFlightsStacked')).name('U z podestami: wanga C nad wangą A (1 słup)').domElement.title = 'Tylko gdy między podestami nie ma stopnia (odcinek B = 0) albo jest jeden duży podest: wewnętrzna wanga biegu C leży dokładnie nad wangą biegu A, obie na jednym słupie. Odstęp między biegami nie jest wtedy używany. Przy sztywnym boku B klatki szerokości biegów A i C dopasują się same: A + C = B + grubość wangi. Bez tej opcji, przy odstępie 0, wangi stoją obok siebie — też na jednym słupie.';
  landingDepth.domElement.title = 'Wymiar podestu wzdłuż biegu, który na niego wchodzi. Domyślnie = szerokość biegu (podest kwadratowy). Większa: bieg dalej odchodzi przy ścianie zewnętrznej; w U duży podest ma 2 szerokości × tę głębokość. Mniejsza niż szerokość biegu nie jest możliwa.';
  lockable(steps.add(config, 'treadsLegC', 0, MAX_TREADS_PER_LEG, 1).name('Proste (odc. C, U i S)'), 'treadsLegC');
  // U with no straight tread in B and two winder turns: ONE 180° winder zone round one central post (winderArc.js
  // halfTurnWinderGeometry) — the total winder count and the distance between A's and C's inner wangi axes.
  live(steps.add(config, 'uSingleWinderZone')).name('U, B = 0: jedna klatka zabiegowa 180°');
  live(steps.add(config, 'uWindersTotal', 2, 14, 1)).name('Zabiegowe łącznie (klatka 180°)');
  lockable(steps.add(config, 'uAxisGapMm', 0, 800, 1).name('Rozstaw osi wang A–C [mm] (0 = wanga nad wangą)'), 'uAxisGapMm');

  const winder = gui.addFolder('6. Geometria zabiegu');
  lockable(winder.add(config, 'walklineOffset', 250, 500, 10).name('Odsunięcie linii biegu [mm]'), 'walklineOffset');
  lockable(winder.add(config, 'walklineSplitOffset', 0, 2500, 10).name('Zabieg przed narożnikiem (na linii biegu) [mm]'), 'walklineSplitOffset');
  lockable(winder.add(config, 'minInnerWidth', 80, 200, 5).name('Min. szer. przy duszy [mm]'), 'minInnerWidth');

  const build = gui.addFolder('7. Wangi, słupy, podstopnie');
  const stringerConstructionOptions = Object.fromEntries(Object.entries(CONSTRUCTION_TYPE_LABELS_PL).map(([value, label]) => [label, value]));
  // (named by util/sideNames.js — an S: lewa / prawa; renamed on every refresh, the stair type may change)
  const typeOuterCtrl = live(build.add(config, 'stringerConstructionTypeOuter', stringerConstructionOptions)).name(`Typ wangi ${sideShort('outer', config)}`);
  const typeInnerCtrl = live(build.add(config, 'stringerConstructionTypeInner', stringerConstructionOptions)).name(`Typ wangi ${sideShort('inner', config)}`);
  const syncSideNames = () => {
    // (a loaded project without states: shown from its older "sztywny" flags)
    for (const s of ['A', 'B', 'C']) config[`stairwellSide${s}State`] = wellSideState(config, s);
    stateCtrls.forEach((c) => c.updateDisplay());
    wallHandCtrl.show(config.stairType === 'S');
    generateCtrl?.show(!!config.stairPending);
    typeOuterCtrl.name(`Typ wangi ${sideShort('outer', config)}`);
    typeInnerCtrl.name(`Typ wangi ${sideShort('inner', config)}`);
  };
  lockable(build.add(config, 'treadThickness', 20, 80, 1).name('Grubość stopnia [mm]'), 'treadThickness');
  lockable(build.add(config, 'nosing', 0, 40, 1).name('Nosek [mm]'), 'nosing');
  lockable(build.add(config, 'minimumStringerDepthMm', 150, 600, 10).name('Min. głębokość wangi [mm]'), 'minimumStringerDepthMm');
  lockable(build.add(config, 'stringerProfileOffsetMm', 0, 200, 5).name('Pogłębienie profilu [mm]'), 'stringerProfileOffsetMm');
  lockable(build.add(config, 'stringerCornerRadiusMm', 0, 300, 10).name('Promień narożników profilu [mm]'), 'stringerCornerRadiusMm');
  live(build.add(config, 'stringerRadiusScope', { 'Dół': 'BOTTOM', 'Góra': 'TOP', 'Góra i dół': 'BOTH' })).name('Zaokrąglaj/wygładzaj kontur');
  live(build.add(config, 'stringerTransitionStyle', { 'Łuk styczny': 'TANGENT_ARC', 'Ostry narożnik': 'SHARP', 'Spline (gładka, do CNC)': 'SPLINE' })).name('Kształt profilu wangi');
  lockable(build.add(config, 'stringerNotchRadiusMm', 0, 30, 1).name('Promień wewn. wcięcia (nakładana) [mm]'), 'stringerNotchRadiusMm');
  lockable(build.add(config, 'stringerThickness', 20, 60, 1).name('Grubość policzka [mm]'), 'stringerThickness');
  lockable(build.add(config, 'stringerTopMarginMm', 0, 120, 5).name('Zapas nad stopniem (wpuszczana) [mm]'), 'stringerTopMarginMm');
  lockable(build.add(config, 'stringerHousingDepthMm', 5, 40, 1).name('Wpust stopnia w wangę (wpuszczana) [mm]'), 'stringerHousingDepthMm');
  // the last board at the slab with no end newel: its top cut level this much above the floor (stringerConstructionGeometry.js endsAtSlab)
  live(build.add(config, 'stringerTopEndAboveFloorMm', 0, 100, 1)).name('Koniec wangi bez słupa: ponad podłogę [mm]');
  lockable(build.add(config, 'postHousingDepthMm', 0, 40, 1).name('Wręg wangi w słupie [mm] (0 = do lica)'), 'postHousingDepthMm');
  lockable(build.add(config, 'postTreadHousingDepthMm', 0, 40, 1).name('Wpust stopnia w słup [mm]'), 'postTreadHousingDepthMm');
  lockable(build.add(config, 'jointConnectorCount', 0, 4, 1).name('Łączniki wang: liczba na złącze'), 'jointConnectorCount');
  lockable(build.add(config, 'jointConnectorSpacingMm', 30, 300, 5).name('Łączniki: rozstaw [mm]'), 'jointConnectorSpacingMm');
  lockable(build.add(config, 'jointConnectorDiameterMm', 6, 16, 1).name('Łączniki: średnica śruby [mm]'), 'jointConnectorDiameterMm');
  lockable(build.add(config, 'jointConnectorBoardDepthMm', 40, 200, 5).name('Łączniki: w głąb wangi do nakrętki [mm]'), 'jointConnectorBoardDepthMm');
  lockable(build.add(config, 'jointConnectorNutBoreMm', 15, 50, 1).name('Łączniki: gniazdo nakrętki Ø [mm]'), 'jointConnectorNutBoreMm');
  live(build.add(config, 'jointConnectorPostMode', { 'Przez cały słup': 'through', 'Ślepo, na głębokość': 'blind' })).name('Łączniki w słupie');
  lockable(build.add(config, 'jointConnectorPostDepthMm', 20, 160, 5).name('Łączniki ślepe: głębokość w słupie [mm]'), 'jointConnectorPostDepthMm');
  lockable(build.add(config, 'stringerMinRemainingSectionMm', 10, 60, 5).name('Min. grubość drewna (próg) [mm]'), 'stringerMinRemainingSectionMm');
  live(build.add(config, 'hasCornerPost')).name('Słup konstrukcyjny na zakręcie');
  lockable(build.add(config, 'postSize', 60, 160, 5).name('Przekrój słupa [mm]'), 'postSize');

  live(build.add(config, 'hasRiserBoards')).name('Podstopnie (zamknięty stopień)');
  lockable(build.add(config, 'riserBoardThickness', 10, 50, 1).name('Grubość podstopnia [mm]'), 'riserBoardThickness');
  lockable(build.add(config, 'riserTopOverlapMm', 0, 30, 1).name('Zakładka podstopnia w stopień [mm]'), 'riserTopOverlapMm');
  // ostatni podstopień (na stropie) stoi pod stopniem fajkowym — jego grubość ustala górę tego podstopnia
  lockable(build.add(config, 'topNosingThicknessMm', 0, 60, 1).name('Stopień fajkowy na stropie: grubość [mm]'), 'topNosingThicknessMm');

  // Schody wspornikowe (geometry/cantileverModel.js): profile stalowe w ścianie po stronie zewnętrznej, stopień =
  // skrzynka z okładzin (góra/front 40, spód/tył/bok 20) nasuwana na profile; bez wang i słupów, strona duszy wolna.
  const cant = gui.addFolder('8. Konstrukcja wspornikowa / metalowa');
  live(cant.add(config, 'cantileverProfileWidthMm', 20, 100, 1)).name('Profil: szerokość [mm]');
  live(cant.add(config, 'cantileverProfileHeightMm', 30, 160, 1)).name('Profil: wysokość [mm]');
  live(cant.add(config, 'cantileverProfileCount', 2, 4, 1)).name('Profile na stopień (min. 2)');
  live(cant.add(config, 'cantileverProfileProjectionMm', 200, 1500, 10)).name('Profil: wysięg ze ściany [mm]');
  live(cant.add(config, 'cantileverClearanceMm', 0, 10, 0.5)).name('Luz na nasunięcie [mm]');
  live(cant.add(config, 'cantileverTopThicknessMm', 20, 60, 1)).name('Stopień: góra [mm]');
  live(cant.add(config, 'cantileverFrontThicknessMm', 20, 60, 1)).name('Stopień: front [mm]');
  live(cant.add(config, 'cantileverShellThicknessMm', 10, 40, 1)).name('Stopień: spód/tył/bok [mm]');
  live(cant.add(config, 'cantileverWallGapMm', 0, 30, 1)).name('Szczelina przy ścianie [mm]');
  live(cant.add(config, 'cantileverMaxWidthMm', 600, 2400, 10)).name('Maks. szerokość stopnia [mm]');
  // Konstrukcja metalowa (geometry/metalStructureModel.js): prosta belka + podpory albo dwa płaskowniki w zęby;
  // bez wang drewnianych, słupów konstrukcyjnych i podstopni. Wymiary stali — DO WERYFIKACJI.
  live(cant.add(config, 'metalBeamCount', { '1 belka centralna': 1, '2 belki': 2 })).name('Profil: liczba belek');
  live(cant.add(config, 'metalBeamSetbackMm', 50, 500, 5)).name('Profil: oś belki od boku stopnia [mm]');
  live(cant.add(config, 'metalBeamWidthMm', 40, 300, 5)).name('Profil: szerokość belki [mm]');
  live(cant.add(config, 'metalBeamHeightMm', 60, 400, 5)).name('Profil: wysokość belki [mm]');
  live(cant.add(config, 'metalBeamWallMm', 2, 16, 0.5)).name('Profil: ścianka [mm]');
  live(cant.add(config, 'metalSupportPlateThicknessMm', 3, 20, 1)).name('Podpora: blacha pod stopniem [mm]');
  live(cant.add(config, 'metalSupportPlateWidthMm', 80, 1000, 10)).name('Podpora: szerokość blachy [mm]');
  live(cant.add(config, 'metalSupportClearanceMm', 0, 200, 5)).name('Podpora: min. wysokość [mm]');
  live(cant.add(config, 'metalSupportMaxHeightMm', 100, 800, 10)).name('Podpora: ostrzegaj powyżej [mm]');
  live(cant.add(config, 'metalFlatThicknessMm', 6, 30, 1)).name('Płaskownik: grubość [mm]');
  live(cant.add(config, 'metalFlatNeckMm', 40, 300, 5)).name('Płaskownik: najwęższe miejsce pasa [mm]');
  live(cant.add(config, 'metalFlatSetbackMm', 0, 300, 5)).name('Płaskownik: cofnięcie od boku [mm]');
  cant.close();

  // Balustrada (geometry/railingSolver.js): parametry poręczy/tralek + lista odcinków. Wszystko to `config`
  // (cofanie i plik projektu działają), więc zmiana idzie normalną drogą live -> rebuild -> commit.
  const rail = gui.addFolder('9. Balustrada');
  live(rail.add(config, 'railingEnabled')).name('Balustrada włączona');
  // the balustrade round the ceiling opening on the upper floor (railingSolver.js buildOpeningRailing): its edges are
  // switched on / off on the plan ("▮ Słupki" mode)
  live(rail.add(config, 'railingOpeningEnabled')).name('Balustrada przy otworze w stropie (piętro)');
  live(rail.add(config, 'railingOpeningHeightMm', 700, 1500, 1)).name('Przy otworze: wysokość nad posadzką [mm]');
  live(rail.add(config, 'railingOpeningSetbackMm', 0, 300, 1)).name('Przy otworze: oś słupków od krawędzi [mm]');
  // the balustrade's type (user request 2026-11-24): Socha = its posts (plinth, flutes, stepped cap) and its stepped
  // handrail (60 × 70, the lower part narrower) — choosing it sets the handrail to its size; a post's own type in the
  // Inspektor
  rail
    .add(config, 'railingStyle', { zwykła: 'standard', Socha: 'socha' })
    .name('Typ balustrady')
    .onChange((v) => {
      if (v === 'socha') {
        config.railingHandrailWidthMm = 60;
        config.railingHandrailHeightMm = 70;
      }
      refreshUI(gui);
      onChange();
      (onCommit || onChange)();
    });
  const socha = rail.addFolder('Socha: wymiary');
  live(socha.add(config, 'railingSochaBaseHeightMm', 0, 500, 5)).name('Słup: wysokość podstawy [mm]');
  live(socha.add(config, 'railingSochaBaseExtraMm', 0, 40, 1)).name('Słup: podstawa szersza o [mm]');
  live(socha.add(config, 'railingSochaTopHeightMm', 10, 60, 1)).name('Poręcz: wysokość szerszej góry [mm]');
  live(socha.add(config, 'railingSochaBottomWidthMm', 20, 100, 1)).name('Poręcz: szerokość węższego dołu [mm]');
  socha.close();
  const handrailOptions = { '— własny —': '', ...Object.fromEntries(HANDRAIL_PRESETS.map((p) => [p.label, p.id])) };
  const handrailPresetId = () => HANDRAIL_PRESETS.find((p) => p.shape === config.railingHandrailShape && p.width === config.railingHandrailWidthMm && p.height === config.railingHandrailHeightMm)?.id ?? '';
  const handrailProxy = { preset: handrailPresetId() };
  rail
    .add(handrailProxy, 'preset', handrailOptions)
    .name('Poręcz: profil (gotowy)')
    .onChange((id) => {
      const p = HANDRAIL_PRESETS.find((x) => x.id === id);
      if (!p) return;
      config.railingHandrailShape = p.shape;
      config.railingHandrailWidthMm = p.width;
      config.railingHandrailHeightMm = p.height;
      refreshUI(gui);
      onChange();
      (onCommit || onChange)();
    });
  // (choosing the omega sets its 60 × 60 — user request 2026-12-23; the two sliders still change it)
  const handrailShape = rail
    .add(config, 'railingHandrailShape', { prostokątna: 'rect', okrągła: 'round', omega: 'omega' })
    .name('Poręcz: kształt')
    .onChange((v) => {
      if (v === 'omega') {
        config.railingHandrailWidthMm = OMEGA_DEFAULTS.widthMm;
        config.railingHandrailHeightMm = OMEGA_DEFAULTS.heightMm;
      }
      handrailProxy.preset = handrailPresetId();
      refreshUI(gui);
      onChange();
      (onCommit || onChange)();
    });
  handrailShape.domElement.title = 'Omega: zaokrąglona góra, przewężenie na palce, płaska stopka (60 × 60). Przy typie balustrady „Socha” poręcz ma zawsze profil Socha.';
  live(rail.add(config, 'railingHandrailWidthMm', 30, 100, 1)).name('Poręcz: szerokość / średnica [mm]');
  live(rail.add(config, 'railingHandrailHeightMm', 30, 100, 1)).name('Poręcz: wysokość [mm]');
  live(rail.add(config, 'railingHeightMm', 700, 1200, 10)).name('Góra poręczy nad linią nosków [mm]');
  live(rail.add(config, 'railingBalusterShape', { kwadratowa: 'square', okrągła: 'round' })).name('Tralka: kształt');
  live(rail.add(config, 'railingBalusterSizeMm', 12, 60, 1)).name('Tralka: bok / średnica [mm]');
  live(rail.add(config, 'railingMaxClearMm', 60, 200, 5)).name('Maks. prześwit między tralkami [mm]');
  live(rail.add(config, 'railingPostSizeMm', 40, 160, 5)).name('Słupki balustrady: grubość [mm]');
  live(rail.add(config, 'railingPostTopAboveHandrailMm', 0, 300, 10)).name('Słupki: wystają ponad poręcz [mm]');
  // the wall handrail past a moved end post (Inspektor of that post: „poręcz przyścienna”)
  live(rail.add(config, 'railingWallRailClearanceMm', 30, 120, 1)).name('Poręcz przyścienna: odstęp od ściany [mm]');
  live(rail.add(config, 'railingWallBracketSpacingMm', 300, 1500, 10)).name('Poręcz przyścienna: wsporniki co maks. [mm]');
  // Poręcz gięta (railingSolver.js smoothRun): łuki w pionie przy zmianie pochylenia i łuk w rzucie w narożniku bez słupa.
  live(rail.add(config, 'railingBent')).name('Poręcz gięta (łuki zamiast załamań)');
  // the handrail running into the section's first / last post on a mitre (railingSolver.js handrailMitre, user request
  // 2026-11-23); per handrail end in the Inspektor's post view
  live(rail.add(config, 'railingPostJoint', { 'nie — poręcz do lica słupa': 'none', 'pierwszy słup odcinka': 'start', 'pierwszy i ostatni słup odcinka': 'both' })).name('Poręcz przechodzi w słup (na skos)');
  live(rail.add(config, 'railingBendRadiusMm', 0, 2000, 10)).name('Gięcie w pionie: promień [mm]');
  live(rail.add(config, 'railingPlanBendRadiusMm', 0, 1000, 10)).name('Gięcie w rzucie: promień [mm]');
  // Podporęcz: tylko przy wandze wpuszczanej (tralki wchodzą w listwę na jej górnej krawędzi).
  live(rail.add(config, 'railingBaseRail')).name('Podporęcz (wanga wpuszczana)');
  live(rail.add(config, 'railingBaseRailWidthMm', 20, 120, 1)).name('Podporęcz: szerokość [mm]');
  live(rail.add(config, 'railingBaseRailHeightMm', 10, 80, 1)).name('Podporęcz: wysokość [mm]');
  // Wypełnienie: tralki albo szkło (geometry/railingGlass.js) — na rotulach do boku wangi (poręcz na szkle) albo
  // podwieszone między słupkami na uchwytach (poręcz na słupkach, słupki pośrednie co maks. szerokość tafli).
  live(rail.add(config, 'railingInfill', { Tralki: 'balusters', 'Szkło na rotulach (bok wangi)': 'glass-side', 'Szkło między słupkami': 'glass-posts' })).name('Wypełnienie');
  live(rail.add(config, 'railingGlassType', { 'VSG 4.4.2': '4.4.2', 'VSG 5.5.2': '5.5.2' })).name('Szkło: rodzaj');
  live(rail.add(config, 'railingGlassMaxWidthMm', 600, 2400, 10)).name('Szkło: maks. szerokość tafli [mm]');
  live(rail.add(config, 'railingGlassTint', { bezbarwne: 'clear', optiwhite: 'optiwhite', 'ciemne (grafit)': 'grey', brązowe: 'bronze' })).name('Szkło: kolor');
  live(rail.add(config, 'railingGlassTopGapMm', 0, 150, 1)).name('Między słupkami: odstęp od poręczy [mm]');
  live(rail.add(config, 'railingGlassBottomGapMm', 0, 150, 1)).name('Między słupkami: odstęp od spodu [mm]');
  live(rail.add(config, 'railingGlassGapMm', 5, 60, 1)).name('Rotule: szczelina między taflami [mm]');
  live(rail.add(config, 'railingGlassStandoffMm', 10, 80, 1)).name('Rotule: odsunięcie od wangi [mm]');
  live(rail.add(config, 'railingGlassOverlapMm', 50, 250, 5)).name('Rotule: tafla poniżej góry wangi [mm]');
  live(rail.add(config, 'railingGlassFixingsPerPane', 1, 6, 1)).name('Rotule na taflę');
  live(rail.add(config, 'railingGlassClampsPerSide', 1, 4, 1)).name('Uchwyty na krawędź tafli (słupki)');

  // Rods hung from the ceiling through the treads' ends (geometry/ceilingRodsModel.js) — their own element, independent
  // of the balustrade sections (the wall side gets a section "poręcz przy ścianie" below)
  const rods = rail.addFolder('Pręty od sufitu (zamiast balustrady)');
  const rodsProxy = {
    get from() {
      return config.ceilingRodsFromTread ?? 1;
    },
    set from(v) {
      config.ceilingRodsFromTread = v > 1 ? v : null;
    },
    get to() {
      return config.ceilingRodsToTread ?? 0;
    },
    set to(v) {
      config.ceilingRodsToTread = v > 0 ? v : null;
    },
  };
  const rodsOn = live(rods.add(config, 'ceilingRodsEnabled')).name('Pręty od sufitu do stopni');
  rodsOn.domElement.title = 'Stalowe pręty z sufitu przez końce stopni (jak przy schodach na belce środkowej): bez słupków i poręczy po tej stronie. W otworze stropu sięgają do sufitu piętra, pod stropem — do jego spodu.';
  live(rods.add(config, 'ceilingRodsSide', { zewnętrzna: 'outer', wewnętrzna: 'inner' })).name('Strona');
  live(rods.add(rodsProxy, 'from', 1, 40, 1)).name('Od stopnia nr');
  live(rods.add(rodsProxy, 'to', 0, 40, 1)).name('Do stopnia nr (0 = do końca)');
  live(rods.add(config, 'ceilingRodsPerTread', 1, 6, 1)).name('Prętów na stopień');
  live(rods.add(config, 'ceilingRodDiameterMm', 6, 30, 1)).name('Średnica pręta [mm]');
  live(rods.add(config, 'ceilingRodsInsetMm', 10, 200, 1)).name('Oś pręta od końca stopnia [mm]');
  live(rods.add(config, 'ceilingRodsTop', { 'do stropu (wspornik do boku stropu)': 'slab', 'do sufitu piętra': 'ceiling' })).name('W otworze: pręty');
  live(rods.add(config, 'ceilingRodsTopAboveFloorMm', 500, 5000, 10)).name('Sufit piętra nad podłogą [mm]');
  rods.close();

  const sectionsBox = document.createElement('div');
  sectionsBox.className = 'railing-sections';
  const commitSections = () => {
    onChange();
    (onCommit || onChange)();
  };
  function renderSections() {
    config.railingSections = sanitizeRailingSections(config.railingSections);
    sectionsBox.innerHTML = '';
    const title = document.createElement('div');
    title.className = 'railing-sections-title';
    title.textContent = 'Odcinki balustrady (stopnie liczone od 1; puste "do" = do końca)';
    sectionsBox.appendChild(title);
    config.railingSections.forEach((s, i) => {
      const row = document.createElement('div');
      row.className = 'railing-section-row';
      const side = document.createElement('select');
      ['outer', 'inner'].forEach((value) => side.add(new Option(sideShort(value, config), value, false, s.side === value)));
      side.addEventListener('change', () => {
        s.side = side.value;
        commitSections();
      });
      const from = document.createElement('input');
      from.type = 'number';
      from.min = '1';
      from.title = 'od stopnia';
      from.value = String(s.fromStep + 1);
      from.addEventListener('change', () => {
        const v = Math.round(Number(from.value));
        if (Number.isFinite(v) && v >= 1) s.fromStep = v - 1;
        commitSections();
        renderSections();
      });
      const to = document.createElement('input');
      to.type = 'number';
      to.min = '1';
      to.placeholder = 'koniec';
      to.title = 'do stopnia (puste = do końca)';
      to.value = s.toStep === null ? '' : String(s.toStep + 1);
      to.addEventListener('change', () => {
        const v = Math.round(Number(to.value));
        s.toStep = to.value === '' || !Number.isFinite(v) || v < 1 ? null : v - 1;
        commitSections();
        renderSections();
      });
      // a balustrade (posts + infill) or only a wall handrail on brackets (railingSolver.js wallOnlySection)
      const mount = document.createElement('select');
      mount.title = 'Balustrada albo sama poręcz przy ścianie (na wspornikach)';
      [['', 'balustrada'], ['wall', 'poręcz przy ścianie']].forEach(([value, label]) => mount.add(new Option(label, value, false, (s.mount || '') === value)));
      mount.addEventListener('change', () => {
        if (mount.value === 'wall') s.mount = 'wall';
        else delete s.mount;
        commitSections();
        renderSections();
      });
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = '✕';
      remove.title = 'Usuń odcinek';
      remove.addEventListener('click', () => {
        config.railingSections.splice(i, 1);
        commitSections();
        renderSections();
      });
      row.append(side, from, document.createTextNode('–'), to, mount, remove);
      sectionsBox.appendChild(row);
      // a wall handrail's own edits (user request 2026-11-17; railingSolver.js wallOnlySection): cut back from either
      // end, its own height, its ends — the ends are also dragged on the plan („▮ Słupki”)
      if (s.mount === 'wall') {
        const wallRow = document.createElement('div');
        wallRow.className = 'railing-section-row railing-wall-row';
        const num = (key, label, title, placeholder = '0') => {
          const wrap = document.createElement('label');
          wrap.title = title;
          wrap.append(document.createTextNode(label));
          const input = document.createElement('input');
          input.type = 'number';
          input.min = '0';
          input.step = '10';
          input.placeholder = placeholder;
          input.value = s[key] ? String(s[key]) : '';
          input.addEventListener('change', () => {
            const v = Math.round(Number(input.value));
            if (input.value === '' || !Number.isFinite(v) || v <= 0) delete s[key];
            else s[key] = v;
            commitSections();
            renderSections();
          });
          wrap.append(input);
          return wrap;
        };
        const ends = document.createElement('select');
        ends.title = 'Zakończenia poręczy przy ścianie';
        [['straight', 'końce proste'], ['return', 'końce zawinięte do ściany']].forEach(([value, label]) => ends.add(new Option(label, value, false, (s.wallEnds || 'straight') === value)));
        ends.addEventListener('change', () => {
          if (ends.value === 'return') s.wallEnds = 'return';
          else delete s.wallEnds;
          commitSections();
        });
        wallRow.append(
          num('wallFromMm', 'od pocz. −', 'Skróć poręcz od początku odcinka [mm, wzdłuż biegu] — albo przeciągnij jej koniec na planie w trybie „▮ Słupki”'),
          num('wallToMm', 'od końca −', 'Skróć poręcz od końca odcinka [mm, wzdłuż biegu] — albo przeciągnij jej koniec na planie w trybie „▮ Słupki”'),
          num('wallHeightMm', 'wys.', 'Góra poręczy nad linią nosków [mm] — puste = jak balustrada', String(config.railingHeightMm)),
          ends
        );
        sectionsBox.appendChild(wallRow);
      }
    });
    const add = document.createElement('button');
    add.type = 'button';
    add.textContent = '+ Dodaj odcinek';
    add.addEventListener('click', () => {
      config.railingSections.push({ id: `railing-${Date.now().toString(36)}`, side: 'outer', fromStep: 0, toStep: null });
      commitSections();
      renderSections();
    });
    sectionsBox.appendChild(add);
    // the sections set from the stairwell's walls: on every side with a wall, a balustrade on every stretch with no
    // wall beside it (stairwell.js treadsOpenOnOuterSide) — a side with no wall keeps its sections; editable afterwards
    if (onRailingOuterFromWalls) {
      const fromWalls = document.createElement('button');
      fromWalls.type = 'button';
      fromWalls.textContent = 'Balustrada tam, gdzie nie ma ściany';
      fromWalls.title = 'Po każdej stronie ze ścianą klatki: zastępuje jej odcinki odcinkami na stopniach bez ściany obok (ściany — folder 3)';
      fromWalls.addEventListener('click', () => onRailingOuterFromWalls());
      sectionsBox.appendChild(fromWalls);
    }
  }
  renderSections();
  rail.$children.appendChild(sectionsBox);
  gui.refreshHooks = [renderSections, () => lockSyncs.forEach((sync) => sync()), syncSideNames, renderWalls, renderFreeWalls];
  // (the balustrade sections' side lists too — re-rendered only when the names change, not while typing in them)
  let namesKey = `${config.stairType}|${config.turnDirection}`;
  gui.syncSideNames = () => {
    syncSideNames();
    const key = `${config.stairType}|${config.turnDirection}`;
    if (key !== namesKey) {
      namesKey = key;
      renderSections();
    }
  };

  // Orientative structural check (tab "Konstrukcja", src/structural/) — the takeoff keeps using timberGrade.
  // Load defaults are the UK values (UK-GUID-I-01, user decision), labelled as such in the tab.
  // LED lighting (geometry/ledModel.js; user decisions 2026-10-28): the three places, the profile's groove, the power
  const led = gui.addFolder('10. Oświetlenie LED');
  live(led.add(config, 'ledTreadEnabled')).name('LED pod noskiem stopni');
  live(led.add(config, 'ledStringerEnabled')).name('LED w wandze (wzdłuż biegu)');
  live(led.add(config, 'ledStringerSide', { 'obie wangi': 'both', 'wanga zewn.': 'outer', 'wanga wewn.': 'inner' })).name('LED w wandze: która');
  live(led.add(config, 'ledHandrailEnabled')).name('LED pod poręczą');
  live(led.add(config, 'ledProfileWidthMm', 6, 40, 1)).name('Profil / frez: szerokość [mm]');
  live(led.add(config, 'ledProfileDepthMm', 2, 20, 1)).name('Profil / frez: głębokość [mm]');
  live(led.add(config, 'ledTreadSetbackMm', 0, 40, 1)).name('Pod noskiem: od czoła noska [mm]');
  live(led.add(config, 'ledStringerFromTopMm', 10, 200, 1)).name('W wandze: oś frezu od góry wangi [mm]');
  live(led.add(config, 'ledEndMarginMm', 0, 200, 1)).name('Taśma krótsza na końcach o [mm]');
  live(led.add(config, 'ledPowerWPerM', 1, 30, 0.1)).name('Moc taśmy [W/m]');
  live(led.add(config, 'ledSupplyReservePct', 0, 100, 1)).name('Zapas mocy zasilacza [%]');

  const structural = gui.addFolder('Kontrola konstrukcji (orientacyjna)');
  const structuralClassOptions = Object.fromEntries(Object.entries(TIMBER_STRENGTH_CLASSES).map(([id, c]) => [c.label, id]));
  live(structural.add(config, 'structuralMaterialClass', structuralClassOptions)).name('Klasa drewna (EN 338)');
  live(structural.add(config, 'structuralStairUdlKnM2', 0.5, 5, 0.1)).name('Obc. użytkowe [kN/m²] (UK 1,5)');
  live(structural.add(config, 'structuralStairPointKn', 0.5, 5, 0.1)).name('Siła skupiona [kN] (UK 2,0)');
  live(structural.add(config, 'structuralTreadDeflectionRatio', 150, 600, 10)).name('Stopień: ugięcie chwilowe ≤ L /');
  live(structural.add(config, 'structuralTreadFinalDeflectionRatio', 150, 600, 10)).name('Stopień: ugięcie końcowe ≤ L /');
  live(structural.add(config, 'structuralStringerDeflectionRatio', 150, 600, 10)).name('Wanga: ugięcie chwilowe ≤ L /');
  live(structural.add(config, 'structuralStringerFinalDeflectionRatio', 150, 600, 10)).name('Wanga: ugięcie końcowe ≤ L /');
  live(structural.add(config, 'structuralHandrailLineKnM', 0.1, 3, 0.01)).name('Poręcz: obc. poziome [kN/m] (UK 0,36)');
  live(structural.add(config, 'structuralHandrailMaxDeflectionMm', 5, 60, 1)).name('Poręcz/słupek: ugięcie ≤ [mm]');
  structural.close();

  const view = gui.addFolder('Widok 3D');
  view.add(viewState, 'showCeiling').name('Pokaż strop').onChange((v) => onViewChange('showCeiling', v));
  view.add(viewState, 'showWalls').name('Pokaż ściany klatki').onChange((v) => onViewChange('showWalls', v));
  // the stair on the next floor and its own slab / walls (user request 2026-11-06)
  view.add(viewState, 'showReference').name('Pokaż piętro wyżej / niżej').onChange((v) => onViewChange('showReference', v));
  view.add(viewState, 'showReferenceSlab').name('— jego strop').onChange((v) => onViewChange('showReferenceSlab', v));
  view.add(viewState, 'showReferenceWalls').name('— jego ściany').onChange((v) => onViewChange('showReferenceWalls', v));
  // the headroom under the opening (scene/headroomOverlay.js) — in the presentation mode too
  view.add(viewState, 'showHeadroom').name('Pokaż skrajnię pod stropem').onChange((v) => onViewChange('showHeadroom', v));
  view.add(viewState, 'showDimensions').name('Pokaż wymiary').onChange((v) => onViewChange('showDimensions', v));
  view.add(viewState, 'showStringerLengths').name('Długości wang').onChange((v) => onViewChange('showStringerLengths', v));
  view.add(viewState, 'showWinderBlanks').name('Formatki zabiegowe').onChange((v) => onViewChange('showWinderBlanks', v));
  view.add(viewState, 'showDebug').name('Debug mode (linie/punkty/łoża)').onChange((v) => onViewChange('showDebug', v));

  // Kolory prezentacji: gotowa próbka albo własny kolor, osobno dla każdego elementu. Zapisywane w pliku
  // projektu, poza historią modelu (zmiana koloru nie zmienia geometrii).
  if (appearance) {
    const look = gui.addFolder('Kolory i drewno (prezentacja)');
    const presetOptions = { '— własny —': '', ...Object.fromEntries(COLOR_PRESETS.map((p) => [p.label, p.hex])) };
    const finishOptions = Object.fromEntries(Object.values(FINISHES).map((f) => [FINISH_LABELS_PL[f], f]));
    for (const { key, label } of APPEARANCE_ELEMENTS) {
      look.add(appearance, finishKey(key), finishOptions).name(`${label}: wykończenie`).onChange(() => onAppearanceChange && onAppearanceChange());
      const picker = look.addColor(appearance, key).name(label).onChange(() => onAppearanceChange && onAppearanceChange());
      const proxy = { preset: COLOR_PRESETS.find((p) => p.hex === appearance[key])?.hex ?? '' };
      look
        .add(proxy, 'preset', presetOptions)
        .name(`${label}: gotowe`)
        .onChange((hex) => {
          if (!hex) return;
          appearance[key] = hex;
          picker.updateDisplay();
          onAppearanceChange && onAppearanceChange();
        });
    }
    // metal (rotules / clamps of the glass balustrade): a colour only
    const metalOptions = { '— własny —': '', ...Object.fromEntries(METAL_PRESETS.map((p) => [p.label, p.hex])) };
    for (const { key, label } of METAL_ELEMENTS) {
      const picker = look.addColor(appearance, key).name(label).onChange(() => onAppearanceChange && onAppearanceChange());
      const proxy = { preset: METAL_PRESETS.find((p) => p.hex === appearance[key])?.hex ?? '' };
      look
        .add(proxy, 'preset', metalOptions)
        .name(`${label}: gotowe`)
        .onChange((hex) => {
          if (!hex) return;
          appearance[key] = hex;
          picker.updateDisplay();
          onAppearanceChange && onAppearanceChange();
        });
    }
  }

  const plan2d = gui.addFolder('Plan 2D');
  if (onTogglePlan2D) {
    plan2d.add({ plan2d: () => onTogglePlan2D() }, 'plan2d').name('Plan 2D (pokaż/ukryj)');
  }
  if (onFitPlanView) {
    plan2d.add({ fit: onFitPlanView }, 'fit').name('🔍 Dopasuj widok');
  }
  plan2d.add(viewState, 'plan2dShowWinderBlanks').name('Formatki zabiegowe').onChange((v) => onViewChange('plan2dShowWinderBlanks', v));
  plan2d.add(viewState, 'plan2dEditMode').name('Edytuj krawędzie (przeciąganie)').onChange((v) => onViewChange('plan2dEditMode', v));
  if (onResetEdgeOverrides) {
    plan2d.add({ reset: onResetEdgeOverrides }, 'reset').name('Resetuj ręczne edycje krawędzi');
  }

  const layers = plan2d.addFolder('Linie konstrukcyjne');
  const layerDefs = [
    ['grid', 'Siatka'],
    ['axes', 'Osie biegu'],
    ['widths', 'Wymiary/szerokości'],
    ['walkline', 'Linia biegu (walkline)'],
    ['runBoundaries', 'Granice biegów'],
    ['stepBoundaries', 'Granice stopni'],
    ['stringers', 'Wangi'],
    ['winderWidth', 'Szer. zabiegu na linii pomiaru'],
    ['stringerSpacing', 'Rozstaw wang / min. głębokość'],
    ['railing', 'Balustrada (poręcz, tralki, krańce)'],
    ['ceilingOpening', 'Otwór w stropie'],
    ['stairwell', 'Klatka (ściany, wymiary boków)'],
    ['led', 'Oświetlenie LED'],
    ['reference', 'Bieg na sąsiednim piętrze'],
  ];
  for (const [key, label] of layerDefs) {
    layers.add(viewState.plan2dLayers, key).name(label).onChange(() => onViewChange('plan2dLayers', viewState.plan2dLayers));
  }

  const exportFolder = gui.addFolder('Eksport');
  if (exportSelection) {
    exportFolder.add(exportSelection, 'Stopnie').name('☑ Stopnie');
    exportFolder.add(exportSelection, 'Wangi').name('☑ Wangi');
    exportFolder.add(exportSelection, 'Slupy').name('☑ Słupy');
    exportFolder.add(exportSelection, 'Podstopnie').name('☑ Podstopnie');
  }

  const { onExportOBJ, onExportDAE } = exportHandlers;
  if (onExportDAE) {
    exportFolder.add({ export: onExportDAE }, 'export').name('Eksportuj do DAE (Collada)');
  }
  if (onExportOBJ) {
    exportFolder.add({ export: onExportOBJ }, 'export').name('Eksportuj do OBJ (wtyczka)');
  }
  if (onExportPlan2D) {
    exportFolder.add({ export: onExportPlan2D }, 'export').name('Eksportuj plan 2D (SVG)');
  }

  // the wheel scrolls the panel, never a slider; one folder open at a time (panelBehaviour.js, user report 2026-10-29)
  if (container) guardWheel(container);
  setupAccordion(gui, { defaultTitle: '1. Schody' });
  return gui;
}

export function refreshUI(gui) {
  gui.controllersRecursive().forEach((c) => c.updateDisplay());
  (gui.refreshHooks || []).forEach((hook) => hook());
}

// the summary box: a title (click = fold it, panelBehaviour.js) + the body updateInfoPanel fills (returned)
export function createInfoPanel(container = document.body) {
  const box = document.createElement('div');
  box.id = 'info-panel';
  const title = document.createElement('div');
  title.className = 'info-title';
  title.textContent = 'Podsumowanie';
  const body = document.createElement('div');
  body.className = 'info-body';
  box.append(title, body);
  container.appendChild(box);
  makeCollapsible(box, title, 'summary');
  return body;
}

// Info-panel rows for "Dopasuj do klatki": each side's achieved length against its target (* = key side).
function stairwellFitRows(fit, config) {
  if (!fit.values) return `<div class="note error">${fit.message}</div>`;
  const sideRows = fit.sides
    .map((s) => {
      // (a side the layout does not have — a flight with no tread there — has no length)
      const achieved = Number.isFinite(s.achieved) ? `${s.achieved.toFixed(0)} mm` : '—';
      if (s.target === null) return `<div class="row resultant"><span>Klatka: bok ${s.side} (bez wymiaru)</span><b>${achieved}</b></div>`;
      const dev = Number.isFinite(s.deviation) ? Math.round(s.deviation) : 0;
      const cls = dev === 0 ? 'ok' : 'warn';
      const devText = dev === 0 ? '' : ` (${dev > 0 ? '+' : ''}${dev})`;
      return `<div class="row resultant ${cls}"><span>Klatka: bok ${s.side}${s.key ? ' (kluczowy)' : ''} / ${s.target}</span><b>${achieved}${devText}</b></div>`;
    })
    .join('');
  return sideRows + `<div class="note">Boki mierzone po licu wangi ${sideGenitive(stairwellMeasureLine(config), config)}, od czoła pierwszego stopnia (nosek wystaje dodatkowo).</div>`;
}

export function updateInfoPanel(panel, derived, planLayout, config, ceilingFit, stairwellFit = null) {
  // a new project before "Generuj schody" (config.stairPending): no stair figures yet, only how to go on
  if (config.stairPending) {
    panel.innerHTML = `<div class="row"><span>Wysokość kondygnacji</span><b>${config.totalRise.toFixed(0)} mm</b></div><div class="note">Schody jeszcze nie wygenerowane. Ustaw klatkę (folder 3), otwór w stropie (folder 4) i parametry schodów, potem kliknij „▶ Generuj schody” w folderze „1. Schody”.</div>`;
    return;
  }
  const rows = [];
  const fitted = !!stairwellFit?.values;
  const goingText = Number.isInteger(config.treadGoing) ? config.treadGoing.toFixed(0) : config.treadGoing.toFixed(1);
  rows.push(`<div class="row"><span>Liczba stopni</span><b>${derived.numTreads}</b></div>`);
  rows.push(`<div class="row${fitted ? ' resultant' : ''}"><span>Głębokość stopnia (prosty)${fitted ? ` ${AUTO_BADGE}` : ''}</span><b>${goingText} mm</b></div>`);
  rows.push(`<div class="row resultant"><span>Wysokość podstopnia ${AUTO_BADGE}</span><b>${derived.riserHeight.toFixed(1)} mm</b></div>`);
  // (with the raw height and the floor finishes — geometry/floors.js — both heights)
  if (floorDrivenFields(config).length) {
    rows.push(`<div class="row"><span>Wysokość kondygnacji surowa</span><b>${Number(config.rawStoreyHeightMm).toFixed(0)} mm</b></div>`);
    rows.push(`<div class="row"><span>Wysokość schodów (podłogi gotowe)</span><b>${config.totalRise.toFixed(0)} mm</b></div>`);
  } else rows.push(`<div class="row"><span>Wysokość kondygnacji</span><b>${config.totalRise.toFixed(0)} mm</b></div>`);

  if (planLayout) {
    const footprintX = planLayout.bounds.maxX - planLayout.bounds.minX;
    const footprintY = planLayout.bounds.maxY - planLayout.bounds.minY;
    rows.push(`<div class="row resultant"><span>Rzut klatki (dł. × szer.) ${AUTO_BADGE}</span><b>${footprintY.toFixed(0)} × ${footprintX.toFixed(0)} mm</b></div>`);
  }

  if (stairwellFit?.enabled) rows.push(stairwellFitRows(stairwellFit, config));

  const blondelClass = derived.blondelOk ? 'ok' : 'warn';
  rows.push(`<div class="row resultant ${blondelClass}"><span>Wzór Blondela (2h+e) ${AUTO_BADGE}</span><b>${derived.blondel.toFixed(0)} mm</b></div>`);
  if (!derived.blondelOk) rows.push(`<div class="note warn">Poza zalecanym zakresem 600-650mm</div>`);

  const riserClass = derived.riserRangeOk ? 'ok' : 'warn';
  rows.push(`<div class="row ${riserClass}"><span>Zakres podstopnia</span><b>${derived.riserRangeOk ? 'OK' : 'UWAGA'}</b></div>`);

  if (derived.minInnerSegment !== null) {
    const innerClass = derived.minInnerWidthOk ? 'ok' : 'warn';
    rows.push(`<div class="row resultant ${innerClass}"><span>Szer. przy duszy ${AUTO_BADGE}</span><b>${derived.minInnerSegment.toFixed(0)} mm</b></div>`);
  }

  if (!derived.turnFeasible) {
    rows.push(`<div class="note error">${derived.turnFeasibleMessage}</div>`);
  }

  if (ceilingFit?.openingMode === 'derived') {
    const xs = ceilingFit.openingRelativeOutline.map((p) => p.x);
    const ys = ceilingFit.openingRelativeOutline.map((p) => p.y);
    rows.push(`<div class="row resultant"><span>Otwór wyznaczony ${AUTO_BADGE}</span><b>${(Math.max(...xs) - Math.min(...xs)).toFixed(0)} × ${(Math.max(...ys) - Math.min(...ys)).toFixed(0)} mm${ceilingFit.openingRelativeOutline.length > 4 ? ` (${ceilingFit.openingRelativeOutline.length} narożn.)` : ''}</b></div>`);
  }
  if (ceilingFit) {
    const ceilingClass = ceilingFit.fits ? 'ok' : 'warn';
    rows.push(`<div class="row ${ceilingClass}"><span>Otwór w stropie / skrajnia</span><b>${ceilingFit.fits ? 'OK' : 'KOLIZJA'}</b></div>`);
    if (!ceilingFit.fits) {
      rows.push(
        `<div class="note error">Stopnie nr ${ceilingFit.violatingTreads.join(', ')} nie mieszczą się w otworze i nie mają ${config.minHeadroom}mm skrajni pod stropem. Powiększ otwór, przesuń go (offset) lub zwiększ grubość podestu.</div>`
      );
    }
  }

  if (config.lockedFields && config.lockedFields.length > 0) {
    rows.push(`<div class="note locked">🔒 Zablokowane pola: ${config.lockedFields.length}</div>`);
  }

  panel.innerHTML = rows.join('');
}


// --- Panel WALIDACJI (zakładka prawego panelu; Staircase Validator — src/validator/StaircaseValidator.js) ---
// Czysto prezentacyjne: ten plik nigdy nie liczy diagnostyki sam, tylko renderuje to, co
// przyszło z zewnątrz (main.js woła validateModels() i przekazuje wynik). Diagnostyki są
// grupowane wg poziomu (ERROR/WARNING/INFO); każda pokazuje element, ID reguły, wartość
// zmierzoną vs oczekiwaną i komunikat. Kliknięcie diagnostyki woła onSelect(diagnostic) —
// main.js decyduje, co podświetlić (UI nie zgaduje geometrii).
const SEVERITY_LABEL_PL = { ERROR: 'BŁĘDY', WARNING: 'OSTRZEŻENIA', INFO: 'INFORMACJE' };
const SEVERITY_BADGE_PL = { ERROR: 'BŁĄD', WARNING: 'UWAGA', INFO: 'INFO' };
const SEVERITY_ORDER = ['ERROR', 'WARNING', 'INFO'];
const ELEMENT_TYPE_LABEL_PL = { tread: 'Stopień', riser: 'Podstopień', stringer: 'Wanga', post: 'Słup', stair: 'Schody', config: 'Parametry' };


// Czytelna nazwa elementu: 'step-6' -> 'Stopień 7' (numer jak na planie 2D, 1-based).
export function describeDiagnosticElement(d) {
  const stepIndex = stepIndexFromElementId(d.elementId);
  if (stepIndex !== null) return `Stopień ${stepIndex + 1}`;
  const typeLabel = ELEMENT_TYPE_LABEL_PL[d.elementType] || d.elementType;
  return d.elementId ? `${typeLabel} ${d.elementId}` : typeLabel;
}

export function createValidatorPanel(container, { onSelect, onWaive, onUnwaive, onClearStale } = {}) {
  const panel = document.createElement('div');
  panel.id = 'validator-panel';
  panel.innerHTML = `<div id="validator-panel-summary"></div><div id="validator-panel-body"></div>`;
  container.appendChild(panel);
  panel._diagnostics = [];
  panel.querySelector('#validator-panel-body').addEventListener('click', (e) => {
    // Przyciski wyjątków obsługujemy PRZED zaznaczeniem — klik w przycisk nie ma zmieniać zaznaczenia.
    const action = e.target.closest('[data-action]');
    if (action) {
      e.stopPropagation();
      if (action.dataset.action === 'clear-stale') {
        onClearStale?.();
        return;
      }
      const d = panel._diagnostics[Number(action.closest('[data-diag-index]').dataset.diagIndex)];
      if (!d) return;
      if (action.dataset.action === 'waive') onWaive?.(d);
      else if (action.dataset.action === 'unwaive') onUnwaive?.(d);
      return;
    }
    const el = e.target.closest('[data-diag-index]');
    if (!el) return;
    const d = panel._diagnostics[Number(el.dataset.diagIndex)];
    if (d && onSelect) onSelect(d);
  });
  return panel;
}

function formatValueExpected(d) {
  if (d.value === null && d.expected === null) return '';
  const unit = d.unit ? ` ${d.unit}` : '';
  const fmt = (v) => (typeof v === 'object' ? JSON.stringify(v) : typeof v === 'number' ? `${Number(v.toFixed(2))}${unit}` : `${v}${unit}`);
  const parts = [];
  if (d.value !== null) parts.push(`zmierzono: <b>${escapeHtml(fmt(d.value))}</b>`);
  if (d.expected !== null) parts.push(`oczekiwano: <b>${escapeHtml(fmt(d.expected))}</b>`);
  return `<div class="validator-finding-detail">${parts.join(' · ')}</div>`;
}

function findingHTML(d, index, { selected, waived }) {
  const severity = d.severity;
  // Wyjątek ma sens dla błędów i ostrzeżeń; INFO niczego nie blokuje.
  const button = waived
    ? `<button type="button" class="validator-waive" data-action="unwaive" title="Przywróć ten problem do aktywnych">Cofnij wyjątek</button>`
    : severity === 'INFO'
      ? ''
      : `<button type="button" class="validator-waive" data-action="waive" title="Nie traktuj tego konkretnego problemu jako blokującego (nie naprawia geometrii)">Dodaj wyjątek</button>`;
  return `
        <div class="validator-finding ${severity.toLowerCase()}${selected ? ' selected' : ''}${waived ? ' waived' : ''}" data-diag-index="${index}" title="Kliknij, aby podświetlić element">
          <div class="validator-finding-head">
            <span class="validator-badge ${severity.toLowerCase()}">${SEVERITY_BADGE_PL[severity]}</span>
            <span class="validator-finding-location">${escapeHtml(describeDiagnosticElement(d))}</span>
            <code class="validator-rule">${escapeHtml(d.ruleId)}</code>
          </div>
          <div class="validator-finding-message">${escapeHtml(d.message)}</div>
          ${formatValueExpected(d)}
          ${button ? `<div class="validator-actions">${button}</div>` : ''}
        </div>`;
}

/**
 * @param {HTMLElement} panel
 * @param {import('../diagnostics/diagnostic.js').Diagnostic[]} diagnostics  AKTYWNE diagnostyki
 *   (bez tych objętych wyjątkiem).
 * @param {{selectedDiagnostic?: object|null, waivedDiagnostics?: object[], staleWaivers?: object[]}} [options]
 * @returns {{ERROR:number, WARNING:number, INFO:number}} liczby AKTYWNYCH wg poziomu (dla znaczników/statusu)
 */
export function updateValidatorPanel(panel, diagnostics, { selectedDiagnostic = null, waivedDiagnostics = [], staleWaivers = [] } = {}) {
  const summary = panel.querySelector('#validator-panel-summary');
  const body = panel.querySelector('#validator-panel-body');

  const counts = { ERROR: 0, WARNING: 0, INFO: 0 };
  for (const d of diagnostics) counts[d.severity] = (counts[d.severity] || 0) + 1;
  summary.innerHTML = `
    <span class="validator-count error">${counts.ERROR} błędów</span>
    <span class="validator-count warning">${counts.WARNING} ostrzeżeń</span>
    <span class="validator-count info">${counts.INFO} informacji</span>
    ${waivedDiagnostics.length ? `<span class="validator-count waived">${waivedDiagnostics.length} wyjątków</span>` : ''}
  `;

  // Indeks w panel._diagnostics = kolejność wyświetlania (po posortowaniu wg poziomu, potem
  // wyjątki), żeby data-diag-index z kliknięcia zawsze wskazywał dokładnie tę diagnostykę, którą widać.
  const ordered = [];
  for (const severity of SEVERITY_ORDER) ordered.push(...diagnostics.filter((d) => d.severity === severity));
  ordered.push(...waivedDiagnostics);
  panel._diagnostics = ordered;

  let html = '';
  if (diagnostics.length === 0 && waivedDiagnostics.length === 0) {
    html += `<div class="validator-empty">✔ Brak zastrzeżeń — model spełnia wszystkie sprawdzone reguły.</div>`;
  } else if (diagnostics.length === 0) {
    html += `<div class="validator-empty">✔ Brak aktywnych problemów — pozostały tylko zaakceptowane wyjątki.</div>`;
  }

  let index = 0;
  for (const severity of SEVERITY_ORDER) {
    const group = diagnostics.filter((d) => d.severity === severity);
    if (group.length === 0) continue;
    const items = group.map((d) => findingHTML(d, index++, { selected: d === selectedDiagnostic, waived: false })).join('');
    html += `<div class="validator-group ${severity.toLowerCase()}"><div class="validator-group-title">${SEVERITY_LABEL_PL[severity]} <span>${group.length}</span></div>${items}</div>`;
  }

  if (waivedDiagnostics.length > 0) {
    const items = waivedDiagnostics.map((d) => findingHTML(d, index++, { selected: d === selectedDiagnostic, waived: true })).join('');
    html += `
      <div class="validator-group waived">
        <div class="validator-group-title">ZAAKCEPTOWANE WYJĄTKI <span>${waivedDiagnostics.length}</span></div>
        <div class="validator-waived-note">Wyjątek tylko przestaje blokować kosztorys — nie naprawia geometrii i nie zmienia żadnej ilości. Kosztorys jest liczony mimo tych problemów, więc traktuj go ostrożnie.</div>
        ${items}
      </div>`;
  }

  if (staleWaivers.length > 0) {
    html += `<div class="validator-stale">${staleWaivers.length} wyjątków nie odpowiada już żadnemu problemowi (zniknął po zmianie parametrów). <button type="button" class="validator-waive" data-action="clear-stale">Usuń nieaktywne</button></div>`;
  }

  body.innerHTML = html;
  return counts;
}

// Przełącza tylko klasę .selected na już wyrenderowanych diagnostykach — bez przebudowy listy,
// więc scroll i stan panelu zostają, gdy zmienia się samo zaznaczenie.
export function markValidatorSelection(panel, selectedDiagnostic) {
  for (const el of panel.querySelectorAll('[data-diag-index]')) {
    el.classList.toggle('selected', selectedDiagnostic !== null && panel._diagnostics[Number(el.dataset.diagIndex)] === selectedDiagnostic);
  }
}
