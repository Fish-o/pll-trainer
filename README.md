# PLL Trainer

**https://pll-trainer-kappa.vercel.app** · a static app, no accounts, no server.

A recognition trainer for the last step of CFOP. It flashes one PLL case at a
time, you recognise it, run the algorithm on your cube without looking, and
after the last case the cube lands back on solved so you can check yourself.

No dependencies, nothing to install: open `index.html`. There is one optional
build step if you want the whole app as a single file (see **Speed** below).

```bash
python3 -m http.server 8000     # or just double-click index.html
```

## Deploy

Live at **https://pll-trainer-kappa.vercel.app**. Source at
**https://github.com/Fish-o/pll-trainer**.

```bash
npm run deploy      # vercel deploy --prod
```

Static output only, nothing server-side: `vercel.json` runs `node tools/build.js`
on Vercel and serves `dist/`, so every deploy ships the one-file build.
`dist/` is generated and git-ignored; the committed sources are `index.html`,
`styles.css` and `src/`.

**Auto-deploy on push** needs the repo connected in the Vercel dashboard
(*Project → Settings → Git → Connect Git Repository*), which is a browser
action — the CLI's `vercel git connect` fails until the Vercel GitHub App has
access to the repository. Until that is done, `npm run deploy` is the way to
ship, and it works from any clone with the CLI logged in.

## Speed

Measured, not asserted. `tools/perf.html` loads the app in an iframe at
1280×900 and prints the numbers; run it through any static server.

| | single file | dev (`index.html`) |
|---|---|---|
| requests / bytes | 1 / 70kB (21kB gzipped) | 7 / ~35ms of fetches |
| DOM interactive → load | ~14–23ms | ~25–26ms |
| one case: state + render + layout | 0.55ms | 0.57ms |
| one case: including paint | ~6ms above vsync | same |
| result screen, 20 minis | 1.4ms | 1.4ms |
| algorithms drawer, 21 cards | 1.6ms | 4.6ms (was) |
| 21 cases built at boot | 1.3ms | 1.3ms |

Where it comes from: rendered SVG is cached by picture, so a step is a string
swap and the 21-card drawer is built once per edit rather than once per open;
offscreen list items are `content-visibility: auto`; the run screen does not
fade in (a new pattern has to be there the instant you press `Space`, and
animating it cost a layer promotion per case); the top bar no longer uses a
backdrop blur it had nothing to blur.

```bash
node tools/build.js     # -> dist/pll-trainer.html, one file, zero requests
```

The single file is the fastest cold start: it removes six round trips to the
static server and works the same from `file://` or a host. The multi-file
`index.html` stays the source of truth — the build only inlines it.

## The loop

1. Pick how many cases are in a set (5, 8, 10, 12, 15 or 20) and press
   **Start** (or `Space`).
2. A case appears — by default the top layer opened out, with the front, left
   and right rows hanging off the sides and the back row above, so all four
   sides are visible at once and the run needs no buttons except `Space`.
   Every case comes up in any of its four rotations, and when it is turned you
   are told which AUF to run first (`U'`, `U2`, `U`) before the algorithm.
3. Run it on your own cube, blind. `Space` for the next case.
4. After the last one: **"Look at your cube."** If every algorithm went in
   cleanly it is solved. Tell it yes or no and it keeps the score.

`H` reveals the case name and algorithm for the current case.

### Why the set ends solved

The last case of a set is chosen so the whole sequence composes to the identity
(up to a final U turn): the app simulates every algorithm, then searches the
pool for a case that cancels whatever the previous ones did. A set is re-drawn
until such a last case exists, which takes a handful of tries with all 21 cases
available.

This means the algorithms are taken literally. If a case comes up turned, the
AUF shown with it (`U'`, `U2`, `U`) is part of the sequence — run that first,
then the algorithm, and add no AUF of your own at the end. If you turn the top
layer by instinct the cube drifts away from the model and the check at the end
will say "not solved".

## The 21 cases

The diagram for each case is derived, never hand-drawn: the app builds the state
that the algorithm solves, turns it by the case's AUF so it sits in the
orientation every alg sheet draws it in, and renders that. Edit an algorithm in
**Algorithms** and the picture is rebuilt from it — if the new algorithm is not
a legal PLL it says so and keeps the old one.

Because the picture comes from the algorithm, the case names and algorithms are
cross-checked against a printed PLL chart (12 of 21 matched the reference
patterns exactly, cell for cell, at the reference's AUF).

## Settings

- **Cases per set** — the last one is chosen to close the loop.
- **Case pool** — train only the cases you actually know.
- **View** — *Last layer* (default) opens the top layer out so all four sides
  are on screen; *Cube* is the real thing, where you can only ever see two
  sides and have to turn it; *Flat* is the printed-diagram layout.
- **Permutation arrows** — flat map only. They turn recognition into copying.
- **Hide the case after** — fades the case out so you have to hold the pattern
  in your head.
- Statistics and per-case timings live in `localStorage`.

## Keys

| Key | |
| --- | --- |
| `Space` | start / next case / again |
| `H` | reveal name and algorithm |
| `A` / `S` | algorithms / settings |
| `←` `→` | turn the cube (cube view) |
| `Y` / `N` | solved / not solved at the end |
| `Esc` | close a panel, stop a run |

## Files

```
index.html          the app (dev entry, loads src/ as separate files)
styles.css
src/cube.js         exact 3x3 model: every facelet has a 3D position and normal,
                    a turn is a rotation of the layer, no hand-written tables
src/pll.js          the 21 cases, derived states, set builder
src/diagram.js      flat last-layer map (12 side stickers + permutation arrows)
src/cube3d.js       the cube in 3D: rotate, project, cull, paint back to front
src/panel.js        the top layer opened out: four rows folded off the U plate
src/app.js          trainer state machine, settings, stats
tools/verify.js     node tools/verify.js — asserts the model and the table
tools/preview.html  the whole PLL sheet on one page (printing / eyeballing)
tools/perf.html     loads the app in an iframe and prints load/step/paint times
tools/build.js      inlines everything into dist/pll-trainer.html
tools/phase.html    drives the app into any phase for screenshots
dist/pll-trainer.html  built single file (generated, not edited)
```

`node tools/verify.js` checks the cube model against known identities
(`(R U R' U')^6 = I`, sticker cycles, `R M' L' = x`), asserts every algorithm
solves the state it was built from, that every derived diagram is a legal
last-layer permutation, and that all 21 are distinct up to AUF. All 84
presentations (21 cases × 4 rotations) are checked to end exactly solved when
their AUF is followed by their algorithm.
