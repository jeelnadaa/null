# DESIGN.md: null

> **Status: waiting for approval.** 14 December 2026. Once approved, this is the source of truth for every screen.
> The design is working code in `apps/desktop`, not pictures. It becomes the real interface: only `src/engine/store.ts` (a simulated engine) is replaced by the backend.
> Built with DENT.

## 1. Overview

- **Product:** a local desktop app that makes images, video, audio, 3D and text on one laptop GPU.
- **Concept:** *a modern jacquard mill: you describe something, and you watch it being woven.* The jacquard loom was the first programmable machine. It makes one thing at a time, row by row, from punched cards, which is exactly how this laptop works.
- **Mood:** precise, tactile, taut. **Never:** rustic, futuristic.
- **Style move:** an original direction, not a catalogue style. The usual look for this category is a dark panel with a violet glow and chat bubbles. This differs in material, type, layout, imagery and motion.
- **Signature:** results that start as bare threads and are woven finer at every real step, on a live 3D loom.

**Principles**

1. Progress is never invented. Everything that moves during a job is driven by a real event.
2. The work is the most colourful thing on screen. The interface stays neutral.
3. The loom shapes how things look and move, never what they are called.
4. Anything seen can be changed, and anything that moves can be stopped.

## 2. Where the idea lives

| In weaving | In the app | Code |
|---|---|---|
| Cloth | An image, video or text being made | `weave/clothgl.ts`, `weave/Cloth.tsx` |
| Loom, shuttle, reed | The stage: the job running now | `loom/scene.ts` |
| Warp threads | GPU memory. On the loom, the share of dyed threads is the share in use | `loom/scene.ts`, `App.tsx` |
| Sounding strings | Audio: each thread's dyed length is the waveform | `loom/shaders.ts`, `ui/media.tsx` |
| Winding | 3D: points, thread, clay, material | `loom/shaders.ts` |
| Punched cards | Models. Each has its own pattern, and a download punches it | `screens/Models.tsx`, `tools/model-manager` |
| Weaving draft | The weave editor, and matrix statistics | `weave/draft.ts`, `charts/charts.tsx` |
| Selvedge | The edge of every result: type dots, model, seed, size, time, licence | `.selvedge` |
| Woven label | Buttons (stitched at both ends) and large titles | `.btn`, `WovenText` |

## 2b. Name and logo

**Name:** null. Always lower case, also at the start of a sentence. In code, null means *nothing here yet*, which is what an empty loom is.

**Mark:** the null sign, ∅, really woven. The slash is five threads, one per type, passing over and under the ring in turn, as in plain weave. **Wordmark:** four letters as upright threads, with one thread woven through. n and u are the same shape, turned around.

| Use | File in `design/logo` |
|---|---|
| Mark, 40 px and larger | `null-mark-on-dark.svg`, `null-mark-on-light.svg` |
| Mark below 40 px, one thread | `null-mark-small-on-dark.svg`, `null-mark-small-on-light.svg` |
| Wordmark; mark and wordmark together | `null-wordmark-…`, `null-lockup-…` |
| One colour | `null-mark-mono-…` |
| Windows app icon | `null.ico` (16 to 256 px), `null-icon-….png` |

- Where one strand goes under another it is truly cut, so the logo sits on any background without a box behind it.
- Keep clear space of one ring thickness (a seventh of the mark's width) on every side. Smallest sizes: mark 16 px, wordmark 18 px high. Below 26 px the wordmark is drawn without its thread.
- Do not close the gaps, change which threads go over, tilt it, outline it, or write Null or NULL.
- In the app it uses the person's own dyes. While something is being made, the thread takes that type's colour. The thread is pulled through on first sight and on hover, and not when motion is off.
- One source: `apps/desktop/src/ui/logo-shapes.ts`. Run `python apps/desktop/scripts/logo.py` to remake every file.

## 3. Colour

Neutral greys with no cast, so generated work is judged accurately. Five dyes, one per type, always with an icon or a label.

| Token | Light | Dark | Role |
|---|---|---|---|
| `--bg` | `#E9EAEA` | `#131415` | Page |
| `--surface` | `#F4F5F5` | `#1A1B1D` | Cards |
| `--raised` | `#FFFFFF` | `#232527` | Fields, menus, dialogs |
| `--sunk` | `#DFE1E1` | `#0D0E0F` | Stage, tracks, wells |
| `--ink` | `#16181A` | `#ECEDED` | Text and main buttons |
| `--soft` | `#53585B` | `#A5AAAD` | Secondary text |
| `--line-strong` | `#7D8283` | `#74797D` | Field borders |
| `--bad` / `--good` | `#A3231A` / `#1D6B45` | `#FF9A8C` / `#7FD3A6` | Problem, improvement |

| Dye set | Image, video, audio, 3D, language (light) | (dark) |
|---|---|---|
| **Natural** (default) | `#AF2E26 #2C5FB4 #9E7314 #017559 #893A8C` | `#E16852 #5485D7 #DEB049 #37A885 #D190D4` |
| Harbour | `#9A3E02 #037AB0 #917E2D #216747 #623E96` | `#D17840 #2C8BC4 #DBC368 #50B584 #B198E1` |
| Orchard | `#B63859 #3669B2 #A17025 #1D672F #743586` | `#D35E72 #5685D4 #F5C15C #62BB78 #CE9BDF` |
| Mineral | `#A73608 #2460B7 #94791F #0E7768 #842064` | `#CD6E4C #4386DE #E0C262 #4CAF98 #E98FC8` |

**How the dyes were made.** The first version passed the usual check, which only compares neighbours. Checking *every* pair showed that image and audio looked alike to some colour-blind people. `apps/desktop/scripts/dyes.mjs` now moves each designed colour as little as possible until every pair is at least 15.5 apart for typical sight and 8 apart for red-green colour blindness (OKLab × 100), with at least 3:1 contrast on every surface. An automated test keeps it that way. Custom dyes get the same check live, in plain words.

Text on a dye uses `--dye-deep`, a darker step. Matrix cells run through one neutral scale, with pure black or white numbers, because one of the two always reaches 4.5:1.

## 4. Type

| Face | Used for | Why | Licence |
|---|---|---|---|
| **Special Gothic** (variable width and weight) | Everything. Titles at 76 to 85% width, text at 100% | A sturdy industrial gothic, like a mill's own lettering. Uncommon, and one family covers every size. | SIL OFL 1.1 |
| **Martian Mono** (75% width) | Measurements: seeds, times, sizes, keys | Reads like a technical note on cloth | SIL OFL 1.1 |
| **Woven titles** | Welcome, empty screens | Not a font: the same engine weaves the words | Own work |

Sizes at 100%: 11.5, 13, 14.5, 17, 23, 32, 46 px. Text scales from 90 to 130%.

## 5. Space, shape and controls

- Steps of 4, 8, 12, 16, 24, 36 and 56 px, multiplied by density: compact 0.84, standard 1, roomy 1.16.
- Corners are 2 px. Cloth is cut, not moulded. Depth comes from tone and lines; only floating things have shadows.
- Every browser control is drawn for this design: select (a thread stack), switch (a shuttle crossing), slider (a bead on a thread), checkbox, search, colour field, progress, tooltip, scrollbar, selection and caret.

## 6. Layout

| Screen | Purpose |
|---|---|
| Chat | Make things. Three arrangements: Talk, Stage, Wall |
| Library | Everything made, never cropped, with search, filters and lineage |
| Pipelines | Saved chains, with approval points and rerun from any step |
| Models | What is here, what it costs, what it may be used for |
| Activity | Everything running or waiting, with one combined bar |
| Agents | MCP connections: permissions, approvals, limits, activity |
| Statistics | Overall, one thing, or any measure by any two dimensions |
| Dictation | Clean-up levels, words, snippets, styles, history |
| Settings | Weave, dyes, layout, motion, sound, shortcuts, profiles |

Panels can be dragged to size, hidden or swapped. Below 1180 px the conversation list folds away, below 900 px the stage does, and below 640 px the rail moves to the bottom.

## 7. Motion

Feeling: a taut string. Quick to move, a small overshoot, quick to settle.

| Token | Value | For |
|---|---|---|
| `--pull` | a measured spring, as a `linear()` curve | Anything picked up, pressed or dropped |
| `--out` | `cubic-bezier(.16, .84, .28, 1)` | Reveals and fills |
| `--fast` `--mid` `--slow` | 140, 280, 500 ms | Colour, controls, panels |

| ID | Motion | Meaning |
|---|---|---|
| M1 | Cloth gets finer with each step | Real generation steps |
| M2 | Shuttle, reed and opening threads | Progress inside the current step |
| M3 | Threads take the dye, left to right | Memory filling |
| M4 | Waveform drawn on the threads | Audio seconds produced |
| M5 | Points, thread, clay, material | Real 3D stages |
| M6 | Holes punched along a card | Bytes received |
| M7 | The new screen arrives between the threads of the old one | Moving between screens |
| M8 | Threads can be plucked, on the loom and the rail | Play, with a purpose: they show what is alive |
| M9 | Library pieces slide to new places | Filtering and sorting |
| M10 | A bead travels along five threads | An agent's request |
| M11 | Titles weave themselves in | First view of an empty screen |
| M12 | The finished piece comes forward and the threads ring | Success |

**Three levels.** Full; Calm (short moves, no overshoot); Still (nothing moves, and bars and words carry everything). Still is automatic when Windows asks for reduced motion. 3D and movement at rest have their own switches.

**Cost.** The loom draws only when something changes, at half rate at rest, and stops after 40 seconds without attention or when the window is hidden.

## 8. Progress bars

Cloth growing over bare threads, with a small shuttle at the front.

| Kind | Look |
|---|---|
| Exact | Solid cloth |
| Estimated | Diagonal stripes, and the word "about" where a time is given |
| Staged | One segment per real stage |

## 9. Sound

Off by default. Plucked strings made in the browser, with one pitch per type, for start, finish and needs-you. Every sound has a visual equivalent. Nothing plays without a click.

## 10. Words

Plain and short, in sentence case. Say what happened, then what to do: *"Ran out of GPU memory at 1280 × 1280. Try 1024 × 1024, or close Steam and your browser to free about 400 MB."* Weaving words never appear on buttons, except in the weave editor, which really is one.

## 11. Accessibility

WCAG 2.2 AA. Every control has a name, everything works from the keyboard, focus is always visible, colour is never the only signal, and every chart has text or a table behind it. High contrast, text size and density are settings.

## 12. Checks, 14 December 2026

| Check | Result |
|---|---|
| 16 screens at 320, 390, 768, 1024, 1440 and 1920 px, light and dark (192 views) | No sideways overflow, unnamed control, duplicate ID, or text below 4.5:1 (3:1 when large) |
| Main tasks by keyboard: make, turn into 3D, queue, recover from out of memory, approve an agent, dictate, restyle, restart | Passed |
| Progress bar never moves backwards, and is never full while the job runs | Passed |
| Automated tests | 16 passed |
| Speed on the **Intel** graphics, production build | 60 fps while weaving, usable in 0.5 s, new job visible in 15 ms, screens open in about 0.35 s including their animation |
| Model manager: real downloads, pause, hard kill, resume, corrupted file, delete, full disk, requests from other sites | Passed |

**Not checked:** a real screen reader, a touch screen, the Tauri window itself (it does not exist yet), and review by other people.

## 13. What is simulated

The engine, its timings, the statistics history, agent activity and the dictated sentence are sample data. The weaving, 3D, editor, statistics maths, prompt routing, sounds and settings are real.

## 14. Materials and licences

| Material | Source | Licence |
|---|---|---|
| Sample pictures and clip | Rendered by `apps/desktop/scripts/samples.html`, written for this project | Own work |
| Sample voice | Generated here with Kokoro 82M | Apache 2.0 model |
| Music and rain | Synthesised in the browser | Own work |
| Icons, loom, armchair | Drawn for this project | Own work |
| React, three.js, zustand, Vite | npm | MIT |
| Special Gothic, Martian Mono | Fontsource | SIL OFL 1.1 |

### Web platform guidance followed

Google's Modern Web Guidance: `same-document-transitions` (focus moves to the new screen), `defer-rendering-heavy-content` (only off-screen items, always with a reserved size), `motion` (reduced motion handled case by case), `dark-mode-toggle` (the system setting is the default and can always be restored), `slider` and `browser-ui-theming` (native controls, restyled).

## 15. Changelog

- 14 December 2026: named null, logo added.
- 14 December 2026: first version, replacing the earlier "light table" idea in the spec.
