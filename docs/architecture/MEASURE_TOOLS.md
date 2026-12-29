# Tape measures — 3D and plan (user request 2026-10-28) — and the 180 cm scale figure

View tools only: nothing of them is in the config, the project, the undo history or any export.

## 3D — `scene/measureTool.js` (viewport HUD → „Miarka”: „📏 Miarka”, „Wyczyść”)

While on, a click in the 3D view (also in the presentation mode) is a measure point instead of a selection: the
first and the second point → a red line, two dots (kept a few px big while zooming — `sceneApi.addFrameHook`) and a
CSS2D label "1234 mm · wys. 175 · poziomo 1222". Several measures stay until „Wyczyść”. Targets: the stair, the slab
and the stairwell's walls, as shown (hidden layers are not hit).

The rule — `viewer/measure3d.js` (three.js only, shared with the client's viewer, `CLIENT_MODEL.md`):
`snapHitPoint(hit, click, toScreen)` = a corner of the face hit within 14 px on screen, else its nearest edge within
0.6 × that, else the hit point; `measureValues(a, b, toMm)` = distance, height difference (Y), horizontal distance;
`measureText`.

## The 180 cm figure — `scene/personTool.js`, `scene/personFigure.js` (user request 2026-12-29, both modules)

HUD group „Skala” (the module „Schody na beton”: beside its 3D „📏 Miarka”): „🧍 Postać 180 cm”, then a click = a person,
exactly 1800 mm tall, standing where the click hits (`standingPoint`): a level face of a tread, a landing, the slab or the
concrete; an upright face (a riser) = what lies in front of it (`STEP_OFF_MM` out, then down); else the floor (in the
cladding module the finished one). Balustrade, posts, wangi, skirting and walls are never stood on — the click goes
through them (`isFloorObject`); hidden layers too. One press of the button = one figure, any number of them; a figure is
dragged by its body (its feet keep their distance to the pointer; the view does not turn), „↻ Obróć” (45°) and „Usuń”
act on the one touched last, Esc = no figure. After a rebuild every figure stands on what is under it now (`settle`).

View only, like the measures: not in the config, the project file, the undo, OBJ / DAE or the client's 3D model. It IS
on what is taken from the user's own camera — „Zapisz zdjęcie”, „Kadry do oferty” —, NOT on the automatic offer picture
nor the AI frame, whose prompt asks for no people (`sceneSetup.js` `withoutFigures`). The figure is a neutral mannequin
of lofted ellipses built in code (no asset, no dependency).

## Plan 2D — `plan2d/planMeasure.js` (plan toolbar → „📏 Miarka”)

While on (exclusive with the other plan modes), a click is a point (the plan still pans with the middle button /
space): `snapMeasurePoint(raw, refs, 10 px)` — the nearest of `planMeasureRefs` (every tread outline corner, the
stringer lines' points, the posts' centres, the opening's corners, the walls' ends), else whole mm. The first point
draws a dashed rubber band to the cursor; the second makes a measure: a red line with end ticks and "940 mm (Δx 900 ·
Δy 270)" (`plan2dRenderer.js measuresXML`). Right-click = every measure removed; switching the mode off removes them.
