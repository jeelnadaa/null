# Scorecard: null landing page and launch film

15 December 2026 · DENT, All-out (target ≥ 9 overall, no line < 8). Evidence for every line; anything not checked says so.

## Landing page (`site/`)

| Line | Score | Evidence |
|---|---|---|
| Requirements (page, creative, motion graphics, custom type, every kind of motion, free tools) | 9.5 | 16 sections; woven jacquard hero, perforated heading, woven titles; 20 motion items (LAUNCH.md §4); only free tools (FFmpeg, Playwright, the app's own Vite/rolldown, local Whisper) |
| Distinctiveness | 9.5 | Cliché (dark + violet glow + chat mock) named and left on type, colour, imagery, motion and sound; the title is made by the weave |
| Honesty | 10 | Every picture, clip, sound and model is null's own output with its recorded model, time and licence; numbers from README, SPEC and the registry; the dictation clean-up is labelled as an illustration; no quotes, logos, counts or ratings |
| Visual design | 9 | Full-resolution captures at 1440 and 390, light and dark; one system (the app's tokens) |
| Motion | 9 | All 20 items observed in captures or the browser; reduced-motion run: 0 animations left running |
| Responsiveness | 9 | No horizontal overflow at 320, 375, 390, 768, 1024, 1440 (verify_page); phone layouts designed (weave stage, bolt as snap scroll, stacked sections) |
| Accessibility | 8 | Landmarks, one h1, no unnamed controls, keyboard paths for slider, dictation (Space), 3D (arrows and buttons), drawer is a modal `<dialog>`. The hero h1 is transparent over the woven canvas (real text stays selectable and read; forced-colours shows it). **Not checked:** a real screen reader, a touch device |
| Function | 9 | Router gives the app's own answers (tested in a fresh browser), theme toggle stores only a difference from the system, drawer, audio, dictation, copy, 3D load all exercised |
| Performance | 9 | LCP 1.2 s desktop / 0.5 s phone on a simulated 10 Mbps link, CLS 0, 475 KB first load; three.js (623 KB) and the 2.9 MB model load only near the 3D section; film loads only on play |
| **Overall** | **9.1** | |

## Launch film (`video/launch/`)

| Line | Score | Evidence |
|---|---|---|
| Requirements (insanely creative, motion graphics, custom type, unseen) | 9 | One unbroken move down a warp; the score is the visible punched roll; woven jacquard type; real output only |
| Product truth | 10 | Real results with model labels; the 25 s job is labelled "shown faster"; the voice is null's own Qwen3-TTS output |
| Craft (video_qa) | 9 | All three cuts: h264 yuv420p TV range, constant 60 fps, A/V 47.50 s, -14.8 LUFS, true peak -1.1 dBTP, 0 % frozen, no black frames, 14 captions ≤ 42 characters per line, audio offset 0 ms. Frames at 4.3, 10.3 and 40.3 s match the storyboard |
| Energy and variety | 8 | 16:9 and 1:1 pass (15.4/255 per s, longest same stretch 3.5 s and 3.2 s). **9:16 fails energy at 13.8** (floor 15) after three passes; its variety passes (3.5 s). A calm film by design; a faster cut would raise it |
| Layout | 9 | No small, overlapping or rail text in any cut; the remaining "cut/unsafe" flags are all at scene cuts, where text is mid-move through the frame edge |
| Sound | 8 | Measured, and the voice transcribes word for word from the final mix. **Not yet heard by a person:** please listen once |
| **Overall** | **8.9** | Just under the All-out target of 9: the 9:16 energy and the unheard mix hold it back |

## Review (one reviewer, three lenses; not independent)

- **Visual.** The hero and the weave demo carry the page. In the film, the bars and router scenes leave the lower half empty on 16:9; the climax tiles start very coarse.
- **UX.** One primary action (download) everywhere, labelled for the visitor's system. Downloads point at the releases page, not a file, because file names carry the version.
- **Engineering.** No build step; WebGL2 missing falls back to plain images and DOM text (code path exists, not run on a real no-WebGL browser). Scroll-driven effects are behind `@supports`; view transitions are feature-detected.

## The world-class studio gap

A studio would also have: a person listening to the mix on phone speakers, a screen-reader pass, Safari and Firefox runs, and a few seconds of the real app window in the film. The first three need you or other machines; the last needs a screen recording of the app, which this session did not make (it never opens the app's window on your desktop).
