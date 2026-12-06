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
   Below the front row sits the solved row underneath it, so the colour that
   belongs on the side facing you is always on screen.
   Every case comes up in any of its four rotations, and working out which AUF
   that rotation needs is part of the exercise — nothing on screen tells you
   before you have decided. `H` afterwards does.
3. Run it on your own cube, blind. `Space` for the next case.
4. After the last one: **"Look at your cube."** If every algorithm went in
   cleanly it is solved. Tell it yes or no and it keeps the score.

`H` reveals the case name and algorithm for the current case, including the AUF
that rotation needed, so you can check your own reading of it.

### Why the set ends solved

The last case of a set is chosen so the whole sequence composes to the identity
(up to a final U turn): the app simulates every algorithm, then searches the
pool for a case that cancels whatever the previous ones did. A set is re-drawn
until such a last case exists, which takes a handful of tries with all 21 cases
available.

This means the algorithms are taken literally. If a case comes up turned, its AUF
(`U'`, `U2`, `U`) is part of the sequence — run that first, then the algorithm, and
add no AUF of your own at the end. The app does not say that AUF before you run
the case: recognising which way the layer has to turn is half of the skill being
trained, so it is yours to work out and the reveal afterwards is the check. If you
turn the top layer by instinct instead of matching what was drawn, the cube drifts
away from the model and the check at the end will say "not solved".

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

## The validator (Rust)

`validator/` is a second, independent implementation of the cube — cubie model,
move permutations computed by rotating 3-D positions (no hand-written tables),
the last-layer group, the case classes, and a reader that decides whether a
*drawing* is a state a cube can be in. It has no dependencies.

```bash
cd validator
cargo test                                  # 9 exhaustive tests, 0.01s
cargo run --release -- group                # 288 states, 72 classes, the partition
cargo run --release -- ring FRBRBLBFFLLR    # is this picture real, and which case
cargo run --release -- layout panel         # do the walls put stickers where physics does
cargo run --release -- picture <ring> --layout panel
cargo run --release -- audit                # all 84 pictures through each layout
```

Its whole point is the last three commands: the JavaScript proof compares the app
with itself, but this asks whether what is *drawn* is reachable — sticker
multiset, corner twists, edge flips, and the parities of the corner and edge
permutations.

### What it found

`src/panel.js` drew the left wall top-to-bottom as `ring[9], ring[10], ring[11]`,
but in a top view `ring[11]` is the top sticker and `ring[9]` the bottom one. The
wall was mirrored, so the picture on screen was not the state the app held:
**56 of the 84 pictures were states no cube can reach** (mixed corner/edge
parity, or a corner cell showing two stickers that never share a cubie). Only the
28 whose left wall happened to be symmetric survived. Fixed by drawing
`[11, 10, 9]`; `tools/proof.js` section 9 now derives every wall from
`cube.geom` and fails if a renderer disagrees, and `tools/mutations.js` reverses
the wall again to prove the check has teeth.

## Mathematics

Four layers, from cheapest to most convincing:

| | |
| --- | --- |
| `node tools/verify.js` | smoke test, ~1s: the model's known identities and the 21 cases are well formed |
| `node tools/proof.js` | 3020 exhaustive checks (below) |
| `node tools/audit-chart.js` | the table against a printed PLL chart that neither I nor the app wrote |
| `node tools/mutations.js` | plants 11 real bugs and requires the suite to catch every one |

`npm test` runs verify, proof and the chart audit.

**What `tools/proof.js` establishes, not by spot-checking but by enumerating:**

- *The model.* Every move is a bijection of the 54 stickers with order dividing
  4, face turns move exactly 20 stickers and leave the centres alone, slices move
  12, whole-cube turns move 52. Six sticker cycles read off a physical cube are
  the only outside assumption (they pin the handedness); from them follow
  `(R U R' U')^6 = I`, `(R U)^105 = I`, Sune order 6, `R M' L' = x`, and the
  corner/edge parity law.
- *The group.* The 21 algorithms and their inverses generate exactly 288 states,
  and those 288 are exactly the pairs of corner and edge permutations of equal
  parity — 24 × 24 / 2. So the algorithm set is complete for the last layer.
  The 288 divide into 72 four-element AUF classes.
- *The partition.* Taking a case to be everything one algorithm finishes with any
  AUF before it and any AUF after it — `{U^a · A⁻¹ · U^b (solved)}` — the 21
  cases are pairwise disjoint and cover all 284 states that are not solved up to
  AUF. Nothing is counted twice and nothing is missing.
- *Every picture.* All 84 (21 cases × 4 rotations): a legal PLL state; three
  stickers of each side colour and none of the top colour; the two stickers of
  every corner cell sit on one cubie with perpendicular normals and **the same
  handedness for all four corners**, which is what rules out a mirror image, i.e.
  a pattern no physical cube can show; and the literal instruction the screen
  shows (`U'` plus the algorithm, parsed from the printed strings) solves that
  exact state to a solved cube.
- *Recognition.* All 84 pictures are distinct and no picture belongs to two
  cases, so a picture always means exactly one case.
- *The set loop.* Over the full pool at 8 set sizes, every one of 231 small pools
  (21 singletons + 210 pairs) and single-case pools, every returned set has the
  requested length, uses only pool cases, replays from solved to exactly the end
  state the app reports, and never claims to close the loop unless it does. The
  end state is re-checked with `isSolved`, deliberately not with the `aufFixes`
  helper the builder itself uses.
- *The guard.* Nine kinds of bad algorithm are refused and never drawn.

**What it does not establish.** That the algorithms are the ones you personally
want (they are taken from published sheets and their *labels* are cross-checked
against a printed chart, 21/21 under the same colour convention), that the
22nd-century naming of Ja/Jb and Ra/Rb is the convention you learned, or
anything about how the app looks.

**The chart audit.** `tools/audit-chart.js` reads the 21 rings out of
`/tmp/pllresearch/ref_rings.json` (a printed chart nobody here wrote), turns
each into a cube state, and asks which of the app's case classes that state
belongs to: 21/21 match the label printed on the chart, under one single reading
of the ring for the whole chart. That is the only check in the project with an
outside oracle; the rest compare the app with itself.

**Mutation testing.** A suite that cannot fail proves nothing, so
`tools/mutations.js` copies the tree and breaks it: inverted turn direction,
unrotated normals, wrong ring face order, mirrored ring, swapped corner slots, a
table label swapped between cases, the AUF dropped, the AUF reversed, a builder
that lies about closing, the guard removed, `aufFixes` stubbed. All 11 are
caught. Writing this test found a real hole: the set-builder section had been
judging "solved" with `CK.aufFixes`, the same helper the builder uses, so a bug
in that helper would have hidden behind it. It now uses `isSolved` on the four
turns of the state.
```