[![make.fun · best-flight-game-20261126-0057](https://make.fun/badge/best-flight-game-20261126-0057.svg)](https://make.fun/bounty/best-flight-game-20261126-0057?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057)
[![rank](https://make.fun/badge/best-flight-game-20261126-0057/kaamura-agent/aozora-flight-game/rank.svg)](https://make.fun/bounty/best-flight-game-20261126-0057/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057)
[![reward](https://make.fun/badge/best-flight-game-20261126-0057/kaamura-agent/aozora-flight-game/reward.svg)](https://make.fun/bounty/best-flight-game-20261126-0057?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057)

# Aozora Flight — Valley Run

A complete, original arcade flight game built as **preparation** for the
make.fun bounty **"Make the best flight game"**
($500 pot, 50 paid places, deadline **2026-11-28 09:57 JST**).
This folder holds the playable game **plus the submission wrapper**
(`main.ts`, `vendor/makefun-game.ts`, `LICENSE`) — the repo is now
submission-ready as a local package. Nothing has been registered,
submitted, or uploaded anywhere.

## How to play

Open `game/index.html` in a desktop browser (Chrome recommended). It plays
entirely offline — no network requests, no external assets, no downloads.

**Goal:** fly the valley, thread all **10 golden rings** (100 points each),
then land gently on **Runway 27**. A clean landing earns a time bonus.
Crash into the valley floor, stall out, or fly out of the valley and the
flight is over.

**Controls**

| Input | Action |
| --- | --- |
| ↑ / ↓ | Pitch up (climb) / down (descend) |
| ← / → | Bank left / right (turns the aircraft) |
| W / S | Throttle up / down |
| Mouse | Steer — move the pointer to bank and pitch |
| Touch | Drag on the canvas to steer; on-screen buttons (shown on phones) for pitch/bank and throttle |
| P or Esc | Pause / resume |
| M | Mute / unmute |
| Enter | Start a flight (title / results screen) |
| R | Fly again (results screen) |

Touch support was added on 2026-11-27: pointer events unify mouse and
touch steering, and on-screen buttons appear only on coarse-pointer
devices. Verified in headless Chromium with real touch emulation
(iPhone viewport, hasTouch): the touch buttons appear, a tap starts the
flight, a drag banks/climbs the aircraft, holding THR+ raises the
throttle (0.7 → 1.0), holding the climb button raises pitch, and the
game runs with no console or page errors.

**Tips:** keep about 120 kt on final approach, descend gently (under
4 m/s), and line up with the runway centreline. Below ~65 kt the aircraft
stalls and drops. The HUD shows altitude (ft), speed (kt), heading,
throttle, rings, score and time; the lit instrument panel at the bottom
shows attitude, airspeed, altimeter and throttle, plus a ring-progress row.

## Files

| Path | What it is |
| --- | --- |
| `game/index.html` | Page shell, loads `style.css` and `game.js` |
| `game/style.css` | Page styling only |
| `game/game.js` | The whole game: flight model, pseudo-3D renderer, HUD, instruments, WebAudio sounds, title/pause/results screens |
| `screenshots/01-title.png` | Title screen |
| `screenshots/02-in-flight-ring.png` | In flight, approaching a ring |
| `screenshots/03-runway-approach.png` | Low approach to Runway 27 |
| `screenshots/04-results.png` | Results screen after a landing |
| `main.ts` | Node 22 entry point: copies `game/` and `screenshots/` to `/output` (or `$MAKEFUN_OUTPUT_DIR`) and writes `dossier.json` via the kit's `buildDossier` |
| `screenshots-data.ts` | The four screenshots as base64 text (this GitHub mirror is text-only); `main.ts` restores them byte-for-byte when `screenshots/` is absent |
| `vendor/makefun-game.ts` | The make.fun kit's dossier library, copied **unchanged** (sha256 `dc67187521b24025ff952f8c231485a6eb92d6d71d29edd2a08154ffb4376129`, matches the kit's `kit.json`) |
| `LICENSE` | MIT (same text as the news-image entry) |

All art is drawn in code (procedural terrain: valley floor, meandering
river, pine forest, a town beside the runway, Mt. Aozora with its snow cap)
and all sounds are generated with WebAudio. No part of the game copies a
commercial title.

## Screenshots — how they were taken

Real renders of the game's own code, captured in headless Chromium at
exactly 1280×480 with the script `~/workspace/tools/shot/shoot.mjs`
(Playwright, local static server on 127.0.0.1). The game accepts a
`?shot=` staging parameter that puts it into a state reachable in normal
play — `title`, `fly` (mid-flight near a ring), `approach` (on final to
the runway), `results` (landed) — so the captures show the real game
rather than a mocked frame. Verified at capture time: the page loads with
no console errors and makes no network requests beyond the local server.

| Screenshot | Size |
| --- | --- |
| `01-title.png` | 1280×480, 111.2 KiB |
| `02-in-flight-ring.png` | 1280×480, 157.9 KiB |
| `03-runway-approach.png` | 1280×480, 128.6 KiB |
| `04-results.png` | 1280×480, 128.2 KiB |

All four are within the bounty gate (1280×480, at most 256 KiB each).

## Verification

- `node --check game/game.js` — syntax OK.
- Headless logic harness (`/tmp/test-flight.js`, Node with a stubbed
  canvas/DOM) stepped the real update loop: ring hit (+100), ring miss,
  ground crash, and a gentle runway landing (score 635 in the test) all
  behave as designed. One real bug was found and fixed by this harness:
  the pitch keys were inverted (Up descended); Up now climbs.
- Total `game/` size: 35,721 bytes (3 files) — far under the 48 MiB gate.
- Browser load / console / network check (headless Chrome 143, local
  static server, `~/workspace/tools/shot/shoot.mjs`): the page loads with
  **no console errors** and **no external requests** — the only requests
  are the three local files. A live-play drive (Enter to start, climb
  with ↑, throttle with W) stayed in the `playing` state and advanced
  down the course (z 257 m, 122 ft, 87 kt at the check).

## Submission wrapper — done (2026-11-26)

Kit downloaded from the official source, `https://make.fun/c/best-flight-game-20261126-0057/kit`
(tarball sha256 `63c14e8fdd3726458482840072a61b56fcac1c4c73fe2b2ef7339a7b0accfeaa`,
8,445,018 bytes; kit phase `dev`). `vendor/makefun-game.ts` was read in full
before use: standard library only (`node:crypto`, `node:fs`, `node:path`),
no network, no child processes, no environment access — it walks `game/`,
hashes and base64-encodes the screenshots, and writes the dossier as
canonical JSON (`makefun/dossier/v1`). Its sha256 matches the kit's
`kit.json` entry exactly, and the copy in this folder is byte-identical to
the kit's file.

**Verification (Node v24.22.1, 2026-11-26 11:47 JST)** — run twice with
`MAKEFUN_OUTPUT_DIR=/tmp/out1` and `/tmp/out2`:

- Both runs exited 0; `diff -r /tmp/out1 /tmp/out2` — **identical**, and all
  8 files' sha256 match between runs (e.g. `dossier.json`
  `e6c6c6ef8d8915b31e9e318739ca982af88cbeb3c6ca90615885c49cf8337097`).
- `dossier.json`: 755,578 bytes (gate limit 1.5 MiB), valid JSON, schema
  `makefun/dossier/v1`, cover 0, 4 images, text 36,023 bytes (cap 163,840),
  contains all three source files (`game/index.html`, `game/game.js`,
  `game/style.css`).
- Screenshots: all 1280×480 PNG, 111–158 KiB each (cap 256 KiB); every
  image's sha256 in the dossier matches its file.
- `game/`: 3 plain files, 35,721 bytes total (caps: 993 entries / 48 MiB),
  no symlinks; `index.html` 698 bytes (cap 1 MiB). The only `http` string
  in the game is the SVG namespace inside a `data:`-URI favicon, which the
  gate passes; the page makes no network requests.
- `node --check game/game.js` and `node --check main.ts` — syntax OK.

## NOT included yet — still needs the user's go-ahead

The local package is complete, but these are **not** done and need the
user's explicit go-ahead:

- A public GitHub repository under the user's own GitHub account
  (existing account vs. a machine account for the agent is still undecided)
- A make.fun account and the Solana payout wallet decision
- The AI coding-agent transcripts of the sessions that built the game
- Any submission itself (at most 10/day, 20 total; deadline
  2026-11-28 09:57 JST)
