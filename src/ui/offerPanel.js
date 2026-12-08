// "Oferta" tab (right sidebar): the offer settings (project data — client, number, CNC + projekt lump sum,
// installation, VAT, categories shown separately, notes), the company data (a company setting, kept in the browser)
// and a live preview of the offer's lines and totals. Computes nothing itself: the lines come from offer/offerModel.js
// buildOffer, the PDF from offer/offerDocument.js (printed by main.js).

import { OFFER_VAT_RATES, OFFER_STYLES, INSTALLATION_UNITS, ADJUST_MIN_PCT, ADJUST_MAX_PCT } from '../offer/offerModel.js';
import { money } from '../offer/offerDocument.js';
import { HERO_BOX_MM } from '../offer/offerDocumentModern.js';
import { escapeHtml as esc } from '../util/format.js';


/**
 * @param {HTMLElement} container
 * @param {{onSettings: (patch: Object) => void, onCompany: (patch: Object) => void, onGenerate: () => void,
 *   onSuggestNumber: () => void}} handlers
 */
export function createOfferPanel(container, handlers) {
  const panel = document.createElement('div');
  panel.id = 'offer-panel';
  panel.innerHTML = `
    <div class="of-actions">
      <button type="button" data-of="generate" class="of-primary" title="Otwiera okno drukowania — wybierz „Zapisz jako PDF”">📄 Generuj ofertę (PDF)</button>
      <button type="button" data-of="ai-text" title="AI (Google Gemini) pisze wstęp oferty, tytuł i mail do klienta z danych tej oferty — bez danych klienta">✨ Tekst oferty i mail (AI)</button>
    </div>
    <label class="of-row">Styl oferty
      <select data-set="offerStyle" data-str>${Object.entries(OFFER_STYLES).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>
    </label>
    <div data-of="modern" hidden>
      <label class="of-row">Nadtytuł<input type="text" data-set="offerEyebrow" placeholder="pusty = „Schody drewniane [z montażem]”"></label>
      <label class="of-row">Tytuł<input type="text" data-set="offerTitle" placeholder="np. Schody dębowe kl. AB, klasyczne z noskiem"></label>
      <label class="of-row">Podtytuł<input type="text" data-set="offerSubtitle" placeholder="np. podstopnie czarny MDF"></label>
      <label class="of-row">Termin realizacji<input type="text" data-set="leadTime"></label>
      <label class="of-row">Opis terminu<input type="text" data-set="leadTimeNote"></label>
      <label class="of-check"><input type="checkbox" data-set="deliveryIncluded"> Cena zawiera dostawę („Ceny zawierają koszt dostawy na miejsce”)</label>
      <label class="of-check"><input type="checkbox" data-set="showContactQr"> Pokaż kod QR z kontaktem (opiekun / firma — z danych firmy)</label>
      <div class="of-row of-col">Obraz po lewej<span class="of-inline"><span data-of="hero-status">wizualizacja 3D (automatycznie)</span></span>
        <span class="of-inline"><button type="button" data-of="hero-file" title="Własny obraz (np. zdjęcie realizacji) zamiast wizualizacji">Z pliku…</button><button type="button" data-of="hero-remove" hidden>Wróć do wizualizacji 3D</button></span>
        <input type="file" accept="image/*" data-of="hero-input" hidden></div>
      <div class="of-hint">Obraz AI: tryb Prezentacji → „✨ Obraz AI do oferty” (test); kadr z widoku 3D: „🖼 Kadry do oferty”.</div>
      <div class="of-hint">Styl nowoczesny: strona 1 — oferta z wizualizacją w pionie, strona 2 — dane techniczne (rzut, parametry, wygoda). Pusty tytuł = „Schody — materiał”.</div>
    </div>
    <h4>Model 3D dla klienta</h4>
    <div class="of-actions of-client-model">
      <button type="button" data-client-model="html" title="Jeden plik HTML: model 3D z teksturami, Twoim logo i miarką — otwiera się w każdej przeglądarce (także w telefonie, bez internetu). Bez kodu programu i bez cen.">📦 Podgląd 3D (HTML)</button>
      <button type="button" data-client-model="glb" title="Sam model 3D (GLB): Windows (Podgląd 3D), Android (aplikacje 3D / AR), dowolny program 3D">GLB — Windows / Android</button>
      <button type="button" data-client-model="usdz" title="Sam model 3D (USDZ): iPhone / iPad — Quick Look, z widokiem AR (schody „w pokoju”)">USDZ — iPhone / iPad (AR)</button>
    </div>
    <div class="of-hint">Klient dostaje tylko geometrię i wygląd schodów (plus logo i główne wymiary w podglądzie HTML) — bez parametrów projektu, kodu programu i cen.</div>
    <div class="of-warnings" data-of="warnings"></div>
    <h4>Podgląd wyceny</h4>
    <div data-of="preview"></div>

    <h4>Koszty</h4>
    <label class="of-row">CNC + projekt (ryczałt, netto) [zł]<input type="number" min="0" step="10" data-set="cncProjectCostNet"></label>
    <div class="of-hint">Nie jest widoczny w PDF — rozkłada się proporcjonalnie na pozycje materiału („materiał wraz z przygotowaniem”).</div>
    <label class="of-row">Rabat na materiał [%]<input type="number" min="0" max="100" step="0.5" data-set="discountPct"></label>
    <div class="of-hint">Wewnętrzny — w PDF nie ma pozycji „Rabat”, pozycje materiału i dodatkowe są po prostu niższe. Liczony od materiału z kosztorysu i pozycji dodatkowych — nie od CNC + projekt ani od montażu.</div>
    <label class="of-row">Materiał ± [%] (+ narzut, − obniżka)<input type="number" min="${ADJUST_MIN_PCT}" max="${ADJUST_MAX_PCT}" step="0.5" data-set="materialAdjustPct"></label>
    <label class="of-row">Montaż ± [%] (+ narzut, − obniżka)<input type="number" min="${ADJUST_MIN_PCT}" max="${ADJUST_MAX_PCT}" step="0.5" data-set="labourAdjustPct"></label>
    <div class="of-hint" data-of="adjust-hint">Wewnętrzne, jak rabat — wliczone w ceny pozycji, przed rabatem. Materiał = z kosztorysu i pozycje dodatkowe (nie CNC + projekt), montaż = kwota i dodatkowe pozycje montażu.</div>
    <label class="of-row">Montaż (netto) [zł]<input type="number" min="0" step="10" data-set="installationCostNet"></label>
    <div class="of-sub">Dodatkowe pozycje montażu (netto, bez rabatu)</div>
    <div data-of="install-rows" class="of-install"></div>
    <div class="of-actions"><button type="button" data-of="install-add" title="Np. montaż balustrady na antresoli — osobna pozycja montażu w ofercie">+ pozycja montażu</button></div>
    <label class="of-row">Stawka VAT
      <select data-set="vatRatePct">${OFFER_VAT_RATES.map((r) => `<option value="${r}">${r}%</option>`).join('')}</select>
    </label>
    <div class="of-sub">Pokaż osobno (z udziałem w przygotowaniu):</div>
    <div data-of="categories" class="of-cats"></div>
    <div class="of-hint">Pozycje dodatkowe (np. lakierowanie wang na biało) dodajesz w zakładce Kosztorys → „Pozycje dodatkowe”; w ofercie są osobnymi pozycjami.</div>

    <h4>Klient i oferta</h4>
    <label class="of-row">Klient<input type="text" data-client="name"></label>
    <label class="of-row">Adres<input type="text" data-client="address"></label>
    <label class="of-row">Telefon<input type="text" data-client="phone"></label>
    <label class="of-row">E-mail<input type="text" data-client="email"></label>
    <label class="of-row">Numer oferty<span class="of-inline"><input type="text" data-set="offerNumber"><button type="button" data-of="suggest" title="Nadaj numer z bieżącej daty">Nadaj</button></span></label>
    <label class="of-row">Ważna (dni)<input type="number" min="1" step="1" data-set="validityDays"></label>
    <label class="of-check"><input type="checkbox" data-set="showComfort"> Pokaż sekcję „Wygoda i zgodność z przepisami”</label>
    <div class="of-row of-col">Wizualizacje — osobna strona (do 6 kadrów)<span class="of-inline"><span data-of="gallery-status">brak (tryb Prezentacji → „🖼 Kadry do oferty”)</span><button type="button" data-of="gallery-clear" hidden>Wyczyść</button></span></div>
    <label class="of-check"><input type="checkbox" data-set="includeLinkedFloor"> Dolicz podpięte piętro (wyżej / niżej) do tej oferty</label>
    <div class="of-hint" data-of="floor-status">Brak podpiętego piętra (folder „2. Budynek” — bieg wyżej / niżej).</div>
    <label class="of-row of-col">Wstęp (drukowany na początku oferty)<textarea rows="4" data-set="intro" placeholder="np. krótki opis schodów — albo „✨ Tekst oferty i mail (AI)”"></textarea></label>
    <label class="of-row of-col">Uwagi (drukowane w ofercie)<textarea rows="3" data-set="notes"></textarea></label>

    <details class="of-company">
      <summary>Dane firmy (w nagłówku oferty — zapamiętane w tej przeglądarce)</summary>
      <label class="of-row">Nazwa<input type="text" data-company="name"></label>
      <label class="of-row">Adres<input type="text" data-company="address"></label>
      <label class="of-row">NIP<input type="text" data-company="nip"></label>
      <label class="of-row">Telefon<input type="text" data-company="phone"></label>
      <label class="of-row">E-mail<input type="text" data-company="email"></label>
      <label class="of-row">WWW<input type="text" data-company="www"></label>
      <div class="of-sub">Opiekun oferty (styl nowoczesny)</div>
      <label class="of-row">Imię i nazwisko<input type="text" data-company="contactName"></label>
      <label class="of-row">Telefon<input type="text" data-company="contactPhone"></label>
      <label class="of-row">E-mail<input type="text" data-company="contactEmail"></label>
      <label class="of-row of-col">Godziny otwarcia<textarea rows="2" data-company="hours" placeholder="pn–pt 7:00–16:00&#10;sob. 7:00–14:00"></textarea></label>
      <div class="of-hint">Logo w nagłówku to to samo logo co w trybie Prezentacji (Widok 3D → Prezentacja → „Wczytaj logo…”).</div>
    </details>
  `;
  container.appendChild(panel);

  // the seller's own installation rows: kept here while edited (the form is not redrawn on every key), sent whole
  let installRows = [];
  const installBox = panel.querySelector('[data-of="install-rows"]');
  const drawInstallRows = () => {
    installBox.innerHTML = installRows
      .map(
        (r, i) => `<div class="of-install-row" data-inst="${i}">
          <input type="text" data-inst-field="name" placeholder="np. Montaż balustrady na antresoli" value="${esc(r.name)}">
          <input type="number" min="0" step="0.5" data-inst-field="qty" value="${r.qty}" title="Ilość">
          <select data-inst-field="unit" title="Jednostka">${INSTALLATION_UNITS.map((u) => `<option${u === r.unit ? ' selected' : ''}>${u}</option>`).join('')}</select>
          × <input type="number" min="0" step="10" data-inst-field="price" value="${r.price}" title="Cena netto za jednostkę [zł]"> zł
          <button type="button" data-inst-remove title="Usuń pozycję">×</button>
        </div>`
      )
      .join('');
  };
  panel._setInstallRows = (rows) => {
    installRows = (rows || []).map((r) => ({ ...r }));
    drawInstallRows();
  };
  const sendInstallRows = () => handlers.onSettings({ installationItems: installRows.map((r) => ({ ...r })) });
  installBox.addEventListener('input', (e) => {
    const el = e.target;
    const i = Number(el.closest('[data-inst]')?.dataset.inst);
    if (!el.dataset.instField || !installRows[i]) return;
    installRows[i][el.dataset.instField] = el.type === 'number' ? Number(el.value) || 0 : el.value;
    sendInstallRows();
  });
  installBox.addEventListener('change', (e) => e.stopPropagation()); // the rows are sent on input (a select too)
  installBox.addEventListener('click', (e) => {
    if (e.target.dataset.instRemove === undefined) return;
    installRows.splice(Number(e.target.closest('[data-inst]').dataset.inst), 1);
    drawInstallRows();
    sendInstallRows();
  });
  panel.querySelector('[data-of="install-add"]').addEventListener('click', () => {
    installRows.push({ name: '', qty: 1, unit: 'kpl', price: 0 });
    drawInstallRows();
    sendInstallRows();
    installBox.querySelector('.of-install-row:last-child [data-inst-field="name"]')?.focus();
  });

  // (a select is a number — the VAT — unless marked data-str: the style)
  const value = (el) => (el.type === 'number' ? Number(el.value) || 0 : el.type === 'checkbox' ? el.checked : el.tagName === 'SELECT' && el.dataset.str === undefined ? Number(el.value) : el.value);
  const showModern = () => (panel.querySelector('[data-of="modern"]').hidden = panel.querySelector('[data-set="offerStyle"]').value !== 'modern');
  panel.addEventListener('input', (e) => {
    const el = e.target;
    if (el.dataset.set) handlers.onSettings({ [el.dataset.set]: value(el) });
    else if (el.dataset.client) handlers.onSettings({ client: { [el.dataset.client]: el.value } });
    else if (el.dataset.company) handlers.onCompany({ [el.dataset.company]: el.value });
  });
  panel.addEventListener('change', (e) => {
    const el = e.target;
    if (el.dataset.set && (el.type === 'checkbox' || el.tagName === 'SELECT')) handlers.onSettings({ [el.dataset.set]: value(el) });
    if (el.dataset.set === 'offerStyle') showModern();
    if (el.dataset.cat !== undefined) {
      const picked = [...panel.querySelectorAll('[data-cat]')].filter((c) => c.checked).map((c) => c.dataset.cat);
      handlers.onSettings({ separateCategories: picked });
    }
  });
  panel.querySelector('[data-of="generate"]').addEventListener('click', () => handlers.onGenerate());
  panel.querySelector('[data-of="ai-text"]').addEventListener('click', () => handlers.onAiText?.());
  panel.querySelectorAll('[data-client-model]').forEach((b) => b.addEventListener('click', () => handlers.onClientModel?.(b.dataset.clientModel)));
  panel.querySelector('[data-of="suggest"]').addEventListener('click', () => handlers.onSuggestNumber());
  // the modern hero's own picture (an AI render / a file) instead of the 3D render
  const heroInput = panel.querySelector('[data-of="hero-input"]');
  panel.querySelector('[data-of="hero-file"]').addEventListener('click', () => heroInput.click());
  heroInput.addEventListener('change', () => {
    const f = heroInput.files?.[0];
    heroInput.value = '';
    if (f) handlers.onHeroFile?.(f);
  });
  panel.querySelector('[data-of="hero-remove"]').addEventListener('click', () => handlers.onHeroRemove?.());
  panel.querySelector('[data-of="gallery-clear"]').addEventListener('click', () => handlers.onGalleryClear?.());
  return panel;
}

/** The modern hero's picture in the panel: null = the 3D render. */
export function setOfferHeroStatus(panel, hero) {
  panel.querySelector('[data-of="hero-status"]').textContent = !hero ? 'wizualizacja 3D (automatycznie)' : `${{ ai: 'obraz AI', frame: 'kadr z prezentacji' }[hero.source] || 'obraz z pliku'} — ${hero.full ? 'cała wysokość' : `środek ${HERO_BOX_MM.width} × ${HERO_BOX_MM.height} mm`}`;
  panel.querySelector('[data-of="hero-remove"]').hidden = !hero;
}

/** Puts the stored values into the form fields (on start, after loading a project, after "Nadaj"). */
export function fillOfferForm(panel, settings, company) {
  for (const el of panel.querySelectorAll('[data-set]')) {
    const v = settings[el.dataset.set];
    if (el.type === 'checkbox') el.checked = v !== false;
    else el.value = v ?? '';
  }
  for (const el of panel.querySelectorAll('[data-client]')) el.value = settings.client?.[el.dataset.client] ?? '';
  for (const el of panel.querySelectorAll('[data-company]')) el.value = company?.[el.dataset.company] ?? '';
  panel.querySelector('[data-of="modern"]').hidden = settings.offerStyle !== 'modern';
  panel._setInstallRows?.(settings.installationItems);
}

/** Refreshes the preview part only (lines, totals, warnings, category checkboxes). */
export function updateOfferPanel(panel, { offer, categories, settings, floor = null }) {
  // the linked floor (app/linkedFloorOffer.js): what is counted in, with which prices
  panel.querySelector('[data-of="floor-status"]').textContent = !floor
    ? 'Brak podpiętego piętra (folder „2. Budynek” — bieg wyżej / niżej).'
    : !settings.includeLinkedFloor
      ? `Podpięte: „${floor.name}” — nie doliczone.`
      : floor.blocked
        ? `„${floor.name}”: jego kosztorys jest zablokowany przez błędy — nie doliczone (otwórz jego projekt i rozwiąż błędy).`
        : `Doliczone: „${floor.name}” — wycenione ${floor.kind === 'cladding' ? 'własnym cennikiem i robocizną z jego projektu (inny typ schodów)' : 'cennikiem tego projektu'}, pozycje razem z tymi; na stronie z danymi technicznymi jego rzut i parametry.`;
  // the ± % adjustments: what they did (the Kosztorys shows the prices without them)
  const adj = offer.adjust;
  panel.querySelector('[data-of="adjust-hint"]').textContent = settings.materialAdjustPct || settings.labourAdjustPct
    ? `Wliczone w ceny pozycji (przed rabatem): materiał ${money(adj.materialFrom)} → ${money(adj.materialTo)}, montaż ${money(adj.labourFrom)} → ${money(adj.labourTo)}. Kosztorys pokazuje ceny bez korekty.`
    : 'Wewnętrzne, jak rabat — wliczone w ceny pozycji, przed rabatem. Materiał = z kosztorysu i pozycje dodatkowe (nie CNC + projekt), montaż = kwota i dodatkowe pozycje montażu.';
  panel.querySelector('[data-of="warnings"]').innerHTML = offer.warnings.map((w) => `<div class="of-warn">⚠ ${esc(w)}</div>`).join('');
  const rows = offer.lines
    .map((l) => `<tr><td>${esc(l.label)}${l.detail ? `<div class="of-detail">${esc(l.detail)}</div>` : ''}</td><td class="num">${money(l.net)}</td></tr>`)
    .join('');
  panel.querySelector('[data-of="preview"]').innerHTML = offer.lines.length
    ? `<table class="of-table"><tbody>${rows}</tbody></table>
       <table class="of-table of-totals"><tbody>
         <tr><td>Razem netto</td><td class="num">${money(offer.totals.net)}</td></tr>
         <tr><td>VAT ${offer.totals.vatRatePct}%</td><td class="num">${money(offer.totals.vat)}</td></tr>
         <tr class="of-gross"><td>Razem brutto</td><td class="num">${money(offer.totals.gross)}</td></tr>
       </tbody></table>
       <div class="of-hint">Wewnętrznie: materiał ${money(offer.materialNet)} + CNC i projekt ${money(offer.cncProjectNet)} (niewidoczne dla Klienta).${offer.discountNet > 0 ? ` Rabat ${money(offer.discountNet)} od ${money(offer.discountBaseNet)} (materiał + pozycje dodatkowe) — już w cenach pozycji.` : ''}</div>`
    : '<div class="of-hint">Brak pozycji do wyceny.</div>';
  const cats = panel.querySelector('[data-of="categories"]');
  const key = categories.join('|');
  if (cats.dataset.key !== key) {
    cats.dataset.key = key;
    cats.innerHTML = categories.length
      ? categories.map((c) => `<label class="of-check"><input type="checkbox" data-cat="${esc(c)}"> ${esc(c.replace(' (z modelu)', ''))}</label>`).join('')
      : '<div class="of-hint">Brak wycenionych kategorii materiału.</div>';
  }
  for (const c of cats.querySelectorAll('[data-cat]')) c.checked = settings.separateCategories.includes(c.dataset.cat);
}

/** The gallery of frames for the offer's last page (app/offerFramesPanel.js). */
export function setOfferGalleryStatus(panel, n) {
  panel.querySelector('[data-of="gallery-status"]').textContent = n ? `${n} ${n === 1 ? 'kadr' : n < 5 ? 'kadry' : 'kadrów'} z prezentacji` : 'brak (tryb Prezentacji → „🖼 Kadry do oferty”)';
  panel.querySelector('[data-of="gallery-clear"]').hidden = !n;
}
