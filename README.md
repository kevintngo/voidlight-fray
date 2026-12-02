# Voidlight: The Fray

A third-person action game that plays in the browser: open ground adrift under a storm, a great sword, ten spells, and
things much larger than you.

**Play it: https://kevintngo.github.io/voidlight-fray/**

![A hooded knight with a great sword stands in the rain on wet black rock; two towering creatures wait in the mist ahead](public/og.jpg)

## Run it yourself

```bash
npm install
npm run dev
```

Then open http://127.0.0.1:5197. The title screen asks who goes in; `?level=fray&hero=vesper` in the address goes straight in.

| | Keyboard and mouse | Touch |
| --- | --- | --- |
| Move | W A S D | Stick under the left thumb |
| Strike (toward the pointer) | Left mouse button, or J | Hold the large button |
| Jump | Space (let go early for a short hop; strike in the air to come down blade first) | Jump button |
| Camera | Hold the right mouse button and drag | Drag on the open screen |
| Spells (aimed at the pointer) | Q E R F C V, or 1 to 6 | Tap a spell to cast at the nearest enemy; press and drag to aim it |
| Loadout (which six of the ten spells you carry) | Tab | Button in the top corner |
| Menu | Esc | Button in the top corner |
| Zoom | Mouse wheel | Pinch |

**The place.** The Fray: a ring of islands joined by bridges of rock. A glowing meadow, a boneyard, a cinder reach and a
shelf of crystal, with sea stacks, broken arches and the hand of something enormous standing in the depths around them.
It rains, barely; the ground is wet through, puddles mirror the sky, and lightning walks the horizon.

**What lives there.** Not much, and all of it large: spinnerets (the size of a hound, in pairs), tenters (six metres of
stilts) and distaffs (drifting bells that discharge). A dozen or so across the whole place.

**Heroes.** The Star-Knight and Vesper.

**Spells.** Skybreak, Riftblade, Maelstrom, Tempest, Singularity, Faultline, Ember Lance, Void Star, Rime Sigil and Aegis.

## Tuning

- How hard it rains: `base` in `src/world/storm.ts` (0 none, 0.08 the drizzle it ships with, 0.8 a downpour). Streaks,
  splashes, ripples, fog, lens water and the storm's sound all follow it.
- How big the creatures are: `SIZE` in `src/foes/moves.ts`; where the packs keep: `FRAY_PACKS` in `src/world/fray/fray.ts`.

## Build and host

```bash
npm run build
```

The game is a static site in `dist/`, and every address in it is relative, so it can be served from any folder.

**GitHub Pages.** `.github/workflows/pages.yml` builds each push to `main` and puts the result on the `gh-pages` branch, which Pages serves (Settings, Pages: deploy from a branch, `gh-pages`, `/`).

**Vercel.** The Vite preset needs no settings (build command `npm run build`, output `dist`).

A link to the game unfolds into a card (`public/og.jpg`), and a card's picture has to be given as a full address. The Pages workflow and Vercel both tell the build the address by themselves. Anywhere else, or to use a custom domain, set `SITE_URL` for the build:

```bash
SITE_URL=https://example.com npm run build
```

## Layout

- `src/` the game. `src/world/fray/` is the place; `src/world/rain.ts` and `src/world/storm.ts` the weather; `src/audio/weather.ts` its sound; `src/foes/` what lives there; `src/spells/` and `src/vfx/` the effects; `src/ui/touch.ts` the phone controls.
- `public/assets/` what the game loads: models, textures, sounds, icons.
- `public/assets/models-lite/`, `hero-lite/`, `tex-lite/` the lighter set a phone is given instead (`src/core/device.ts`): half-size pictures, about half the triangles. `node tools/lite.mjs` remakes it after a model or texture changes.
- `tools/` the scripts that made those assets (`tools/assets.mjs` and `tools/fal.mjs`: concept image to 3D model; `tools/blender/knight-moves.py`: motion capture onto the knight).
- `src/dev/` development only: `?view=id,id` stands chosen models on a bare deck.
- `art/` the raw sources (concept art, unprocessed models) and the log of what generating them cost. Too large for the repository, so it is not in it; the asset scripts make it as they run.
