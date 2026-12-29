# Concrete cladding module ("Schody na beton") — plan

Status: stages 1–5 BUILT, stage 6 part 1 (the offer and the estimate) BUILT (2026-11-04); the contract / payment schedule later (user decision); the gaps the user listed 2026-11-04 next (see the end) (user request 2026-11-04). This document is the agreed
direction and is updated as each stage lands.

## Purpose

A separate tool for wooden cladding of an existing, cast concrete stair. The method differs from the self-supporting
designer: there is nothing to fit to the opening or the room — the stair is the concrete that is already there. The
user enters the MEASURED raw concrete step by step, the program lays the wooden cladding on it (treads with front and
side nosings, risers, landings, skirting boards, cover stringers, decorative posts, balustrade) and its main value is a
fast, good-looking quotation: material + labour per element, presented in 3D for the client.

## The isolation rule (hard — user decision 2026-11-04)

The self-supporting engine must not be touched: it works and the user does not want it at risk. Therefore:

1. All of the module lives in `src/cladding/` (its own model, solvers, renderers, plan, panel, takeoff, labour price
   list). It never imports the self-supporting solvers or orchestrator (`planLayout.js`, `treadSolver.js`,
   `stringer*`, `postSolver.js`, `railingSolver.js`, `buildStaircase.js`, …) and they never import it — enforced by a
   static test in `src/cladding/__tests__/isolation.test.js` (stage 1).
2. Shared code is used READ-ONLY, only pure libraries: `geometry/pathUtils.js`, `polygonClip.js`, `tolerances.js`,
   `diagnostics/diagnostic.js`, `takeoff/takeoffTypes.js` (`createTakeoffItem`), `takeoff/boardPricing.js` (the board
   price lookup), `takeoff/pricing.js`, `util/format.js`, `util/sideNames.js`, `scene/` helpers (scene setup, wood grain,
   appearance), `plan2d/viewport.js`, `export/downloadTextFile.js` (the module writes its own DXF / OBJ / DAE). Where the module needs different
   behaviour it gets its own code, not a parameter in the shared one.
3. The only edits outside `src/cladding/` are small hooks, each listed here when made and covered by the existing tests
   (all of which must stay green, unchanged):
   - (made, stage 1) the module switch „Samonośne | Na beton” in the toolbar and the page container `#cladding-root` —
     `ui/workspace.js` (`onModuleChange`, `setModule`, `claddingEl`); `main.js setModule` (loads
     `cladding/app/claddingApp.js` on first use, remembers the module in `localStorage` `stair3d.module`, the
     self-supporting Ctrl+Z / Ctrl+Y skip while the module is shown); `style.css` (the switch's look);
   - (made, stage 3) linking floors: `geometry/referenceStair.js registerReferenceBuilder(fileType, build)` — a
     registry consulted by `buildReferenceModel` before the injected buildStaircase (the module is never imported
     there); `main.js` registers `cladding/floorStair.js buildCladdingFloorFromFile` for `schody3d-beton`, reads a
     floor file of either kind (`readFloorFile`, used by both the self-supporting „Wczytaj bieg wyżej / niżej” and the
     module), and hands the module `linkFloor` (= `buildReferenceModel` + `renderReferenceStair`) on mounting;
   - (made 2026-11-06, user decision) the modern offer style, shared by both modules: the new shared
     `offer/offerDocumentModern.js` (`buildModernOfferHTML`, the same input as `buildOfferHTML`, which is unchanged) and
     `scene/offerFraming.js` (`fitViewToBox` — the portrait hero picture filling its box), both on the allow-list;
     `offer/offerModel.js` the offer's style fields (`offerStyle`, `offerTitle`, `offerSubtitle`, `leadTime`,
     `leadTimeNote`, `deliveryIncluded` — `sanitizeOfferStyleFields`) and the optional company fields (`contactName`,
     `contactPhone`, `contactEmail`, `hours`); `app/printHtml.js` waits for the fonts and the images before printing;
     `ui/offerPanel.js` + `app/offerController.js` + `main.js offerImage3D({width, height, background, fit})` (the
     self-supporting side). The module keeps its own copy of the style fields (`quote/claddingOffer.js`) and its own
     picture (`claddingApp.js offerImage3D`: no grid / axes / ground / room / linked floor, the shadow only); stage 2
     (2026-11-06): the contact QR — `showContactQr` in both modules' offer settings (the module's own copy in
     `claddingOffer.js`, its checkbox in `claddingApp.js`), built inside the shared `offerDocumentModern.js` (its own
     imports `offer/contactCard.js`, `util/qrCode.js` — the module imports neither); the modern hero over the sheet's
     whole height with the slab (`heroFull`, `offerFraming.js fitViewToBox` `fill: 0.5`; the module's picture keeps
     `Room` → `Slab`, hides the walls); the AI render of the offer's picture (test, 2026-11-06): the shared
     `app/aiRenderPanel.js` on the allow-list (its button in the presentation bar, the result as the module's
     `aiHero` — also „Z pliku…” in the offer panel), `sceneSetup.js renderFrameImage` (a new method, nothing else
     changed); the offer's text and the e-mail to the client by AI (user request 2026-11-26): the shared
     `app/aiOfferTextPanel.js` on the allow-list (button „✨ Tekst oferty i mail (AI)” in „Oferta”, the result into the
     offer's own `intro` / `offerTitle` / `offerSubtitle`);
   - (made 2026-11-07, user request) two floors in one offer: main.js hands the module `priceLinkedStair` (a linked
     self-supporting floor priced by `app/linkedFloorOffer.js stairFloorOfferLines` with the module's price list) and
     itself imports `cladding/floorOffer.js claddingFloorOfferPart` (a linked concrete floor quoted for a self-supporting
     offer — injected into `app/linkedFloorOffer.js`, which never imports the module); the documents' `floors` input;
   - nothing else without asking the user first.
4. The project file of the module is its own type (`_type: 'schody3d-beton'`, own version and migrations) — the
   self-supporting `projectIO.js` stays as it is.

## Linking floors

As today with two self-supporting floors (`referenceStair.js`), a concrete project can sit above or below a
self-supporting one and vice versa. The contract is the shape `buildReferenceModel` already reads from the other
floor: `fullConfig.totalRise`, `treadModels[] {index, outline, elevation}`, `ceilingFit.openingOutline`,
`postModels[]`, the parts list for the headroom check (`walls.js stairParts`: treads, posts — a concrete stair adds the
concrete body as its own part kind) and `root` for the 3D. `src/cladding/buildCladdingStair.js` returns that shape
(`asFloorStair()`), so the only change on the self-supporting side is the loader picking `buildCladdingStair` for a
`schody3d-beton` file (hook 3b). The cladding module reads a self-supporting floor by calling `buildStaircase` (a call,
not a change).

## Data model (`config.cladding`, own schema `src/cladding/schema.js`)

- `sequence` — the steps in walking order, as groups: `{kind: 'steps', count, riseMm, goingMm, widthMm}`,
  `{kind: 'landing', depthMm, widthMm, turn: 'left'|'right'|null, finish: 'wood'|'floorboard'}`, `{kind: 'winders',
  count, turn, spaceAMm, spaceBMm}`, `{kind: 'gap', mm}` (flights apart, U). All sizes = the RAW CONCRETE (height,
  going, width), as measured (user, 2026-11-04).
- `steps[i]` overrides — any single step's own rise / going / width, nosings (front, left, right — the side nosing is
  what sticks out past the concrete), riser on / off, profile, starter step.
- `winderEdges[k]` — a winder edge from the site measurement: distance on the wall and at the dusza (user: "odległości
  krawędzi na ścianie i przy duszy"); see open question 1.
- `walls` — per flight and side (none / wall / partial from–to), as the stairwell's wall list.
- `floors` — finish below / above (the first and the last finished rise), the antresola edge (its nosing).
- `finish` — tread thickness, front / side nosing, riser board, edge profile, species / class.
- `opening`, `balustrade`, `posts`, `skirting`, `coverStringer` — added by the stages below.

## Geometry (pure, `src/cladding/`)

`concreteModel.js`: the sequence → each concrete step as a plan polygon + its top z + its riser line; a straight
flight, a landing (turning the flight left / right), winders (stage 2), flights apart. `claddingModel.js`: on every
concrete step its cladding tread (the step's top polygon + the front nosing + a side nosing on each open side +
the thickness), its riser board, the landing (solid wood, or OSB + floor boards with a nosing hiding the OSB edge),
then skirting / cover stringer / posts. Finished heights: the finished rise of every step (concrete rises + the first /
last floor finishes) reported in a table, WARNING where a flight's finished rises differ by more than a tolerance
(ASSUMPTION, to be agreed) — the installer sees before ordering where the concrete is uneven.

## Winders

1. Generator as in the DREWEX calculator: the space A × B, the number of winders and the turn → an even layout along a
   walkline (its own small function; the self-supporting `winderArc.js` may be CALLED as a pure function if it fits,
   never changed).
2. Measured input: per winder edge its two distances (wall, dusza) typed in — the main way, it is how the site is
   measured.
3. Dragging the edge ends on the plan (own interaction code, the same feel as the self-supporting edge edit).
   Every winder may have its own rise.

## Labour (stage 4) — every element has its own labour price (user, 2026-11-04)

Own editable list, unit + rate per item, e.g.: montaż stopnia prostego bez / z podstopnicą, stopnia zabiegowego bez /
z podstopnicą, półpodestu, podestu z drewna, podestu z deski podłogowej (OSB + deska + nosek), noska (bocznego /
antresoli), listwy schodowej (mb), wangi obiciowej (mb), słupa, balustrady na schodach (per tread), balustrady na
antresoli (mb), plus pomiar / transport / lakierowanie. Rates come later from the user. Every takeoff item carries its
material (board price list, as today) and its labour line, shown separately; VAT 8 % with installation / 23 % material
only (as DREWEX).

## Stages

1. **Skeleton + straight work, visible end to end** — the tab, own panel and project file, the sequence of straight
   groups and landings (L / U turns on a landing, flights apart), per-step overrides, concrete + cladding treads (front
   and side nosings, thickness, risers on / off), plan 2D and 3D (grey concrete, wood cladding), the finished-heights
   table + warning, the isolation test.
2. **Winders** — generator A × B + count, measured edges (wall / dusza), drag edit, own rise per winder.
3. **Surroundings** — walls per flight / side, floor finishes, the antresola nosing, the floor-board landing, the
   ceiling opening (shown, its edge finish), linking floors (hook 3b).
4. **Quotation** — material takeoff of every cladding piece (blanks, board price list), the labour list, the
   Kosztorys for the module (material + labour per line).
5. **Finishing elements** — skirting boards (inner / outer, stepped or raked), cover stringer, decorative posts
   (section, cap, milling — parametric), balustrade (own solver standing on the treads / fixed to the concrete side,
   output in the shape the shared railing renderer and takeoff read), starter steps, edge profiles.
6. **Offer documents** — a free-form offer editor, detailed estimate, contract from the company's template, payment
   schedule (user: last).

## Stage 1 — as built

- `schema.js` — `createDefaultCladdingConfig` / `sanitizeCladdingConfig`: `sequence` of `{kind: 'steps', count, riseMm,
  goingMm, widthMm}` / `{kind: 'landing', riseMm, depthMm (null = auto: the next flight's width for an L, the flight's
  for a straight landing, the larger for a U), turn none / left / right / u-left / u-right, gapMm (U)}`, `exitRiseMm`
  (null = the last step's), `stepOverrides[i] {riseMm, goingMm, widthMm, nosingLeft, nosingRight, riser}`, the finish
  (`treadThicknessMm`, `nosingFrontMm`, `sideNosingMm`, `sideNosingLeft/Right`, `riserBoards`, `riserThicknessMm`,
  `floorFinishBottomMm/TopMm`, `concreteSlabThicknessMm` drawing only, `riseToleranceMm` 5 — ASSUMPTION).
- `concreteModel.js buildConcreteModel` — every element a rectangle in its flight frame `{o, f, r}` (u across, v
  along; `planPoint`), anchored on the OUTER line (away from the first / next turn), so measured widths keep the wall
  side straight; tops cumulative from the raw floor; a landing's `exitSide`; the exit (`rawSlabTopZ`).
- `claddingModel.js buildCladdingModel` — treads (front nosing past the riser board, side nosing on open sides, none
  on a landing's exit side, a U landing's front nosing only over the incoming flight + the gap), riser boards (from the
  tread / floor below up to the concrete top; the exit riser up to the finished floor above), `finishedHeights` (every
  finished rise incl. the first and the exit) and WARNING `CLAD-RISE-UNEVEN` for a rise off the median by more than the
  tolerance.
- `buildCladdingStair.js` — the orchestrator (pure); `claddingRenderer.js` — 3D (concrete prisms with a soffit sloping
  at the slab's plumb thickness, oak treads, risers); `claddingPlanRenderer.js` — plan SVG; `projectFile.js` — file
  type `schody3d-beton` v1 (refuses a self-supporting file with a hint).
- `app/claddingApp.js` + `cladding.css` — the page: own bar (Nowy / Zapisz / Wczytaj, undo / redo, Plan 2D / Widok
  3D), the sequence editor (rows, ↑ ↓ ✕, + Stopnie / + Podest), the finish (lil-gui), the plan (wheel zoom, drag pan,
  double click fit, click = select), the 3D (`scene/sceneSetup.js createScene`), the selected step's own values, the
  finished-heights table (click = select) and the findings.
- Tests: `__tests__/claddingModel.test.js` (sequence, overrides, L right / left, U with a gap, nosings, risers, heights,
  sanitize, file, plan), `__tests__/isolation.test.js` (imports only the module, the read-only list, packages; outside
  only `main.js`; models never import Three.js).

## Stage 2 — winders, as built

- Sequence group `{kind: 'winders', count 2–8, riseMm, turn left / right, spaceAMm, spaceBMm, walklineOffsetMm (null =
  automatic), edges: [count − 1 × {outerMm?, innerMm?} | null]}`.
- `concreteModel.js winderZone`: the zone in its own coordinates (x across from the OUTER line, y along the incoming
  flight): wall corner O = (0, A), dusza corner C = (W, A − Wn); A ≥ Wn, B ≥ W (defaults: the corner square + 125 mm
  per winder beyond the first on each side — ASSUMPTION, overwritten by the measured A / B). The edge between two
  winders = two numbers measured FROM THE CORNERS (user decision 2026-11-04): on the wall signed from O (negative = on
  the incoming wall), at the dusza signed from C. Unmeasured: the dusza ends evenly along the dusza line, the edge
  through its walkline point (equal goings on a walkline `walklineOffsetMm` from the dusza — default half the
  narrower width: a straight, a quarter arc round C, a straight) carried on to the wall (`hitOuter`); one end measured,
  the other still generated. Each winder = a polygon (the corners included where its edges pass them) with named edges;
  `walkGoingsMm` (where the edges cross the walkline) = the winder's going in the heights table; edges out of order →
  ERROR `CLAD-WINDER-ORDER`. `signedOnZoneLine` = a plan point → the signed corner distance (dragging).
- Every element now has `outline` + `edges [{a, b, role}]` (front / back / left / right / front-covered);
  `claddingModel.js offsetEdges` moves each edge out by its role's nosing (front = nosing + riser board, a side = the
  side nosing on an open side, a mitre where neighbours meet — round the dusza corner too), riser boards along every
  front edge, the exit riser along the last back edge.
- UI: „+ Zabiegi”, the zone row (count × rise, turn, A, B, walkline), folded „Krawędzie zabiegów z pomiaru” (per
  edge: wall / dusza, before / past the corner, mm — empty = generated, the placeholder shows the generated value, ✕
  clears), the plan's edge handles (white = generated, orange = measured) dragged along their line (1 mm), the zone's
  walkline dashed, its corners as dots.
- Tests: `__tests__/winders.test.js`.

## 180° winder zone (user request 2026-12-03 — a U with 5 winders turning back)

- The same group with turn `u-left` / `u-right` („zawrót w lewo / w prawo 180°”), count 2–12, + `depthMm` (M: from the
  dusza to the END WALL, null = the incoming width) and `gapMm` (G: between the two flights' inner lines, 0 = the dusza
  a point). `concreteModel.js halfTurnZone`, zone coordinates as the 90° zone: the wall runs up the incoming side to its
  1st corner O1 = (0, A), across the end wall to O2 = (Wt, A) (Wt = W + G + Wn), down the return side to the zone end
  (Wt, A − B); the dusza up x = W to C1 = (W, A − M), across to C2 = (W + G, A − M), down x = W + G. A ≥ M, B ≥ M;
  unmeasured A / B so the walkline (two quarter arcs round C1 / C2, the straight between them) gives `count × going`
  (`halfTurnSizes`). An edge's numbers = positions ALONG the wall / the dusza from the zone start (stored; the panel
  shows and takes them from the nearest corner: „ściana wejściowa / czołowa / powrotna”, „dusza wejściowa / między
  biegami / dusza powrotna”); generated ones as in a 90° zone (`hitPath` carries the dusza → walkline line to the wall).
  The return flight walks back (−f) beside the incoming one, its outer line the zone's far wall (`exitFrame`).
- Every side piece of a winder carries `line` (outer / inner) and `segment` (0 incoming side, 1 end wall / the dusza
  between the flights, 2 return side): `surroundingsModel.js edgeWallKey` gives segment 0 to the incoming flight, 2 to
  the return flight, an end-wall piece to the incoming flight's outer side — `sideRuns.js` collects those into the END
  run `<flight>-<side>-end` (as a U landing's back edge; one frame for the whole run), the dusza between the flights no
  side. The plan draws the four corners (`zone.corners`).
- The wall in the gap between the flights (user request 2026-12-03) as a U landing's: the group's `gapWall` /
  `gapWallTop` (slab / nose) / `gapWallAboveMm`; the zone's first winder carries `gap {side, uFrom, widthMm, v0 = the
  dusza line by the end wall, vReturn = the zone's end (where the return flight starts), flightIn, flightOut}` →
  `sideWallsModel.js` (the wall from the flights' start up to v0; both flights' dusza sides walled — `withGapWalls`;
  a side's every stretch counted — a zone's dusza pieces and the steps are separate runs).
- Tests: `__tests__/halfTurnWinders.test.js`.

## The stairwell and the division point of a winder zone (user request 2026-12-28)

„A, B and depth” were not clear. The zone's fields are now named after the stairwell and the point the winders turn
round, each numbered as on the small scheme above them (`winderScheme.js winderSchemeSVG` / `zoneDimensions` — the zone
as built, pure SVG):
- 180°: ① szerokość klatki `wellWidthMm` (wall to wall), ② głębokość `spaceAMm` (the first winder's start → the end
  wall), ③ głębokość przy biegu powrotnym `spaceBMm`; the division: ④ `divisionMm` from flight 1's wall, ⑤ `depthMm`
  from the end wall, ⑥ rozsunięcie biegów `gapMm`.
- 90°: ① szerokość `spaceBMm`, ② głębokość `spaceAMm`; ③ `divisionMm` from flight 1's wall, ④ `divisionDepthMm` from
  the wall ahead.
- Empty = automatic (`concreteModel.js zoneSplit`, the ONE place): the division at flight 1's width; with a stairwell
  width given the gap = what the two flights leave in it (2250 − 1000 − 1000 = 250); without one the width = flights +
  gap. The return flight stands at the stairwell's far wall. The division's depth = its distance from flight 1's wall,
  never more than the given stairwell depths. `gapMm` null = automatic; an older file's 0 without a stairwell width is
  read as null (the same stair), a 0 typed with a width stays 0.
- The flights keep their own widths (their rows). WARNING `CLAD-WINDER-SPLIT`: a flight wider than the place the
  division leaves it, or narrower by more than a side nosing; WARNING `CLAD-WINDER-SIZE`: a typed size that cannot be
  used as typed (a depth less than the division's own, …) — what was taken instead.
- Tests: `__tests__/winderDivision.test.js`.

**A winder's wooden outline near the dusza** (`claddingModel.js offsetEdgesDetailed`, found 2026-12-28): two neighbouring
edges nearly parallel cross far away — a spike 1.7 m long down the flight beside the zone, in the DXF / order / price
too. A tip further from the concrete's corner than `MITRE_LIMIT` (3) × the larger offset is cut square there; edges
running on almost straight step from one offset to the other at the corner; `dropSlits` takes out the dusza side running
up and back along one line (the middle winder between touching flights). Tests: `__tests__/winderOutline.test.js`.

## Default posts (user decision 2026-12-07)

Plain 70 × 70 with a straight top: `postSizeMm` 70, `postCap` 'none' (the shaft square to its top), `postGrooves` 0 —
„the pointed caps are not the standard”; caps / grooves stay for the decorative ones.

## Posts, the quote's categories, the balustrade's ends, the order's templates (user requests 2026-12-03)

- Posts: plain by default — „Słupy — …”, priced from the post table by their section (`postsMaterial`). „Słupy ozdobne
  (cena indywidualna)” (`postDecorative`) shows the field `postDecorativePriceNet` (zł / piece, typed for the job): the
  line „Słupy ozdobne — … (czapka, frezy)” at that price, unpriced (flagged) while 0. The labour „Montaż słupa”; the
  cut list names them the same way. Socha posts as before.
- Kosztorys: the categories fold to a head row (▸ name, n poz., the material / labour / total sums, a note when some
  line has no price) — folded by default, a click opens / closes (session only).
- A balustrade's ends dragged on the plan („▮ Słupy”, user request — as the self-supporting module's moved ends):
  `railingEndEdits[section id] = {fromMm, toMm}` — shorter (+) / longer (−) at its start / end, within the whole
  flight side (a range's section reaches onto the steps before / past it — the line rebuilt over the pieces it then
  covers) or the antresola's open line (`balustradeModel.js trimmedLine` / `endWindow`, at least
  `RAILING_MIN_SECTION_MM` 200); the end posts with the ends. A section carries `ends`, `axis` (the line as far as the
  ends may go), `base` (as laid out) and `snaps` (the steps' edges / the antresola's corners, 12 px); handles
  `.clad-rail-trim` (orange = edited), a right-click = back as laid out.
- The production order: „Zamówienie: stopnie zabiegowe wg szablonów” (`orderWindersFromTemplates`, on by default) —
  the winders' group says so in bold and framed; off = no note (starter steps keep „kształt wg szablonów”).
- Tests: `__tests__/railingEndsDecorative.test.js`.

## „📋 Rozpoznaj z wyceny” — the contractor's sheet as text (user request 2026-12-07)

- The toolbar's „📋 Rozpoznaj z wyceny” (`app/importPanel.js`): the measurement pasted as text — a description of the
  stair, then the elements in walking order in the workshop's own order format („t x w x l - n szt. - typ”) — „Rozpoznaj”
  shows what every line was read as (red = not understood), the assumptions, then „Wstaw do projektu” replaces the
  project's flights, walls and balustrade (undoable) and sets the colours named; the comparison with the sheet stays
  in the panel (✓ / ≠ per line). The quote is the model's (Kosztorys) — a difference is fixed on the plan or by an own
  quote line. Own parser, no network (user decision: AI only if the sheets prove too free-form).
- `import/measureText.js parseMeasureText` (pure): the description („Schody z podstopniami MDF, bieg 180 stopni w
  prawo, 5 zabiegów”, „wysokość …”, „wznios …”), section heads with their attributes („Stopnie proste, kr. R6, + kanał
  na podstopień” → the edge profile, the riser groove) and their size lines, winders („Stopnie zabiegowe 5 szt. wg
  szablonu”), a landing, risers („Podstopnie MDF czarne” + „16x185x1050 - 6 szt”), the exit nosing, posts, the handrail
  („70x40 - dł. 2200”), balusters („fi20 metal, czarne - 14 szt.”); sentences about the balustrade (user report
  2026-12-07): „Balustrada na 1 biegu: harfa od stopni do sufitu” (`railings` {flight, side, infill — harfa / tralki /
  szkło (na rotulach = on the side) / oczko}) → that flight's open side(s) or the side named, its own infill
  (`railingInfillSides`); „Na drugim biegu poręcz na ścianie z prawej strony” (`wallRails` {flight, side}) → `wallRails`
  on that walled side (a note when the side has no wall); the skirting („Listwa schodowa 11x70 - po lewej stronie przy
  ścianie” → `skirting` {thicknessMm, heightMm, side, flight, style, lengthM} → `skirtingEnabled`, its size, the sides
  named in `skirtingSides`, a narrow strip ≤ 100 laid stepped unless „skośna”); bullets and „<-- notes” ignored,
  diacritics optional.
- The skirting per walled side (user request 2026-12-07): `skirtingSides` null = every walled side (as before), else
  `{[flight]: {left, right}}` — `schema.js skirtedSide`, read by `finishModel.js`; the sides table's column „listwa”
  (switching one side turns „every side” into the list of the sides that had it).
- `import/measureImport.js importMeasure` (pure): the steps as FINISHED elements (`measured: 'finished'`: going = the
  tread's depth, width = its length); the rise = the riser board's height − the groove (`riserTopOverlapMm` when the
  treads have one — the module's own riser rule inverted), riser groups to step groups in order, a zone takes the rise
  before it; „wznios” wins, else „wysokość” over the rises, else 180 + a note; the type P / L / CZ / PL → walls on the
  other / that / both / no sides (`wallList`, a winder zone's outer side walled where the flights beside it are) and the
  balustrade on the open sides; the posts' size, the handrail's section, round / square balusters; the balusters per
  tread and posts added evenly between the end posts so the counts come near the sheet's; the winders „wg szablonów”
  in the order when the sheet says so. `compareWithSheet` — per step group count / sizes / type, the winders, the risers
  (the winders' counted apart), the exit nosing, the posts, the handrail's length, the balusters.
- Tests: `__tests__/measureImport.test.js` (the user's own sheet first).

## The concrete's smooth underside (`soffitModel.js`, user request 2026-12-29)

Every winder used to have its own level underside (a toothed slab), and a flight met a landing with an upright jump. Now
one continuous surface, the ONE place of the rule (`buildSoffit(concrete, slabMm)` → `of(index)` {slices, at(p),
line(p, q), minZ}, `wedges`; on `built.soffit`):
- a run of steps: one straight plane parallel to the line through the corners the steps stand in, the slab's thickness
  square to the pitch under the lowest corner (steps a few mm uneven leave it straight);
- a winder: twisted between its front and back lines — the height by the share of the distance to each; at the edge
  between two winders the plumb thickness (from the walkline's pitch) under the lower one, at the zone's ends the flights'
  own heights; cut in slices of ≤ 4° for the drawing, shaded by the surface's own slope; the point at the dusza blunted 1 mm;
- a landing: level; the flight coming up runs on under it to that level (`wedges`, 3D `ConcreteFold-<index>`), the one
  leaving starts level. Two landings in a row keep their step. Never below the raw floor.
Read by the 3D, the side runs (`piece.soffit` = [{s, z}] — the walls under / above the flight, the cover stringers' bottom)
and the linked floor's headroom (`minZ` under every tread; the wedge under a landing is not counted there). An assumption
of the drawing, as the slab's thickness: a real underside is not measured. Tests: `__tests__/soffit.test.js`.

## Winder warnings (2026-11-04, user request)

`claddingModel.js winderDiagnostics` — WARNINGs only (the concrete is already there): `PL-LEGAL-C-01` (WT § 69 ust. 5:
a winder at least `winderLegalMinGoingMm` 250 deep `winderLegalOffsetMm` 400 from the dusza — `zone.legalGoingsMm`,
the goings on the line that far from the dusza), `CO-MFG-J-04` (the dusza end at least `winderMinDuszaMm` 100 —
`zone.duszaWidthsMm`; company placeholder), `CLAD-WINDER-GOING` (the walkline going within `winderGoingToleranceMm`
20 of the straight steps' median — ASSUMPTION). The unmeasured A / B now default so the walkline goings EQUAL the
straight going (`zoneSizes`: 2·ext + the drawn quarter arc = count × going), so a generated zone raises no going warning.

## Stage 3, part 1 — as built

- Walls (`surroundingsModel.js`): `config.walls = {[flight]: {left, right}}`; `edgeWallKey` — a step's side edge
  belongs to its flight, a landing's / zone's side edge to the flight it runs along (by direction), an L landing's back
  edge to the next flight's outer side, a U landing's back edge = the end wall (the incoming flight's outer side);
  `buildWalls` → `built.walls` (a piece per walled edge, `wallThicknessMm` outward, floor to the raw slab). A walled
  edge gets NO side nosing (`sideNosingOn(…, edge)`; a step's own override still wins). Panel „Ściany przy biegach”
  (per flight, z lewej / z prawej), plan dark pieces, 3D see-through.
- Floor-board landing (user, 2026-11-04): landing `finish: 'floorboard'` — OSB (`osbThicknessMm` 18) + floor boards
  (`floorboardThicknessMm` 15) with a solid nosing piece along the front (`landingNosingDepthMm` 120 onto the
  concrete) hiding the OSB, all flush (`tread.parts {nosing, osb, boards}`, `clipToConvex`); its build-up counts in the
  finished heights (`finishThicknessMm`). Sizes ASSUMPTION.
- The antresola nosing (`cladding.exitNosing`, `exitNosing` on by default): a solid piece along the last back edge,
  over the exit riser by the front nosing, `exitNosingDepthMm` 120 onto the slab, top flush with the finished floor
  above, the tread's thickness; the exit riser ends under it. `exitNosingFullEdge` (user request 2026-12-08 — a U whose
  opening edge on the exit's line runs on over the lower flight: the nosing stayed the stair's width): the nosing
  carried along the opening's WHOLE exit edge, corner to corner (`openingEdges.js exitNosingsAlongOpening`, applied in
  `buildCladdingStair` right after the slab — everything after reads it); toggled by a click on the orange exit edge in
  „▬ Fajka” or the panel's „Nosek antresoli na całej krawędzi otworu”.
- The slab (`buildSlab` → `built.slab`, „Pokaż strop z otworem”): the stair's extent + 1 m, `slabThicknessMm` 220;
  the opening = the UNION of the rectangles round every tread whose finished top is closer than `minHeadroomMm` 2000
  to the soffit (`geometry/rectUnion.js` — added to the read-only list), so an L stair gets an L opening; plan dashed
  blue, 3D extruded with the hole.
- Tests: `__tests__/surroundings.test.js`.

## Stage 3, part 2 — linking floors, as built

`floorStair.js claddingAsFloor(built)` — the module's stair in the shape the shared check reads (heights from the
FINISHED floor: z − `floorFinishBottomMm`; a tread's `elevation.bottom` = the concrete's underside under it; the
opening = `built.slab.opening`; no posts; `root` without walls / slab). Both ways: a self-supporting project loads a
concrete file as its floor above / below (built by the module through the registry), the module loads a self-supporting
or a concrete file (`config.referenceFloor {name, level, file, dxMm, dyMm, rotationDeg, mirror}`, panel „Piętro wyżej /
niżej”): the other stair in 3D (raised by the bottom finish into the module's raw-floor frame) and on the plan (dashed
purple), the clash findings (`REFERENCE-STAIR-HEADROOM`) in the module's list. Tests: `__tests__/floorLink.test.js`.

## Stage 4 — the quotation, as built

- `quote/labour.js` — the labour list (user, 2026-11-04 — every installed element its own price): montaż stopnia
  prostego / zabiegowego bez / z podstopnicą, półpodestu (a landing turning 90°), podestu z drewna, podestu z deski
  podłogowej (per m²), noska, listwy schodowej (mb), balustrady na schodach (per tread) / na antresoli (mb), pomiar,
  transport (lump sums, on / off); own items `own-…` (label, unit, quantity, rate); floor boards / OSB per m²; VAT 8 %
  with installation / 23 % material only; the board price list (`boardPricing`, null = the default DREWEX table;
  „📂 Wczytaj cennik desek” reads the self-supporting „Zapisz cały cennik” file through `takeoff/priceListFile.js`) and
  the species / class. Rates 0 = unpriced. `sanitizeQuoteSettings`. Saved in the project file (`quote`), NOT in the
  undo history (as the self-supporting takeoff settings); „Nowy” keeps them.
- `quote/claddingQuote.js buildCladdingQuote(built, settings)` — a line per tread (its blank along the grain ×
  across × thickness priced per running metre by `takeoff/boardPricing.js lookupBoardPricePerMb`; labour by its kind
  and riser), per landing (wood: a board + montaż półpodestu / podestu; floor boards: labour per m², the boards and the
  OSB per m², its nosing as a board), per riser board (material; its fitting in the tread's labour), the antresola
  nosing (board + montaż noska), the lump sums, the own items; grouped (proste, zabiegowe, podesty, podstopnice, noski,
  usługi, własne); totals material / labour / net / VAT / gross; a missing price is never invented (`—`, the reason in
  its tooltip, `unpriced`).
- **Extra elements** (user request 2026-12-08: an MDF piece that is neither in the price list nor in the 3D):
  `quote.extraElements [{id, name, qty, unit szt. / mb / m² / kpl, materialPrice, labourPrice}]` (net per unit, typed by
  hand; job data — in the project file, not in the price list file; `labour.js sanitizeExtraElements`, a row being typed
  kept) → quote lines in the group „Elementy dodatkowe” (`extra:<id>`, material and labour each only when priced,
  `extraElement: true`; in `groups-split` its installation is „Montaż elementów dodatkowych”). The offer's printed notes
  get „Element(y) dodatkowy / dodatkowe niewidoczny(-e) na wizualizacji: <name> (<qty> <unit>), …”
  (`claddingOffer.js extraElementsNote` / `offerNotes` — computed at print, after the seller's own notes, so it never
  goes stale; the Oferta tab shows it under „Uwagi”). UI: Kosztorys → „Elementy dodatkowe (poza modelem)” (+ Dodaj
  element). Tests: `__tests__/extrasAndOpening.test.js`.
- **The nosings' own price list** (user request 2026-12-08 — „noski w cenniku jak słupki balustrady”):
  `quote.nosingPrices [{depthMm, price, unit 'szt' | 'mb'}]` (the module's own, in the whole price list file —
  `claddingPricesOf` / `applyCladdingPrices`; `sanitizeNosingPrices`). The exit / antresola nosing, a floor-board
  landing's nosing and every opening trim („fajka”) piece take the row with the smallest depth ≥ the piece's blank
  depth, per piece or per mb of its length (`claddingQuote.js nosingMaterial`, note „cennik nosków: do … mm”); a
  piece deeper than every row is not priced (as a post missing from the post table); an EMPTY table = the board price
  list as before. UI: Kosztorys → „Noski (antresola, podest, fajka) — cena wg głębokości”. Tests:
  `__tests__/nosingPricesAndFloorFinish.test.js`.
- **The slab's top finish in 3D** (user report 2026-12-08: the exit nosing, standing on the FINISHED floor, hung
  `floorFinishTopMm` over the raw slab — 200 mm in the user's project): the slab mesh carries a child `SlabFinish` from
  the raw top to the finished floor less 1 mm (the opening trim's board lies in the finish's place; the wood wins the
  shared plane), shown / hidden with the slab.
- UI: the right panel's tabs „Pomiar | Kosztorys” — the quote table, the totals, the extra elements, „Cennik robocizny i
  materiałów”.
- Tests: `__tests__/quote.test.js`.

## Stage 5, part 1 — skirting, cover stringers, balustrade, decorative posts (as built)

- `sideRuns.js buildSideRuns` — every (flight, side) unfolded: the pieces of the stair's edge along that line (a
  step's side, a landing's / zone's side by its direction, an L landing's back edge for the next flight; never the side
  a turning landing's next flight leaves from) with s along the flight, the finished top, the height below, the
  concrete's underside (`soffit`, soffitModel.js); `walled` from the walls. One source for the three elements below.
  The flight's frame (its s direction) = its first straight step's; a flight that is ONLY a winder zone (the stair
  starting with winders at a corner) takes the zone's own frame, and the flight after a zone the stair ENDS with (no
  step of its own) the zone's frame turned 90° its way (user report 2026-11-13: no skirting along the zone's wall —
  such a flight had no frame, so no run). A flight that is ONLY a landing (two quarter landings in a row — the
  U's side B between them) takes the landing's own frame (user report 2026-12-09: no skirting along that wall).
  Tests: `__tests__/winderFlightRuns.test.js`, `__tests__/uSkirting.test.js`.
- `finishModel.js buildFinishBoards` — boards in their own vertical plane (polygon in s / z, `origin`, `dir`,
  `normal`, thickness; blank along the top line): the SKIRTING on a walled side (`skirtingEnabled`, bottom cut to the
  finished treads and risers, top raked through the noses + `skirtingHeightMm` — one board —, or STEPPED;
  `skirtingThicknessMm` into the stair) and the COVER STRINGER on an open side (`coverStringers {[flight]: {left, right}}`, bottom along the soffit,
  top stepped under the treads — the side nosing over it — or raked `coverStringerAboveMm` over the noses — then no
  side nosing there, `surroundingsModel.js edgeHasRakedCover`).
- `balustradeModel.js buildBalustrade` — the module's own balustrade (the self-supporting railingSolver.js untouched):
  `railingSides {[flight]: {left, right}}` (open sides only): a decorative post at each end (the handrail stops at its
  face towards the run, that end cut PLUMB — `section.plumb`, `claddingRenderer.js railPiece`; user report 2026-11-13:
  it ran on through the post to its far face and its square end stuck out past it on the pitch), the handrail
  `railingHeightMm` over the noses (level over a landing), `balustersPerTread` on the treads (on a landing ≤
  `railingMaxClearMm` apart), the axis `railingInsetMm` in from the tread ends; `railingAntresola`: round the opening
  on the floor above (`antresolaSetbackMm` back, `railingAntresolaHeightMm`), not on the exit edge, a post at every
  corner. Decorative posts (user request): `postSizeMm`, `postAboveHandrailMm`, `postCap` flat / pyramid / ball,
  `postCapHeightMm`, `postGrooves` (milled rings). All sizes ASSUMPTION / DO WERYFIKACJI.
- 3D (`claddingRenderer.js`: boards extruded in their plane, handrail beams, balusters, posts with caps and rings), the
  plan (boards, handrail, balusters, posts), the panel („Listwy, wangi obiciowe, balustrada” per flight / side;
  „Wykończenie → Listwy i wangi obiciowe / Balustrada i słupy”), the quote (skirting per mb, the cover stringer as a
  board from the price list, handrail per mb, balusters / posts per piece; labour skirting / cover-stringer per mb,
  railing-stairs per tread, railing-antresola per mb, post per piece).
- Tests: `__tests__/finish.test.js`.

## Stage 5, part 2 — starter steps and edge profiles (as built)

- `starterProfile.js` — a STARTER STEP = `stepOverrides[i].starter {leftMm, rightMm, radiusMm, bowMm}` on a straight
  step: `starterEdges` — the tread widened past the concrete on its sides, the front corners of a widened side rounded,
  the front bowed by its sagitta (edges with roles; `inset` gives the same shape further in); its riser BENT round the
  front and the widened sides (`starterRiserStrip`, developed length priced), a support block inside the riser under the
  widening (`cladding.starterBlocks`, drawn as concrete). Step editor „Stopień zapraszający” (default 300 left, R 200).
- EDGE PROFILE — `edgeProfile` square / chamfer / round (R) / bullnose (`edgeProfileMm` 5; a step's own
  `stepOverrides[i].profile`): only the tread's EXPOSED edges (the front, a nosed side, a starter's round — per outline
  vertex `tread.exposed`, from `claddingModel.js offsetEdgesDetailed`) are milled; `profileRings` (inset, z) → the
  renderer lofts the tread through them (`claddingRenderer.js loftGeometry`, `insetExposed` keeps the point count).
- Quote: „Stopnie zapraszające” (labour `tread-starter`), the bent riser, „Profilowanie” per mb of every milled edge
  (labour `edge-profile`).
- Tests: `__tests__/starterProfile.test.js`.

## Stage 6, part 1 — the shared price list, the offer, the estimate (as built)

- The price list is THE self-supporting one (user, 2026-11-04): `quote/labour.js` settings carry `priceList` (the
  general list by material id — `takeoff/pricing.js DEFAULT_PRICE_LIST`; the balusters / handrail / glass / LED /
  brackets read from it, `priceOf`), `wasteFactors` and the whole `boardPricing` (boards, species, the post table by
  section — the decorative posts priced from it, per piece or per mb of their height); „💾 Zapisz / 📂 Wczytaj cały
  cennik” = `takeoff/priceListFile.js` (the same file both modules read). The module's own: the labour list, floor
  boards / OSB per m², skirting per mb. A project saved before took its handrail / baluster prices over.
- `quote/claddingOffer.js` — the offer from the quote: `mode` groups / detailed / split (material + installation) /
  groups-split (user request 2026-11-23: the MATERIAL per group of goods — the quote's groups: stopnie proste,
  podstopnice, podesty, balustrada… —, then the INSTALLATION per its own group, `LABOUR_GROUPS`: „Montaż stopni i
  podstopnic” (straight / starter / winder treads, risers, noses), „Profilowanie krawędzi stopni”, „Montaż podestów”,
  „Listwowanie (listwy i wangi obiciowe)”, „Montaż balustrady”, „Montaż oświetlenia LED”, „Pomiar i transport”; lines
  `kind` material / installation, ids `mat:<group>` / `lab:<group>`; another stair's lines count as material), a
  line renamed or left out (`lineEdits`), extra rows, a markup / cut of the material and of the installation each on
  its own (`materialAdjustPct` / `labourAdjustPct`, −50…+100 %, user request 2026-12-07: every quote line's material and
  labour parts scaled first — a line with neither counts as material —, so every mode sums the same; the Kosztorys tab
  and the internal estimate keep the unadjusted prices; zero for a linked floor's own offer), then a discount spread
  over the quote's lines (not the extras, no line of its own), the quote's VAT; `claddingFacts` (the stair's parameters, the comfort table with the self-supporting
  offer's requirements) — the PRINTED offer (and a linked concrete floor's technical page) takes `claddingOfferFacts`:
  without the total rise and the finished riser height (user request 2026-12-08; the client's 3D viewer and the AI
  render keep them); printed by the SHARED `offer/offerDocument.js buildOfferHTML` (the same look) through
  `app/printHtml.js` — the 3D picture (`sceneApi.renderViewImage`, iso), the plan without editing aids
  (`clientView`), the company data from the same browser setting (`stair3d.company`) and the presentation logo;
  `buildEstimateHTML` — the internal estimate (material and labour per line). Saved in the project file (`offer`).
- UI: the right panel's third tab „Oferta” (client, number, validity, mode, discount, comfort table, the lines with
  their names / on-off, extra rows, notes, totals, „📄 Drukuj ofertę”, „🧾 Drukuj kosztorys”, the company data).
- Tests: `__tests__/offer.test.js`.

## Walls following the stair (user request 2026-11-04, as built)

- `walls[f][side]` is a TYPE (true in older files = full; `schema.js sanitizeWallTypes`): `full` (beside the stair,
  floor to the slab — surroundingsModel.js `buildWalls`, unchanged), `low` + `heightAboveMm` (beside the stair, its top
  raked that far over the noses, 0 = up to the slab), `under` (under the flight's edge, its thickness under the stair,
  floor to the concrete's soffit — the side above stays OPEN: nosing, cover stringer, balustrade allowed). `wallOn(key)`;
  `edgeHasWall` = full / low / gap / facing (no side nosing, the skirting there). An `under` wall is a wall BESIDE the
  flight next to it on the same line (user report 2026-12-07 — a U with the flights touching, the upper flight's inner
  side walled under it: the lower flight's inner side runs along its face): `surroundingsModel.js facingWalls` (in
  `resolveWalls`) gives that stretch a derived entry `{type: 'facing', facing: <wall id>}` in the other flight's frame
  where its side cell lies on the wall's line, on the other side, and lower (its tread top under the walled element's
  bottom) — walled, drawn by nobody; the user's own wall on that side wins.
- The wall between flights set apart: a U landing with `gapMm > 0` and `gapWall` (+ `gapWallTop` slab / nose,
  `gapWallAboveMm`): the landing element records its `gap` (`concreteModel.js`), `sideWallsModel.js withGapWalls` walls
  both flights' facing sides (`{type: 'gap'}` — the config the cladding, skirting and balustrade read; the user's own
  wall on a side wins), `buildSideWalls` → `built.sideWalls` (the low / under walls from the side runs, the gap wall
  filling the gap from the flights' floor end to the landing, up to the slab or the higher flight's raked noses + the
  height). 3D (the board geometry, a solid masonry colour for the carrying ones), plan (dark; under the flight dashed).
- Panel: „Ściany przy biegach” — a type per flight side (+ the height of a wall above the steps); the U landing's row —
  „ściana między biegami”, do stropu / nad noskami o … mm.
- Tests: `__tests__/sideWalls.test.js`.

## The balustrade's types and editors (user request 2026-11-04, as built 2026-11-05)

- `balustradeModel.js` rewritten round a SECTION LINE (straight plan pieces with s, the ground, the handrail top): a
  stair side (`railing-<flight>-<side>`) or an antresola chain (`railing-antresola-e<first edge>` — the opening's free
  edges, consecutive ones joined, a closed loop when all are free; `railingAntresolaEdges[k] = false` takes edge k off;
  never the exit edge).
- `railingInfill`: `balusters` (`balusterShape` square / round — cylinders in 3D), `glass-posts` (a pane per span
  between posts, posts added where a span is wider than `glassMaxWidthMm`, `glassClampsPerSide` × 2 per pane),
  `glass-side` (panes on the concrete's side face — `glassStandoffMm` out, `glassOverlapMm` below the treads — or the
  slab's edge at the antresola, no posts of their own, `glassFixingsPerPane` rotules, the handrail on the glass; that
  side gets no side nosing — `surroundingsModel.js edgeHasSideGlass`). `glassTint` (`GLASS_TINTS`), the gaps; sizes
  ASSUMPTION. Panes are plane polygons (as the boards), `blankAreaM2` priced per m² (`railing-glass`), the fixings per
  piece (`railing-glass-fixing`) — the shared price list.
- Posts by hand: `railingPostEdits[section] = {added: [{id, s}], removed: [post id]}`; ids `<section>:start / end /
  c<k> / g<k>-<j> / m-<id>`; `section.removedPosts` (ghosts), `sNearest(section, p)`.
- The opening by hand: `openingManual` (plan points, CCW-made) replaces the derived one (`surroundingsModel.js
  buildSlab`, `slab.manual`); „Otwór: wróć do wyznaczonego” clears it.
- The plan's edit modes (`claddingApp.js planMode`, buttons over the plan): „Wybór”; „▮ Słupy” (the balustrade lines
  clickable — a post added at the nearest s, a click on a post removes it, a dashed ghost restores it); „▭ Otwór i
  antresola” (the opening's corners dragged, a middle square adds a corner, a right click removes one, a click on an
  edge switches its antresola balustrade — green on, grey off; the first edit takes the derived opening over). Every
  edge's length is written outside it; a dragged corner snaps square to the other corners' / the concrete's / the
  treads' / the walls' x or y within 10 px — the guide it snapped to drawn dashed orange across the plan —, else 10 mm
  steps, and its two edges' lengths go orange while it moves (user request 2026-12-08; `openingEdit.js
  snapOpeningCorner` / `openingEdgeLabels`, renderer option `openingDrag`).
- Tests: `__tests__/balustrade.test.js`.

## Colours and LED lighting (user request 2026-11-04, as built 2026-11-05)

- Colours: one material per element group in `claddingRenderer.js` (`MATERIALS`: tread — treads, landings, noses;
  riser; stringer — skirting boards and cover stringers; post; railing — the handrail; baluster; glassFixing), coloured
  by the SHARED `scene/appearance.js` (`applyAppearanceToMaterials` — the same colour presets and finishes oak photo /
  generated oak / solid as the self-supporting module; `setCladdingAppearance`). The appearance is presentation state
  (not the config, not in undo), saved in the project file (`appearance`, `sanitizeAppearance`); panel „Kolory i
  wykończenie” (a preset / own colour / finish per element, the glass fixings' metal). The offer's 3D picture uses it.
- LED (`ledModel.js buildCladdingLed` → `built.led`): `ledTreadEnabled` (under every tread's nose along its front
  edges, in front of the riser board — the concrete front moved forward by riser + nosing − `ledTreadSetbackMm` − half
  the profile, at the tread's underside), `ledSkirtingEnabled` (in every skirting board, parallel to the noses
  `ledSkirtingAboveMm` over them, on its face toward the stair), `ledHandrailEnabled` (under every balustrade
  section's handrail); `ledEndMarginMm` off each end; `ledPowerWPerM`, `ledSupplyReservePct` → `powerW` / `supplyW`.
  The self-supporting names and defaults (ASSUMPTION). 3D layer `LedLighting` (an emissive band), the plan (a warm
  line), the quote („Oświetlenie LED”: strip and profile per mb from the shared list, the supply from the table by
  power — `boardPricing.ledSupplyPrices`, editable in the Kosztorys tab —, labour `led` per mb). Folder „Oświetlenie LED”.
- Tests: `__tests__/ledColors.test.js`.

## Gaps listed by the user (2026-11-04) — the next batches

1. (done) Walls between / above / under the flights.
2. (done) Balustrade types, posts by hand, the antresola per edge, the opening's editor — below.
3. (done) Colours and LED lighting — below.
4. (done) Export: DXF (treads, risers, boards), DAE (SketchUp), OBJ — below.

## The stepped skirting in pieces (user request 2026-11-05, as built)

„tak faktycznie robią stolarze”: `skirtingStyle: 'stepped'` is no longer one board but PARTS
(`finishModel.js steppedSkirtingParts` → `skirting[].parts [{id h01 / v02 …, part 'horizontal' | 'vertical', polygon
{s, z} CCW, lengthMm along its grain, depthMm = H, notch {widthMm, heightMm} | null, exit?}]`, the board's `polygon`
null; `boardPolygons(b)` gives either): a HORIZONTAL piece on every tread / landing (consecutive pieces at one height
merged) and a VERTICAL piece in front of every riser — at the riser board's face, or the concrete's face without riser
boards (`riserOn`) — the board H = `skirtingHeightMm` wide, mitred at 45° at both corners: the inner one (tread ×
riser: from (F, top below) to (F − H, top below + H)) and the outer one (from (F − H, top + H) to (F, top)). The vertical
piece is NOTCHED for the tread's nose: up the riser face to the tread's underside, out by `nosingFrontMm`, up the
tread's thickness. A nose reaching past the board (overhang ≥ H): the vertical piece ends level under it, the horizontal
one starts square over it at F − H. The first piece from the floor (or the tread before the run) has a level bottom; at
the stair's exit a vertical piece in front of the exit riser up to the floor above + H (level top), notched for the
antresola nosing; a run ending elsewhere ends square. A skirting never runs past its wall (user report 2026-12-08): where a wall BEGINS at a step (the entry's own start — `from` / `fromOffsetMm`, or a facing wall's — at the run's first piece, and no other walled stretch of the side ends there) there is no riser piece — the horizontal piece starts square at the wall's start (`buildFinishBoards wallStart`); a wall open toward the floor (no `from`) keeps the first riser's piece. Consumers: 3D one mesh per piece (a vertical piece's grain up),
plan / tape measure from every part, the DXF one piece per part (`LS-<flight><L|P>-nn`, the grain along x — a vertical
one turned —, notes „poziomy, końce 45°” / „pionowy, 45°, wycięcie pod nosek w × h”) and so the cut list, the quote
(material per mb of all pieces, labour `skirting-stepped` PER PIECE), the LED in the skirting one strip per horizontal
piece `ledSkirtingAboveMm` over its tread. The raked skirting stays one board. Tests: `__tests__/finish.test.js`.

## Measured as finished elements (user request 2026-11-05, as built)

Every group of the sequence has „beton” / „gotowe” (`measured: 'finished'`): the contractor's sizes of the treads /
landings he wants to order. `buildCladdingStair.js concreteFromFinished` builds once with the entered numbers as the
concrete; every element's finished − concrete size is its offset (the nosing, a carpet riser, the side nosings, the
finishes on the first rise — additive, so one pass is exact) and the concrete = the entered − the offset →
`config.derivedConcrete {[index]: {riseMm, goingMm, widthMm, depthMm}}`, applied in `expandSequence` after the step's
own sizes (not marked as own): a step's going from its tread's depth, its width from its length, a landing's depth,
every element's rise from its finished rise. A winder zone measured so: its edges' numbers are where the finished
treads' NOSES meet the wall and the dusza line (`concreteWinderEdges`: each winder's nose line = its concrete front
edge moved forward by the nosing + its riser board, crossed with the zone's wall / dusza path; the concrete edge moved
by the miss, a few rounds, kept within the line) — its A / B stay measured on the walls. In such a zone the plan's edge
handles stand at the NOSES (`built.winderNoses`, `winderNose` — one rule for the conversion and the plan; the concrete
edge drawn dashed behind), so a drag sets exactly what the numbers mean.
The heights table's „beton” / „głęb.” show the derived concrete. Tests: `__tests__/finishedMeasure.test.js`.

## Glass clamps (user request 2026-11-05, as built)

Glass between posts (`railingInfill 'glass-posts'`): every pane carries its metal CLAMPS (`pane.clamps [{s, postFaceS,
z}]`, `balustradeModel.js paneClamps` — as the self-supporting `railingGlass.js clamps`): always on a post, at each edge
of the pane where a post stands, from the post's face (`glassGapMm` before the pane's edge) over the edge,
`glassClampsPerSide` spread evenly over the pane's height there; 3D a steel block each (30 grip × 60 × the pane + 16 —
picture sizes, as the self-supporting), plan a grey square per held edge, the quote's fixings = the clamps. Tests:
`__tests__/glassClamps.test.js`.

## The production order (user request 2026-11-05, as built)

„🏭 Zamówienie PDF” (`export/productionOrder.js`, printed by the shared `app/printHtml.js`): the blanks as the workshop
writes them, large type (16–21 pt). Per group a heading = the element + its edges in the workshop's words
(„Stopnie proste kr. R6 + kanał na LED + wpust pod podstopnicę 10 mm”; „fazka n”, „półwałek”, „kr. proste”) — the treads
and the trim „fajka” with a SECTION DRAWING of the profile (`profileRings`: the front edge, the LED channel, the riser's
groove / a carpet riser's tongue groove with their distances from the front; the trim's nose + board) —, then the lines
„grubość x szerokość x długość - typ - n szt.” (identical pieces counted together, their codes under the line; the type
L / P / CZ / PL — a riser takes its tread's). Groups: straight / starter / winder treads, landings, risers („Podstopnie
dąb — za stopnicą, wpust …” / „dywanowe, na obce pióro”), noses, trims, skirting — by the RUNNING METRE per section
(user decision 2026-11-23: „t x w - n mb”, the lengths of every piece / run summed and rounded up to 0,5 mb,
`byRunningMetre`; cutting the stepped pieces and fitting them is the installer's work; the harp's ceiling strips
likewise), cover stringers, posts (cap, grooves; ordered `orderPostMarginMm` longer — 100 mm ASSUMPTION, fitted to the
handrail and cut to length on site, the cut list's SL rows too), balusters (rounded up to 10 mm), handrails (wall handrails with their
brackets), loose tongues. The both-sides tread type is now „PL” (the workshop's word, was LP). Layout (user request
2026-11-05): two columns, the drawings half size (1.5 px/mm), the sizes 15 pt — the order on one or two A4 pages; the
section outlines run the profile bottom → top (a crossing outline reported and fixed). The workshop's names: the
trim „fajka” is „Nosek wyk.” (nosek wykończeniowy) on the order, the DXF and the cut list (code `NW-n`; the app and the
client's offer keep „fajka”); winders / starter steps noted once per group „kształt wg szablonów”; a box to tick off
in front of every line. Tests:
`__tests__/productionOrder.test.js`.

## The opening's trim „fajka”; the posts' tops (user request 2026-11-05, as built)

`openingTrimModel.js buildOpeningTrim` → `built.openingTrim.pieces` (the module's own, as the self-supporting
`openingTrimModel.js`): along the chosen edges of the ceiling opening (`openingTrimEnabled`, `openingTrimEdges[k]`;
`trimEdges` — never the stair's exit edge, the antresola nosing is there) a NOSE into the opening
(`openingTrimNoseWidthMm` 20 × `openingTrimNoseHeightMm`, null = the tread's thickness) and a BOARD on the slab
(`openingTrimBoardThicknessMm`, null = the top floor finish else 15; `openingTrimBoardDepthMm` 100), their top flush
with the finished floor; mitred at a corner with the next trimmed edge, square where it has none. Plan mode „▬ Fajka”
(a click on an opening edge = trim there or not — the first click switches the trim on, on that edge only), 3D (nose +
board), the plan, the quote (a board per edge from the board price list, labour „nosing”), the DXF / cut list
(`NW-n`). The decorative posts' tops (`POST_CAPS`): flat, pyramid, ball, `round` (turned — a lathe profile: collar,
neck, dome) and `none` (the shaft to the top). Tests: `__tests__/trimCaps.test.js`.
- The trim meets the ANTRESOLA NOSING at the exit corner (user report 2026-11-05): the exit edge counts as a trimmed
  neighbour with the nosing's own lines (its overhang `overMm`, its depth on the slab `onSlabMm` — `exitNosing[].edge`);
  both are cut on the corner's diagonal (through the crossings of their inner / outer lines — exactly 45° when the two
  overhangs are equal); a nosing ending short of the opening's corner along its line (≤ 200 mm — the opening wider than
  the stair by its side nosing) is carried on to it. By default (user decision 2026-11-05) the trim's nose reach and
  board depth are the nosing's (`openingTrimNoseWidthMm` / `openingTrimBoardDepthMm` null → `trimNoseWidthMm` = front
  nosing + riser board, `trimBoardDepthMm` = `exitNosingDepthMm`), so the corner cut is one straight 45° line; the panel's
  „Wymiary jak nosek antresoli (45°)” switches back to them, the sliders set own values. The trim model returns the nosing's mitred outline
  (`exitNosingOutlines`), the orchestrator puts it on the nosing (`mitred`, its length anew).
- The exit edge = an opening edge on the last back edge's line AND overlapping it (user report 2026-11-13: a U's opening
  edge over the lower flight lies on that line too and was taken for the exit — no trim could go there). A trimmed edge
  running straight on into the antresola nosing goes on to the nosing's end, butted square. Tests:
  `__tests__/railEditsAndTrim.test.js`.
- The 3D view's layers (bottom right, „Warstwy”, as the self-supporting HUD): concrete, treads (+ noses, trims),
  risers, skirting / cover stringers, balustrade, LED, walls, slab, the linked floor — view state only, remembered in
  this browser (`stair3d.claddingLayers`); the presentation's own slab / walls switches on top.

## A wall's end part-way along a step (user request 2026-11-05, as built)

A wall entry's ends may sit inside a step: `fromOffsetMm` / `toOffsetMm` (mm from the `from` step's start / the `to`
step's end, + = on up the flight). `surroundingsModel.js resolveWalls` (built once per build, `cfg.wallIndex`) places
every wall along its side in mm (`sA`, `sB` in the flight's frame) and `spansOf(element, edge)` splits an edge where a
wall ends; the treads' side edges are split (`splitEdgesByWalls` — the side nosing on the free part only, a jog at the
wall's end), the side runs' pieces too (`cutStart` / `cutEnd`: no riser piece / exit piece of the stepped skirting
there, the raked one starts at the tread's top), the full walls per stretch. Edits: drag a wall's end on the plan
(mode „▥ Ściany”, `wallEdits.js wallEnds` / `sideSAt` / `moveWallEnd` — snapped to the steps' edges within 12 px,
else 10 mm, the ends never crossing) or type the offsets in the list. Tests: `__tests__/wallEnds.test.js`.

## The riser boards' fitting; edge channels (user request 2026-11-05, as built)

The self-supporting mechanism (`riserSolver.js` / `treadSolver.js buildNotch`): `riserMount`
- `'behind'` (default): the riser stands BEHIND the tread below — that tread's edge on the next element's front edge
  (`onFrontOf`) / the last tread's back edge at the slab recedes by the riser's thickness (it ends at the riser's face),
  the riser goes down to its underside (the concrete; the first one on the raw floor, z = 0 — the floor finish laid
  against it) and UP `riserTopOverlapMm` (10, as the self-supporting) into a groove in the tread above's underside —
  `tread.grooves [{depthMm, strip = the riser's footprint}]` (the exit riser into the antresola nosing's); the DXF
  draws the groove on layer NOTCH and notes „wpust pod podstopnice n mm (spod)”; the nosing in front keeps its full
  thickness;
- `'carpet'` (dywanowa): BETWEEN the treads — on the tread below (which runs on under it) up to the tread above's
  underside, as thick as a tread (`riserThicknessOf`), on LOOSE TONGUES top and bottom (`riser.tongues = 2`): the DXF
  notes the tongue grooves on both treads, the cut list `OP-nn` × 2 (as long as the riser), the quote „Obce pióro” per mb
  (`looseTonguePerMb`, 15 zł).
The skirting's riser faces and the LED under the noses use the same thickness. The slab's opening runs to the slab's
edge (the exit riser's footprint included — the last tread now ends in front of it). The quote's option „Kanały i
obróbka krawędzi” (`edgeChannels`, a checkbox in „Cennik”): `edgeChannelsPerTread` (25 zł) per tread (landings not
counted), a material line. Tests: `__tests__/risers.test.js`.

## The wall editor — walls on some steps (user request 2026-11-05, as built)

„w 3 biegu pierwszy stopień jest ściana tylko z prawej, na kolejnych 4 po obu stronach, ściana tylko od płyty schodów w
górę”. `config.wallList` (null = the older per-flight `walls`, read as one entry per side): `[{id, flight, side, type,
heightAboveMm?, from, to}]`, `from` / `to` element indices (null = the side's start / end), a later entry wins where
two overlap. Types (`WALL_TYPES`): `full` (floor → slab), `low` (floor → `heightAboveMm` over the noses, 0 = slab),
`above` (NEW — from the stair's concrete: its bottom along the soffit, nothing under the flight → the slab / a height
over the noses), `under` (under the flight's edge → the soffit, the side above open); the walls between flights set
apart are list entries too (`withGapWalls` → `config.gapWalls`, before the user's own). `surroundingsModel.js wallsOf`
/ `wallOn(key, config, index)` / `edgeHasWall` resolve them PER ELEMENT; `sideRuns.js buildSideRuns` splits a side
into stretches under one wall (`run.wall`, `run.walled`, `run.seg`, `run.id` — the first stretch keeps the side's old
id `<flight>-<side>`, the next `-s<k>`), so the skirting / wall handrail go along the walled stretches and the cover
stringer / balustrade along the open ones (the panel's checkboxes are per side, enabled where it has such a stretch),
the side nosings / tread types follow per step. `built.sideRuns`, `built.gapWalls` for the panel / plan. Edits
(`wallEdits.js`): the list in „Ściany przy biegach” (flight, side, type, from / to step numbers as on the plan, height;
„+ Dodaj ścianę”) and the plan mode „▥ Ściany” (every step's side a clickable line coloured by its wall's type —
`wallCells`; a click = `toggleWallCell`: out of its wall (shortened / split) or the neighbouring wall grown onto it,
else a new one of the type chosen „z planu”; right click = the wall's next type). Tests: `__tests__/wallList.test.js`.

## The skirting at a turn's wall corner (user request 2026-11-05, as built)

`finishModel.js buildFinishBoards`: two skirted runs where one ends at the point the next starts (a wall's end on the
other wall's line — the outer corner of a landing turn, the wall corner inside a winder zone, both corners of a U) are
JOINED: `cornerCuts` gives each board's end there `corners.end` / `corners.start` `{s, k, angleDeg}` — the end cut
through the board's thickness so the two meet on the corner's bisector (k = (1 − nA·nB) / (dA·nB) for the ending
board, (1 − nA·nB) / (dB·nA) for the starting one: −1 / +1 at a 90° inside corner = 45°; > 0 an outside corner); walls in
line are not cut. The run going on at the same height starts like a landing (no vertical piece / raked bottom from its
top — `joinedStart`). The renderer shears the end's vertices by k × their depth from the wall's face
(`planeBoardGeometry`), the plan draws the cut footprint, the DXF notes „narożnik: koniec cięty 45° przez grubość
(wewnętrzny / zewnętrzny)” on the board / the piece at the corner. Tests: `__tests__/cornerType.test.js`.

## The tread's type L / P / CZ (user request 2026-11-05, as built)

Every tread / landing gets `sideType` from its side nosings (`claddingModel.js treadSideType`, `TREAD_SIDE_TYPES`):
L = nosed on the left (walking up), P = on the right, CZ (czołowy) = between walls — no side nosing, PL = both sides
free. Automatic from the walls and the panel's „Nosek boczny z lewej / prawej”; the step editor's „Typ stopnia (nosek
boczny)” sets it per tread (auto / L / P / CZ / PL = the own `nosingLeft` / `nosingRight`). Shown on the plan (under
the number), in the heights table (column „typ”), in the quote's tread names, the DXF / cut list (name „Stopień n P” +
a note). Tests: `__tests__/cornerType.test.js`.

## The wall handrail (user request 2026-11-05, as built)

`wallRails[flight][side]` (the column „poręcz przyścienna” in „Listwy, wangi obiciowe, balustrada” — only on a walled
side, the balustrade only on an open one) → `balustradeModel.js wallRail` → `built.balustrade.wallRails[]` `{id
'wall-rail-<flight>-<side>', key, handrail [{x, y, z}] (its centre line), brackets [{s, wall, rail, z}], lengthMm,
treadCount, outward}`. Its top `wallRailHeightMm` (900, DO WERYFIKACJI) over every nose, level over a landing (the
balustrade's own rule, `topOver`); its axis `wallRailClearanceMm` (50, the self-supporting
`railingWallRailClearanceMm`) + half the handrail's width off the wall's face (= the concrete's side edge), the whole
side long; `wallRailReturn` turns both ends into the wall. Brackets evenly ≤ `wallRailBracketSpacingMm` (1000, as the
self-supporting) apart, the outer ones `wallRailBracketEndMm` (150, ASSUMPTION) in from the ends, at least two. A wall
„above the steps” lower than the handrail + 50 mm carries none — WARNING `CLAD-WALL-RAIL-LOW`. 3D (the handrail, each
bracket an arm + stub + wall plate, in the `Railing` group), plan (the line + a tick per bracket), LED under the handrail
(`ledHandrailEnabled`), the quote („Poręcz przyścienna” per mb — `railing-handrail` —, „Uchwyty” per piece —
`railing-wall-bracket` — from the shared list, labour `wall-rail` per mb). Folder „Poręcz przyścienna”. Tests:
`__tests__/wallRail.test.js`.
- One by one (user request 2026-11-13: „generują się jak chcą”): `wallRailEdits[run id]` (`sideRuns.js` — every walled
  stretch) `{on, fromMm, toMm, heightMm, return}` — absent = the flight side's switch / the folder's settings
  (`wallRailEditOf`); `fromMm` / `toMm` cut it back from its start / end (kept ≥ `WALL_RAIL_MIN_MM` 200), the brackets
  spread anew over what is left. A walled stretch without one → `wallRailSpots`. Edited in the list „Poręcze
  przyścienne” under the sides table (on, od pocz. −, od końca −, wys., końce) and on the plan in „▮ Słupy”: the rail's end
  circles dragged along the wall (snapped to the steps' edges within 12 px, else 10 mm), a click on the rail = none
  there, on the dashed walled stretch = one there. Tests: `__tests__/railEditsAndTrim.test.js`.

## The presentation mode (user request 2026-11-05, as built)

„🎬 Prezentacja” (toolbar, `app/claddingApp.js setPresentation`): the 3D only (the bar, the panels and the plan's modes
hidden — `.clad-app.clad-present`), no grid / axes, the ground and its shadow as the self-supporting presentation, the
slab hidden and the walls shown by default (toggles „Strop” / „Ściany” on the floating bar — in the presentation THEY
decide, whatever the 3D view's layers say: `claddingRenderer.js roomPartVisible`, user report 2026-12-07; the slab is
drawn only with „Pokaż strop z otworem” on), the stair framed again
without the room; Esc or „✕ Zakończ” goes back to the view before. The company logo through the SHARED
`app/presentation.js createPresentationLogo` (read-only — the same logo, corner and size as the self-supporting one,
remembered in this browser under `stair3d.presentationLogo`; „Logo…”, corner, size, „✕ logo”); „📷 Zapisz zdjęcie” =
the shared `savePresentationSnapshot` (the scene at 2× + the logo, PNG named after the project). View state only — not
the config, not in undo. The isolation list gains `app/presentation.js` and `scene/presentationImage.js`.

## The model 3D for the client (user request 2026-11-05, as built)

„Oferta” tab → „📦 Model 3D dla klienta”: HTML (one self-contained file — the self-supporting client's viewer with its
views, „Ściany i strop”, tape measure, the logo and the stair's facts), GLB (Windows / Android / any 3D program), USDZ
(iPhone / iPad, AR). `export/clientModel.js claddingClientScene` renders the stair (concrete, cladding, balustrade,
LED) and hands the walls + slab (`Room`) as the viewer's 'room' layer to the SHARED `export/clientModelExport.js`
(read-only: `buildClientScene`, `sceneToGLB` / `sceneToUSDZ`, `clientViewerHTML`) with the viewer bundle
`virtual:client-viewer-runtime`; `claddingClientFacts` = the offer's stair facts without „Montaż”. A linked floor is
not included. Never the project, its parameters or prices. The isolation list gains `export/clientModelExport.js` and
the package `virtual:client-viewer-runtime`. Tests: `__tests__/clientModel.test.js`.

## Tape measures (user request 2026-11-05, as built)

View tools only — never the config, the project or an export. Plan: mode „📏 Miarka” (claddingApp.js `planMode
'measure'`): a click = the start, a second = the end, each snapped by the SHARED `plan2d/planMeasure.js
snapMeasurePoint` within 10 px to `claddingPlanRenderer.js claddingMeasureRefs` (the concrete's / treads' / risers' /
the antresola nosing's / walls' corners, the opening's corners, the finishing boards' and side walls' ends, the posts,
the handrails' points, the winder zones' corners), else whole mm; drawn by the plan renderer (`measures`,
`measureDraft`, screen-constant text — `mmPerPx`) with `planMeasureText` (length, Δx, Δy); right click = remove the
last, Esc = cancel the one being drawn; leaving the mode clears them. 3D: „📏 Miarka” / „Wyczyść” bottom left of the
3D view (also in the presentation) = the SHARED `scene/measureTool.js createMeasureTool` (snap to a corner / edge of
the face hit — `viewer/measure3d.js`, the client's viewer's rule): distance, height difference, horizontal; Esc turns
it off. The isolation list gains `plan2d/planMeasure.js`, `scene/measureTool.js`, `viewer/measure3d.js`. Tests:
`__tests__/measure.test.js`.

„🧍 Postać 180 cm” (user request 2026-12-29) beside the 3D „📏 Miarka” = the SHARED `scene/personTool.js` (a figure for
the scale, its rules in [MEASURE_TOOLS.md](MEASURE_TOOLS.md)); on the isolation list.

## Export (user request 2026-11-04, as built 2026-11-05)

Toolbar „⬇ DXF 1:1”, „⬇ DAE”, „⬇ OBJ” (files named after the project).
- DXF (`export/claddingDxf.js buildCladdingDXF`, the module's own small R12 writer — ASCII, mm, no diacritics; the
  self-supporting `dxfExport.js` is built round that engine's models and is not used): every cladding piece FLAT 1:1 on
  one sheet, in rows — treads and noses (a tread in its own frame: grain along x = its longest front edge, the front at
  the bottom; a floor-board landing only its nosing piece), landings, risers (length × height; a starter's bent riser
  developed), skirting boards and cover stringers (their polygon in their own vertical plane), glass panes. Layers
  `OUTLINE`, `PROFILE` (a profiled tread's milled edges — the front and the nosed sides, `tread.exposed`), `TEXT` (code,
  name, size, thickness, notes: profile, starter, winder). Codes (`claddingPieces`): `ST-nn` tread, `PD-nn` landing
  (`PD-nnN` its nosing), `PS-nn` riser (`PS-nna/b…` a winder's panels, `PS-G` the exit riser), `NA` antresola nosing,
  `LS-<flight><L|P>` skirting, `WO-<flight><L|P>` cover stringer, `SZ-n` pane. Nothing to draw → `null`.
- Cut list „⬇ Formatki CSV” (`export/cutList.js buildCutList` / `cutListToCSV`, user request 2026-11-05): one row per
  piece of the DXF (same codes, Polish names — the DXF writes them in ASCII) at its blank size + thickness + the wood
  (`boardPricing.species` / `cls`) / „szkło VSG”, then a floor-board landing's OSB / boards in m² (`PD-nn-OSB`,
  `PD-nn-DP`), the balustrade's wood per section (`PR-n` handrail by its developed length, `TR-n` balusters — the
  longest —, `SL-n` posts with the cap) and the wall handrails (`PR-n`, brackets in the notes). For Excel in Polish:
  `;`, a decimal comma, UTF-8 with a BOM, CRLF (the self-supporting takeoff CSV has English headers and its own items —
  not used).
- DAE / OBJ: the module's OWN small writers (`export/claddingMeshExport.js buildCladdingDAE` / `buildCladdingOBJ`,
  pure text) — the shared `export/daeExporter.js` / `objExporter.js` have the self-supporting categories built in (an
  unknown group falls into „Stopnie”), so the concrete could not be a group of its own there (user request
  2026-11-05). `claddingExportRoot(root, {concrete = true})`: every visible mesh with its world transform baked into
  a copy of its geometry, one group per category (`EXPORT_GROUPS`): „Stopnie” (treads, landings, noses),
  „Podstopnice”, „Listwy_i_wangi” (skirting, cover stringers), „Balustrada”, „Beton” (the concrete steps / landings,
  the starter blocks). The room, the LED strips and a linked floor are not exported. DAE: COLLADA 1.4.1, mm declared,
  Y up, a colour per material (glass with its transparency); OBJ: mm (set on import). Only
  `export/downloadTextFile.js` is shared. The isolation test lets `*MeshExport.js` use Three.js (it works on the
  rendered scene, like a renderer).
- Tests: `__tests__/export.test.js`.

## Open questions

1. (answered 2026-11-04) Winder edges are measured from the wall corner and the dusza corner; the uneven-rise
   tolerance is 5 mm.
2. Labour rates (the user types them; the item list can grow with own items).

## The walking line on the plan (user report 2026-11-06, fixed)

It was a broken line through the middle of every element (a 90° corner on a landing, a zigzag through the winders'
centroids). `walkingLine.js` (pure): straight along each flight's axis (the elements' middles), through a winder zone
along that zone's own walkline (the arc its winders were laid out on), on a landing the corner where the axes in and
out meet (a 180° landing: one point on each axis level with its middle), then every corner rounded by a tangent arc
(tangent points ≤ half of each segment, radius ≤ 600 mm, chords of 5°). The plan's red line with its arrow
(`claddingPlanRenderer.js`) draws it — also in the offer's plan. Test: `__tests__/walkingLine.test.js` (no bend over 6°
for an L on a landing / on winders, a U on one / two landings — 90° / 62° / 88° / 90° on the old line).

## Full walls in one piece (user report 2026-11-06, fixed)

A full wall was a box per step (`buildWalls`: one prism per walled edge stretch) — in 3D a row of see-through blocks
with seams and overlaps, a gap at a turn's corner; it also confused the AI render. Now the walled stretches are
chained end to end (`surroundingsModel.js joinWallSegments`: shared end points, a stretch walked backwards turned round,
never across walls facing each other) and each chain is ONE wall (`wallOutline`: the face line with the collinear
joints dropped, offset `wallThicknessMm` outward, the corners mitred — the outer corner filled), floor to slab;
`segments` keeps the stretches ({key, a, b}) for whatever needs to know which flight / side a part walls. Plan, 3D,
the tape measure's snap read the outline as before. Tests: `surroundings.test.js` (one wall round an L landing, the
corner (−120, 1660) filled), `wallList.test.js` (a whole side = one wall of 5 stretches, 4 points).

The walls that are not full ones (to a height over the noses / above the steps / under the flight — `sideWallsModel.js`)
are joined the same way (user request 2026-11-06): `joinSideWalls` chains the pieces of one kind meeting end to end
(round a turn, or on through a straight landing; never two walls facing each other) into `built.sideWallBodies` — the
face line in plan with `cs` along it, the extrusion direction per segment, the back line mitred (outward beside the
stair, inward under it), the bottom / top lines in (cs, z) joined (at a joint the lower bottom and the higher top). The
pieces keep their own polygons (plan, measure) and get `bodyId`; the 3D draws each body as one folded wall
(`claddingRenderer.js foldedWallGeometry`: one strip per straight segment so no triangle spans a corner, the outline's
edges closed, no inner faces). Test: `sideWalls.test.js` (low / above / under on both flights of the L: one body, the
corner at (−120, 2990) / (120, 2750), one mesh).

## A U landing's nosing; the grain on landings (user report 2026-11-06, fixed)

A U landing got no front nosing (nor did its floor-board nosing piece): `claddingModel.js onFrontOf` — "a riser of the
next element stands behind this edge" — tested only that the edge lay on the LINE of the next element's front edge;
a U landing's front lies on the line of the return flight's first front edge without touching it, so it was cut back
by the riser's thickness instead of nosed. It now also needs the two to overlap (> 1 mm). The grain: a tread / a landing
along its front (as the joiners lay it); a landing clearly deeper than it is wide along the front (> 10 %) along its
depth — the boards (~2.5 m) lengthwise; a floor-board landing's boards along the same grain (they were turned across
in the 3D), its nosing piece along the front (`tread.nosingGrain`, also its DXF piece). The production blank's
length / depth follow the grain. Test: `__tests__/landingNosing.test.js`.

A U landing's side on the return flight's line (user report 2026-11-06, fixed): `surroundingsModel.js edgeWallKey`
gave it the INCOMING flight's other side (its inner one, by the gap) — a wall along the return flight stopped at the
landing, and a wall on flight A's inner side appeared on the landing's far edge. It is now the return flight's outer
side (after a left U its right, after a right U its left) — walls, side nosings, skirting / cover stringers and the
balustrade read the same key. Test: `__tests__/landingNosing.test.js`.

The skirting on a U stair (user report 2026-11-06, fixed): (1) the landing's long BACK edge (the end wall) got no
skirting — it belongs to the incoming flight's outer side, but a run measures along its flight and that edge is square
to it (zero length). `sideRuns.js` now gives such an edge its own run (`<flight>-<side>-end`) in its own frame along it,
walking from the incoming flight's corner to the return flight's (r = the side's outward direction, f = r turned
back); the wall index's spans are measured from their end points in the run's own frame. (2) A U landing's far side
was skipped as "the side the next flight leaves from" — `concreteModel.js exitSide` is now set for 90° turns only (a U
leaves through its front's covered part), so that side gets its skirting / side nosing / cover stringer. (3) The
incoming flight's board ended in the end wall at the corner (no board there to meet, no corner cut) — now it meets the
end board and both are cut (`cornerCuts`). The same runs give the balustrade and the cover stringers along an open U
end. Test: `__tests__/uSkirting.test.js` (both turns, raked / stepped: the end board corner to corner on the wall's
face, cut at both corners, the return flight's board from the back corner, no part in a wall).

Two follow-ups (user report 2026-11-06): (1) the skirting looked washed out and flickering in the wall — every board
built by `claddingRenderer.js planeBoardGeometry` (skirting, cover stringers, side walls) on a mirrored basis came out
inside out, and the appearance's materials are one-sided, so the board's BACK face showed, in the wall's plane
(z-fighting under the see-through wall). The winding is now turned back on a mirrored basis (`flipWinding`). (2) A
wall handrail appeared along the U's end wall: the end run shares the incoming flight's side key, so a handrail /
balustrade set for that side followed it — `balustradeModel.js` now skips the end runs (the skirting, cover stringer,
the walls that are not full ones and the LED in the skirting still follow them). Tests in `__tests__/uSkirting.test.js`
(a positive signed volume of every board mesh; no wall handrail along a U end).

## The whole price list file with the labour (user report 2026-11-07, fixed)

„💾 Zapisz cały cennik” wrote the shared file (`takeoff/priceListFile.js`: price list, waste, board pricing) — the
module's labour rates and its own prices were lost. The module now adds its own block `cladding` to that file
(`quote/labour.js claddingPricesOf`: every labour item's rate, the user's own items whole, the lump-sum switches, the
floor-board / OSB / skirting / loose-tongue / edge-channel prices; not the job's choices — installation, edge channels
on / off) and „📂 Wczytaj cały cennik” applies it (`applyCladdingPrices`, sanitized); a self-supporting file (no block)
leaves the labour as it is, a concrete PROJECT file gives its whole quote's prices. The shared reader / writer is
unchanged (the self-supporting side ignores the block). Test: `__tests__/priceListFile.test.js`.

## The omega handrail (user request 2026-12-23, as built)

As the self-supporting one (RAILING_MODEL.md „Poręcz omega”), the section from the shared `geometry/omegaHandrail.js` (added
to the module's allowed shared list — pure numbers). `handrailShape` 'rect' | 'omega' („Poręcz: kształt” in „Balustrada i
słupy” — the omega sets `handrailWidthMm` / `HeightMm` to 60 / 60). `balustradeModel.js plainHandrailProfile` →
`handrailProfile.kind 'omega'` of the sections and of the wall handrails; a Socha balustrade keeps its own profile (its wall
handrails stay plain). 3D by `profiledRailPiece` (`smooth`); priced as any handrail, the line's sizes, the cut list, the
offer's „Balustrada” row and the production order (with the section drawn — `omegaSVG`) name it.

## The Socha balustrade (user request 2026-11-24, as built)

As the self-supporting one (RAILING_MODEL.md „Balustrada Socha”), the shapes from the shared `geometry/sochaStyle.js`
(added to the module's allowed shared list — pure numbers). `railingStyle` 'standard' | 'socha' („Typ balustrady” in
„Balustrada i słupy” — sets `handrailWidthMm` / `HeightMm` to 60 / 70), `sochaBaseHeightMm` / `sochaBaseExtraMm` /
`sochaTopHeightMm` / `sochaBottomWidthMm`, a post's own type `railingPostOverrides[id].style` (its editor in „▮ Słupy”).
The post model `style` (+ `socha` sizes), the section `handrailProfile` {kind 'socha' | 'rect', …}. 3D: `claddingRenderer.js
sochaPost` (a mitred post stays the plain mitred shaft), the handrail by `profiledRailPiece` (any outline, square /
plumb / mitre ends). Quote: „Poręcz Socha” at `railing-handrail-socha` per mb, „Słupy Socha” at `railing-post-socha` per
piece (the plain ones still from the post table). The cut list / production order name them („Słupy Socha”, the
profile). The offer's „Balustrada” row says „typ Socha”.

## Metal balusters with a loop (user request 2026-11-23, as built)

A balustrade infill `railingInfill: 'metal-loop'` („tralki metalowe z oczkiem”, the user's picture): a square steel tube
`loopTubeMm` (10) in the balusters' places (`balustersPerTread` on a flight, ≤ `railingMaxClearMm` on a landing /
the antresola), from the tread / the floor up under the handrail; along the section every SECOND one has an elongated
loop in the middle of its height — a stadium (two straights, two half circles) `loopWidthMm` (70) along the line ×
`loopHeightMm` (400) outer, in the balustrade's plane (`balustradeModel.js metalBaluster`; one too short keeps
60 mm of straight tube below and above, else it stays straight). Sizes ASSUMPTION. Posts and the wooden handrail as
with balusters (user decision). The section's `metalBalusters` (never in the wooden `balusters`): `{s, at, dir,
bottomZ, topZ, size, loop: {widthMm, heightMm, centreZ} | null, parts: [{points, closed}], lengthMm}` (centre lines,
the tube's developed length). Colour `loopColor` (LOOP_COLORS: czarny mat / grafit / biały / stal). 3D: one mesh per
baluster, a square prism per chord (`claddingRenderer.js metalBalusterMesh`); plan: the tube / the loop's width as a
dark stroke (`.metal-baluster`). Priced per piece, two prices of the module (`quote/labour.js`
`metalBalusterPerPiece` / `metalLoopBalusterPerPiece`, in the price-list file block): lines „Tralki metalowe proste” /
„… z oczkiem” per section. Not joinery: not in the cut list / production order / DXF. Per side / the antresola like
every infill (the sides table).

## The harp (user request 2026-11-18, as built)

A balustrade infill `railingInfill: 'harp'` („harfa (od stopni do sufitu)”, `balustradeModel.js harpOf`), on the
flights' open sides and on the antresola (user decisions 2026-11-18): rods from the treads up to the ceiling — under the
slab to its soffit (`slab.bottomZ`), in the opening (the rod's plan spot inside `slab.opening`) to the upper floor's
ceiling (`slab.finishTopZ + harpCeilingAboveFloorMm`, 2600 ASSUMPTION); the antresola's from the floor above to that
ceiling. Metal tubes (`harpMaterial: 'tube'`, Ø `harpTubeDiameterMm` 20) or wooden balusters (`'wood'`, the balusters'
`balusterShape` / `balusterSizeMm`). Evenly along the line, the clear gap ≤ `harpMaxClearMm` (100), an open line's outer
rods `harpEndMm` (50) in from its ends, a closed loop round without a repeated rod. `harpMount`: `top` (from the
tread's top / the floor, the line `railingInsetMm` in like the balusters) or `side` (beside the stair's side face /
hanging on the slab's edge, `harpSideStandoffMm` off it, the foot `harpSideBelowMm` below the concrete's top, ONE
bracket per rod half way there). No posts, no handrail (user decision). `harpStrip` = a mounting strip
`harpStripThicknessMm` × `harpStripWidthMm` (20 × 100) on the ceiling the rods reach (the rods end under it), one piece
per run of rods under the same ceiling, 50 mm past the outer rods. The section's `harp {material, mount, sizeMm, shape,
rods[{s, at, bottomZ, topZ, lengthMm, ceiling 'soffit'|'upper'}], brackets[{at, face, z}], strips[{points, z,
lengthMm}], rodsLengthMm, stripLengthMm}`; `handrail`, `posts`, `balusters` empty. Read by the 3D (`HarpRod` metal /
wood, `HarpBracket`, `HarpStrip` in the `Railing` group), the plan (dots, bracket ticks, a light band for the strip; no
post line in „▮ Słupy”), the quote (the rods per mb — `harpTubePerMb` / `harpBalusterPerMb` —, brackets per piece —
`harpBracketPerPiece` —, the strip per mb — `harpStripPerMb`; the module's own prices, in the whole price list file;
labour `railing-harp` per rod), the cut list (`RH-` tubes / `TR-` wooden, `LM-` strips), the production order (the
wooden rods, the strips) and the offer's „Balustrada” row. Panel: „Balustrada i słupy” → „Harfa”; the prices under
„Harfa” in Kosztorys. Test: `__tests__/harp.test.js`.

**Square tubes with loops** (user request 2026-12-08 — „tralki jak te z balustrady z oczkiem”): `harpMaterial:
'metal-loop'` — the rods are the metal-loop infill's tubes (`loopTubeMm` square, colour `loopColor`), every second rod
along the line with its loop `loopWidthMm` × `loopHeightMm` (`metalBaluster`, the same shape), the loop's centre
`harpLoopCentreMm` (450, ASSUMPTION) above the tread / the floor at the rod — so the loops follow the pitch — kept
60 mm off the rod's ends. A rod gets `dir`, `parts`, `loop` and its DEVELOPED `lengthMm`; `harp.loops` = how many.
3D: the metal baluster's mesh (`HarpRod`), plan: a loop rod as its loop's width, quote: the tube per mb
(`harpLoopTubePerMb`) + each loop an extra per piece (`harpLoopPerPiece`; both in the whole price list file), cut list
`RH-` „Rurki harfy z oczkiem”. Not joinery (not in the production order).

**Per side: the infill and the steps** (user request 2026-11-18 — a harp on flight 1, balusters on flight 2, a harp on the
antresola; a harp only along some steps): `railingInfill` is the DEFAULT; `railingInfillSides[flight][side]` and
`railingAntresolaInfill` override it (`schema.js railingInfillOf` — also `surroundingsModel.js edgeHasSideGlass`), and
`railingRangeSides[flight][side] = [{from?, to?}, …]` (step numbers as on the plan, a landing too; `railingRangesOf`;
an older single `{from?, to?}` is read as a list of one) keeps a side's balustrade to those steps — SEVERAL pieces per
side (user report 2026-11-23: a straight flight with a landing in it is one flight, one side — 1–9, then 11 to the end),
each its own section (`railing-<run>` for the first, `…-r2`, `…-r3` after; the run's pieces filtered — `buildBalustrade`;
posts by hand keep their s). „+ odcinek” ends the last open piece before the first landing after its start and starts
the new one past it (no landing: half way). Each line
is built and solved with its own copy of the config (`withInfill`), so every consumer reads `section.infill` / `harp`.
Panel: the sides table's „balustrada” cell — per side the switch, the infill („jak domyślne (…)” or its own) and „stopnie
od–do” (the side's first / last number as the placeholders); „Antresola: wypełnienie” in „Balustrada i słupy”. The
offer's „Balustrada” row lists each section with its infill when they differ. Tests: `__tests__/harp.test.js`.

**One post's own edits** (user request 2026-11-23, as the self-supporting Inspektor): `railingPostOverrides[post id] =
{sizeMm?, aboveMm?, cap?}` — its section (an end post keeps its OUTER face at the line's end, the handrail starts / stops
at its own face, balusters / glass / clamps keep clear of its own size), its top over the handrail's top (0 = flush,
„Równo z poręczą” also takes the cap off), its cap; the post model carries `size` / `aboveMm` / `cap` / `edited`. In
„▮ Słupy” a click on a post selects it (its editor in the „Pomiar” tab: przekrój, nad poręczą, czapka, „Jak wszystkie
słupy”, „Usuń słup”), a right-click removes it. The quote / cut list group the posts by size. Tests:
`__tests__/railingPostOverrides.test.js`.

**The handrail running into the post** (user request 2026-11-23, the user's picture): `postHandrailJoint` 'none' |
'start' (a flight's first post) | 'both' (first and last) — the default (folder „Balustrada i słupy”, „Poręcz przechodzi
w słup (na skos)”), a post's own `mitre` (its editor) over it; only a stairs line's `:start` / `:end` post. Such a post
takes the handrail's width (unless it has its own size), no cap / grooves; the handrail runs on to the post's OUTER face
and both are cut along ONE plane — through the handrail's top edge on the outer face and its bottom edge on the inner
face (the rendered beam's top / bottom: centre ± height / 2 / cos(pitch)), across the line: `section.cuts.start|end =
{point, normal}` (the renderer's `railPiece` slides the end's corners along the axis onto it) and `post.mitre = {end,
polygon (s from the outer face, z), dir, normal, origin, thicknessMm}` (`planeBoardGeometry`), `post.topZ` = the outer
corner.

**The opening's exit edge — one rule** (user report 2026-11-18, fixed): the antresola still took every opening edge on
the last back edge's LINE for the exit (the trim's rule was fixed 2026-11-13), so a U's edge over the lower flight never
got its balustrade though the plan showed it on. Now `openingEdges.js exitEdgeTest` (on the line AND overlapping it) is
read by the trim (`trimEdges`), the antresola (`antresolaLines`) and the plan's opening editor (the exit edge grey,
dashed, „Wyjście ze schodów”). Test: `__tests__/harp.test.js`.

**The last post on the floor** (user request 2026-11-18 — as built in reality): `railingEndOnFloorSides[flight][side]`
(the sides table: „ostatni słup na podłodze”, offered on a side whose balustrade reaches the stair's exit — its last
piece the last element, not a landing). `stairLine(run, config, onFloor)`: the line runs on past the exit edge to the
end post's centre `endPostOnFloorMm` (`railingEndOnFloorMm`, else half the antresola nosing `exitNosingDepthMm` / 2, at
least half the post — never over the opening) + half the post; the ground there is the finished floor above
(`rawSlabTopZ + floorFinishTopMm` — the nosing's top), the side face the raw slab's top; the handrail's top runs on the
pitch to the exit edge at the floor + `railingHeightMm` (the floor's „nose”) and level to the post; the stretch past
the edge is a flat (balusters evenly, a harp's rods on the floor). Panel: „Słup na podłodze: oś za krawędzią wyjścia”
in „Balustrada i słupy”. Not done: the antresola's own end post beside it is not merged with it. Test:
`__tests__/harp.test.js`.
