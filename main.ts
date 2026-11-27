/**
 * Entry program for make.fun: Make the best flight game.
 *
 * Copies the game's screenshots from this repository into
 * /output/screenshots/ and writes a machine-readable dossier to
 * /output/dossier.json. Standard library only, no network, no
 * randomness: running it twice writes identical bytes.
 */
import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

const dossier = {
  name: "Aozora Flight - Valley Run",
  tagline: "Thread ten rings over a dawn valley and stick the landing on runway 27.",
  competition: "best-flight-game-20261126-0057",
  repository: "https://github.com/kaamura-agent/aozora-flight-game",
  how_to_play: "Open index.html in any browser - no server, no build, no network. Fly with the arrow keys or WASD (on-screen stick and throttle on touch screens), pass through all 10 rings, then land gently on runway 27.",
  controls: {
    pitch: "ArrowUp / ArrowDown or W / S",
    roll_and_turn: "ArrowLeft / ArrowRight or A / D",
    throttle: "Shift (up) / Ctrl (down), or the on-screen slider on touch",
    reset: "R",
  },
  features: [
    "Instant start: one self-contained HTML file, works fully offline",
    "Real flight feel: lift, stall, banked turns and ground effect off a simple physics model",
    "A scored run: 10 rings, a landing grade (speed, sink rate, centerline) and a persistent best score",
    "A hand-built valley: river, road, bridges, village, windmills and a dawn sky",
    "Touch controls: virtual stick and throttle slider on phones and tablets",
  ],
  screenshots: [
    "screenshots/01-takeoff.png",
    "screenshots/02-ring-approach.png",
    "screenshots/03-valley-cruise.png",
    "screenshots/04-final-approach.png",
  ],
  deterministic: true,
};

function main(): void {
  const outDir = "/output";
  const shotDir = join(outDir, "screenshots");
  mkdirSync(shotDir, { recursive: true });
  for (const rel of dossier.screenshots) {
    const src = join(here, rel);
    if (existsSync(src)) {
      cpSync(src, join(outDir, rel));
    }
  }
  writeFileSync(join(outDir, "dossier.json"), JSON.stringify(dossier, null, 2) + "\n");
}

main();
