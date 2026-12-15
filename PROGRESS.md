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
| Changing what exists, for every type (picture, video, sound, speech, 3D, text) | Done, each tried on the graphics card |
| Choosing the model by hand, with each model's real settings, and downloading from the same menu | Done |
| Songs with singing, lyrics written by Qwen when none are given | Done |
| Chatterbox Turbo voice with [laugh], [sigh] and mood tags | Done |
| Ten built-in pipelines; steps that pass text along; pipelines that start from a file | Done |
| More models (Wan VACE, voice cloning, rigging) | Planned |

## What has been tried for real

- Every capability below ran through the app's own queue. In the chat window, no bar ever moved back.
- A second start of null brings the first one forward. A second core on the same folder is refused.
- Ending the core leaves no engine behind. Downloads resume after a restart and are checked.
- An agent made a picture and a 3D model, was refused when the answer was no, and saved the file when it was yes. It could not start a download.
- A pipeline went from words to picture, cut-out and 3D model, with an approval and a second try on the way.
- An installed 0.1.0 found 0.2.0, downloaded it, and installed it at the next start. A changed file was refused.
- A four-armed picture was edited with "give him exactly two arms": the extra arm went, and 97% of the pixels stayed exactly the original's.
- A spoken text was changed in one sentence: only that sentence was spoken again (1 s), with Chatterbox and with Kokoro.
- A song was made from a description alone. Qwen wrote the lyrics, ACE-Step sang them, and Whisper heard the same words back.
- "Change Tuesday to Thursday" changed both Tuesdays and nothing else.
- The Podcast intro pipeline wrote an intro, spoke it and made a jingle without help.
- A 3D model was changed twice in a row; the second change started from the first one's picture.
- The voice engine was installed from nothing in 45 s, with Chatterbox.
- When the 3D surface of the window is lost, the cloth keeps weaving on a flat one, and the window says so in the log.

## Measured on an RTX 3070 Ti Laptop (8 GB) with 16 GB of memory

| Job | Model | Time |
|---|---|---|
| Picture, 1024 × 1024 | Z-Image Turbo | 15 to 30 s, Draft 13 to 20 s, Maximum 35 s |
| Picture, 1024 × 1024 | FLUX 3 Klein | 47 s |
| Edit a picture, 768 × 768 | FLUX 3 Klein | 91 s; FLUX.2 Klein 4B 33 s |
| Change a video, 2 s | Wan 2.2 5B, Draft | 2 min 17 s |
| Change a 3D model | FLUX 3 Klein and TRELLIS.2, Draft | 3 min |
| Song with singing, 40 s | Qwen3.5 4B lyrics and ACE-Step 1.5, Draft | 73 s, change it 21 s |
| Speech with tags, 7 s | Chatterbox Turbo | 3 s in the app; 22 s from cold |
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

- **15 December 2026:** null 0.2.0. Every type can change what exists and keep the rest. Choose any model and its real settings, with downloads in the same menu. Songs sing. Chatterbox speaks with [laugh] and [sigh]. Ten built-in pipelines that can start from the prompt box. Qwen knows which model does what. The weaving keeps going when the window's 3D surface is lost, and update checks retry soon after a failed one.

- **14 December 2026:** null 0.1.0 is released for Windows, macOS and Linux, with signed updates.
- **14 December 2026:** the desktop app. The window shows real work, agents connect, updates install themselves, and builds run on three systems.
- **14 December 2026:** the core in Rust: storage, queue, graphics lane, downloads, engine installer, library, agents, pipelines, dictation and the local API. Only one null can run at a time. 37 tests.

- **14 December 2026:** specification, loom design, logo, working interface, model manager with 61 models.
