# stair3d

A parametric staircase designer for a timber-stair workshop (Polish UI): plan 2D + 3D, validation against Polish
regulations, structural pre-check, material takeoff and pricing, client offer (PDF), 1:1 DXF production drawings.

This file describes the CURRENT state. How it got here — every stage, bug, user decision, measured number and
superseded approach — is in [docs/HISTORY.md](docs/HISTORY.md) (the former CLAUDE.md, verbatim). Read the relevant
part of it before changing an area with a long history (stringer profile, winders, joints).

## Read first

- [.claude/RULES.md](.claude/RULES.md) — mandatory architecture and geometry rules (model → solver → renderer, pure
  solvers, no mesh patching, one place per geometric rule, regression test per geometry bug, schema versions).
- [docs/rules/TECHNICAL_RULES_CATALOGUE.md](docs/rules/TECHNICAL_RULES_CATALOGUE.md) + [src/rules/README.md](src/rules/README.md)
  — the knowledge base (legal / industry / manufacturing / software-choice rules with sources and status). Every
  number in a rule, check or default must be traceable to it or marked `DO WERYFIKACJI` / `ASSUMPTION`.
- [docs/rules/PROFILES.md](docs/rules/PROFILES.md) — design profiles (`config.designProfileId`, four rule layers).
- [docs/model/STAIRCASE_DATA_MODEL.md](docs/model/STAIRCASE_DATA_MODEL.md) — coordinate system, `frontEdge`/`backEdge`,
  the `Nominal → Override → Final` edge model, object model, JSON schemas. Consult before touching `config/schema.js`,
  `planLayout.js` or any solver.
- [docs/architecture/](docs/architecture/) — one document per area (listed in each section below).
  [CONSOLIDATION.md](docs/architecture/CONSOLIDATION.md) explains which duplicates were merged and which were kept apart on
  purpose; [STAIR_SOFTWARE_BENCHMARK.md](docs/architecture/STAIR_SOFTWARE_BENCHMARK.md) compares professional software.

## Working on this project

- Tests: `npm test` (= `node --test --test-concurrency=2 "src/**/*.test.js"`; full concurrency runs out of memory on
  the dev machine). Build: `npx vite build`. Dev server: `.claude/launch.json` "schody3d-dev",
  http://localhost:5173/stair3d/.
- Every geometry/behaviour fix gets a regression test that is **confirmed to fail on the old code**.
- After a change: tests + build, a browser check when the change is visible, then update this file (current state)
  and the matching `docs/architecture/*.md`; append nothing historical here — history goes to docs/HISTORY.md only if
  it is worth keeping.
- No new dependencies. Commit/push only after the user agrees. The user is Polish: answers in Polish; code comments
  and docs in English (older comments are partly Polish).

## Pipeline and layers

`config` (+ override layers) → `geometry/planLayout.js` (2D plan) → solvers (`treadSolver`, `riserSolver`,
`stringerSolver` → `stringerConstructionGeometry` → `stringerProfileSolver`, `postSolver`, `railingSolver`,
`jointSolver`, `cantileverModel`, `metalStructureModel`) → plain-data models → renderers (`*Renderer.js`, Three.js) / plan 2D SVG / validation /
structural check / takeoff / DXF / offer.

- `geometry/buildStaircase.js` is the only orchestrator: it applies the stairwell fit, builds every model once and
  returns them all (`fullConfig`, `derived`, `planLayout`, `treadModels`, `riserModels`, `stringerModels`,
  `stringerConstruction`, `postModels`/`allPostModels`, `railingModel`, `joints`, `cantilever`, `metalStructure`, `ceilingFit`,
  `stairwellFit`, …). Every consumer reads those — no second geometry solve anywhere.
- No `*Solver.js`/`*Model.js` imports `three`; no renderer calls `buildPlanLayout` or decides geometry (enforced by
  `geometry/__tests__/consolidationInvariants.test.js`).
- `main.js` `rebuild()`: config → `buildStaircase` → validation + structural report + takeoff (one gate) → panels.
  UI writes only `config` (or the separate presentation/takeoff/offer state), then calls `rebuild()`. `main.js` holds
  the app state and wires the panels; self-contained page features live in `src/app/` and get the current state
  through getters: `presentation.js` (company logo + "Zapisz zdjęcie"), `offerController.js` (the "Oferta" tab: offer
  settings, company data, print to PDF), `exports.js` (DXF / takeoff CSV-TXT / OBJ-DAE downloads,
  `projectFileBaseName`, the label sheet), `printHtml.js` (print-to-PDF through a hidden frame — the offer, the labels).

## Conventions

- **Plan frame**: mm, flight starts at the origin; L/U are built in a native right-turn frame and mirrored for a left
  turn (`planLayout.handedness` ±1; `inwardNormal(direction, side, handedness)` is THE "into the stair" direction).
  `rotate90CW` is the one transverse-direction definition.
- **Edges**: boundary i = front edge of tread i (0 = first front edge, N = last back edge), `[inner, outer]`.
  `frontEdge` = czoło (first contact walking up), `backEdge` = shared with the next tread (legacy `rearRiser`/
  `frontRiser` names are banned by a static test). `innerChain`/`outerChain` are the RAW stringer lines — never moved
  by any edit; stringers read only them.
- **Nominal/final**: `TreadModel.frontEdge = {nominal, final, overridden}`; the automatic housing recess counts as
  nominal (an unedited tread never reads "RĘCZNA").
- **Tolerances** (`geometry/tolerances.js`): `GEOMETRY_EPS` (mm), `COLLINEAR_EPS` (mm²), `INTERSECTION_EPS`
  (dimensionless). Primitives: `pathUtils.js` (`pointsEqual`, `normalizeVector`, `vecAdd` / `vecSub` / `vecScale` / `vecDot` — no module keeps its own copy, `signedPolygonArea`, `crossZ`,
  `segmentsProperlyIntersect`, cumulative distances), `polygonClip.js` (`clipToConvex`, `subtractConvex`,
  `pointInPolygon`, `cleanPolygon`), `rectUnion.js`, `nosingUtils.js` (two deliberately different outward normals),
  `util/format.js` (`escapeHtml`, `round2` — the one copy).
- **Diagnostics**: `diagnostics/diagnostic.js` — `{ruleId, severity ERROR|WARNING|INFO, elementType, elementId,
  parameter, value, expected, unit, message}`; Polish messages, structured data, no UI strings elsewhere.
- **A manual edit is kept and reported, never silently corrected** (profile points, radii, edges, posts). Severity of
  a finding caused by a hand edit is WARNING where an AUTO result would be an ERROR (user decision).

## Plan layout, winders, walkline — `geometry/planLayout.js`, `winderArc.js`

Docs: [WINDER_ARC_LAYOUT.md](docs/architecture/WINDER_ARC_LAYOUT.md).
- Types `straight` / `L` / `U` / `S`; turns `winder` or `landing`; U with two landings can be one big landing
  (`mergeLandings`). Landing depth `landingDepthMm` (null = the stair's width, the old square; user request 2026-11-02;
  `planLayout.js buildLandingLocal` `depthIn` on the first turn / `depthOut` on the second): deeper along the flight
  entering it, the exit flight stays at the OUTER side, the landing's free dusza edge is an inner chain (the inner wanga
  carries it, the corner post where the dusza turns); a U's big landing = 2 widths × depth, flights A / C unchanged.
  Flight widths: `stairWidth` = flight A, `stairWidthB` (L: the exit flight, U: between the turns) and `stairWidthC` (U)
  their own (null = `stairWidth`; not for an S); a winder turn between flights of different widths is a rectangle
  (`winderArc.js` `exitWidth`: Oc = (0, Yc + Wout), the dusza ends and the walkline as in the square — user request
  2026-11-02, 3 winders 900 × 1080 meeting a landing 1080 deep). A U with landings: and flights A and C apart `uFlightGapMm` (between their inner lines — on a big landing: landing = A + gap + C,
  its free edge between them an inner chain on the inner wanga, a corner post at each flight; with two half landings
  flight B makes up B × going of it, both half landings the rest equally along B — only across flight B's own width, an L shape when B is narrower than the landings (`notched`, user report 2026-12-14: not over the wall between the flights); `buildLandingLocal` widthIn / widthOut /
  depthIn / depthOut; the pair-spacing constraint accepts either width or the landing's depth). With nothing between the
  landings and the flights that close (`oneCentralPost`: gap ≤ 0 or gap + 2 boards ≤ post) ONE post stands midway between
  the inner wangi (`turns[0].postSpots`); `uFlightsStacked` puts C's inner wanga above A's (`landingFlightGap` = − one
  board, as the 180° zone's axis gap 0; `STRINGER-STACKED-OVERLAP` too); two corner posts running into each other →
  WARNING `CORNER-POSTS-OVERLAP` (user report 2026-12-29). Flight counts `treadsLegA/B/C` (A may be 0 for L/U: the flight starts with winders; at most `schema.js MAX_TREADS_PER_LEG` = 25 each — the sliders and the stairwell fit alike).
- **S** (user request 2026-10-23, docs [S_STAIR.md](docs/architecture/S_STAIR.md)): the second turn goes the other way
  (`buildMultiTurnLayout(…, { reverseSecond })`: built natively, mirrored locally, sides swapped) — the plan keeps ONE
  inner line (turn 1's dusza) and ONE outer line (turn 2's); turn 2 and its treads carry `duszaSide: 'outer'`. Read by
  posts (turn 2's corner post on the outer axis, `line: 'outer'`, none at a stairwell wall), stringers (posts per side,
  `CORNER_POST` where one stands), the walkline (`offsetLinesFromDusza`, `duszaWeights` across flight B, winder width
  from each turn's own dusza; drawn as one straight across flight B), the stairwell (sides A/B/C, concave B–C corner, wall C at x = B − gap), the fit (B
  by the count + ONE width — `widthsInB`) and the variants (`S-w<n>`, `S-landing`). Names: `util/sideNames.js` (an S
  says lewa / prawa everywhere — panel, HUD, Inspektor, takeoff, DXF, offer; L / U zewn. / wewn.). An S's sides
  A / B / C are measured along `stairwell.js stairwellMeasureLine` (`stairwellWallHand` left / right, default the line
  with most walls).
- **New project = no stair yet** (user decision 2026-10-23): `config.stairPending` (start + „Nowy”, with the stairwell
  on) — built but not shown (3D root hidden, the plan only stairwell + opening, no stair findings / takeoff; the opening DERIVED
  from the stair — `config/newProject.js NEW_PROJECT_START`, so the generated stair has no ceiling errors) until
  „▶ Generuj schody” (folder 1, `main.js generateStair`); live from then on.
- **Winders are laid out from the walkline** (every project; user decision 2026-10-02): the walkline is a straight,
  a quarter arc of radius `walklineOffset` round the inner corner, a straight; the zone is `windersPerTurn` equal
  goings ON it, `walklineSplitOffset` of it before the arc's middle (clamped so the arc fits). Each edge runs through
  its walkline point and its dusza point; dusza ends spread evenly → every winder has the same dusza width. A flight
  starting/ending with winders starts/ends the zone at the corner (one post there). If the arc does not fit at the
  configured offset, the turn uses the largest offset that fits (`fittingWalklineOffset`, `turns[].walklineOffsetMm`,
  WARNING `WINDER-WALKLINE-MOVED`). `buildTurnLocalProportional` (old method) only serves invalid input.
- **One 180° winder zone** (U, `treadsLegB = 0`, both turns winders, `uSingleWinderZone`; user decision 2026-10-14):
  `uWindersTotal` winders on a walkline with a HALF CIRCLE round the dusza's middle, zone centred on it; flights A
  and C set by the distance between their inner wangi AXES (`uAxisGapMm`, 0 = C's wanga over A's; inner-line gap =
  axis gap − board thickness, may be negative). One turn `{halfTurn, innerCorners, outerCorners, centre, postSpots}`;
  one central post on the axes (two corner posts when the gap is wider than post − board). Flight C its own width
  (`stairWidthC`) and the zone its own depth to the end wall (`stairWidthB`; null = A's width — `winderArc.js
  halfTurnSizes`, user request 2026-11-17); a rigid stairwell B → axis gap = B − A − C + board. `winderArc.js
  halfTurnWinderGeometry`, `planLayout.js buildHalfTurnLocal`; doc section in WINDER_ARC_LAYOUT.md. Stacked inner wangi
  (axis gap < board thickness) overlap in height near the post: NOT trimmed (user decision, variant 2) — WARNING
  `STRINGER-STACKED-OVERLAP` on C's board with the amount and the fix (post-face points in "Profil wangi";
  `stackedStringers.js`).
- `planLayout.walkline = {path, points}` — the drawn walkline (arc as chords) and one point per edge (edit pivots).
- Override layers applied in `buildPlanLayout` (in this order): `manualEdgeOverrides` (`{[boundary]: {inner?, outer?}}`,
  older `{movedEndpoint, point}` still read — `edgeOverrides.js edgeOverrideEndpoints`; stamped with the tread layout
  they were made on, `manualEdgeOverridesLayout` = `edgeLayoutKey` (counts of treads / winders / turns): edits from
  another layout are NOT applied — WARNING `EDGE-OVERRIDES-OUT-OF-DATE`, replaced by the first new edit
  (`withEdgeOverride`); a rejected edit → WARNING `EDGE-OVERRIDE-SKIPPED`; `planLayout.edgeOverrideStatus
  {applied, skipped, stale}`, the plan draws and drags only the applied ones (`effectiveEdgeOverrides`); the two treads
  of an edited edge get their outlines RE-CUT along `innerFullPath`/`outerFullPath` between their final edges
  (`outlineRecutter`: corners of a line go to the tread they now lie in; edges crossing each other → triangle up to the
  crossing; an edge crossing a backwards dusza piece of its own tread ends the side there), `innerSide`/`outerSide`
  then feed the recess), the automatic housing recess
  (`applyHousingRecess`: a tread ends t − d from a housed wanga's chain line, on a line parallel to it —
  `recessTreadToWangi`), `manualTreadOverhangs` (one tread's own side, `{side, offsetMm}`).
- **Stairwell** (`stairwell.js` model v3 + `designer/stairwellVariants.js`, user decisions 2026-10-16; docs
  [STAIRWELL_ROOM.md](docs/architecture/STAIRWELL_ROOM.md)): no drawn room — the side lengths A/B/C of the outer line
  (`stairwellSide{A,B,C}Mm`, measured like `outerSideLengths`), each FIXED (exact) or FREE (follows from the counts,
  no limit — the entry floats). **Walls** = a list (the wall editor, user request 2026-10-23):
  `stairwellWallList` `[{id, side, line 'outer'|'inner', from, to}]` (mm from the side's fixed corner — A back from
  the corner, B/C on from it; `to: null` = to the far end), so walls may stand on both sides of a flight;
  `stairwellWallList(config, planLayout)` (null → the older per-side fields `stairwellWall{S}`/`…Extent`/`…LengthMm`),
  edits `stairwellWallEdits.js applyWallEdit`; plan mode "▥ Ściany" (click a dashed side = add, drag an end, right-click
  = remove) + the list in folder 3. Sides are found BY DIRECTION (`lineSides`: a missing flight = zero-length side, no
  shifted letters — the S A = 0 bug; with riser boards the EXIT side runs on to the top riser's back face, the slab's
  edge — `exitExtraMm`); corners close only between walls of the same line reaching them; a partial wall
  is capped + labelled on the plan. The opening balustrade skips only the walled part of an edge; "Balustrada zewn.
  tam, gdzie nie ma ściany" (folder 9) sets every walled side's sections from `treadsOpenOnOuterSide(…, line)` (built
  returns `stairwellWalls`); the wall handrail only on a side with a wall (`wallRailAllowed`).
  `wellFrame` = the WALL frame (x from wall A, y from the end wall; a mirror of the plan for a right turn) — the
  opening is given in it whenever the stairwell is on, so it stays put when a free side changes. **Side states**
  (user decision 2026-10-23): `stairwellSide{S}State` free / rigid / main (`wellSideState`, `wellMainSide`; null = from
  `…Fixed`); EVERY rigid side is exact: the main side sets the counts + going, then `stairwellFit.js exactRigidSides`
  shifts each turn's winders along the walkline (`turnSplitOffsetsMm`, the solver's output only — in `fullConfig`,
  never in `config`) and only then narrows the stair, trying counts ±1 if needed. `stairwellReport` →
  `built.stairwell` (gate): ERROR `STAIRWELL-SIDE-FIXED` for a rigid side off > 1 mm (what to change). Plan 2D layer `stairwell`
  (walls + each side's dimension, fixed 🔒 green/red, free "(swobodny)"); 3D walls (`stairwellWalls` →
  `stairwellWallsRenderer.js`, `built.wallsMesh`, "Pokaż ściany klatki" in the panel's "Widok 3D" folder and "Ściany
  klatki" in the 3D HUD's Warstwy, kept in sync; the slab covers the stair + walls).
  **Variants** ("🔎 Szukaj wariantów schodów w klatce", folder 5, `ui/stairwellVariantsPanel.js`): the project's type;
  winders n−1..n+1 round round(arc/going)+1 + one landing; U one zone when the axis gap is 0..300 (the width narrows to
  (B + board)/2 for a smaller fixed B), else two turns (width solved for B) + one zone; width < 800 a warning, < 500
  dropped. Each = `solveFixedSides` (one `solveStairwellFit` with the fixed sides as targets, key = the fixed exit side,
  else the first fixed; free sides via `opts.freeSides`; a U's B by the axis gap / width); a fixed side still off → the
  variant's problem; sorted, "Zastosuj" writes the patch. **Kept LIVE**: `buildStaircase` runs `solveFixedSides` on
  every change (memoised; `opts.allowInfeasible`) and `rebuild()` copies the going / counts (unless
  `stairwellManualCounts`) / axis gap / a landing U's flight gap (one big landing or two half landings with no tread in
  B: `uFlightGapMm` = B − A − C, never below 0 — flights wider than B are both narrowed; stacked: the two widths meet B; `stairwellFit.js landingUGapFor`, user report 2026-12-14) / width back as AUTO — the fixed sides stay pinned whatever the user edits. **Opening derived** (`openingMode: 'derived'`):
  `requiredOpeningRelative` = union of the headroom treads' bounding rectangles (frame axes, outward 0.1 mm, snapped
  to `frame.wallLines`); "⇩ Zapisz wyznaczony otwór jako zadany" / a hand edit freezes it.
- **Stairwell fit** (`stairwellFit.js`): not in the panel — the per-variant going/count solver of the designer
  (`opts.limits`, `opts.freeSides`). It derives going + straight counts from side lengths of the
  outer line (key side exact; the given dimensions come first: other sides within one going, then riser in range,
  then deviation / 2h+s — a riser forced out of range is a WARNING, never a reason to outgrow the room;
  `STAIR3D-FIT-01`). Going 150–320, found by sampling + narrowing (a side is not one straight line of the going).
  A U laid out as one 180° zone: side B = 2 × width + axis gap − board thickness — given B, the fit derives
  `uAxisGapMm` (exact). Key dimensions (rise, width, stairwell sides, axis gap, ceiling opening) take 1 mm steps.
- **Ceiling opening** (`ceilingOpening.js`): rectangle (sliders) or drawn polygon (`openingShape`, `openingPolygon`)
  — or DERIVED from the stair (`openingMode`, above; edge lengths shown while drawing / editing) — in the frame of `openingFrame(config, planLayout)`: relative to
  `planLayout.bounds` min corner, or the WALL frame with the stairwell on; `resolveOpening(config, frame)` → plan
  `outline` (CCW) + `relativeOutline`; edges dragged on the plan (`.opening-edge`, wall snap); `deriveCeilingFit` →
  collisions/headroom (the treads above the headroom line AND the top riser's footprint — its thickness past the last
  back edge, `topRiserFootprint`, `violatingRisers`); "Dosuń otwór" alignment.
- **Opening trim "fajka"** (`openingTrimModel.js`, user request 2026-10-26, docs
  [OPENING_TRIM.md](docs/architecture/OPENING_TRIM.md)): `openingTrimEnabled`; along the opening balustrade's free
  pieces (`railingSolver.js openingEdgePieces` — one rule), per edge `openingTrimEdges` (plan mode "▬ Fajka"); a nose
  (`openingTrimNoseWidthMm` into the opening × `openingTrimNoseHeightMm`, default the tread thickness) + a board LYING
  ON the slab (`…BoardThicknessMm` × `…BoardDepthMm`, top one board above the slab), mitred at corners; a wall does
  not cut it (an edge along a wall: off by default, on = its whole length) → `built.openingTrim`, 3D
  (`openingTrimRenderer.js`), plan, takeoff `OPENING_TRIM` (board price list), gate, DXF (`buildOpeningTrimDXF`,
  „Fajka (DXF 1:1)”); the opening's balustrade stands IN it — a hole through it for every post / baluster
  (`withTrimHoles`, 3D / plan / DXF), the handrail from its top (`railingSolver.js openingGroundAt`); at the stair's EXIT
  its own piece (`openingTrimExit`, its own toggle) = the nosing tread on the slab: the top riser ends
  under its nose (`exitTrimNoseBottomZ` → `topRiserElevation`); the exit piece spans the whole stretch (wangi included)
  and joins the trim beside it / at the corner, the wangi ending at the slab notched under its nose.

- **Floors raw / finished** (`geometry/floors.js`, user decisions 2026-10-28, docs
  [FLOORS.md](docs/architecture/FLOORS.md)): `rawStoreyHeightMm` (null = older project) + `floorFinishBottomMm` /
  `floorFinishTopMm` → `totalRise` = raw − bottom + top (AUTO, `withFloorRise` at the start of `buildStaircase`); the stair
  stands on the finished floor (z = 0); the upper raw slab's top `rawSlabTopZ` (the trim's board lies on it, its
  thickness by default the top finish), its soffit `slabSoffitZ` (ceiling fit, derived opening, headroom, walls); 3D
  slab + its top finish layer.
- **Free walls, doors, windows** (`walls.js`, user decisions 2026-10-28, docs
  [WALLS_OPENINGS.md](docs/architecture/WALLS_OPENINGS.md)): besides the stairwell's side walls, `config.freeWalls`
  (polylines of the wall's FACE in the opening frame, `thicknessMm` on a `side`, open / closed) and `wallOpenings`
  (door / window in ANY wall segment — `side:<piece>` / `free:<id>:<k>` — offset, width, height, sill) → `built.wallsModel`
  (segments, openings, checks in the gate: ERROR `WALL-COLLISION` (tread / post in a free wall), at a door in the
  `doorClearDepthMm` strip WARNING `DOOR-STEP-IN-FRONT` / ERROR `DOOR-HEADROOM`, WARNING `WALL-OPENING-INVALID`;
  windows only shown); 3D = every wall segment with holes (`stairwellWallsRenderer.js`, in `wallsMesh`, also without a
  stairwell); plan `freeWallsXML` (door leaf + swing, window double line), „✏ Rysuj ścianę” (draw mode `'draw-wall'`),
  corners dragged in „▥ Ściany”; edits `applyFreeWallEdit`; lists in folder 3.
- **Stair on the next floor** (`referenceStair.js`, user decisions 2026-10-28, docs
  [REFERENCE_STAIR.md](docs/architecture/REFERENCE_STAIR.md)): `config.referenceStair` = the other floor's project FILE
  (above / below) + its placement (dx, dy, rotation 0/90/180/270, mirror) → built by the same `buildStaircase` →
  `built.reference` (plan drawing, clashes) / `built.referenceMesh` (own scene object): inside the lower stair's ceiling
  opening, every lower tread's clearance up to the upper stair's underside (`stairParts`) < `minHeadroom` → ERROR
  (another project kind as the other floor: a builder per file `_type` — `registerReferenceBuilder`, the concrete module)
  `REFERENCE-STAIR-HEADROOM` on this project's element (gate); plan layer, panel folder 2 (load, place, „⇅ Zamień” =
  `inverseReference`, remove); in 3D with its own slab and walls (`ReferenceSlab` / `ReferenceWalls` groups, switched in
  „Widok 3D” — `viewState.showReferenceSlab` / `showReferenceWalls` — and in the concrete module's „Warstwy”).
- **Headroom in 3D** (`headroomModel.js` → `built.headroom`, `scene/headroomOverlay.js`, user request 2026-10-20):
  along every opening edge, the soffit down to the first tread just past the edge on the slab side (plan outlines and
  tread tops like `deriveCeilingFit`, none at the exit) = translucent curtains, green ≥ `minHeadroom`, red below; the
  ceiling check's `violatingTreads` = red blocks over their part under the slab; the tightest spot gets a vertical
  dimension and a SPRITE label ("Skrajnia … mm ≥/< …", so it is in saved photos). `viewState.showHeadroom` (HUD
  „Skrajnia”, panel „Pokaż skrajnię pod stropem”), shown in the presentation mode too.
## Treads, risers, posts

- `treadSolver.js` `TreadModel`: elevation, direction, widths, nominal/final edges, nosed `outline`, `winderInfo`
  (passthrough), `winderBlank` (`winderBlank.js` — the production blank incl. nosing, used by plan/3D labels/takeoff),
  `notch` (underside groove for the riser overlap: `strip`, `undersides` so the nosing keeps full thickness, `outline`
  for the DXF). A LANDING's front is a tread's front (user report 2026-11-17): nosed, its riser behind the edge
  (`inward` always), the groove, the wanga's `riserRecess` — it used to be an un-nosed plate with its riser in front,
  16 mm into the tread below. Nosing slides front corners along the tread's FINAL sides (`nosingUtils.sideDirection`); the corners
  are the OUTLINE's own on the front edge's line (`withOutlineFrontCorners` — a triangular winder's apex, which then
  slides along its back edge; also the riser groove).
- **Starter steps** (stopnie zapraszające, `starterSteps.js`, user decisions 2026-10-20 — the block version withdrawn;
  docs [STARTER_STEPS.md](docs/architecture/STARTER_STEPS.md)): any straight tread marked in its Inspektor —
  `manualStarterTreads[i] = {leftMm, rightMm (walking up, from the stair line), radiusMm (rounded end ≤ half circle),
  bowMm (arched front), riser (own bent riser, independent of hasRiserBoards)}` — the LAST plan layer (`tread.outline`
  with the nosing, `tread.starter.riserPath`); `buildStarterRiserModel` (one panel per path piece); consumers take
  `riserModels` ungated. The tread LIES ON the wanga it is widened past (`starterOnTop`: a housed board cut down to its
  underside, no housing); widened on the dusza side at the start, `post-start` stands ON it (axis, back face at its back
  edge, the inner board runs on under it), a dusza balustrade starts there. WARNING `STARTER-INTO-WALL`. Plan handles on the
  selected starter (`starterHandles` / `starterDragValue`, `starterHandlesXML`): its ends, the bow, the roundings.
- `riserSolver.js` `RiserModel`: panels built from the FINAL front edge (winder fan of `WINDER_RISER_FAN_PANELS`,
  ends exactly the edge points), `directionSpreadDeg`, `riserTopOverlapMm` into the tread above; with risers the stair
  ends with a top riser under the "fajkowy" nosing tread (`riser-top`, `topNosingThicknessMm`, DO WERYFIKACJI).
- `postSolver.js` `PostModel`: structural posts on the inner wanga's AXIS (start/end newels, one corner post per turn,
  de-duplicated); a start/end newel overlapping a corner post is not placed; per-post edits `manualPostOverrides`
  (`removed`, `topDeltaMm`, `bottomDeltaMm`; removing a corner post turns that inner joint into a lap joint);
  balustrade posts are PostModels with `kind: 'railing'` and their own `sizeMm`. `buildAllPostModels` includes removed
  ones (ghosts in the plan). A post can belong to several chain points (`anchors` — the central post of a 180° zone);
  a chain point where the line turns back is a corner (`pathUtils.js goesStraightThrough`).

## Stringers (wangi)

Docs: [STRINGER_CONSTRUCTION_MODEL.md](docs/architecture/STRINGER_CONSTRUCTION_MODEL.md),
[STRINGER_PROFILE_MODEL.md](docs/architecture/STRINGER_PROFILE_MODEL.md),
[STRINGER_ARC_LENGTH_PROFILE.md](docs/architecture/STRINGER_ARC_LENGTH_PROFILE.md),
[docs/STRINGER_CONSTRUCTION_SPEC.md](docs/STRINGER_CONSTRUCTION_SPEC.md).
- **Analytical model** (`stringerModel.js` + `stringerSolver.js`, the only stringer geometry): straight segments split
  at real corners of the raw chain; one bearing per tread (`finalUStart/End` from FINAL edges, `ownsStart`, `partial`
  at a lap joint, `riserRecess` = riser thickness); joints `CORNER_POST` / `LAP_JOINT`; inner boards carry
  `startPost`/`endPost` (face positions); a board wholly between post faces is not made. Construction type PER SIDE:
  `stringerConstructionTypeOuter/Inner` = `closed` (wpuszczana, housed) | `cut` (nakładana, the tread rests on the
  notch; no cleats). `housingDepthMm(config)` (`stringerHousingDepthMm`, default 20) is THE housing depth.
- **Construction geometry** (`stringerConstructionGeometry.js`): reference = one knot per bearing front corner, and a
  landing a second knot at its height one going before its end on the board (`:landing-end` — the board stays level
  along a landing instead of rising across it, user report 2026-11-02);
  lap-jointed boards are solved as one group profile and sliced per board; at a POST each board is independent (user
  decision) and treads standing wholly on the post neither shape the board nor get a housing. Board ends: plumb faces,
  the first board's foot cut along the floor; a board entering a post goes `postHousingDepthMm` past its face; at a
  last board at the slab with no post at its top end: top cut LEVEL at the floor + `stringerTopEndAboveFloorMm`
  (`endsAtSlab`, user report 2026-10-26 — no spike); at a
  postless corner the boards LAP, with no housing (user decision 2026-10-14; the seat there ends one thickness past
  the CORNER, not past the recessed tread edge): convex — B butts flush against A's inner
  face; concave — A runs one thickness past the corner LEVEL at the corner's heights (`flattenBeyond`), B starts flush
  against it; bolted (`jointConnectors.js`). An offset contour folding back at a sharp turn of the reference (steep
  dusza winders) is straightened toward more material (`polylineProfile.js unfoldOffsetPolyline`). Cut boards: notched comb with plumb riser cuts. Closed
  boards: `housings[]` (`kind` tread/riser/butt; tread housing extended by the nosing), united `housingPockets` (real
  pockets in 3D). Diagnostics: `STRINGER-MIN-DEPTH`, `STRINGER-MIN-SECTION`, `STRINGER-TREAD-SUPPORT`,
  `STRINGER-CONTOUR-SELF-INTERSECTION`, `STRINGER-OVERRIDE-*`, `STRINGER-FILLET-CLAMPED`, `STRINGER-SPLINE-REJECTED`,
  `STRINGER-DEPTH-FOR-SUPPORT`.
- **Profile model/solver** (`profileCurve.js`, `polylineProfile.js`, `stringerProfileModel.js`,
  `stringerProfileSolver.js`): lines + true arcs; nominal control polygon offset along the local normal; local depth =
  exact curve distance. Params: `minimumStringerDepthMm` (350, a minimum), `stringerProfileOffsetMm`,
  `stringerTopMarginMm` (closed: measured from the tread TOP), `stringerCornerRadiusMm`, `stringerRadiusScope`,
  `stringerTransitionStyle` SHARP | TANGENT_ARC | SPLINE (centripetal Catmull-Rom hugging the contour: helper knots keep
  edges > 600 mm straight, their corners eased, the AUTO depth push only WHERE it is too shallow and only without hand
  edits — user report 2026-12-29), `stringerNotchRadiusMm`. AUTO guarantees the minimum depth and that a housed board reaches below every
  tread's back corner (`throatBelowReference`, deepens + INFO). Steep end edges are capped (`MAX_END_EXTENSION_SLOPE`).
- **Manual profile edits**: `manualStringerProfileOverrides` per side — vertex `(ds, dn, radius)` by stable anchor ids
  (`support:step-N`, closing `end:top` / `end:<segmentId>`, post anchors `post:<postId>@<segmentId>` moving only
  vertically); handed to each board group only (`overridesForGroup`); out-of-date ones → one INFO + "Usuń nieaktualne
  edycje" (`PRUNE`); collinear unedited knots are passive so a first edit stays local. The WHOLE line moved parallel
  (user request 2026-11-24): `shift {lower, upper}` per side + `boardShift[profileGroupId]` per board (mm, + = deeper)
  — the solved contour offset, shape unchanged (`stringerProfileSolver.js shiftContour`, `profileCurve.js offsetCurve`),
  the control points with it; editor „Przesuń całą linię” (cała wanga / ta deska).
- **Profile editor** ("Profil wangi" tab): `profileEditor/profileEditorRenderer.js` (pure SVG), `profileEditorSnapping.js`,
  `stringerProfileView.js` (view model), `ui/profileEditorPanel.js`; gestures → `applyProfileEdit` events only.
- `stringerRenderer.js` extrudes what it is given (housed board = solid layer + layer with pocket holes, no CSG).

## Joints — `geometry/jointSolver.js`, `jointConnectors.js`

Docs: [JOINTS_MODEL.md](docs/architecture/JOINTS_MODEL.md).
- Stringer ↔ post: full-section housing in the post (`postHousingDepthMm`, DO WERYFIKACJI); pocket on the face the
  board enters. Tread ↔ post: ONE plain notch and ONE full-width tongue on the face it bears on most
  (`postTreadHousingDepthMm`); risers cut flush, not housed. Stringer ↔ stringer at a postless corner: lap joint,
  no housing, bolted. Stair bolts in stringer joints (`jointConnector*`, DO WERYFIKACJI), crossing groups shifted, clash /
  edge / spacing / short / post-weakening findings.
- Output `{joints, pocketsByPost, holesByPost, holesBySegment, treadCuts, riserCuts, connectors, postWeakening,
  diagnostics}` read by renderers, DXF, takeoff (`connectorItems.js`, one price per bolt — accessories) and the 3D layer "Złącza"
  (`jointMarkers.js` + `scene/jointMarkersOverlay.js`, never exported).

## Balustrade, glass, cantilever, metal structure

Docs: [RAILING_MODEL.md](docs/architecture/RAILING_MODEL.md), [CANTILEVER_MODEL.md](docs/architecture/CANTILEVER_MODEL.md),
[METAL_STRUCTURE_MODEL.md](docs/architecture/METAL_STRUCTURE_MODEL.md).
- `railingSolver.js`: sections `{id, side, fromStep, toStep}` (0-based); path along the tread chain cut into handrail
  runs ending at posts (existing structural posts reused, `postIdAt`); two baluster modes (housed: along the pitch line;
  overlay: rhythm per tread); bent handrail (`railingBent`), base rail (`railingBaseRail`); cut angles in the model
  (`annotateCuts`). Findings `RAILING-*`, `PL-LEGAL-H-01`. Every run is a piece BETWEEN two posts: simplified nosing
  line → short stub next to a post dropped (`RAIL_END_STUB_MM` 250, the straight piece carried on to the post) → cut
  or extended to the post FACES (`fitPathToPosts`; a post standing beside the run's line gets the run's end moved to
  its nearest point; a section whose own end post was removed goes on to the nearest standing post within reach —
  a handrail always reaches a post) → optional manual height of an end at its post
  (`config.railingEndOffsets`, `railingEndKey`, edited in the Inspektor's post view) → smoothing for a bent handrail.
  Balusters and glass read their height under the handrail's own line (`zOnPaths`). A post a handrail ends at reaches
  at least the handrail's top there (`postTopNeeds` → own posts in the solver, structural posts via `postSolver.js
  raisePostsToHandrail`; nominal height, manual `topDeltaMm` on top). Two flights over
  one plan line (a U's inner wangi stacked or side by side): every lookup goes by the run / the LEVEL too (`wangaTopAt`,
  `onLevel`, `offsetPoints` by index, balusters' `runIndex`); under a stacked wanga the lower handrail ENDS on its
  underside (`boardAbove`, `runs[].endAtBoard`, cut kind 'board'), balusters / glass reach up to it (user report
  2026-12-29). The renderer makes the model's cuts: a handrail
  piece's end PLUMB at a post (flush with its face), MITRED at a join with the next piece (the plane bisecting the two
  axes — `railingRenderer.js handrailPieceSolid`, user report 2026-10-26) or, at the section's first / last post,
  RUNNING INTO it on a mitre (user request 2026-11-23, as the concrete module: `railingPostJoint` none / start / both,
  per handrail end `railingEndJoints[railingEndKey]` 'mitre' | 'plumb' — the Inspektor's „Poręcz przy słupie”; the run's
  line on to the post's centre, cut kind 'mitre' with the plane bisecting the handrail's axis and the post's — up at the
  start, down at the end — `railingSolver.js handrailMitre`; the post's top cut along it: `postTopCuts` →
  `postSolver.js applyPostTopCuts` → `post.topCut`, `postRenderer.js cutTopAlong`; the DXF names the cut); a baluster's ends cut to `topCutDeg` /
  `bottomCutDeg` (the bottom = the housed wanga's own slope under it).
- **The Socha balustrade** (user request 2026-11-24, both modules; ONE shape definition `geometry/sochaStyle.js` — pure
  numbers, on the concrete module's allowed list): posts with a plinth (`railingSochaBaseHeightMm` 250, `…BaseExtraMm`
  8 wider), a shallow flute per face and a stepped cap (`sochaPostParts`); the handrail's stepped profile 60 × 70, the
  lower part 50 wide (`sochaHandrailOutline`, `railingSochaTopHeightMm` / `…BottomWidthMm`). `railingStyle` 'standard' |
  'socha' (folder 9 „Typ balustrady” — sets the handrail to 60 × 70) → `railingSolver.js handrailShapeOf` (handrail
  `shape: 'socha'`, `railingRenderer.js` sweeps the outline, exact face normals, the end faces triangulated) and
  `postSolver.js applyPostStyles` (every post Socha — structural and balustrade ones —, a post's own
  `manualPostOverrides[id].style`, the Inspektor's „Typ słupa”; `postRenderer.js sochaMeshFor`, its stringer pockets not
  drawn). Priced on their own: `railing-post-socha` per piece (not the post table), `railing-handrail-socha` per mb
  (`takeoff/pricing.js`, the price editor). Otherwise a balustrade like any other.
- **The omega handrail** (user request 2026-12-23, both modules; ONE section definition `geometry/omegaHandrail.js`, on
  the concrete module's allowed list): a rounded top, a neck, a flat foot, 60 × 60 by default (`OMEGA_DEFAULTS`), scaled to
  the handrail's width × height; proportions from a stock omega's drawing (neck 38 of 55 — DO WERYFIKACJI). A handrail
  SHAPE, not a type: `railingHandrailShape: 'omega'` / concrete `handrailShape` (its wall handrails too); a Socha
  balustrade keeps its own profile. Priced per mb as any handrail; its section 1:1 in the balustrade DXF and drawn in the
  production order.
- **Posts by hand** (`railingPostEdits.js`, user decision 2026-10-19): `config.railingPostEdits[section] = {added:
  [{id, s}], suppressed: [s]}` (s = plan mm along `section.path`). A hand-placed post (id `railing-post-<s>-m-<id>`,
  so `manualPostOverrides` size/height apply) cuts its run like any post (skipped + INFO `RAILING-POST-MANUAL-SKIPPED`
  within 100 mm of another post / off the handrail); an automatic CORNER post switched off merges its two runs into
  one (mitred corner; not with glass between posts; a step post cannot be). Every automatic post can be MOVED
  (user decision 2026-10-20; `moved: {start|end|join-<k>: s}`: a moved end trims the balustrade there with its own post,
  a moved corner = mitred corner + a post at s); a run can be left BARE (`bare: [runKey]`, handrail only); past a moved
  end the handrail can go on as a WALL HANDRAIL (`wallRail: {start, end}`, outer side: `buildWallRail` — on brackets
  `railingWallBracketSpacingMm`, `railingWallRailClearanceMm` off the wall, no posts / infill, a run with
  `wallRail: true` and null post ids; takeoff bracket item, 3D brackets, plan ticks, structural span between
  brackets; ticking it on an unmoved end moves that post to where the stairwell wall beside the path ends — `main.js
  railingWallEnd`). Automatic join ids are given once before any edit (`autoKey`). „Usuń wszystkie ręczne słupki
  odcinka” (`remove-all-manual`). `section.postSpots` / `suppressedCorners` feed the plan's "▮ Słupki" mode
  (`plan2dRenderer.js railingPostEditXML`: click the path = add, drag orange = move with snap to tread edges / 10 mm,
  right-click = remove / switch a corner off, dashed ghost = restore) and the Inspektor (position field, remove /
  switch off).
- **Balustrade round the ceiling opening** (`railingSolver.js buildOpeningRailing`, user decisions 2026-10-19):
  `railingOpeningEnabled` (independent of the stair balustrade), on the FLOOR (z = totalRise), posts' axis
  `railingOpeningSetbackMm` (60, ASSUMPTION) back from the edge, handrail top `railingOpeningHeightMm` (1100 — § 298,
  DO WERYFIKACJI) above it. Edges (`ceilingFit.openingOutline`): auto = all but those along a stairwell wall; the EXIT
  edge (the last back edge on it) only on its free parts — the stretch of the last tread + both wangi is cut out
  (`openingPieces`, free parts < 100 mm none); `railingOpeningEdges[i]` overrides, toggled by a click in the
  "▮ Słupki" mode (`railingModel.openingEdges`). Adjacent enabled pieces = one section `opening-e<edge>[-b]`
  (`kind: 'opening'`, `side: null`; all = a closed loop): corner + end posts — a stair post standing there (end newel,
  the stair balustrade's last post, within 1.5 × its size) IS that post (reused, raised to the handrail's top via
  `postTopNeeds`) —, hand-placed posts / switched-off corners, balusters or glass between posts on the floor; read by 3D, plan, takeoff, DXF, checks like any section (not the side-view
  handrail editor, not end-height corrections). WARNING PL-LEGAL-H-01 below 1.1 m. `ceilingFit` and the stairwell are
  built right after the plan in `buildStaircase`. **End newel on the slab** (user decision 2026-10-19): when the free
  part of the exit edge on the stair's INNER side carries the balustrade, `endNewelOntoSlab` (railingSolver.js) gives
  the balustrade's line → `fullConfig.endNewelOntoSlab` → `post-end` moves on along the last walking direction until
  its centre is on that line, stands on the floor (`onSlab`, bottom = totalRise); the inner wanga runs on into it
  (`boardEndPosts` → `endPost.onSlab {floorZ, edgeU}`) and its piece past the slab's edge is cut below the floor
  (`stringerConstructionGeometry.js cutBelowFloorPast`); both handrails end at its faces. Only a few cm of board stay
  above the floor there — the joint's bolts usually report `JOINT-CONNECTOR-EDGE`.
- **Handrail profile editor** ("Profil poręczy" view tab): `railingProfileModel.js` (pure edit layer:
  `config.railingProfileOverrides = {[section]: {[railingRunKey 'postA>postB']: [{s, dz}]}}`, `applyRunPoints`,
  `RAILING_PROFILE_EDITS` / `applyRailingProfileEdit`), applied in the solver after the end corrections and before
  smoothing (`runs[].key`, `runs[].profile`); `railingProfileView.js` (unfolded view model),
  `railingEditor/railingEditorRenderer.js` (pure SVG), `ui/railingEditorPanel.js` (drag vertically, double-click adds,
  right-click/Delete removes, arrows, numeric field). INFO `RAILING-PROFILE-EDITED` / `-POINT-SKIPPED`.
- **Rods from the ceiling** (`ceilingRodsModel.js` → `built.ceilingRods`, user request 2026-11-03, docs in
  RAILING_MODEL.md): `ceilingRodsEnabled` — steel rods along one side (`ceilingRodsSide`), n per tread
  (`ceilingRodsPerTread`) evenly along its final side, `ceilingRodsInsetMm` in from its end, from the tread's underside
  under the slab to its soffit, in the opening (`ceilingRodsTop`) to the slab's top fixed by a bracket to its side face
  (default; WARNING `CEILING-RODS-BRACKET` > 250 mm) or to the upper ceiling (totalRise + `ceilingRodsTopAboveFloorMm`); WARNING
  `CEILING-RODS-GAP` over `railingMaxClearMm`; 3D (`ceilingRodsRenderer.js`, `Railing` layer), plan dots, takeoff
  (`buildCeilingRodItems`, BALUSTER items by length, `railing-ceiling-rod` per piece), tread DXF through holes (Ø + 2 mm). A balustrade section with
  `mount: 'wall'` is only a wall handrail on brackets along its path (`railingSolver.js wallOnlySection`) — cut back
  from either end (`wallFromMm` / `wallToMm`), its own height (`wallHeightMm`), ends square or turned to the wall
  (`wallEnds`): the panel's row under the section + its ends dragged on the plan („▮ Słupki”; user request 2026-11-17).
- Glass (`railingGlass.js`, `railingInfill` balusters | glass-side (rotule Ø30, handrail on the glass) | glass-posts
  (one pane per span post to post, clamps on posts, post at every plan corner, spans split with the THINNER post));
  VSG 4.4.2/5.5.2, pane ≤ 1800 mm, tint clear/optiwhite/grey/bronze; other numbers DO WERYFIKACJI.
- Cantilever (`stairConstruction: 'cantilever'`, `cantileverModel.js`): steel profiles from the wall (≥ 2 per tread)
  with a wooden cladding box per tread; no wangi (empty models `absent: true`), no structural posts/joints. Profiles run
  like the cladding — the first parallel to the front board, the last to the back board, others interpolated — so a
  winder's profiles converge and stop where they would touch (or at their projection).
- Metal structure (`stairConstruction: 'metal-profile' | 'metal-flat'`, `metalStructureModel.js`): wooden treads on
  steel; no wangi (`absent: true`), no structural posts/joints, no risers. Profile: 1 central beam or 2 beams
  (`metalBeamCount`, `metalBeamSetbackMm`), each straight per plan run — the highest straight line under every tread's
  support plate, continuous at plan corners (small LP, `maximizeLinear`) — with a plate + web support per tread. Flat:
  two bars at the sides cut in teeth (top under the treads, the same zig-zag below leaving `metalFlatNeckMm`).
  Members are side outlines extruded across their plan piece; read by `metalStructureRenderer.js` (inside the
  `StringerOuter/Inner` layers), plan 2D footprints, the gate (`METAL-*`), takeoff (`metalItems.js`, `STEEL`,
  priced per kg — accessories) and `buildMetalDXF`. All sizes DO WERYFIKACJI (`CO-MFG-J-METAL`); the steel is never checked.

## LED lighting — `geometry/ledModel.js`

Docs: [LED_LIGHTING.md](docs/architecture/LED_LIGHTING.md) (user decisions 2026-10-28). `ledTreadEnabled` (under the
nose, on the underside along the final front edge, in front of the riser), `ledStringerEnabled` (+ side; on a housed
board's stair-side face `ledStringerFromTopMm` under its top profile), `ledHandrailEnabled` (under every handrail
piece); profile / groove `ledProfileWidthMm` × `ledProfileDepthMm` (17 × 8, ASSUMPTION) → `built.led` (strips, totals,
power + supply, `LED-*` findings in the gate) → 3D layer `LedLighting` (`ledRenderer.js`: emissive band + glow), plan
layer „Oświetlenie LED”, DXF layer `LED` (tread / board grooves, balustrade note), takeoff `LED` items (strip per place
and its profile in mb with the cut list + power supply — accessories). Folder „10. Oświetlenie LED”.

## Concrete flight — `geometry/concreteStair.js`

Docs: [CONCRETE_FLIGHT.md](docs/architecture/CONCRETE_FLIGHT.md) (user decisions 2026-11-02). `concreteEnabled` +
`concretePart` upper (`concreteFromTread`, null = flight A + 1, to the exit) / lower (floor to `concreteToTread`, wood
above standing on its last step — `footZ`) + `concreteSlabThicknessMm` (stringers only): `concreteRange` is THE rule, `planLayout.js` marks those treads `onConcrete` — no housing recess (full width), no wanga bearings (the
wangi end with a plumb cut at the concrete; the model's `lastTreadIndex` keeps them from being "the board at the slab"),
no posts off the wooden lines, balustrade cut back to the wooden part (`woodOnlyRailingSections`) unless
`concreteRailingEnabled` (then it runs on, its posts / balusters standing on the cladding treads — `railingSolver.js
onConcreteAt`), skipped by the
missing-support / continuity / structural checks. `buildConcreteModel` → `built.concrete` (a block per step under the
tread, one smooth soffit at the slab's plumb thickness, never below the floor, a piece up to the slab's edge only where
the opening runs on past the last step; optional walls under it `concreteWallSide` none / inner / outer / both, floor to
soffit, carried back along their line under the concrete steps to the nearest wall across; `concreteWallAbove` = the
wall above the flight too (`concreteWallAboveHeightMm` above the nose line up to the exit, 0 = to the floor above; never
above a landing — no recess there; a handrail `concreteWallHandrail` wall (on brackets, default) / top (on a low wall) / none —
`capRails`, priced as a handrail + brackets) and the concrete treads end at its face — `concreteTreadRecessMm`; `volumeM3` info only) → 3D layer `Concrete` („Beton”), plan footprint, Inspektor / offer row; not in the takeoff.

## Validation

Docs: [CONSTRAINTS_AND_VALIDATION.md](docs/architecture/CONSTRAINTS_AND_VALIDATION.md).
- `validator/StaircaseValidator.js` `validateModels(models)` composes: `constraints/geometricConstraints.js` (hard
  invariants, ERROR), `validation/facts.js` + `rules/` (profile rules: PL legal, ergonomics…), `validator/checks.js`
  (walkline consistency, collisions/headroom, invalid/zero-length geometry, normals, missing surfaces, manual-edit INFO,
  moved walkline), `validator/railingChecks.js`.
- Winder width (`PL-LEGAL-C-01`) is measured 0.4 m FROM the dusza: `walklineModel.js offsetLineFromInner` (offset
  straights + arc round the corner) crossed with each edge. Blondel (`PL-LEGAL-A-01`) is WARNING, never blocks.
- **Takeoff validation gate** (`takeoff/validationGate.js`): validator + stringer construction + joints + cantilever + metal structure +
  railing + structural + stairwell-fit diagnostics; any active ERROR → takeoff BLOCKED. Walidacja tab and Kosztorys show
  the same list. Waivers (`diagnostics/waivers.js`, `(ruleId, elementId)`, saved in the project) un-block without
  hiding or changing any number. The linked floor's findings (`REFERENCE-STAIR-HEADROOM` / `-INVALID`) are listed
  but never block (`NON_BLOCKING_RULES`, user decision 2026-11-07).
- `validation/pipeline.js` (8-stage `runValidationPipeline`) is a standalone entry point, not wired into the UI.

## Structural check (orientative) — `src/structural/`

Docs: [STRUCTURAL_CHECKS.md](docs/architecture/STRUCTURAL_CHECKS.md). Never a substitute for an engineer; WARNING at most.
Self-weight from the takeoff's net volumes; treads (beam between wangi), wanga boards (inclined beams incl. balustrade
weight), handrail runs and balustrade posts under horizontal load. EN 338 values from a secondary source, UK load
values (user decision) — all flagged for verification. Config `structural*`, tab "Konstrukcja".

## Takeoff, pricing, offer

Docs: [OFFER_MODEL.md](docs/architecture/OFFER_MODEL.md).
- `takeoff/materialTakeoff.js`: one item per physical component, NET vs STOCK (winder = its production blank; stringer
  = smallest rectangle round the solved contour), INVALID items never get invented numbers — but EVERYTHING in the
  project is priced (user decision 2026-10-16): a board with a design ERROR (too shallow, …) is measured and priced
  from its contour as it is, the error on the item + a note; only a board with no contour is INVALID; railing/glass/connector
  items in their own modules; `wasteFactors.js`, `materialCatalog.js`.
- Pricing: generic per-material list (`pricing.js`) and the DREWEX board price list (`boardPricing.js`: PLN/running
  metre by depth range × length column × thickness class 20 / 40 / 60 / 80 (80 = 66–85 mm, user request 2026-11-03 — no default rows, typed in by the user), waste already inside; CSV import/export; a board deeper than
  the largest range = glued pieces of the largest range + the rest, EACH priced in its own range — a rest narrower than
  every range at the nearest one, user decision 2026-10-23) — MATERIAL only;
  a wanga by `stringerPricingMode` (user decision 2026-10-16): `whole` (its minimal rectangle — default), `strips`
  (400 mm strips, each at its own depth measured at its own slant) or `split` (two straight blanks where they save the
  most) — all with the whole board's length column, ONE price, the note says what was priced (`stockGeometry.js
  stringerStrips / stringerSplitBlanks`, `calculatedDimensions.stringerPricing`);
  post price table; **accessories** (user decisions 2026-10-28): stair bolts one price per piece, LED strip and profile per
  mb, wall-handrail brackets per piece, steel per kg (`PRICE_UNITS.MASS`, the item's `massKg`) in the general list
  (`pricing.js`, 0 = unpriced and flagged), LED power supplies by power (`boardPricing.js ledSupplyPrices`: the smallest
  priced one that is enough, else n × the largest) — editor block „Akcesoria”; a category line counts pieces only (not
  mb); manual extra rows (`manualItems.js`). Takeoff settings are NOT config (own state, saved in the
  project); the WHOLE price list (general list, waste, board pricing incl. post profiles / LED supplies / species —
  not the manual rows) saved / read as one file „💾 Zapisz / 📂 Wczytaj cały cennik” (`takeoff/priceListFile.js`, also
  reads a project file's list; „Wczytaj CSV” stays the DREWEX board table only). A landing's stock = its smallest
  rectangle (`minAreaRectUV` — its diagonal `direction` gave 1486 × 1483 for 1080 × 1020). Summary per category (`ui/takeoffView.js summarizeByCategory`).
- **Part codes and labels** (`production/partCodes.js`, `labelSheet.js`, user decisions 2026-10-28, docs
  [PART_CODES.md](docs/architecture/PART_CODES.md)): every physical part (the ungated takeoff items) gets a code by type,
  numbered walking up — `ST-01` (= the plan's tread number), `PD`, `PS-01` (fan riser per panel `PS-06a`, top `PS-G`),
  `WZ`/`WW` (S: `WL`/`WP`), `SL`/`SB`, `PR`, `UP`, `PP`, `TR`, `SZ`, `MS`, `FJ`, `KS`; shown in the Inspektor („Kod
  elementu”); Kosztorys „🏷 Etykiety A4” prints a sticker sheet (3 × 8 / 2 × 7; code, name, sizes, material, project,
  date; no QR). Kosztorys „🛠 Karta dla montażysty” (`production/installerSheet.js`, user request 2026-11-19): a printable sheet for the fitter — the plan with the codes and quantities, every wanga board from the side (size, the treads' bearings numbered, housings, post faces), the treads / winders / landings from above (identical ones grouped × n, sizes, the front edge red), the risers and posts as tables; colours per kind.
- **Model 3D for the client** (user request 2026-10-28, docs [CLIENT_MODEL.md](docs/architecture/CLIENT_MODEL.md)):
  „Oferta” tab → HTML (one self-contained file: the client's own viewer `viewer/clientViewer.js` — three.js only, bundled
  on its own by `vite.config.js clientViewerRuntime` as `virtual:client-viewer-runtime` — + the model as GLB + logo +
  main sizes; views, walls / slab on-off, a tape measure), GLB (Windows / Android) and USDZ (iPhone / iPad, AR) —
  `export/clientModelExport.js` (`buildClientScene`: the stair root cloned, every layer, no userData, metres; the
  walls / slab as the 'room' layer, the headroom overlay as the 'headroom' layer — its label sprite turned into a
  textured plane the viewer keeps facing the camera, button „Skrajnia”). Never the project, its parameters or prices.
- Offer (`offer/offerModel.js`, `offerDocument.js`, `ui/offerPanel.js`): CNC + projekt is a hidden lump sum spread over
  material lines; categories can be shown separately; extras, discount (`discountPct`: % of the material + extras only,
  never of CNC + projekt or installation; INTERNAL — no line, the line prices are simply lower), installation (a lump
  sum + own rows `installationItems` [{name, qty, unit, price}] — each its own installation line, no discount; user
  request 2026-11-24: e.g. the antresola balustrade's installation), ± % of the material (takeoff + extras, not CNC +
  projekt) and ± % of the installation (`materialAdjustPct` / `labourAdjustPct`, −50..+100, user request 2026-12-07 as in
  the concrete module — internal, inside the lines' prices BEFORE the discount; a linked concrete floor's lines carry
  their `labourNet`), VAT
  23/8/0, gross; 3D view and plan one under the other at full width; printed via the
  browser's print-to-PDF. Company data = browser setting (`localStorage`), offer data = project.
- **Offer style** (user decision 2026-11-06, both modules; docs in OFFER_MODEL.md): `offerStyle` classic (default,
  `offerDocument.js`, unchanged) | modern (`offerDocumentModern.js buildModernOfferHTML`, the same input; the design
  `docs/design/oferta-nowoczesna-wzor.html`; the hero widened to 100 mm — `HERO_WIDTH_MM`, the right column's padding
  8.5 mm, the number / gross amount / lead time at a fitted size `fitPt`). Modern = sheet 1 a FIXED A4 (a portrait 3D hero on
  `#ECECEB` filling its box — `scene/offerFraming.js fitViewToBox`; number, client + the offer's handler, title,
  ≤ 7 spec lines, ≤ `MAX_P1_LINES` 6 lines, sums, gross „z dostawą i montażem”, notes, lead time), sheet 2 the plan,
  parameters | comfort side by side (`.cols2`) as ONE fixed A4 (the plan takes the rest — `.sheet.fit`; long notes moved
  there only when they fit — `sheet2Height`), then a sheet per linked floor and a fixed sheet „Wizualizacje” (≤ `GALLERY_MAX` 6 frames,
  2 × 3), each with its footer, LAST an appendix (`.sheet.flow.appendix`, 8 pt: the detailed price table + totals, notes too
  long for sheet 2 — user request 2026-11-17) (user request 2026-11-13; the client / handler block ~10 % smaller, the riser height
  always in the description, `offerEyebrow` a setting of both modules — „Nadtytuł”). Sheet 1's height budget (`planPage1` /
  `page1Height`, mm from the CSS): notes → shorter spec → lines go to sheet 2 when it would spill. New offer fields
  `offerTitle` / `offerSubtitle` / `leadTime` / `leadTimeNote` / `deliveryIncluded`, optional company fields
  `contactName` / `contactPhone` / `contactEmail` / `hours`; Inter Tight + Inter (Google Fonts) — `printHtml.js` waits
  for the fonts and images. Stage 2: `showContactQr` — a contact QR beside „Dostawa” (`offer/contactCard.js`: compact
  vCard 3.0, MECARD when too long; own encoder `util/qrCode.js` — byte mode, level M, versions 1–10, SVG path; tested
  with known vectors + an independent decoder). Optional doc texts `heroCaption` / `offerEyebrow` / `deliveryNote` /
  `closingNote` / `technicalSheet` / `heroFull` (the picture over the hero's whole height, `HERO_FULL_MM`; absent = as
  before). Both modules print the modern hero `heroFull` with the slab (no walls), framed `fitViewToBox` `fill: 0.5`
  (half way in scale between the whole stair and the strip's height — user decision 2026-11-06). TEST: „✨ Obraz AI do
  oferty” in both presentation modes (`app/aiRenderPanel.js` + pure `offer/aiRender.js`): the user's camera in a 9:16
  frame (`sceneSetup.js renderFrameImage`) + our oak photo + a prompt from the offer's facts (the frame binding: camera,
  geometry, counts, materials) → Google `gemini-2.5-flash-image` (the user's key, `localStorage stair3d.ai`, header
  only) → the modern hero („Obraz po lewej”: 3D / AI / from a file; session only). The prompt also lists what the stair
  does NOT have (`stairAiAbsent` / `claddingAiAbsent` → `AI_ABSENT`: no balustrade, risers, LED, stringers… — never add
  it) and ends with a final check against the frame. Two floors in one offer: `includeLinkedFloor` (both modules) —
  the linked floor priced with THIS project's prices, all items in one list (`offerModel.js mergeSummaries` /
  `appendOfferLines`, `claddingOffer.js mergeQuotes` / `quoteFromOfferLines`, `app/linkedFloorOffer.js`,
  `cladding/floorOffer.js`), its plan + parameters on the technical page (`floors` input of both documents); two KINDS
  of stair (concrete + self-supporting) are each priced from their own file (`stairFilePrices`, `ownOffer`).
  „🖼 Kadry do oferty” in both presentation modes (`app/offerFramesPanel.js`): frames from the user's camera — a
  gallery on the offer's last page (`gallery` input of both documents, „Wizualizacje”) or the hero picture; session only.
  The offer's „Wstęp” (`intro`, both modules, both styles — modern: under the title on sheet 1 when it fits, else sheet 2
  / the appendix) and „✨ Tekst oferty i mail (AI)” (user request 2026-11-26; shared `app/aiOfferTextPanel.js` + pure
  `offer/aiOfferText.js`, `gemini-2.5-flash`, the same key): from the offer's facts / lines / gross / terms the model
  writes the intro, a title + subtitle and the e-mail (tone, length, PL / DE / EN); NO personal data is sent — the
  greeting (name typed locally), the closing and the signature are put round it locally (`composeEmail`); copy /
  `mailto:` — the program sends nothing itself.

## Plan 2D and workspace UI

- `plan2d/plan2dRenderer.js` (pure SVG from model + viewport; screen-constant strokes/handles/labels via `mmPerPx`),
  `planInteractions.js` (zoom/pan/pinch, drags, clicks, opening drawing), `viewport.js`, `edgeEdit.js` (edge edit:
  dragging an end turns the edge about its walkline point; ends slide along their WHOLE stringer line, past its corners
  (never ON a corner: `CORNER_MARGIN_MM`), between the neighbouring edges, and an edge cutting through a line piece
  with the stair on one side only (the hole of a 180° zone) is refused; Alt = free move of one end). Layers: grid, axes, widths, walkline, run/step boundaries, wangi as
  board footprints, posts, balustrade, opening, winder widths, stringer spacing, winder blanks.
- Workspace (`ui/workspace.js`, `style.css` grid): toolbar, left info + the variant list + lil-gui parameters (`ui/ui.js`,
  folders most to least important: 1 Schody, 2 Budynek, 3 Klatka, 4 Otwór, 5 Bieg i stopnie, 6 Zabieg, 7 Wangi/słupy/
  podstopnie, 8 Wspornikowa/metalowa, 9 Balustrada, then checks, view, export), main view
  (Plan 2D | Widok 3D | Profil wangi | Profil poręczy; the plan's edit modes are ONE `planMode` — `main.js PLAN_MODES`:
  HUD button, when possible, hint), right tabs Inspektor / Walidacja / Kosztorys / Konstrukcja / Oferta. Panel behaviour
  (`ui/panelBehaviour.js`, user report 2026-10-29): the parameter panel is an ACCORDION (one numbered folder open,
  remembered in `localStorage`, sub-folders start closed), the mouse wheel over a slider / number field only scrolls
  the panel (`guardWheel` — lil-gui changed the value), 13 px type with wrapping names; the summary, the 3D HUD's groups
  and the plan legend fold to their titles (`makeCollapsible`, folded by default on a window lower than 900 px). One shared
  selection (`ui/selection.js`, model ids only). Value states AUTO/USER/RĘCZNA (`ui/valueState.js`). Undo/redo of
  config snapshots (`history/modelHistory.js`), committed on drag end.

## 3D, presentation

- **Tape measures** (user request 2026-10-28, docs [MEASURE_TOOLS.md](docs/architecture/MEASURE_TOOLS.md)): 3D
  (`scene/measureTool.js`, viewport HUD „📏 Miarka”: two clicks snapped to a corner / edge of the face hit — the rule in
  `viewer/measure3d.js`, shared with the client's viewer — distance, height, horizontal) and plan (`plan2d/planMeasure.js`,
  plan mode „📏 Miarka”: snapped to the plan's points within 10 px, Δx / Δy); view tools only, never in config / project.
- **The 180 cm scale figure** (user request 2026-12-29, both modules, docs in MEASURE_TOOLS.md): HUD „Skala” → „🧍 Postać
  180 cm” + a click on a tread / landing / slab / the floor (`scene/personTool.js`, `personFigure.js`); dragged, turned,
  removed; a view tool only (never in config / project / exports), but on the saved photos and the offer's frames — not on
  the automatic offer picture and the AI frame.
- Traceability `userData` on every mesh (`scene/traceability.js`, `elementInspector.js`); debug overlay
  (`debugOverlay.js`); selection highlight; standard views + ortho (`sceneSetup.js`); HUD layers.
- Presentation state (NOT config, not in undo): `scene/appearance.js` colours + finish per element (oak photo texture
  default — `src/assets/textures/oak-natural.jpg`, generated oak, solid; metal fixings), client mode, photo export with
  company logo (`presentationImage.js`, logo in `localStorage`). Lighting/texture are presentation only. Wood grain
  (`woodGrain.js`): UVs along the element's longest axis, or along `mesh.userData.grainDirection` when the renderer
  gives one — a tread's FINAL front edge (`treadRenderer.js`), so a winder's grain is parallel to its czoło.

## Export and project file

- DXF 1:1 (`export/dxfExport.js`, ASCII R12, mm, no diacritics): stringer board / all boards (outline with real arcs,
  housings, bearings, post faces, bolt holes, the board's own findings), posts (unfolded faces + pockets + holes),
  treads (outline, winder blank, riser groove, post cut), balustrade (pieces with cut angles, baluster cut list, glass
  panes). OBJ/DAE geometry export (`objExporter.js`, `daeExporter.js`). Missing geometry → `null`, never a fake file.
- Project file (`project/projectIO.js`, `_version: 6`, migrations v1→v6; v5: the side-length fit → a room, v6: a room → fixed/free sides): `config` + top-level `edgeOverrides`,
  `stringerProfileOverrides`, optional `postOverrides`, `projectName`, `notes`, `takeoffSettings`, `appearance`,
  `waivers`, `offer`. Runtime `config` still nests `manualEdgeOverrides`/`manualStringerProfileOverrides`/
  `manualPostOverrides`. New optional fields need no version bump; a changed shape does (RULES #15).

## Concrete cladding module „Schody na beton” — `src/cladding/`

[CONCRETE_CLADDING_MODULE.md](docs/architecture/CONCRETE_CLADDING_MODULE.md) — a SEPARATE tool (toolbar switch
„Samonośne | Na beton”, own page, own `src/cladding/`, own project file type `schody3d-beton`) for wooden cladding of a
measured concrete stair, quotation with labour later. Hard rule (user decision 2026-11-04): it must not change the
self-supporting engine — shared code read-only from the list in `src/cladding/__tests__/isolation.test.js`, outside
edits only the hooks listed in the document. Stage 1 built: the sequence of measured concrete step groups / landings
(L / U turns, flights apart, per-step overrides) → concrete + cladding treads (front / side nosings) + riser boards →
plan, 3D, finished-heights table (WARNING `CLAD-RISE-UNEVEN`). Stage 2 built: 90° winder zones (`winderZone`: A / B
along the walls, edges measured from the wall / dusza corner or generated with equal walkline goings, dragged on the
plan; every element an outline with named edges, the cladding by `offsetEdges`; ERROR `CLAD-WINDER-ORDER`; WARNINGs
`PL-LEGAL-C-01` / `CO-MFG-J-04` / `CLAD-WINDER-GOING`; unmeasured A / B give the straight going on the walkline); 180°
zones too (turn `u-left` / `u-right`, user request 2026-12-03 — `concreteModel.js halfTurnZone`: + `depthMm` to the end
wall and `gapMm` between the flights, the edges as positions along the wall / dusza from the zone start shown from the
nearest corner, side pieces tagged with their segment → incoming flight / the end run / the return flight; the wall in the gap between
the flights as a U landing's — `gapWall`, the zone's first winder's `gap` with `vReturn`). The zone's sizes
named after the stairwell and the DIVISION point (user request 2026-12-28; `concreteModel.js zoneSplit`): 180° `wellWidthMm`
wall to wall, `divisionMm` from flight 1's wall, `depthMm` from the end wall, `gapMm` (null = what the flights leave in
the stairwell); 90° `divisionMm` / `divisionDepthMm`; numbered on a scheme over the fields (`winderScheme.js`); WARNINGs
`CLAD-WINDER-SPLIT` / `CLAD-WINDER-SIZE`; a wooden outline's far crossings cut (`offsetEdgesDetailed MITRE_LIMIT`). The concrete's
underside one smooth surface (`soffitModel.js buildSoffit` → `built.soffit`, user request 2026-12-29: straight under a flight,
twisted under winders, folded at a landing) — the 3D, the walls under / above, the cover stringers, the linked headroom. Stage 3
part 1 built: walls per flight / side (no side nosing there), floor-board landing (OSB + boards + nosing), the
antresola nosing, the slab with the opening the headroom needs (union of tread rectangles; in 3D with its top floor finish `SlabFinish`, user report 2026-12-08); linking floors both ways
(`floorStair.js claddingAsFloor`, registered in `referenceStair.js registerReferenceBuilder` by `main.js`). Stage 4
built: the quote (`quote/claddingQuote.js`: material from the shared board price list, labour per element from
`quote/labour.js`, VAT 8 / 23 %, own items; saved in the project file, not in undo). Stage 5 part 1 built: skirting
boards on walled sides and cover stringers on open sides (`finishModel.js`, from `sideRuns.js`), the module's own
balustrade with decorative posts and the antresola (`balustradeModel.js`), all priced; starter steps (widened, rounded,
bowed, bent riser, support block) and the treads' edge profiles (chamfer / round / bullnose, lofted) — `starterProfile.js`.
Stage 6 part 1 built: the price list shared with the self-supporting takeoff (`quote/labour.js` priceList /
boardPricing, the same „cały cennik” file) + the module's labour, the offer (`quote/claddingOffer.js` → the shared
`offer/offerDocument.js`; the material and the installation ± % each on its own — `materialAdjustPct` / `labourAdjustPct`, user request 2026-12-07; the printed facts `claddingOfferFacts` — no total rise / riser height, user request 2026-12-08), the internal estimate; the nosings (exit / landing / „fajka”) priced from their own table by depth, per piece or mb (`quote.nosingPrices`, empty = the board list; user request 2026-12-08); the job's EXTRA ELEMENTS outside the model and the price list (Kosztorys „Elementy dodatkowe (poza modelem)”, `quote.extraElements` name / qty / unit / material + installation per unit → the quote group „Elementy dodatkowe”, the offer's notes name them as not shown in the visualisation — `claddingOffer.js offerNotes`; user request 2026-12-08); the offer's classic / modern style (shared `offer/offerDocumentModern.js`, hook). Walls per flight side by type (full / above the steps
to a height / under the flight) and the wall between flights set apart (`sideWallsModel.js`); a wall under a flight walls
the side of the flight beside it on the same line where that flight is lower (a U with the flights touching — skirting,
no side nosing; `surroundingsModel.js facingWalls`, user report 2026-12-07). The balustrade's types
(balusters square / round, glass between posts, glass on the concrete's side), posts by hand, the antresola per edge and
the opening drawn by hand (plan edit modes „▮ Słupy” / „▭ Otwór i antresola” — every edge's length written, a dragged corner
squared to the other corners / the stair's corners with a dashed guide, its edges' lengths live: `openingEdit.js`, user
request 2026-12-08). Colours per element group through the
shared `scene/appearance.js` (saved in the project file, not in undo) and LED lighting under the noses / in the skirting
/ under the handrail (`ledModel.js`, priced). Export: „⬇ DXF 1:1” (`export/claddingDxf.js`, the module's own R12
writer: every piece flat with its code — ST / PD / PS / NA / LS / WO / SZ —, profiled edges on layer PROFILE), „⬇ DAE”
/ „⬇ OBJ” (the module's own writers in `export/claddingMeshExport.js` — world-baked meshes in the groups Stopnie /
Podstopnice / Listwy_i_wangi / Balustrada / Beton, no room / LED). The stepped skirting is made of pieces as the
joiners do (`finishModel.js steppedSkirtingParts`: horizontal on the treads, vertical at the risers, mitred 45°, the
vertical ones notched for the noses; never past its wall — no riser piece where a wall begins at a step, user report 2026-12-08), cut through its thickness at a turn's wall corner (`cornerCuts`); every tread
typed L / P / CZ / PL by its side nosings (`treadSideType`, settable per tread). Walls as a LIST per flight side and
step range (`config.wallList`, `wallEdits.js`, types full / low / above — from the stair's concrete up — / under; the
plan mode „▥ Ściany”); the side runs split where the wall changes (`run.id`); a flight that is only a winder zone (or follows a final one)
gets its frame from the zone, one that is only a landing (two quarter landings in a row) the landing's, so its walls get skirting too. Risers behind the tread below and into the tread above's
groove (`riserMount 'behind'`, `riserTopOverlapMm`) or carpet ones between the treads on loose tongues (`'carpet'`,
priced per mb); the quote option „kanały i obróbka krawędzi” (per tread). The production order „🏭 Zamówienie PDF”
(`export/productionOrder.js`: groups with the edges + profile drawings, „t x w x l - typ - n szt.”, large type; the
both-sides tread type is „PL”; the skirting / the harp's strips by the running metre per section, the posts `orderPostMarginMm` longer — user decision 2026-11-23). The opening's trim „fajka” per opening
edge (`openingTrimModel.js`, plan mode „▬ Fajka”; mitred into the antresola nosing too; that nosing along the opening's whole exit edge on request — `exitNosingFullEdge`, a click on the exit edge in „▬ Fajka”, user request 2026-12-08; the exit edge (one rule, `openingEdges.js exitEdgeTest`, also the antresola and the plan) = on the last back
edge's line AND overlapping it — a U's edge over the lower flight takes a trim); the 3D view's layers; glass clamps on the posts; groups measured as finished elements (`measured`,
`concreteFromFinished`); the posts' tops also rounded (turned) or none; a wall's end may sit
part-way along a step (`fromOffsetMm` / `toOffsetMm`, dragged on the plan — `resolveWalls` splits the sides there). The wall handrail on brackets on a walled side
(`wallRails`, `balustradeModel.js wallRail`; WARNING `CLAD-WALL-RAIL-LOW`), each walled stretch edited on its own
(`wallRailEdits[run id]` on / cut back from either end / height / ends — the list „Poręcze przyścienne”, the plan's
„▮ Słupy”: drag its ends, click it off / on); the balustrade's handrail stops at an end post's face, cut plumb. The HARP infill (user request 2026-11-18, `balustradeModel.js harpOf`): metal tubes / wooden balusters from the treads (or beside the side, a bracket each) to the slab's soffit — in the opening to the upper ceiling (`harpCeilingAboveFloorMm`) —, the antresola's floor to ceiling, evenly ≤ `harpMaxClearMm`, no posts / handrail, an optional ceiling strip 20 × 100; priced per mb / piece with the module's own `harp*` prices; its rods also as the metal-loop tubes, every second with a loop centred `harpLoopCentreMm` over the tread (`harpMaterial: 'metal-loop'`, user request 2026-12-08). The offer's mode „grupy towarów: materiał, a osobno montaż w grupach” (`groups-split`, user request 2026-11-23, `quote/claddingOffer.js LABOUR_GROUPS`): the material per group of goods, then the installation per group (treads + risers, landings, listwowanie, balustrade, LED, pomiar i transport). The METAL-LOOP infill (user request 2026-11-23, `balustradeModel.js metalBaluster`): a 10 mm square tube in the balusters' places, every second one with an elongated loop in its middle (`loopWidthMm` × `loopHeightMm`), posts + the wooden handrail as with balusters, `metalBalusters` of the section, priced per piece (straight / with a loop — `metalBalusterPerPiece` / `metalLoopBalusterPerPiece`), colour `loopColor`. Every flight side / the antresola its own infill (`railingInfillSides` / `railingAntresolaInfill`, `schema.js railingInfillOf`; `railingInfill` = the default) and a side's balustrade only along its steps `railingRangeSides` — a LIST of pieces per side (`railingRangesOf`; user report 2026-11-23: a straight flight with a landing — 1–9, then 11 to the end; each piece its own section, the first keeps the side's id, „+ odcinek” splits at a landing) — the sides table. One post's own section / height over the handrail (0 = flush) / cap: `railingPostOverrides[post id]` (user request 2026-11-23), a click on a post in „▮ Słupy” opens its editor in „Pomiar”, a right-click removes it. The Socha balustrade (`railingStyle`, `sochaBase*` / `sochaTopHeightMm` / `sochaBottomWidthMm`, a post's own `style`; the shared `geometry/sochaStyle.js` shapes, `claddingRenderer.js sochaPost` / `profiledRailPiece`; priced `railing-post-socha` per piece / `railing-handrail-socha` per mb; user request 2026-11-24). The handrail running INTO a flight's first / last post, mitred (`postHandrailJoint` none / start / both, a post's own `mitre`; user request 2026-11-23): the post takes the handrail's width, the handrail runs to its outer face, both cut along one plane (`section.cuts`, `post.mitre` outline). Posts plain from the post table unless „Słupy ozdobne” (`postDecorative`, own price `postDecorativePriceNet`
per piece); the quote's categories fold (folded by default); a balustrade's ends dragged on the plan („▮ Słupy”,
`railingEndEdits[section] = {fromMm, toMm}`, shorter / longer — stair sides and the antresola); the order's
„stopnie zabiegowe wg szablonów” an option (`orderWindersFromTemplates`, on) — user requests 2026-12-03. „📋 Rozpoznaj z
wyceny” (user request 2026-12-07; `import/measureText.js` + `import/measureImport.js`, panel `app/importPanel.js`): the
contractor's sheet as text (description + „t x w x l - n szt. - typ” lines, risers, nosing, posts, handrail, balusters)
→ the project (finished step sizes, rise = riser − groove, walls / balustrade by the type P / L / CZ / PL, colours) →
the model compared with the sheet (✓ / ≠); sentences about the balustrade too („balustrada na 1 biegu: harfa”, „poręcz
na ścianie z prawej” → `railingInfillSides` / `wallRails`) and the skirting („listwa schodowa 11x70 po lewej” → the
skirting on those walled sides only — `skirtingSides`, null = every walled side; the sides table's column „listwa”). Default posts plain 70 × 70, straight top (`postCap`
'none', no grooves — user decision 2026-12-07). The last flight's side may end with its last post ON THE FLOOR above (`railingEndOnFloorSides`, `endPostOnFloorMm` past the exit edge — on the antresola nosing). „🎬 Prezentacja” (the 3D only — its own „Strop” / „Ściany” switches decide there, `roomPartVisible` —, the
shared logo + „Zapisz zdjęcie” — `app/presentation.js`). „⬇ Formatki CSV” (`export/cutList.js`, the DXF's pieces + the balustrade's
wood, Excel PL). „📦 Model 3D dla klienta” in „Oferta” (HTML viewer / GLB / USDZ — the shared
`export/clientModelExport.js` on `export/clientModel.js`). Tape measures: plan mode „📏 Miarka” (the shared
`plan2d/planMeasure.js` snap) and 3D „📏 Miarka” (the shared `scene/measureTool.js`). Full walls are one piece per run (`surroundingsModel.js joinWallSegments` / `wallOutline`: the stretches chained,
the corners mitred); the other walls (low / above / under) likewise round a turn (`sideWallsModel.js joinSideWalls` →
`built.sideWallBodies`, drawn by `claddingRenderer.js foldedWallGeometry`). A landing's grain runs along its front, along its depth when clearly deeper (floor boards with it, the nosing piece
along the front); a U landing keeps its front nosing (`onFrontOf` needs the riser's edge to overlap); its far side belongs to the return
flight's outer side and its back edge (the end wall) has its own side run (`sideRuns.js` `<flight>-<side>-end`) — skirting,
cover stringer, balustrade along it. The plan's walking line runs
smoothly (`walkingLine.js`: the flights' axes, the zones' walklines, the landings' turn corners rounded by tangent
arcs). Later (user): the regulation
warnings for the finished sizes, contract / payment-schedule documents. Later (user): contract / payment-schedule documents.

## Open items / known limitations

- The default L stair (a new project, generated) still has 4 `STRINGER-MIN-SECTION` warnings (no errors).
- Winders: one dusza distribution (even); a ~10 mm dusza can flip the housed recess order on the wanga; in a U with a
  0-tread middle flight and a barely fitting arc the two corner posts may overlap.
- Metal structure: sizes are placeholders, the steel is not checked, no fixings / welds / corner details.
- Not done: multi-arc profile transitions, curved plan paths, CNC output,
  shaped transition piece at a newel, PL load values for the structural check.
