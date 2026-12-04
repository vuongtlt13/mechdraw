# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

MechDraw is a TypeScript web site for technical-drawing (vẽ kỹ thuật) exercises. Geometry runs in the browser; a local Node backend calls Claude vision for image analysis. Interactive self-contained HTML output is a goal, not yet implemented.

Upload a drawing → Claude vision (or any chat AI, via the copy-prompt button) returns JSON → `src/image/` cleans it up and rebuilds a solid → `src/geometry/` draws it.
- `src/image/schema.ts` is the JSON contract (zod). `prompt.ts` holds the prompt shared by the backend and the copy button; change the prompt there only.
- `snap.ts` moves axis-aligned lines onto real pixels; `calibrate.ts` links labels to dimension lines and derives mm scale (units are mm, confirmed by the user); `infer.ts` recognises one family only: a trapezoid prism with rectangular pockets open to the top and vertical round holes, and refuses anything else rather than guessing; `backproject.ts` projects the solid back onto the input views and scores the match.
- `nominal.ts` snaps the rebuilt symmetric solid to the numbers printed on the drawing (within 1.5 mm), so every generated view carries those numbers; it records each change as an assumption. `src/geometry/dimensions.ts` picks which dimensions go on each view and section (each size once, small ones nearer the part than overall ones, all outside the view); `render.ts` draws them with the number above a horizontal line and left of a vertical one.
- `src/geometry/prism.ts` is the solid; `views.ts` computes edges with hidden lines by testing the 3D solid along the line of sight; `section.ts` computes full sections (cutting plane parallel to the view, TCVN: front section cuts at y, side at x, top at z, default is the middle); `render.ts` draws SVG.
- `src/image/ui.ts` is the whole image UI. `server/index.ts` is the local API (`/api/analyze`, `/api/models`).

Second problem type (`#truc-do`): one isometric (vuông góc đều) drawing → three orthographic views. Same flow as the first tool: image → prompt (`ISO_TASK_PROMPT`, appended to `TASK_PROMPT`; the server takes `kind: 'iso'`, the copy button uses `isoStandalonePrompt`) → the same JSON → the user edits it → one button runs `inferIso` and draws. `mountImageUI(container, kind)` serves both tools.
- `src/geometry/iso.ts`: isometric projection (x up-right 30°, y down-right 30°, z up, scale 1), `classifyEdge`, `liftVertices`. `views.ts` `traceEdges(..., 'iso')` also gives hidden lines for the isometric view; `iso-view.ts` draws a prism in it.
- AI pixel coordinates are only used to find relations and to compare shapes; sizes come from the printed numbers. `iso-dimension-links.ts` ties each number to its two extension lines and two object endpoints, and reports an ambiguous one (the sample's "5") instead of guessing.
- `iso-infer.ts` first tries `iso-prism.ts`: it fits the trapezoid-prism family (flat top, shoulder, underside notch, top slot, end pockets with or without a floor, one vertical hole from the arc found by `iso-circle.ts`, or a round groove across the top whose radius is the printed `R` label). `Prism.cuts` is that groove: a cylinder along y through the whole depth, centre on the top surface; `views.ts` `topAt` gives the surface height with it cut. Each parameter is a printed value on the axis its dimension line runs along (that tells 45 long from 46 deep); candidates are scored by projecting back onto the drawn edges (`projection-match.ts`) and accepted only at 97% both ways. Assumptions are stated: symmetric about the mid planes (user confirmed), hole through the whole height (the picture shows only its rim), groove centred on the top surface and the middle of the length, end pockets through to the bottom when no floor is drawn. A doubt about one printed number (pixel length off, extension lines ambiguous) is held back and dropped only if the fitted part uses that number and reproduces the drawing; a wrong radius or length makes the fit fail and is named in the warning.
- If the family does not fit, `inferIso` falls back to `cells.ts` (a part of axis-parallel boxes as a lattice of cells; `liftVertices` + greedy block removal). Any ellipse or line off the three axes is refused there, with the reason shown.
- Dimensions: `dimensions.ts` `features()` reads 6- and 10-vertex outlines; `lineAt` puts a dimension line inside a notch or slot. `bracketSectionDimensions` does the same for sections. Fixtures in `src/image/fixtures/` are real AI readings: `iso-bracket.json` and `iso-bracket-2.json` (two readings of the Ø20 bracket) and `iso-groove.json` (the R15 part). Tests run on them.
- Not built: other solid families (anything off the prism family and boxes), several holes, blind holes, a groove not centred or combined with a slot, curved faces other than the vertical hole and the top groove, hidden lines as input, `iso-prism` for an asymmetric part. `round-solid.ts`, `cylinder.ts` and `constraints.ts` are tested building blocks that nothing calls yet.

The home page (`src/main.ts`) is a hash-routed shell: `#` is the home with one card per tool, `#giai-bai-tap` and `#truc-do` each mount their tool once and keep it when you go back. The earlier 8×8 voxel prototype was removed. Not built: arbitrary planes, multiple planes, half/stepped/revolved/local sections, dimensions on the side view, 3D viewer for the real solid, self-contained HTML export. Update this file as modules land.

Gotchas:
- AI output coordinates are only estimates. A model labelling thin lines `unknown` is normal; `isGeometry()` in `infer.ts` treats them as object edges and the UI lets the user set the style.
- `infer.ts` mirrors left/right features only when every pair agrees within 1.5 mm, so a real asymmetry is kept.
- A local shell hook may rewrite some commands; when a script's output looks unrelated, run it as `node --import tsx file.ts > out.txt` and read the file.

## Commands

Package manager is pnpm (Node 20).

- `pnpm dev` — local Vite web server and image-analysis API; `pnpm dev:web` and `pnpm dev:api` start them separately. API requires Anthropic credentials; it is local-development-only, not secured for public deployment.
- `pnpm build` — typecheck, then production build to `dist/`
- `pnpm typecheck` — `tsc --noEmit` only
- `pnpm test` — Vitest, single run
- `pnpm test:watch` — Vitest watch mode
- Single test: `pnpm vitest run path/to/file.test.ts` (add `-t "name"` to filter by test name)

No linter is configured yet.

## Docker

`docker compose up --build` serves the built site at http://localhost:8080 (or `docker build -t mechdraw . && docker run -p 8080:8080 mechdraw`). Two stages: Node 20 + pnpm 9.15.9 run `pnpm build`, then `nginx-unprivileged` serves `dist/`. The image has no Node server and no API, so there is nothing to configure and no key to supply: images are read outside the app (copy the prompt, give it to ChatGPT with the image, paste the JSON back), and the page hides the built-in "Phân tích ảnh bằng AI" controls (`AI_BUILTIN = false` in `src/image/ui.ts`). `/api/*` answers 404 in the image. `.dockerignore` leaves out `server/`, the sample JSON/images and `.env*`. If you set `AI_BUILTIN` to true you also need the API, which this image does not include. The tests are not run in the image build; `pnpm build` runs `tsc`, so type errors do fail it.

## Problem scope

The tool must classify an exercise from an image and solve one of these types:

1. Two orthographic views → third view
2. Two or three orthographic views → axonometric projection
3. Axonometric projection → orthographic views
4. Orthographic or axonometric → section views (hình cắt) and cross-sections (mặt cắt)
5. Axonometric drawing with a cut

Axonometric kinds: isometric (vuông góc đều), dimetric (vuông góc cân), oblique cabinet (xiên góc cân).

Cutting: planes at X/Y/Z or arbitrary, multiple planes, and these section types: full, half/combined, stepped, revolved, local (broken-out).

Output must show: interactive 3D model, 2D views, dimensions, hidden lines, centerlines, cutting-plane lines, and hatching on cut faces. The user must be able to choose the views, projection method, cutting plane and cut position, and export the drawing.

## Architecture decisions

- **3D model first.** Every exercise type goes through an intermediate 3D geometric model. Views, axonometrics and sections are all computed from that model, never drawn directly from input.
- **No image-generation AI.** All drawings come from geometric computation.
- **Image reading via Claude vision, to structured JSON.** The model only extracts exercise type, lines and dimensions from the image into a JSON schema. All geometry is done in code. The user can edit the JSON before the model is built.
- **Back-projection check.** After reconstructing the 3D model, project it back onto the input views and compare. A mismatch is a failure, not something to hide.
- **Explicit assumptions.** If dimensions are missing, or the views do not determine one unique solid, the output must state each assumption it made. Never silently pick one.
- **Output is a self-contained page** that opens directly in a browser: 3D viewer plus 2D (SVG) views.

## Conventions

- `tsconfig.json` is strict with `noUncheckedIndexedAccess`, so indexed access returns `T | undefined` and needs handling.
- UI text and user-facing messages are in Vietnamese.
