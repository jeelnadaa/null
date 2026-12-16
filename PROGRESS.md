# Progress

Updated with every step. **Done** means built, tested and pushed.

| Part | State |
|---|---|
| Specification, design, logo | Done |
| Core: storage, queue, graphics lane, API, downloads, engine installer | Done |
| 13 capabilities on a real graphics card | Done |
| Interface connected to the core | Done |
| Agents over MCP, with rules and questions | Done |
| Dictation | Done. Tried through this laptop's own microphone, which sends only silence to every app (muted below what Windows shows); null now says so |
| Desktop app: tray, one instance, GPU check and guide | Done on Windows |
| Automatic updates | Live and signed. Tested with a local server; the first real one comes with the next release |
| First release | [null 0.1.0](https://github.com/jeelnadaa/null/releases/tag/v0.1.0), 14 December 2026 |
| Tests on Windows, macOS and Linux | Done, run on every push |
| Installers | All six build. After every release each is installed and started on real GitHub machines: macOS 15 and 26 on Apple silicon, the Intel build through Rosetta, Linux x64 and ARM (.deb), AppImage, Fedora (.rpm), Windows on ARM; Windows x64 on this laptop. Known problem: on GitHub's Intel Mac the window stays blank (see below) |
| Changing what exists, for every type (picture, video, sound, speech, 3D, text) | Done, each tried on the graphics card |
| Choosing the model by hand, with each model's real settings, and downloading from the same menu | Done |
| Songs with singing, lyrics written by Qwen when none are given | Done |
| Chatterbox Turbo voice with [laugh], [sigh] and mood tags | Done |
| Ten built-in pipelines; steps that pass text along; pipelines that start from a file | Done |
| Pipelines: a model and settings per step; starting by themselves from a folder, daily or hourly | Done |
| Paint where a picture should change; change one part of a song or sound; long clips with their sound | Done, each tried on the graphics card |
| A voice from a recording (with consent) in Chatterbox; Kokoro's 49 voices in eight languages | Done, each language checked by Whisper |
| Changing 3D models brought in from elsewhere | Done |
| Weaving that keeps moving while a model loads or a slow step runs | Done |
| Small painted areas edited up close; long clips that fade where their parts meet; Wan reusing similar steps | Done, each checked on the graphics card |
| Voices from a recording and voices from a description with Qwen3-TTS | Done, checked by voice likeness |
| Before and after for pictures, clips and sounds; a list of versions | Done |
| Auto asks a small model on the processor when its rules are not sure | Done, 43 of 44 test requests right |
| GPU checks before every release (`tools/bench/gpu.py`) | Done |
| Licence | GPL-3.0-or-later |
| Agents (MCP) can use all of it: each model's settings, painted areas, versions, voices from recordings with your approval | Done, checked over MCP |
| More models (Wan VACE, rigging) | Planned |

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
- A painted edit ("make the fruit blue" over the apple only): every pixel outside the painted area stayed the original's, and the overall colour shift of the model was taken away, so no seam shows.
- Seconds 10 to 18 of a 30-second song, and 3 to 6 of a rain sound, were made again: outside the part the sound equals the original to 1e-7, inside it changed, and the length stayed the same.
- A 9-second, 30-frames-a-second clip with sound was changed in two parts: it came back 9.0 seconds long at 24 frames a second with its sound, the bar never went back, and "Loading the model" showed until the first step. A 65-second clip was refused.
- Chatterbox spoke in the voice of a 14-second recording (similarity 0.96, against 0.67 for its own voice), its own voice came back exactly afterwards, and changing a sentence kept the recorded voice. Without the consent tick, or with a 1-second recording, it was refused.
- Kokoro spoke English, Spanish, French, Italian, Portuguese, Chinese and Hindi, and Whisper heard each language back. A voice that was not downloaded was asked for first (524 KB).
- A brought-in GLB with no picture was changed: the window took a view of it, FLUX 3 Klein changed the view, and TRELLIS.2 built it again.
- A folder start: a file already in the folder started nothing, a new file started one run, and it never started twice. A daily start set a minute ahead ran once. A folder start for a pipeline that starts from words was refused and switched off.
- Voice engine version 3 installed from nothing in under a minute.
- The weaving froze between progress events, for example while a model loaded or during a slow video step. Now the shuttle keeps flying and the bare threads hum while a job runs, in the flat cloth and on the 3D loom; how far the cloth is woven still comes only from the job.
- A small painted area (a fifth of a 768-pixel picture, "make the apple bright blue"): the edit was made on a 384-pixel crop around it at full size and put back. Outside the area every pixel stayed the original's; inside it changed, with the water drops continuing across the edge.
- A 9-second clip changed in two parts that share 16 frames: the frames fade from one part into the next, and the largest change from frame to frame near the join (11.6) was smaller than elsewhere in the clip (13.4).
- Wan 2.2 with "Reuse similar steps" at 0.2 sampled a 2-second clip in 76 s instead of 123 s, and the two clips differed by 5 of 255 on average.
- Qwen3-TTS Base spoke in the voice of a recording: likeness 0.94 to the recording, against 0.59 for another voice; with or without the recording's words. Changing a sentence kept the voice (0.99). Without the consent tick it was refused.
- Qwen3-TTS VoiceDesign made a voice from "a deep-voiced old man who speaks slowly": the start and end of the speech sound like the same person (0.82), and "a bright, cheerful young girl" sounds different (0.60).
- Auto's small model, Qwen3.5 2B on the processor, chose the right task for 43 of 44 everyday requests ("birds chirping in a forest" is a sound; "make it shinier" on a 3D model changes it), in about a second each. Qwen3.5 0.8B got 35. Sending before it answered waited for the answer.
- Over MCP, an agent saw every model's settings, marked an area of a picture with add_mask, read an asset's versions, and could not lend itself a voice: passing a recording as the voice always asked the person, and a no refused it.
- Dictation through the real microphone: the computer's own voice said a sentence out loud and null listened on the laptop's microphone array. The microphone sent only silence (loudest -42 dB, average -75 dB, also when recorded with ffmpeg), although Windows showed it unmuted at 66%. Dictation used to end with nothing; it now says the microphone sent only silence and to check its mute key. The test is `python tools/bench/gpu.py mic`.
- The installers, installed and started as a person would on GitHub's machines (`install-test.yml`): on macOS 15 and 26 with Apple silicon, Linux x64 and ARM, AppImage on Ubuntu 24.04, Fedora 41 and Windows on ARM the core answered, the window connected to it, and the welcome screen with the 3D loom drew. On GitHub's Intel Mac (a virtual machine with a basic 64 MB graphics device, macOS 15) the window opens but its page never runs: it loads its files, then shows nothing and never reaches the core, while the main thread and the page process are idle. The same Intel build runs perfectly on Apple silicon through Rosetta, and Safari on that Intel machine draws pages and makes WebGL surfaces, so the cause is not found yet. It needs a real Intel Mac to tell whether people are affected. The window now shows why it could not start, instead of a blank page, when its code fails.
- Before and after: a wipe across pictures and across two clips playing together; for sound, switching between before and after kept the moment. Any earlier version can be the "before".

## Measured on an RTX 3070 Ti Laptop (8 GB) with 16 GB of memory

| Job | Model | Time |
|---|---|---|
| Picture, 1024 × 1024 | Z-Image Turbo | 15 to 30 s, Draft 13 to 20 s, Maximum 35 s |
| Picture, 1024 × 1024 | FLUX 3 Klein | 47 s |
| Edit a picture, 768 × 768 | FLUX 3 Klein | 91 s; FLUX.2 Klein 4B 33 s |
| Change a video, 2 s | Wan 2.2 5B, Draft | 2 min 17 s |
| Sampling a 2 s video | Wan 2.2 5B, every step / reusing similar steps | 123 s / 76 s |
| Change a 3D model | FLUX 3 Klein and TRELLIS.2, Draft | 3 min |
| Song with singing, 40 s | Qwen3.5 4B lyrics and ACE-Step 1.5, Draft | 73 s, change it 21 s |
| Speech with tags, 7 s | Chatterbox Turbo | 3 s in the app; 22 s from cold |
| Change 8 s of a 30 s song | ACE-Step 1.5, Draft | 36 s |
| Change 3 s of a 10 s sound | Stable Audio 3, Draft | 4 s |
| Change a 9 s clip, two parts | Wan 2.2 5B, Draft | 20 min, with a film render sharing the machine |
| Edit only a painted area, 768 × 768 | FLUX 3 Klein | 2.5 min, with a film render sharing the machine |
| Change a brought-in 3D model | FLUX 3 Klein and TRELLIS.2, Draft | 2.5 min |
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
| Which task a request asks for, on the processor | Qwen3.5 2B | 1 s, 5 s the first time |
| Dictation, after letting go | Nemotron and Herald | 0.2 s exact, 0.9 s cleaned up |

The first start of an engine after installing it adds up to two minutes. Heat and other programs matter: with a video render running beside it and the card at 88 °C, the same picture took 46 to 66 s.

The most graphics memory used was 7.9 GB, by TRELLIS.2 at full detail.

## Log

- **16 December 2026:** null 0.4.0. The weaving no longer stops while a model loads or a step takes long. Small painted areas are edited up close. Long clips fade where their parts meet. Wan can reuse similar steps, about 1.6 times faster. Qwen3-TTS speaks in the voice of a recording, or in a voice you describe. Before and after for pictures, clips and sounds, and a list of versions. Auto asks Qwen3.5 2B on the processor when its rules are not sure. Dictation says when the microphone sends only silence (0.4.1). Agents get the same: every model's settings, add_mask, versions, and voices from recordings only with your yes. The landing page has a not-found page, and releases run cancelled builds again by themselves. GPU checks run before each release.

- **16 December 2026:** null 0.3.0. Paint where a picture should change. Change one part of a song or sound. Long clips change in parts and keep their sound. Chatterbox speaks in the voice of a recording you may use. Kokoro has 49 voices in eight languages, each downloaded when chosen. 3D models made elsewhere can be changed. Pipelines take a model and settings per step, and start by themselves from a folder, every day or every hour. The bar says "Loading the model" until the first step.

- **15 December 2026:** null 0.2.0. Every type can change what exists and keep the rest. Choose any model and its real settings, with downloads in the same menu. Songs sing. Chatterbox speaks with [laugh] and [sigh]. Ten built-in pipelines that can start from the prompt box. Qwen knows which model does what. The weaving keeps going when the window's 3D surface is lost, and update checks retry soon after a failed one.

- **14 December 2026:** null 0.1.0 is released for Windows, macOS and Linux, with signed updates.
- **14 December 2026:** the desktop app. The window shows real work, agents connect, updates install themselves, and builds run on three systems.
- **14 December 2026:** the core in Rust: storage, queue, graphics lane, downloads, engine installer, library, agents, pipelines, dictation and the local API. Only one null can run at a time. 37 tests.

- **14 December 2026:** specification, loom design, logo, working interface, model manager with 61 models.
