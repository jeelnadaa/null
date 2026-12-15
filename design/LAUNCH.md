# LAUNCH.md: the null landing page and launch film

> **Status: draft, waiting for approval.** 15 December 2026. Built with DENT at All-out effort.
> Page: `site/`, served by Cloudflare from `wrangler.jsonc` at the repository root. Film: `video/launch/` (renders to `video/launch/out/`, the 16:9 cut is copied to `site/media/null-launch.mp4`).
> Follows `design/DESIGN.md` (the loom). Nothing here adds a second design system: same tokens, dyes, type, motion curves and woven controls.

## 1. Direction

**Concept.** *Off the loom.* The page is one bolt of cloth coming off a loom: the headline is woven into it, every section is woven in as it arrives, and the five dyed threads run down the whole page. The film is one unbroken move down a single warp, scored by a punched roll: every hole you see on the left plays a note.

**Mood:** precise, tactile, taut. **Never:** rustic, futuristic.

**Category cliché, and the divergence.** Local AI apps launch with a dark page, a violet or cyan glow, a centred gradient headline, a chat mock-up and a stock "AI" sound bed. This diverges on type (jacquard lettering made by the weave itself), colour (neutral grey, the work is the colour), imagery (only real output, with its model, seed and time), motion (weaving, plucking, punching), and sound (plucked strings and a loom's own rhythm).

**Chosen from three rendered directions** (A off the loom, B the card chain, C five strings): the user picked **A as the base**, with B's punched cards (models section, film score) and C's pluckable threads (hero, final section).

## 2. Decision log

| Decision | Choice | Why | Source |
|---|---|---|---|
| Effort | All-out | "go all out, do not hold back" | User |
| Extras | 3D loom moment, opt-in sound, 9:16 and 1:1 cuts, social image | Chosen "All of them" | User |
| Film | About 45 s, music and type, no narrator | Chosen | User |
| Hosting | `site/` on Cloudflare (static assets, `wrangler.jsonc`), replacing the GitHub Pages workflow | Chosen | User |
| Direction | A with B and C accents | Chosen from rendered style frames | User |
| Hero type | True jacquard: warp-faced satin letters in weft-faced ground, woven live by the app's own cloth shader | A title that is made the way the product makes things | Agent judgment |
| Proof | Only null's real outputs from `D:\AI-Lab\assets`, each with model, time and licence from its own record | No invented numbers, quotes or logos | DENT §3.2 |
| Router demo | The app's own routing rules (`apps/desktop/src/engine/catalog.ts`) running on the page | A demo that is the real logic | Agent judgment |
| Models | 61 cards from `registry/models.json`; the dyed holes show the model's share of the largest start model's size | Real sizes and licences | Agent judgment |
| Fonts | Special Gothic and Martian Mono, self-hosted, OFL | The product's own | DESIGN.md |
| Colour | The product's tokens and Natural dyes, both themes | No second system | DESIGN.md |
| Theme switch | Two states, system kept, persisted only when different (MWG dark-mode-toggle); the new colours arrive between the threads of the old (M7) | | MWG + DESIGN.md M7 |
| Film engine | DENT video kit, extended: serves the repo so the film uses the site's loom and three.js | One loom for page and film | DENT video kit + Override |
| Film score | `score_null.py`: Karplus-Strong strings from the roll, loom percussion (beater, shuttle box, shuttle swish), null's own Qwen3-TTS line, -14 LUFS | Sound from the product's world, no samples, no licences | Agent judgment |

## 3. Page sections

| # | Section | Job | Composition |
|---|---|---|---|
| 1 | Hero | Promise, action | Full-bleed WebGL loom; jacquard headline woven in 2 s; pluckable bare warp below |
| 2 | Watch it weave | Show the product doing the job | Pinned stage, scroll scrubs a real 25 s job through 8 real steps; steps scroll past |
| 3 | Pictures | Range of real output | Horizontal bolt, scrubbed by vertical scroll; hover loupe shows the threads |
| 4 | Edit with words | Prove targeted edits | Text left, before/after bead right |
| 5 | Video | Real clips | Offset pair, woven in row by row, then play (pausable) |
| 6 | Sound | Real speech, music, effect | Full-width rows; each thread is a moment of sound, lit as it plays |
| 7 | 3D | Picture to model | Pinned; real GLB wound points → thread → clay → material by scroll; drag, keys, buttons |
| 8 | Words | Routing | Centred composer running the app's rules, with chips |
| 9 | Dictation | Hold to talk | Big key; plays a real Kokoro sentence and writes it as heard |
| 10 | Real bars | Honest progress | Three bar kinds scrubbed; measured speeds as a selvedge list with counters |
| 11 | Models | Size and licence doubt | Perforated title; punched cards punched as they pass the reader; table of all 61 |
| 12 | Pipelines | Chains | Four real nodes on one thread that draws itself |
| 13 | Private | Privacy | The ∅ with its five threads pulled through on scroll; title under tension (font width) |
| 14 | Agents | MCP | Terminal with copy |
| 15 | Get it | Download | Pluckable loom, woven title, three systems with honest status |
| 16 | Film, FAQ, footer | | Embedded film with captions; native `<details>` |

## 4. Motion inventory

| ID | Motion | Purpose | Reduced motion |
|---|---|---|---|
| P1 | Hero headline woven in by a shuttle, 2.1 s | First view, the concept in one move | Woven at once |
| P2 | Bare warp plucked by the pointer, spring physics, optional sound | Play with a purpose: what is alive | Off on touch; still works |
| P3 | Woven section titles, row by row, shuttle along the front (M11) | First view of each section | Shown woven |
| P4 | Scrubbed weave of a real job (M1, M2) | The product's signature, honestly paced | Final picture |
| P5 | Horizontal bolt + meter | Scroll story | Native horizontal scroll with snap |
| P6 | Loupe on hover | See the threads | Pointer only |
| P7 | Before/after bead, one demonstrative pass on arrival | Explain the control | No pass |
| P8 | Video rows (M2 row mode) | Frames arrive as made | Plays nothing until asked |
| P9 | Sound threads light and hum (M4) | Audio seconds | No hum |
| P10 | 3D winding (M5) and turn | Real 3D stages | No auto-turn |
| P11 | Router label swap with spring | Feedback | Instant |
| P12 | Hold key press, fill, words as heard | Dictation | Same, no fill |
| P13 | Scrubbed bars, counters | Honest progress | Static |
| P14 | Card holes punched at the reader (M6) | Downloads punch the card | Static holes |
| P15 | Pipeline thread draws; ∅ pulled through; title tension | Scroll-linked moments | Final state |
| P16 | Header shrink, progress cloth, spine shuttle, section thread | Orientation | Same, no easing |
| P17 | View transition between threads (M7) | Theme change | Instant |
| P18 | Magnetic download button; stitched buttons tighten on hover | Pointer layer | Off |
| P19 | Varied reveals: rise, wipe, rows, scale | Rhythm | Shown at once |
| P20 | Parallax video and bars (scroll-driven, `@supports`) | Depth | None |

## 5. Film

**Bible.** One unbroken move down a single warp. Transition grammar: the cloth scrolls up off the loom (one family); the climax is the only exception, a pull-back over a bolt of everything null made. Signature device: the punched roll on the left, which is the score. Colour: the dark ground, the work and the five dyes. Type: Special Gothic woven as jacquard, Martian Mono for facts.

| Time | Scene | Proof shown |
|---|---|---|
| 0–4 | The ∅ woven finer on every beat (hook in frame 1) | |
| 4–8 | "Made here. Thread by thread." woven | |
| 8–10 | Name and what it does | |
| 10–15 | Prompt → bread woven in 8 steps | Z-Image Turbo, seed 51410, real job 25 s, labelled as shown faster |
| 15–18 | "Change the fabric to violet velvet" | FLUX.2 Klein 4B, 33 s |
| 18–21 | Lighthouse clip, rows then playing | Wan 2.2 TI2V 5B |
| 21–28 | null's own voice line, threads lit as it speaks | Qwen3-TTS |
| 28–32 | Toy train wound to a textured model | TRELLIS.2, 99 s |
| 32–34 | Four prompts routed | The app's rules and default models |
| 34–36.5 | Three honest bars | |
| 36.5–40 | Nothing leaves; half a second of silence | SPEC.md: no cloud, no accounts, no telemetry |
| 40–43.5 | Bolt of 16 real results woven in a wave | |
| 43.5–47.5 | Lockup, line, download, repository | Real URL |

Outputs: `out/null-launch-16x9.mp4`, `-9x16.mp4`, `-1x1.mp4` (60 fps, motion blur in fast windows), `out/film.srt`, `site/media/null-launch.vtt`, poster.

## 6. Licences

| Material | Source | Licence |
|---|---|---|
| Pictures, clips, speech, music, effect, 3D model | Made by null on this laptop; each item's model licence is shown beside it (Apache 2.0, MIT, DINOv3, Stability Community) | Per model, as recorded by null |
| Special Gothic, Martian Mono | Fontsource (copied from the app) | SIL OFL 1.1 (`site/fonts/OFL-*.txt`) |
| three.js (bundled subset) | npm, from the app's node_modules | MIT (`site/js/three.min.js` header) |
| Cloth shader, loom, roll, score, sounds | Written for null | Own work |
| DENT video kit `render.py` | DENT plugin | Apache 2.0 |

## 7. Changelog
- 15 December 2026: first version of the page and the film.
