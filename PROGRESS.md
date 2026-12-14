# Progress

Updated with every step. **Done** means built, tested and pushed.

| Part | State |
|---|---|
| Specification, design, logo | Done |
| Core: storage, queue, graphics lane, API, downloads, engine installer | Done |
| 13 capabilities on a real graphics card | Done |
| Interface connected to the core | Done |
| Agents over MCP, with rules and questions | Done |
| Dictation | Done, except trying it with a live microphone |
| Desktop app: tray, one instance, GPU check and guide | Done on Windows |
| Automatic updates | Live and signed. Tested with a local server; the first real one comes with the next release |
| First release | [null 0.1.0](https://github.com/jeelnadaa/null/releases/tag/v0.1.0), 14 December 2026 |
| Tests on Windows, macOS and Linux | Done, run on every push |
| Installers | All six build (Windows, macOS, Linux, each for x64 and ARM). Only the Windows x64 one has been installed and run |
| More models (Wan VACE, FLUX 3, voice cloning, rigging) | Planned |

## What has been tried for real

- Every capability below ran through the app's own queue. In the chat window, no bar ever moved back.
- A second start of null brings the first one forward. A second core on the same folder is refused.
- Ending the core leaves no engine behind. Downloads resume after a restart and are checked.
- An agent made a picture and a 3D model, was refused when the answer was no, and saved the file when it was yes. It could not start a download.
- A pipeline went from words to picture, cut-out and 3D model, with an approval and a second try on the way.
- An installed 0.1.0 found 0.2.0, downloaded it, and installed it at the next start. A changed file was refused.

## Measured on an RTX 3070 Ti Laptop (8 GB) with 16 GB of memory

| Job | Model | Time |
|---|---|---|
| Picture, 1024 × 1024 | Z-Image Turbo | 15 to 30 s, Draft 13 to 20 s, Maximum 35 s |
| Edit a picture | FLUX.2 Klein 4B | 33 s |
| Upscale to 4096 × 4096 | Real-ESRGAN | 20 s |
| Cut-out | BiRefNet v2 | 3 s |
| Video, 2 s at 832 × 480 | Wan 2.2 5B | 5 min, Draft 2 min |
| Twice the frames | RIFE | 4 s |
| Picture to 3D | TRELLIS.2 | 2 min, or 18 min at full detail |
| Music, 20 s | ACE-Step 1.5 | 99 s |
| Sound effect, 8 s | Stable Audio 3 | 9 s |
| Speech, 8 s | Qwen3-TTS | 25 s once loaded, 79 s from cold |
| Speech, 6 s | Kokoro | 7 s, 22 s from cold |
| Write down 8 s of speech | Whisper Large v3 | 21 s from cold |
| Answer, or describe a picture | Qwen3.5 4B | 2 to 10 s |
| Dictation, after letting go | Nemotron and Herald | 0.2 s exact, 0.9 s cleaned up |

The first start of an engine after installing it adds up to two minutes. Heat and other programs matter: with a video render running beside it and the card at 88 °C, the same picture took 46 to 66 s.

The most graphics memory used was 7.9 GB, by TRELLIS.2 at full detail.

## Log

- **14 December 2026:** null 0.1.0 is released for Windows, macOS and Linux, with signed updates.
- **14 December 2026:** the desktop app. The window shows real work, agents connect, updates install themselves, and builds run on three systems.
- **14 December 2026:** the core in Rust: storage, queue, graphics lane, downloads, engine installer, library, agents, pipelines, dictation and the local API. Only one null can run at a time. 37 tests.

- **14 December 2026:** specification, loom design, logo, working interface, model manager with 61 models.
