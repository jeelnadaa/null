# null: Product & Technical Specification
### v0.8, 16 December 2026

> **Status:** specification only. No application code exists and no model has been benchmarked on this laptop yet.
> Model sizes and licence names were read from Hugging Face on the date above. Anything marked **[bench]** is an expectation that must be measured on this machine before it becomes a default.
>
> **New in v0.4:** the app is named **null**, always in lower case, and has a logo (`design/logo`).
> **New in v0.3:** MCP for your agents (§10.1), the loom design direction (§9.1), and a working model manager with exact file sizes (§7.6).
> **New in v0.2:** voice dictation (§5.3), on-demand downloads (§7.6), a progress bar for every operation (§9.2, §9.6), statistics (§6.5).

---

## 1. Overview

**null** is a local desktop app that runs image, video, audio, 3D and language models on this laptop's GPU. You use it through a chat-style window. Your other projects use it through a local API, so each of them can ask for "a 3D model of this photo" without containing any AI code.

### 1.1 Requirements (from the brief)

| # | Requirement | Where it is specified |
|---|---|---|
| R1 | Looks good | §9 |
| R2 | The **app** is fast; **models** are chosen for quality, not speed | §3, §4, §7.5 |
| R3 | Proper segregation | §7.2, §7.3, §8.3 |
| R4 | Persistent storage | §8 |
| R5 | Chat-like window | §6.1 |
| R6 | Animation and visuals showing progress, different for each type | §9.3 |
| R7 | Use the GPU as much as possible | §7.4 |
| R8 | Usable by other projects | §10 |
| R9 | Model list revised for this laptop | §3 |
| R10 | Suggestions for each type and for new types | §4, §5 |
| R11 | Voice dictation that works in any app, like Wispr Flow | §5.3 |
| R12 | Never download models in bulk; the user downloads only what they need | §7.6, §3.6 |
| R13 | Everything that takes time has a progress bar, model downloads included | §9.2, §9.6 |
| R14 | Statistics: overall, individual and any combination, as matrix, bar and other charts | §6.5 |
| R15 | MCP, so your agents can connect and work in the lab | §10.1 |
| R16 | A design nobody has seen: 3D, animation and deep customisation | §9.1, §9.7, `design/DESIGN.md` |

### 1.2 Non-goals

- No cloud inference, no accounts, no telemetry. The network is used only to download models and engines, when you ask.
- No training in the first release (LoRA training is parked in §5.4).
- Not a timeline video editor, DAW or 3D modeller. It generates and transforms assets, then hands them over.
- Not a multi-user server. One person, one machine, one GPU.

---

## 2. The machine, and what it dictates

Measured on this laptop, 14 December 2026.

| Part | Value | Consequence |
|---|---|---|
| Laptop | Acer Nitro AN515-58, Windows 11 Pro | |
| GPU | RTX 3070 Ti Laptop, **8 GB VRAM** (Ampere) | Plan for about 7 GB usable. Fast INT8 and BF16. **No hardware FP8 or FP4**, so `fp8` and `nvfp4` files save memory but bring no speed-up here. Prefer `int8_convrot`, `w4a8` or GGUF. |
| Second GPU | Intel UHD (built in) | The app window should render here, leaving NVIDIA VRAM for models. |
| RAM | **16 GB**, one DDR4-3200 stick, **second slot empty**, 32 GB maximum | **The real bottleneck.** Only 3.9 GB was free during the check. |
| CPU | i7-12650H, 10 cores / 16 threads | Fine for audio clean-up, Blender, encoding and prompt routing. |
| Disk | One NVMe SSD: 282 GB free on D:, 294 GB free on C: | Enough for most features, **not** for every model at once (§3.6). |
| Page file | 6.4 GB on C: | Too small for streamed models. Raise to 32 GB (§7.4). |
| Already present | Python 3.11, 3.13 and 3.15, uv, Node 26, Rust, FFmpeg, Blender 5.3 | Engines can be installed without new system tools. |

### 2.1 The best upgrade is RAM, not a model

Adding one **16 GB DDR4-3200 SO-DIMM** to the empty slot gives 32 GB and turns on dual-channel memory. Almost every model that is "experimental" below is limited by RAM, not by the GPU: large models stream from RAM into VRAM, and at 16 GB they fall back to the SSD. The spec works without the upgrade. Rows that clearly improve with it are marked **⬆RAM**.

### 2.2 How a model is allowed to fit

| Class | Meaning | Policy |
|---|---|---|
| **A: Resident** | Whole model fits in VRAM | Keep warm between jobs |
| **B: Staged** | Text encoder, main model and decoder fit one at a time | Load, use and release in order |
| **C: Streamed** | Main model is larger than VRAM; layers stream in from RAM | Run alone, after a RAM check |
| **X: Experimental** | Larger than RAM and VRAM together, or no evidence at 8 GB | Off by default, labelled in the UI |

---

## 3. Model selection

The original list was good for 2025. Several better models that suit 8 GB cards have been released since. **"Change"** compares each row with the list you were given.

How choices were made: quality first, then evidence that it fits this laptop, then licence. Sizes are for the main model file only, unless noted.

### 3.1 Image

| Capability | Your list | **Selected** | Size | Fit | Licence | Change and reason |
|---|---|---|---|---|---|---|
| Photorealistic | Z-Image Turbo Q5_K_M | **Z-Image Turbo, INT8** (fallback: Q5_K_M, 4.62 GB) | 6.20 GB | B | Apache 2.0 | **Kept, better variant.** INT8 is closer to the original and is ComfyUI's fast path. |
| General images | FLUX.2 Klein 4B | **FLUX 3 Image Klein, Q8** | 6.09 GB | B | FLUX Kommunity (free commercial output under US$5M revenue, as reported) | **Upgraded.** 5.6B successor, October 2026. The INT8 file is the faster option once you accept its terms on Hugging Face. |
| Instruction editing | FLUX.2 Klein 4B | **FLUX 3 Image Klein, INT8** | shared | B | as above | **Upgraded.** Accepts several reference images. |
| Commercial-safe general and edit | n/a | **FLUX.2 Klein 4B, Q8** | 4.30 GB | A/B | Apache 2.0 | **Kept** as the unrestricted-licence option. |
| Cinematic and artistic | FLUX.1 Krea Dev Q4 | **FLUX 3 Image Klein** with a cinematic preset | shared | B | as above | **Merged.** Saves a separate 2025 model. Krea 2 (13.5 GB) is an optional class X extra. ⬆RAM |
| Anime and illustration | Illustrious XL FP16 | **Anima Aesthetic v1.1** (fallback: Illustrious XL) | 4.18 GB | A | Non-commercial | **Upgraded.** Purpose-built, smaller, trained on data to September 2025. Illustrious stays for its LoRA library and different licence. |
| Typography and posters | Qwen-Image Q4 | **MOSS-Image SFT, INT8** | 5.41 GB + 7.34 GB encoder | B | Apache 2.0 | **Replaced.** The 20B Qwen-Image is about 12 GB even at Q4. MOSS takes a layout that fixes where text goes. Encoder is tight. **[bench]** |
| Best text and transparent images | n/a | **Qwen-Image 2.1, Q6_K** | 6.27 GB + 6.31 GB encoder | B | **Research only** | **Added.** Native transparency, mask edits, up to 10 references. Never used for commercial projects. |
| Consistent characters | FLUX.1 Dev + LoRA | **FLUX 3 Image Klein** with reference images | shared | B | as above | **Replaced.** References work immediately, with no LoRA training per character. |
| Inpaint and outpaint | FLUX.1 Fill Dev Q4 | **FLUX.2 Klein 4B** with mask, crop and stitch; Qwen-Image 2.1 for personal work | shared | B | Apache 2.0 / research | **Replaced.** Unmasked pixels are copied back exactly. Compare against FLUX.1 Fill before finalising. **[bench]** |
| Upscaling | SeedVR2 3B | **SeedVR2 3B, tiled**; 7B Sharp INT8 (8.33 GB) as "Maximum" | 3.46 GB | A / C | Apache 2.0 | **Kept**, plus a higher tier. Real-ESRGAN (0.07 GB) gives instant drafts. |
| Face restoration | CodeFormer | **CodeFormer** | under 1 GB | A | Non-commercial; verify | **Kept**, with a visible fidelity slider because it can change identity. |
| Background removal | BiRefNet | **BiRefNet v2 (DIS5K)** | 0.62 GB | A | DINOv3 licence | **Upgraded.** Released this month; holds hair and wires better. BiRefNet v1 (MIT) is the fallback. |
| Old photo restoration | SUPIR | **Pipeline:** FLUX edit (scratches, colour) → SeedVR2 → optional face pass | shared | B | mixed | **Replaced.** SUPIR is heavy on 16 GB RAM and older. Each step can be skipped. |
| Segmentation | SAM 2.1 Small | **SAM 3.1** | 1.75 GB | A | SAM licence | **Upgraded.** Select by text ("the red car") as well as by click. |
| Depth | Depth Anything V2 Large | **Depth Anything 3 Mono Large** | 1.34 GB | A | Apache 2.0 | **Upgraded.** |

### 3.2 Video

| Capability | Your list | **Selected** | Size | Fit | Licence | Change and reason |
|---|---|---|---|---|---|---|
| Text to video, image to video, cinematic | Wan 2.2 TI2V 5B Q5 | **Quality: MiniMax H3 (pruned, W4A8)** with the small Qwen3-VL 4B encoder | 12.54 GB + 4.86 GB encoder + 2.81 GB decoder | C ⬆RAM | **Restricted by country, see §3.7** | **Upgraded.** A published workflow ran on an RTX 4060 Laptop with 8 GB VRAM, **16 GB RAM** and Windows, at 480×864 for 6.6 s. |
| Same, unrestricted | Wan 2.2 TI2V 5B Q5 | **Safe: Wan 2.2 TI2V 5B, Q8** (fallback: Q6_K, 4.21 GB) | 5.40 GB | B | Apache 2.0 | **Kept, better variant.** The default until §3.7 is settled. |
| Editing and object replacement | Wan 2.1 VACE 1.3B | **Wan 2.1 VACE 1.3B + SAM 3.1** for automatic masks | 4.31 GB | B | Apache 2.0 | **Kept.** H3's reference model (12.54 GB) is the quality candidate. **[bench]** |
| Video to video | Wan 2.1 VACE 1.3B | **Wan 2.1 VACE 1.3B** with depth and pose control | shared | B | Apache 2.0 | **Kept.** |
| Character motion transfer | Wan 2.2 Animate 14B Q3 | **Wan-Animate 2, distilled, Q3_K_M** | 8.58 GB (16.65 GB at INT8) | X ⬆RAM | Apache 2.0 | **Newer version.** Still experimental. SCAIL-2 (MIT) is the alternative. |
| Talking portraits | LivePortrait | **LivePortrait** | under 1 GB | A | MIT code; check its face detector's terms | **Kept.** About 4.5 GB VRAM reported on an RTX 3060. |
| Lip sync | MuseTalk 1.5 | **Quality: LatentSync 1.5. Fast: MuseTalk 1.5** | 5.07 GB / 3.40 GB | A/B | OpenRAIL++ / MIT | **Added a quality tier.** LatentSync 1.6 is sharper but reportedly needs about 18 GB. |
| Upscaling | SeedVR2 3B | **SeedVR2 3B INT8, tiled** | 3.46 GB | B | Apache 2.0 | **Kept.** RelayVSR (5.16 GB, Apache, November 2026) is the challenger. **[bench]** |
| Frame interpolation | RIFE 4.26 | **RIFE 4.26 Heavy** | 0.02 GB | A | MIT / Apache | **Kept, better variant.** |
| Tracking and segmentation | SAM 2.1 Small | **SAM 3.1** | shared | A | SAM licence | **Upgraded.** |

Considered and rejected: **LTX-2.5** (smallest usable file 9.5 GB, plus a 15 GB text encoder) and **HunyuanVideo 1.5** (about 14 GB floor reported).

### 3.3 Audio

| Capability | Your list | **Selected** | Size | Fit | Licence | Change and reason |
|---|---|---|---|---|---|---|
| Complete songs | ACE-Step 1.5 2B + 0.6B LM | **ACE-Step 1.5** (2B SFT) with the **1.7B** language model | 4.79 GB + 3.71 GB | B | MIT | **Kept, better variant.** The larger language model plans the song; the 0.6B one is the fallback. The XL version (9.97 GB) is class C. ⬆RAM |
| Songs, quality challenger | n/a | **ACE Music v1 Flash, INT8** | 6.92 GB | B | Free under US$500k revenue | **Added.** Days old and aimed at 8 GB cards. Becomes default if it wins a listening test here. **[bench]** |
| Songs, maximum quality | n/a | **MiniMax Music 3**, layer-streamed | 7.18 GB + 2.61 GB | C ⬆RAM | Community licence; commercial apps must display its name | **Added, optional.** Its authors document an 8 GB mode and describe it as slower. |
| Instrumental, cinematic score | ACE-Step 1.5 2B | **ACE-Step 1.5** presets | shared | A/B | MIT | **Kept.** |
| Text to speech | Qwen3-TTS 1.7B CustomVoice | **Qwen3-TTS 1.7B CustomVoice** | 4.3 GB | A | Apache 2.0 | **Kept. Already on your disk.** |
| Voice cloning | Qwen3-TTS 1.7B Base | **Qwen3-TTS 1.7B Base**; test against **dots.tts-soar** and **VoxCPM2** | 4.5 GB | A | Apache 2.0 (all three) | **Kept, with challengers.** dots.tts won one independent blind test. **[bench]** |
| Voice design | Qwen3-TTS 1.7B VoiceDesign | **Qwen3-TTS 1.7B VoiceDesign** | about 4.5 GB | A | Apache 2.0 | **Kept.** |
| Expressive speech | Chatterbox Turbo | **Chatterbox Turbo** | 3.0 GB | A | MIT | **Kept.** The copy on your disk is incomplete. |
| Instant speech | n/a | **Kokoro 82M** | 0.3 GB | A | Apache 2.0 | **Added. Already on your disk.** Good for live previews and app voices. |
| Sound effects | Stable Audio Open 1.0 | **Stable Audio 3 Small SFX** | 2.27 GB | A | Stability community | **Upgraded.** |
| Ambience | Stable Audio Open 1.0 | **Stable Audio 3 Medium, Q8** | 1.56 GB + 0.91 GB decoder | A | Stability community | **Upgraded.** The quantised build is far smaller than the 9.22 GB original. **[bench]** |
| Sound for video | MMAudio Large 44.1k | **MMAudio Large 44.1k**; challenger **HunyuanVideo-Foley XL** (5.85 GB) | 2.06 GB + about 3 GB of helpers | B | **Non-commercial** / restricted by country | **Kept.** No permissive equivalent is proven at 8 GB. |
| Voice conversion | RVC V2 | **RVC V2** for trained voices, **Seed-VC** for zero-shot | small | A | MIT / GPL-3.0 | **Kept + added** a no-training option. |
| Vocal and instrumental split | BS-RoFormer | **BS-RoFormer** | under 1 GB | A | Varies by checkpoint | **Kept.** |
| Isolate any sound | n/a | **SAM-Audio Base, Q8** | 3.10 GB | A | SAM licence | **Added.** "Keep only the dog barking." |
| Noise removal | DeepFilterNet 3 | **DeepFilterNet 3** | tiny | CPU | MIT / Apache | **Kept.** Runs while the GPU is busy. |
| Speech enhancement | Resemble Enhance | **Resemble Enhance** | 0.71 GB | A | MIT | **Kept.** |
| Transcription and subtitles | Whisper Large V3 INT8 | **Whisper Large V3 INT8 + speaker labels** (pyannote community-1) | 3.09 GB | A | MIT / CC-BY 4.0 | **Kept + added** who-said-what. Qwen3-ASR 1.7B is the challenger. |
| Live dictation (§5.3) | n/a | **Nemotron 3.5 ASR Streaming 0.6B, Q8** | 0.75 GB | A / CPU | OpenMDW 1.1 | **Added.** Built for live speech, with punctuation. Its model card lists 19 ready locales, including English and Hindi, plus 13 with broad coverage. **[bench]** |
| Dictation, other Indian languages | n/a | **Indic Conformer 600M** | 2.4 GB | A / CPU | MIT | **Added, optional. Already on your disk.** |
| Dictation clean-up | n/a | English: **Herald Cleanup 1.7B, Q8**. Other languages: **Qwen3.5 4B** (§3.5) | 1.83 GB | A / CPU | Apache 2.0 | **Added.** Trained only to tidy dictated text. **[bench]** |

### 3.4 3D

3D has moved the most since your list: three tools become one chain, **coarse shape + materials → fine detail**.

| Capability | Your list | **Selected** | Size | Fit | Licence | Change and reason |
|---|---|---|---|---|---|---|
| High-quality geometry | Hunyuan3D 2.0 Mini | **TRELLIS.2 INT8 → Direct3D v3 INT8 refine** | 5.25 GB, then 1.58 GB | B | MIT (image encoder: DINOv3 licence) | **Replaced.** Direct3D v3's ComfyUI node targets 8 GB cards. TRELLIS.2's own stated requirement is 24 GB, so the INT8 path is **[bench]**. |
| Proven fallback | Hunyuan3D 2.0 Mini | **Hunyuan3D 2.0 Mini** | 3.82 GB | A/B | Excludes EU, UK, South Korea | **Kept as fallback** if the row above does not fit. Shape only. |
| Text to 3D | Z-Image + Hunyuan3D | **Z-Image → BiRefNet v2 → the 3D chain** | shared | B | mixed | **Updated.** You approve the picture before the slow 3D step. |
| Image to textured 3D | Stable Fast 3D | **Draft: Stable Fast 3D. Final: the 3D chain** | 4.02 GB | A | Stability community | **Kept as the draft tier.** |
| High-quality textured | TRELLIS.2 experimental | **TRELLIS.2 INT8**; alternative **Pixal3D INT8** (5.58 GB) | 5.25 GB | B | MIT (image encoder: DINOv3 licence) | **Promoted.** Both run natively in ComfyUI and produce full PBR materials. **[bench]** |
| Texture an existing model | Paint3D | **UltraTex** | 9.44 GB + 0.5 GB | C ⬆RAM | **Non-commercial** | **Replaced.** Paint3D is several generations old. |
| PBR maps | Material Anything | **Produced by TRELLIS.2 directly** (colour, metallic, roughness; normal and AO baked) | shared | B | MIT | **Dropped as a separate model.** |
| Auto-rigging | UniRig | **UniRig** | 1.44 GB + 4.38 GB | B | MIT | **Kept.** |
| Motion generation | MDM | **Kimodo** (NVIDIA) | 1.13 GB + text encoder | B / CPU | NVIDIA Open Model | **Replaced.** MDM is a 2022 research model. Kimodo may need WSL2 on Windows. **[bench]** |
| Surface normals | DSINE | **MoGe 2 ViT-L Normal** | 0.66 GB | A | Reported as both MIT and non-commercial; verify | **Upgraded.** Gives depth, normals and camera together. |
| Multi-view images | Wonder3D | **FLUX 3 Klein** turntable edits | shared | B | as §3.1 | **Replaced.** Better detail, no extra model. |
| Reconstruction from views | InstantMesh | **Pixal3D Multi-view INT8** | 5.58 GB | B | as above | **Replaced. [bench]** |
| Retopology and optimisation | Blender | **Blender 5.3, headless** | installed | CPU/GPU | GPL | **Kept. Already installed.** |
| Web-ready assets | glTF Transform | **glTF Transform** (Draco, Meshopt, KTX2) | small | CPU | MIT | **Kept.** |
| Export | Blender | **Blender**: GLB, glTF, OBJ, FBX, STL, USDZ | installed | CPU | GPL | **Kept.** |
| Preview | Three.js | **Three.js** (WebGPU, WebGL fallback) | small | iGPU | MIT | **Kept.** |

### 3.5 Language and vision (new type)

Not in your list, but the app needs it: it improves prompts, describes images, reads text and drives the chat box.

| Capability | **Selected** | Size | Fit | Licence |
|---|---|---|---|---|
| Prompt improvement, captions, image questions, OCR | **Qwen3.5 9B, Q4_K_M** | 5.68 GB | A | Apache 2.0 |
| Always-available small helper | **Qwen3.5 4B, Q4_K_M**, on the CPU | 2.74 GB | CPU | Apache 2.0 |
| Search your library by meaning | **BGE-M3** | 4.3 GB on disk | CPU | MIT |

BGE-M3 is **already on your disk**.

### 3.6 Disk budget (planning totals only)

**The app ships with no models, and nothing here is downloaded as a set.** You download one model when you first need it (§7.6). These totals only show how much space different amounts of use would take.

| If you end up using… | Models | Approximate size |
|---|---|---|
| **The basics** | Z-Image Turbo, BiRefNet v2, Wan 2.2 5B, RIFE, Qwen3-TTS, Nemotron dictation, Herald, Whisper, Stable Audio 3 SFX, TRELLIS.2, Direct3D v3, Qwen3.5 4B | 54 GB for the first engine tests |
| **Most features** | The basics + every model marked as the default choice | 164 GB |
| **Everything** | Every default, quality, fallback and challenger model | 291 GB |

**Everything at once would leave D: almost full or overflowing.** It does not need to: most people will use a few models, and challengers are deleted after they lose a benchmark. Engines need roughly another 30 GB (estimate).

These totals come from the exact file list in `registry/models.json`, with shared files counted once. The app shows exact sizes before any download and never downloads without your click.

### 3.7 Licences that need your attention

Licences affect your *other* projects, so the app treats them as data. Every output records the licence of every model that touched it.

| Licence class | Models | Rule in the app |
|---|---|---|
| **Open** (Apache, MIT) | Z-Image, FLUX.2 Klein 4B, MOSS-Image, Wan, ACE-Step, Qwen3-TTS, SeedVR2, TRELLIS.2, Direct3D v3 | Allowed everywhere |
| **Conditional** (revenue cap or attribution) | FLUX 3 Klein, ACE Music v1 Flash, MiniMax Music 3, Stable Audio 3, Stable Fast 3D | Allowed, with the condition shown |
| **Country-restricted** | **MiniMax H3** (excludes the **EU, UK, South Korea and USA**, and restricts where *outputs* may be used or displayed), Hunyuan3D, HunyuanVideo-Foley (exclude EU, UK, South Korea) | Off until you confirm in Settings |
| **Non-commercial or research** | Qwen-Image 2.1, Anima, UltraTex, MMAudio, CodeFormer | Blocked for projects marked commercial |

> MiniMax H3 is the best video model that fits this laptop, but a public website or app that shows its output to US or EU visitors may fall outside its licence. Use **Wan 2.2** for anything public unless you have checked this. This is a reading of the licence text, not legal advice.

### 3.8 Benchmark gate

**Testing downloads:** during development, models are downloaded **one at a time**, tested, and removed if they lose. Files already on this disk are used first.

No model becomes a default on reputation. Each candidate runs a fixed set of 5 prompts per capability on this laptop, recording peak VRAM, peak RAM, time and failures. You then pick winners in a blind side-by-side view inside the app. Results are stored and shown as "measured on this PC" next to each model.

---

## 4. What else each type can do

### 4.0 Changing what exists (every type)

Every type has a way to change a result, made here or brought in, that keeps everything that is not asked to change. A change is a new library item; the original stays.

| Type | How it is changed | What keeps the rest |
|---|---|---|
| Picture | FLUX 3 Klein edits it from the words | You may paint where to change; then only that area is taken from the edit, with a soft edge, and every other pixel is the original's. Without painting, null compares the two pictures, widens the changed area a little and puts every other pixel back. Inside the area, the small colour shift editing models add to the whole picture is measured on the pixels that hardly changed and taken away, so no seam shows. A change of most of the picture ("make it night") is left as the model made it. Can be turned off ("Keep everything else"). A painted area much smaller than the picture is edited up close: a crop around it, with room for the setting, goes to the model at its full size and is put back, so a hand or a face keeps its detail |
| Video | Wan 2.2 5B redraws the clip from the clip, at 24 frames a second | "How much to change": low keeps motion and layout, high follows the words more. Clips over 5 seconds, up to a minute, are changed 5 seconds at a time; neighbouring parts share 16 frames (two thirds of a second) and fade from one into the next over them, so no jump shows. The last part is only as long as what is left. The original sound is put back |
| Music, song or sound | The model that made it (ACE-Step or Stable Audio 3) redraws it from the recording, or only a part of it | The same "how much to change", length and words. For a part ("from 0:10 to 0:18"), the model redraws only that part, and null then takes everything outside it from the original, sample for sample, with a short blend at each edge, and saves it losslessly (FLAC) |
| Speech | The voice that spoke it, sentence by sentence | Only sentences whose words changed are spoken again; the others are copied from the old recording. A voice taken from a recording stays that voice |
| 3D model | The picture it was made from is edited with FLUX 3 Klein, then rebuilt by TRELLIS.2. A model brought in from elsewhere has no such picture, so the window first takes an evenly lit view of it | The same seed, triangle count and texture size as before. The changed picture is kept, so the next change builds on it |
| Text | Qwen3.5 4B | It is told to keep every other word, line break and mark |

### 4.0.1 Choosing a model and its settings

Auto picks the best model that is ready. In the composer, **Model** lists every model null runs, grouped by type, each with one line on what it is good at, whether it is on this PC, its size and a download button. Choosing one by hand sets the type switch to **Other**. **Settings** shows the settings that model really has and nothing else: for example a Qwen3-TTS speaker, language and a line on how to speak; Kokoro's voice and speed; Chatterbox's liveliness; ACE-Step's length, tempo, key, language and steps; Wan's frames, size and steps; every model's seed. The list is `registry/capabilities.json`, made by `tools/registry/capabilities.py`, and the core refuses any setting not listed for that model.

Kokoro has 49 voices in eight languages (American and British English, Spanish, French, Hindi, Italian, Brazilian Portuguese, Chinese). Five come with it; each other voice is its own half-megabyte download, made when it is first chosen. Japanese is not offered: its text reader has no ready-made build for Windows on ARM.

Chatterbox Turbo and Qwen3-TTS Base can speak in the voice of a recording from the library: at least 6 seconds of one person, and only after the person ticks "I may use this voice". Qwen3-TTS Base copies the voice in ten languages, more closely when null knows the recording's words (speech it made, or up to 20 seconds that were written down). Qwen3-TTS VoiceDesign makes a new voice from a description ("a calm older woman with a low, warm voice"); the seed keeps it the same from sentence to sentence. Neither is chosen by Auto without a recording or a description. The result is labelled "voice from a recording", and all spoken results "made voice".

Wan 2.2 has **Reuse similar steps** (ComfyUI's EasyCache): steps that would change the clip very little are skipped. 0 makes every step; Draft uses 0.3, Quality 0.2, Maximum 0.

**Before and after.** Every changed picture, clip or recording can be compared with any version it came from: a wipe across pictures and clips (the clips play together), and for sound a switch that keeps the moment. The viewer lists the versions, the first one first, and the ones made from this one.

Chatterbox Turbo understands tags in the text: sounds ([laugh] [chuckle] [sigh] [gasp] [groan] [cough] [sniff] [clear throat] [shush] [crying]) happen where they are written; moods ([happy] [angry] [sarcastic] [surprised] [fear] [whispering] [dramatic] [narration] [advertisement]) change how the words after them are said. The composer shows them as buttons that insert the tag at the cursor.

The language model is told what null can do and which model is best for what, so it can answer "which model should I use" and never claims it cannot make pictures.

**P1** = first release, **P2** = next, **P3** = later or experimental. Most of these reuse models already selected.

### 4.1 Image
- **P1** Prompt improver with an editable result · variations grid · batch runs (one prompt, many seeds; one edit, many images) · before/after slider · caption and describe · read text from images (OCR)
- **P1** Transparent PNG, sticker and icon output · colour palette extraction
- **P2** Pose, edge and depth control (SDPose + Depth Anything 3) · relight · product shot (keep the product, change the scene) · style from a reference · convert to SVG · seamless tiling textures
- **P3** Split into editable layers · 360° panorama · virtual try-on · comic and storyboard pages

### 4.2 Video
- **P1** First-and-last-frame control · extend a clip · trim, GIF, WebM and MP4 export · automatic subtitles (Whisper, styled and burned in)
- **P2** Seamless loop · slow motion (RIFE) · stabilise · colourise and deblur · background removal · camera-move presets · storyboard to shots to video · automatic sound (video → MMAudio)
- **P3** Dubbing in another language with lip sync · object removal · talking avatar from one photo and a voice

### 4.3 Audio
- **P1** Word-level timestamps, SRT and VTT · speaker labels · saved voice library · long-text narration with chapters · loudness matching (LUFS) · format conversion
- **P2** Multi-speaker dialogue and podcast · stem split into four or more parts · song section editing and extension · seamless loops for games · melody to MIDI · noise-clean → enhance → level chain
- **P3** Cover versions · live voice conversion · audio restoration

**Voice cloning requires a consent confirmation** for each voice, stored with it. Generated speech is labelled as synthetic in its metadata.

### 4.4 3D
- **P1** Wireframe, clay, normal and UV views · polygon budget slider · turntable video and thumbnails · engine presets (Web, Unity, Unreal, Blender, 3D print)
- **P2** Automatic LOD chain · collision mesh · watertight check and repair for printing · split into parts · material variants · apply a motion to a rigged character and preview it
- **P2** Gaussian splat from one image (Idol, 0.74 GB, Apache 2.0)
- **P3** 3D body from a photo (SAM 3D Body) · skybox and HDRI · scene layout from several assets

### 4.5 Language and vision
- **P1** Chat, prompt help, captions · **P2** documents to Markdown, summarise a transcript · **P3** local coding helper

---

## 5. New types and cross-type features

### 5.1 Pipelines (recommended as the sixth type)

This is what makes the lab more than a list of models. A pipeline is a saved chain whose steps can be approved, changed or rerun one at a time.

| Pipeline | Steps |
|---|---|
| Idea to game asset | Text → image → *approve* → cut-out → 3D → retopology → rig → GLB |
| Image to finished clip | Image → video → interpolate → upscale → sound → MP4 |
| Script to narrated video | Text → voice → images → video → subtitles |
| Podcast clean-up | Audio → denoise → enhance → level → transcript with speakers |
| Photo rescue | Old photo → repair → colourise → upscale → faces |
| Dub a video | Video → transcript → translation → cloned voice → lip sync |

Rerunning step 4 reuses the stored results of steps 1 to 3.

**Built so far.** Each step can have its own model and that model's settings, or take the best that is ready. Each step has its own words: `{prompt}` is what the run started with and `{text}` is the newest text an earlier step wrote, so a written step (an answer or a transcript) can feed speech or a picture. A pipeline can start from a library file of one kind instead of words. Built in: Idea to 3D asset, Product shot, Picture to smooth clip, Narrated scene, Song with cover art, Podcast intro, Bring my picture to life, My picture to 3D, Recording to notes, Read it in another voice. They start from the Pipelines screen, from the task menu under the prompt box, from the command palette (Ctrl+K), from an agent with `run_pipeline`, or by themselves: when a file is put in a chosen folder (files already there are left alone), at a time each day, or every hour. A start that cannot work is saved switched off, with the reason. New built-ins reach existing libraries on update; pipelines the person changed are left alone.

### 5.2 Other additions

| Addition | Why | Priority |
|---|---|---|
| **Library** with search by meaning, tags, favourites and lineage | Everything you make stays findable | P1 |
| **Blind compare** of two models on one prompt | Picks quality by eye, not by leaderboard | P1 |
| **Benchmark page** | Shows what this PC can really do | P1 |
| **Voice dictation** in any app (§5.3) | Speak instead of typing, everywhere in Windows | P1 |
| **Statistics** (§6.5) | See what is used, what is slow and what fails | P1 |
| **Project spaces** matching your other projects | Segregation of assets, defaults and licence rules | P1 |
| **MCP server and Agents screen** (§10.1) | Your agents can make assets while working in your other repos | P1 |
| **Documents** (OCR, PDF to Markdown) | Reuses the vision model | P2 |
| **Brand kit** per project (colours, fonts, references, voices) | Consistent assets without repeating yourself | P2 |
| **Overnight queue** with sleep when finished | Slow, high-quality jobs run while you are away | P2 |
| **Data generation** (synthetic images and labels with SAM masks) | Useful for testing other projects | P3 |

### 5.3 Voice dictation in any app (R11)

Hold a key, speak, release. Clean text appears where your cursor is: browser, editor, chat or terminal. It is the same idea as Wispr Flow, with one large difference: Wispr Flow needs an internet connection, and this runs **entirely on your laptop**.

**How it works**

```
hold key → microphone → speech detection → live transcription → clean-up → typed at your cursor
                                             (words appear as you speak)
```

| Feature | Behaviour | Priority |
|---|---|---|
| Hold to talk | Default `Ctrl+Win`, changeable. Double-tap for hands-free. `Esc` cancels. | P1 |
| Floating bar | Small bar near the bottom of the screen with a real microphone waveform, live words and a clean-up progress bar | P1 |
| Clean-up levels | **Exact** (as spoken), **Clean** (punctuation, no "um", fixes self-corrections), **Polished** (tighter sentences, spoken lists become lists) | P1 |
| Undo clean-up | One key swaps the result back to the exact words | P1 |
| Personal dictionary | Names, project terms and spellings. Correcting a word offers to remember it. | P1 |
| Snippets | Say "my address" and the saved text is inserted | P1 |
| Style per app | For example: casual in chat, formal in mail, exact in code editors and terminals | P1 |
| Languages | Automatic detection, or pinned. Mixed speech such as Hinglish is tested separately. **[bench]** | P1 |
| History | Searchable text history, with copy and re-insert | P1 |
| Dictate to the lab | The same key fills the chat composer, so you can speak prompts | P1 |
| Edit by voice | Select text, hold the key and say "make this shorter" or "translate to English" | P2 |
| Quiet mode | Tuned for speaking softly | P2 |
| Voice notes and meetings | Long recordings with speakers and a summary, saved to the library | P2 |

**Rules**

- **It never waits for the GPU queue.** Dictation uses the NVIDIA GPU when at least 1.5 GB of VRAM is free, and the CPU otherwise. A running video job is never evicted or paused.
- **Clean-up must not change meaning.** It never answers what you said. If the result differs too much from the spoken words, the exact text is inserted instead.
- **It never presses Enter** unless you say a command you have switched on.
- **The microphone is on only while you dictate**, and the bar shows it. Audio is deleted after transcription unless you choose to keep it.
- **Password fields are skipped** where Windows identifies them. The app reads only the *name* of the active program, to choose a style, not its contents. Edit by voice reads only the text you selected.
- Text is inserted by typing or by a paste that restores your clipboard afterwards. **Known Windows limit:** a normal app cannot type into programs running as administrator. The text is copied instead, and the bar says so.
- It starts with Windows only if you switch that on.

**Choosing the models:** Nemotron 3.5 Streaming is compared on your own voice with Parakeet TDT 0.6B v3 (0.74 GB, European languages), Qwen3-ASR 0.6B (1.56 GB, includes Hindi) and Whisper Large v3 Turbo (0.89 GB). Accuracy and delay decide. **[bench]**

### 5.4 Parked

LoRA training (needs more RAM and VRAM headroom), world models (PAN 2 is 27 GB), phone remote access, multi-GPU.

---

## 6. User experience

### 6.1 Chat window

- **Left:** project switcher, then threads. **Centre:** the conversation. **Right, when needed:** inspector for the selected asset (settings, seed, lineage, licence).
- **The composer** has a type switch (Auto, Image, Video, Audio, 3D, Text), the prompt, attachments, and one line showing the resolved plan: *"Image → Z-Image Turbo, 1024×1024, about 40 s"*. Clicking any part changes it. A microphone button dictates the prompt (§5.3).
- **A result is a card, not a text reply.** Image grid, video player, waveform, 3D viewer or transcript, each with its natural actions: *Edit, Upscale, Animate, Make 3D, Remove background, Use in…*. Those actions are how types connect.
- **Reply to an asset** to edit it: "make the sky orange". Every edit is a new version; nothing is overwritten.
- Drag, paste or drop any file. `/` opens capabilities, `@` inserts a library asset, `Ctrl+K` opens the command palette.
- You can keep typing and queue more work while a job runs.

### 6.2 How Auto chooses

1. Attachment type and explicit choices decide first.
2. A small rule-based matcher reads the prompt (instant, no model).
3. Only if no rule matched, the small CPU model classifies it: Qwen3.5 2B (1.3 GB), once it is downloaded, held by the engine's grammar to the tasks that fit what is attached. It runs on the processor, so it **never evicts a GPU model**, starts in about 5 s, answers in about 1 s and gives its memory back after 10 minutes unused. On 44 everyday requests it chose 43 right (Qwen3.5 0.8B: 35). Sent before it answered, the request waits for it, 4 s at most. The composer marks a task it chose with "understood".
4. The plan is always shown before running. Uncertain plans ask one question with buttons.

### 6.3 Main screens

Chat · Library · Pipelines · Models (download, remove, benchmark, licence) · Activity (jobs and downloads) · **Statistics** · **Dictation** (history, dictionary, snippets, styles) · **Agents** (MCP) · Settings · API & Projects

### 6.4 States that must be designed

First run with no models · model not downloaded · downloading · download paused, resumed or failed · verifying · installing an engine · microphone blocked · listening · no statistics yet · waiting in queue · loading into VRAM · generating · partly finished · cancelled · out of memory · engine crashed · disk nearly full · offline · licence blocked for this project.

Errors say what happened and offer the fix: *"Ran out of GPU memory at 1280×720. Try 960×544, or close Steam and your browser to free VRAM."*

### 6.5 Statistics (R14)

Everything is measured from the first job, stored only on this laptop, and can be viewed at three levels.

| Level | Answers | Where |
|---|---|---|
| **Overall** | What have I made, how long did it take, what fails, what is filling my disk? | Statistics home |
| **Individual** | Everything about one model, project, type, capability, pipeline, voice or single job | Its own page, opened by clicking its name anywhere |
| **Combination** | Any measure, split by any two dimensions, with any filters | Explorer |

**Measures**

| Group | Measures |
|---|---|
| Use | Jobs, results made, results kept or deleted, favourites, retries, active hours |
| Speed | Total time, queue wait, load time, generation time, and throughput (steps, frames, tokens or audio seconds per second) |
| Hardware | Peak VRAM and RAM, GPU use, temperature, estimated energy |
| Reliability | Success rate, cancellations, failures by cause, automatic downgrades |
| Storage and network | Disk by model, type and project; downloaded amount and speed |
| Dictation | Words, words per minute, minutes spoken, corrections, words by app |

**Dimensions:** date, hour, weekday, type, capability, model, variant, quality tier, resolution or length, project, pipeline, source (app, API, agent), agent name, status, failure cause, power state (plugged in or battery).

**Visuals: the question picks the chart**

| Question | Visual |
|---|---|
| How am I doing right now? | Row of number tiles, each with its change and a small trend line |
| Which models do I use most, and which are slowest? | **Ranked bars** |
| How did my work change over time, by type? | **Stacked bars** by day, week or month |
| Which model is best for which task? | **Matrix:** model × capability, coloured by median time, success rate or keep rate |
| What resolution is safe on this GPU? | **Matrix:** model × resolution, coloured by peak VRAM, with failed cells marked |
| When do I work? | **Matrix:** weekday × hour, plus a year calendar |
| Which projects use what? | **Matrix:** project × type |
| What turns into what? | **Matrix:** source type × result type (image to 3D, text to video…) |
| Why do jobs fail? | **Matrix:** model × failure cause |
| Is it getting slower? | Trend line of the median, with the usual range shaded |
| How predictable is it? | Distribution of run times, marking the typical and the slowest 10% |
| Is the slow model worth it? | **Scatter:** typical time against keep rate, one dot per model |
| Where did this job's time go? | One segmented bar: queue, load, generate, decode, save |
| What ran when? | Timeline of GPU and CPU work, showing idle gaps and model swaps |
| How do two models differ? | Side-by-side bars or paired dots on the same jobs |
| How full is the machine? | Live meters for VRAM, RAM, disk and temperature, with the last 10 minutes |

**Explorer:** choose a measure, up to two dimensions and any filters. The app picks a suitable chart and you can switch to matrix, bars, lines, scatter or table. Views can be saved, pinned to the Statistics home and compared with an earlier period.

**Helpful findings:** plain sentences calculated by fixed rules, each linked to its evidence. For example: *"Model swaps took [x]% of GPU time this week. Grouping jobs would help."* There are no AI-written claims about your data.

**What keeps it honest and good**

- Every bar, cell and dot opens the jobs behind it.
- The number of runs is always shown. With fewer than 5, the value is marked "few runs".
- Typical time is the **median**, because one slow run distorts an average.
- Missing data reads "no data", never zero. Estimates such as energy are labelled.
- One scale per chart, never two. No pie charts and no 3D charts: bars compare more accurately.
- Matrix colour runs from light to dark in one hue, with the value printed in the cell. Type colours match the rest of the app.
- Hover details, keyboard access, a table view, and export to CSV, JSON and PNG on every chart.
- Charts draw in once (under 400 ms), then stay still. Reduced motion shows them at once.
- One filter row controls the whole page: period, project, type and model.
- You can pause collection, or clear statistics without deleting your work.

---

## 7. Architecture

### 7.1 Technology

| Layer | Choice | Reason |
|---|---|---|
| Shell | **Tauri 2** | Small memory footprint. At 16 GB RAM an Electron app would compete with the models. |
| Core service | **Rust** (axum, tokio) | Starts fast, holds little RAM, keeps serving your projects with the window closed. |
| UI | **React + TypeScript + Vite** | Broad library support for media and 3D. |
| Storage | **SQLite** (WAL) + files on disk | No server, reliable, easy to back up. |
| Diffusion engine | **ComfyUI**, headless, pinned version | Native support for most models selected here, plus INT8 and memory offloading. Users never see its graph. |
| Other engines | **Python workers**, one environment each (uv) | TTS, ASR, rigging and others have conflicting dependencies. |
| Language models | **llama.cpp** server | Best GGUF support, CPU or GPU. |
| Media and mesh tools | FFmpeg (NVENC), Blender headless, glTF Transform | Already installed, or small. |

### 7.2 Processes

```
 Your other projects ──HTTP / SSE / MCP──┐
                                         ▼
 null window    (Tauri, Intel GPU) ──► lab-core (Rust) ──► SQLite + asset store
                                         │
                            GPU lane (one job at a time)
              ┌──────────────┬───────────┴──┬──────────────┐
              ▼              ▼              ▼              ▼
          ComfyUI      audio workers    3D workers     llama.cpp
                                         │
                            CPU lane (runs in parallel)
              FFmpeg · Blender · glTF Transform · DeepFilterNet · router
                                         │
                            Instant lane (never queued)
              dictation · live microphone
                                         │
                            Background lane (low priority)
              downloads · file checks · thumbnails · statistics
```

A crash in any engine cannot take down the app, the database or another engine.

### 7.3 Segregation (R3)

| Boundary | Rule |
|---|---|
| UI ↔ core | Public API only. The app uses the same API as your other projects. |
| Core ↔ engines | One **adapter** interface. The core never imports model code. |
| Engine ↔ engine | Separate process, environment and folder. |
| Type ↔ type | Image, video, audio, 3D and language are separate modules. They share only assets and jobs. |
| Project ↔ project | Separate API keys, assets, defaults, limits and licence policy. |
| Model ↔ code | Models are described in **manifests** (data). Swapping a model means editing a file, not the app. |

```
null/
  apps/desktop/          the window (React) and src-tauri/, the desktop shell:
                         tray, hold-to-talk key, updates, `null mcp`
  crates/core/           the core, one module per concern: jobs (queue and lane),
                         engines, downloads, assets, agents, tools, mcp, pipelines,
                         dictation, gpu, db, api
  engines/voice/         the speech worker (Python), started by the core
  registry/              models.json, capabilities.json, engines.json, workflows/*.json
  tools/                 bench (real checks on the GPU), model-manager (standalone)
  design/  docs/  scripts/
```

The core is one crate instead of eight: the modules change together, and one crate builds and tests faster. The boundaries in the table above still hold, because engines are separate programs and everything else goes through the API.

**Only one null runs at a time.** The window checks first and brings the running app forward. Below it, the core holds a lock on the data folder, so no second core can start on it, whatever started it. `null mcp` is a client of the running app, not a second one.

**Adapter contract:** `probe · install · load(model, variant) · run(job) → events · cancel · unload · health`

**Model manifest fields:** id, capabilities, files with size and SHA-256, licence class and restrictions, fit class, VRAM and RAM estimate, parameter schema, presets, fallback model, measured results. The settings form in the UI is generated from the parameter schema.

### 7.4 GPU plan (R7)

1. **One GPU lane.** One heavy model at a time. Two at once on 8 GB makes both slower. The only exception is dictation, which is small and uses spare VRAM or the CPU (§5.3).
2. **Keep warm.** A model stays loaded until another needs the space or it has idled for 10 minutes.
3. **Group jobs.** Queued jobs that use the same model run together, without starving others. Loading often costs more than generating.
4. **Admission check** before loading: free VRAM, free RAM, page file, temperature. If it will not fit, offer a smaller variant instead of crashing.
5. **Out-of-memory ladder:** release caches → smaller tiles → more offloading → smaller variant → stop and explain. Every automatic downgrade is shown; quality never drops silently.
6. **Keep VRAM free.** Run the window on the Intel GPU. Warn when other apps hold VRAM (Steam and Brave did during the check).
7. **CPU work overlaps.** Encoding, mesh clean-up and the next job's file reads run while the GPU generates. Video encoding uses NVENC.
8. **Speed-ups that keep quality:** INT8 kernels, optimised attention, cached text encodings, optional compilation. Step-reducing LoRAs appear only in the Draft tier.
9. **Recommended Windows settings** (the app guides you and changes nothing itself): page file 32 GB, performance power mode, laptop plugged in.

Every capability offers **Draft**, **Quality** (default) and **Maximum**.

### 7.5 App performance targets (R2)

Models may take minutes. The app must never feel slow.

| Measure | Target |
|---|---|
| Cold start to usable window | under 1.5 s |
| Input response | under 50 ms |
| Switch thread | under 100 ms |
| Scroll a 10,000-item library | 60 fps |
| Submit to visible job card | under 100 ms |
| App RAM when idle (window + core) | under 350 MB |
| App use of NVIDIA VRAM | 0 MB in the normal setup |
| Dictation: key press to listening | under 100 ms |
| Dictation: spoken word to live text | under 500 ms **[bench]** |
| Dictation: release to inserted text, one short sentence | under 1 s exact, under 2 s cleaned **[bench]** |
| Statistics page, 100,000 jobs | under 300 ms |
| Progress update shown after the event | under 100 ms |

How: virtualised lists, thumbnails made once at three sizes, media streamed by range request, 3D and waveform code loaded on demand, animation limited to transform and opacity or a canvas, one event stream for the whole app.

### 7.6 Model downloads: only what is needed (R12)

**The app installs with no models.** It stays small, and each person downloads only what they use.

**The flow**

1. You ask for something, such as "make a 3D model of this photo".
2. If a model is missing, the job card shows a **download card**: what it is for, exact size, files you already have, space left afterwards, estimated time, licence, and how well it fits this PC.
3. You choose **Download**, **Use a smaller version** or **Use something I already have**. Nothing starts without a click.
4. The job waits and **starts by itself** when the download finishes. You can keep working.

**Rules**

- There is no "download everything" button and no silent download. Engines follow the same rule: ComfyUI installs the first time an image, video or 3D job needs it.
- **Shared files are downloaded once.** Text encoders and decoders used by several models are counted and stored once.
- **Files you already have are found** in the Hugging Face cache and in folders you add.
- Downloads **pause, resume and survive a restart**. Each file is checked by SHA-256 before use. A failed check downloads only that file again.
- Space is checked first, and 20 GB is always left free. If there is not enough room, the app lists unused models by size and last use.
- Download speed can be limited. Work on the GPU has disk priority.
- If a model needs its terms accepted, the card opens that page and continues afterwards.
- A request from another project never starts a download. It returns `model_required` with the size, and the app asks you.
- **Removing** a model shows what stops working and keeps files that other models share.
- **The Models page recommends for the PC it is running on.** It reads the GPU, VRAM, RAM and disk, then marks each model *Runs well*, *Slow*, *Experimental* or *Will not fit*, so the app also works on someone else's computer.
- Updates are offered, never automatic. The old version stays until the new one has worked once.

**Built already:** `tools/model-manager` is a small standalone page that does the download part today (list, download, pause, resume, check, delete, progress). It reads the same `registry/models.json` and uses the same folders, so nothing is downloaded again when the app replaces it. Start it with `Model Manager.cmd`.

---

## 8. Persistence (R4)

### 8.1 Locations

| Data | Location |
|---|---|
| Models | `D:\AI-Lab\models` (existing Hugging Face downloads are reused, not copied) |
| Engines | `D:\AI-Lab\engines` |
| Assets | `D:\AI-Lab\assets`, named by content hash, so duplicates are stored once |
| Database | `D:\AI-Lab\null.db` |
| Backups | `D:\AI-Lab\backups`, daily, last 14 kept |

All are outside the code repository, and every path can be changed in Settings. The folder keeps its first name, `AI-Lab`, because models are already stored there.

### 8.2 Tables

| Table | Holds |
|---|---|
| `projects` | Name, API key hash, defaults, licence policy, limits |
| `threads`, `messages` | Conversations |
| `jobs` | Capability, model and variant, all parameters, seed, status, timings, error |
| `job_events` | Progress history, trimmed after completion |
| `assets` | Type, hash, size, dimensions or duration, thumbnails, licence class |
| `asset_links` | Lineage: which asset was made from which, and how |
| `pipelines`, `pipeline_runs` | Definitions and per-step results |
| `voices` | Voice profiles with consent record |
| `models`, `benchmarks` | Installed variants and measured results |
| `downloads` | Files, progress, speed, checks and what each was needed for |
| `job_metrics` | One row per job: time per stage, peak memory, energy estimate, outcome |
| `stat_rollups` | Totals by hour and day, so statistics open quickly |
| `saved_views` | Your Explorer charts |
| `dictations`, `dictionary`, `snippets`, `app_styles` | Dictation text and preferences |

### 8.3 Guarantees

- A job is written to disk **before** it starts. After a crash or restart, queued jobs are still queued and interrupted jobs are marked, with one-click retry.
- Every result can be **reproduced**: model hash, engine version, seed and parameters are stored. Small differences between driver versions are possible.
- Deleting moves to a bin for 30 days. An asset used by another is never removed silently.
- Downloads resume and are verified by SHA-256 (§7.6).
- Deleting a job or its files keeps its anonymous measurements, unless you clear statistics too.
- Closing the window does not stop running work.

---

## 9. Visual design and motion (R1, R6)

*Proposal, to be approved before UI work starts.*

### 9.1 Direction: the loom

The jacquard loom was the first programmable machine: punched cards told it which threads to lift, and it built a picture one row at a time. This laptop works the same way. It has one GPU, it makes one thing at a time, and it builds each result step by step. **null is a modern jacquard mill: you describe something, and you watch it being woven.**

- **Results are woven.** A picture starts as bare threads. Each real step adds more and finer threads until the cloth disappears and only the picture is left.
- **The stage is a 3D loom.** The current job runs on it live. When nothing is running, it rests.
- **Memory is thread.** The 8 GB of VRAM is drawn as threads. A loaded model takes as many as it really uses.
- **Models are punch cards.** Every model has its own card, and downloading punches it.
- **Matrix statistics are weaving drafts**, which have always been grids.
- **Selvedge:** the finished edge of cloth, where mills print colour dots and notes. Every result card has one, carrying its model, seed, size and time. It also holds the progress.
- **Neutral graphite and undyed themes** with no colour cast, so generated images are judged accurately. Five dyes, one per type, always with an icon or label.
- **Plain words everywhere.** The loom is how things look and move, never what buttons are called. It is "Queue" and "Memory", not "creel" and "warp".
- Avoid: gradient text, glows, sparkle icons, glass panels, chat bubbles, craft-fair nostalgia.

Type, colour, motion and component rules are in `design/DESIGN.md`.

### 9.2 Rule for progress: always a bar, always true (R13)

**Anything that takes longer than 0.4 seconds shows a progress bar.** No bare spinners and no silent waits. The bar always says what is happening now, how far along it is and about how long is left.

| Kind of bar | Used when | Looks like |
|---|---|---|
| **Exact** | The amount is known: bytes, steps, frames, files, tiles | Solid fill, percentage, time left |
| **Estimated** | The engine reports nothing, but this PC has run it before | Striped fill marked "about", based on earlier runs here. It slows near the end and never reaches 100% until the work is done. |
| **Staged** | First run, with no history | One segment per stage ("Step 2 of 5: building the surface"), with elapsed time and no invented percentage |

- **One bar for the whole wait.** A first-time job shows a single overall bar across download, check, install, load, generate and save, with the current stage below it. It does not restart at zero for each stage.
- Bars never move backwards. If a job takes longer than expected, the text says so: *"Taking longer than usual. Still working, step 18 of 25."*
- If nothing is reported for 30 seconds, the app checks that the engine is alive and says what it found.
- Every bar can be cancelled, and paused where the engine allows it.

```json
{ "job": "…", "phase": "generate", "step": 12, "steps": 25,
  "kind": "exact", "overall": 0.61, "eta_ms": 21000,
  "vram_mb": 6840, "preview": "/previews/…" }
```

### 9.3 Progress visuals by type

| Type | While loading | While generating | On finish |
|---|---|---|---|
| **Image** | Blocks fill a VRAM gauge as weights load | The actual low-resolution preview sharpens out of grain at each step | Develops to full resolution, then settles into the grid |
| **Image edit** | same | Changes appear inside the mask; untouched areas stay still | Before/after divider sweeps once |
| **Upscale** | same | Tiles sharpen one by one in real tile order | Loupe shows before and after |
| **Cut-out, segmentation** | same | Outline travels around the subject | Background lifts away to a checkerboard |
| **Video** | same | Film strip with one cell per frame; previews fill the cells | Strip contracts into the player |
| **Interpolation** | same | New frames slide in between existing ones | Plays at the new rate |
| **Music, effects** | same | Waveform is drawn left to right as audio is decoded | Playhead appears; never auto-plays |
| **Speech** | same | Words light up as they are spoken into the waveform | Text and audio stay linked; click a word to jump |
| **Transcription** | same | Text streams in beside a moving playhead | Speakers separate into colours and labels |
| **Stem separation** | same | One waveform splits into parallel lanes | Lanes get mute and solo |
| **3D** | same | Points → clay surface → wireframe → materials, as each stage completes | Slow quarter turn, then stops |
| **Rigging, motion** | same | Bones grow from root to tip | Skeleton plays one cycle |
| **Language** | same | Text streams | Cursor fades |
| **Dictation** | Bar shows "Getting ready" | Real microphone waveform; live words firm up as they become certain | Text lands at the cursor and the bar folds away |
| **Model download** | Size and space check | Blocks fill one by one as file parts arrive, with speed and time left; then a check mark sweeps across during verification | The model's tile lights up as ready and the waiting job starts |
| **Pipeline** | Steps laid out as a track | Active step expands into its own visual | Track collapses to the final asset |

Where an engine gives no intermediate output (some 3D and audio stages), the visual holds at the last real stage instead of inventing one, while the bar continues as *Estimated* or *Staged* (§9.2).

### 9.4 Motion rules

- 120–200 ms for controls, 250–400 ms for cards and panels. Nothing blocks input.
- Motion shows cause and continuity: an image turned into a video *moves* into the new card.
- **Reduced motion** replaces every visual with a plain bar and text. Nothing is lost.
- Progress animation pauses when the window is hidden, so it never costs the models GPU time.

### 9.5 Accessibility

WCAG 2.2 AA: contrast of at least 4.5:1, full keyboard use, visible focus, named icon buttons, colour never the only signal, progress announced to screen readers at sensible intervals. No sound plays without a click.

### 9.6 Where progress appears (R13)

| Operation | Bar | Measured by |
|---|---|---|
| **Model download** | Exact: per file and total, with speed, time left, pause and resume | Bytes |
| File check after download | Exact | Bytes hashed |
| Engine install | Exact for downloads, then staged | Bytes, then packages |
| App start, if over 0.4 s | Staged | Services ready |
| Waiting in queue | Place in line and estimated start | Earlier run times |
| Loading a model into VRAM | Exact | Bytes loaded |
| Image, video, upscale, interpolation | Exact, with live preview | Steps, frames or tiles |
| Music, speech, effects | Exact where steps or seconds are reported, otherwise estimated | Steps or audio seconds |
| Transcription, stem split, clean-up | Exact | Audio seconds processed |
| 3D, rigging, motion | Exact within each stage, staged overall | Stage and step |
| Blender, mesh work and exports | Exact where reported, otherwise estimated | Frames or stages |
| Language | Exact for reading the prompt, then live text | Tokens |
| Dictation clean-up | Estimated | Earlier runs |
| Pipelines and batches | Exact overall bar, plus one per step or item | Steps and items |
| Benchmark | Exact | Tests completed |
| Import, export, backup, restore, moving folders | Exact | Files and bytes |
| Library indexing, thumbnails | Exact, in the background | Items |
| Large statistics export | Exact | Rows |

**So you never have to sit and watch:**

- **Activity** collects every running job and download in one place, with one combined bar and time left.
- The **Windows taskbar icon** shows overall progress, and the tray shows the current job.
- A **notification** appears when long work finishes or needs you, with a preview. It can be turned off.
- While waiting, the live preview, the queue, the library and the rest of the app all stay usable.


### 9.7 Customisation (R16)

| What | Options |
|---|---|
| Theme | Light, dark, system, high contrast |
| **Weave editor** | Edit a real weaving draft (threading, tie-up, treadling). The cloth you make becomes the texture of progress bars, backgrounds and the app mark. |
| Dyes | Five type colours, from tested sets or your own, with a live colour-blindness and contrast check |
| Layout | Conversation, Stage or Wall arrangement; panel sizes; panels left, right or hidden |
| Density and text size | Roomy, standard, compact; 90% to 130% |
| Motion | Full, calm or still, with separate control of 3D and of background movement |
| Sound | Off by default. Plucked-string notes for start, finish and attention |
| Shortcuts | Every command can be rebound |
| Profiles | Save a complete look, export it as a file, set one per project |

---

## 10. API for your other projects (R8)

- Listens on `127.0.0.1` only. Each project has its own key, storage space and licence policy.
- Requests from web pages are refused unless their origin is on the project's allow list. This stops a random website from using your GPU.

| Endpoint | Purpose |
|---|---|
| `GET /v1/capabilities` | What can be done now, with parameter schemas |
| `POST /v1/jobs` | Start a job; returns at once |
| `GET /v1/jobs/{id}` and `/events` | Status, and live progress (SSE) |
| `DELETE /v1/jobs/{id}` | Cancel |
| `POST /v1/assets`, `GET /v1/assets/{id}` | Upload and download |
| `POST /v1/pipelines/{id}/runs` | Run a pipeline |
| `GET /v1/system` | GPU, RAM, queue and loaded model |
| `GET /v1/models`, `GET /v1/downloads/{id}/events` | What is downloaded, and live download progress |
| `GET /v1/stats?measure=…&by=…` | The same numbers as the Statistics page, for that project only |
| `WS /v1/transcribe/live` | Live speech to text for your own apps |

```ts
const job = await lab.run("image.generate", {
  prompt: "isometric reading room, morning light",
  quality: "quality",
  commercial: true          // only models whose licence allows it
});
for await (const e of job.events()) console.log(e.phase, e.step, e.steps);
const [image] = await job.result();
```

Projects ask for a **capability**, not a model, so a better model can be swapped in later without changing their code. They can pin a model when they need to. Thin clients are provided for TypeScript, Python and Rust, plus an **MCP server** for Claude Code. An optional webhook reports completion.


### 10.1 MCP: your agents in the lab (R15)

Any agent that speaks the Model Context Protocol (Claude Code, Claude Desktop, or your own) can connect and do real work: make assets, run pipelines, check progress and use the library. It follows the **2026-07-28** version of the protocol, built on the official Rust SDK (`rmcp`), and also answers older clients where the SDK allows it.

**Connecting**

| Way | For | How |
|---|---|---|
| **stdio** | Claude Code, Claude Desktop | `null mcp`, a small program that talks to the running app and starts it if needed |
| **Streamable HTTP** | Your own agents | `http://127.0.0.1:<port>/mcp` with that agent's key |

The **Agents** screen creates a connection in one step and gives a ready line to paste:

```
claude mcp add null -- null mcp --agent <name>
```

**Tools.** Few and general, so an agent is not given 60 near-identical choices.

| Tool | Does | Default permission |
|---|---|---|
| `list_capabilities` | What can be done now, its settings, and which models are ready | Allowed |
| `create` | Start any job: capability, prompt, inputs, quality, settings | Allowed |
| `get_job`, `wait_for_job`, `cancel_job` | Status, progress, previews, results. An agent can cancel only its own jobs. | Allowed |
| `run_pipeline`, `list_pipelines` | Saved chains | Allowed |
| `search_library`, `get_asset` | Find and read assets in its own project | Allowed |
| `import_asset`, `export_asset` | Bring files in, or write them to a folder | **Ask**, then limited to approved folders |
| `compare` | Same prompt on two models, returned side by side | Allowed |
| `get_stats`, `get_system` | Statistics, GPU, memory and queue | Allowed |
| `transcribe`, `speak` | Speech in and out | Allowed |
| `request_model` | Ask you to download a missing model | **Always asks you** |
| `delete_asset` | Move to the bin | **Ask** |

Assets, jobs and pipelines are also **resources**, so an agent can read and follow them. Ready **prompts** cover common work, such as "make an icon set for this project".

**Long jobs.** `create` returns at once with a job ID. Clients that support the protocol's Tasks extension get live progress. Others call `wait_for_job`, which returns with the latest progress before the client's time limit, so a ten-minute video never breaks a connection. Image results include a small preview the agent can see; full files stay on disk and are returned as paths or links.

**Safety**

- Each agent has its own key, project, folders, permissions and licence rules, and can be disconnected with one click.
- **Permissions are Allow, Ask or Never for each tool.** "Ask" shows an approval card in the app with exactly what will happen. If nobody answers, the answer is no.
- An agent can never download models, change settings, see other projects, read your dictation, clone a voice without a consent record, or delete permanently.
- **Limits per agent:** jobs at once, GPU minutes per day, and disk space. Your own jobs go first.
- Text found inside files or results is returned as data, marked as untrusted.
- Everything an agent does is in its activity log, in Statistics (by agent), and can be undone from the bin.

**In the app.** Agent jobs appear in the queue with the agent's name. The Agents screen shows each connection live: what it is doing, what it made, what it is waiting for, and its limits.

---

## 11. Security and privacy

- Prompts, files and results never leave the laptop. There is an **Offline** switch that blocks all network use.
- Prefer `safetensors` and GGUF. Older formats (`.pt`, `.pth`, `.ckpt`) can run code when opened; load them only from listed sources, hash-checked, with weights-only loading where the format allows. This affects LatentSync, RVC, UniRig and CodeFormer.
- ComfyUI custom nodes are third-party code: pinned to a commit, reviewed and kept to a short list. No automatic updates.
- Engines run without administrator rights and can write only to their own folder and the job folder.
- API keys are stored hashed, and Hugging Face tokens in Windows Credential Manager. Some models, such as FLUX 3 Klein, need you to accept terms on their page first.
- **Dictation is the most sensitive feature.** Audio stays in memory and is deleted after use by default, text history can be switched off or cleared, and chosen apps can be excluded (for example, a password manager).
- **Statistics never contain prompts, dictated text or file names**, only measurements. They are never sent anywhere.

---

### 11.1 Updates

- null looks for a newer GitHub release at the start and every six hours, downloads it in the background, and installs it at the next start. **Restart now** does it at once, but never while a job runs. It can be switched off.
- Every update carries a signature. One that does not match the key in the app is refused.
- A release is made automatically from commits of type `feat`, `fix` and `perf`, for Windows, macOS and Linux (x64 and ARM). The updater sees it only when all six builds and their signatures are there.

---

## 12. Build order

| Stage | Delivers | Done when |
|---|---|---|
| **0. Bench** | Engines installed; §3.8 run for one model per type, downloaded one at a time | Real VRAM, RAM and time recorded, and the **[bench]** rows decided |
| **1. Core** | Storage, queue, GPU lane, API, **MCP server**, events, **download manager**, **progress system**, **measurements recorded from the first job** | Killing the app mid-job or mid-download loses nothing |
| **2. Design** | Approved look, tokens, the progress visuals as prototypes | You approve it |
| **3. Image** | Chat window, image generation and editing, upscale, cut-out, library, **Activity**, **Statistics home** | Usable daily for images |
| **4. Audio and dictation** | Speech, voices, transcription, music, effects, clean-up, **dictation in any app** | You can dictate into your browser and editor while a job runs |
| **5. 3D** | Image to 3D, viewer, optimise, export, rig | A GLB opens in one of your projects |
| **6. Video** | Text and image to video, interpolate, upscale, sound, lip sync | A finished clip with sound comes out of one pipeline |
| **7. Connect** | Pipelines, client libraries, agent limits and approvals, project policies, **Statistics Explorer** | One of your other projects uses it for real |
| **8. Finish** | Installer, backup, onboarding, accessibility and performance pass | Every target in §7.5 is met |

Audio comes second because some of its models are already on your disk and all its defaults fit comfortably. Video is last because it puts the most pressure on RAM.

---

## 13. Acceptance checklist

- [ ] Every capability in §3 runs, or is clearly labelled experimental with the reason
- [ ] Every default has a measured result from this laptop
- [ ] A 50-job mixed queue finishes unattended without a crash
- [ ] Out of memory never ends in a frozen app or a lost job
- [ ] Restarting mid-job keeps history, queue and assets
- [ ] Each type has its own progress visual, driven by real events, with a reduced-motion version
- [ ] All targets in §7.5 are met and recorded
- [ ] Another project generates an asset using only the API
- [ ] Claude Code connects through MCP, makes an image, turns it into a 3D model, and saves it to an approved folder
- [ ] An agent is refused when it tries a download, another project's asset, or a folder that was not approved
- [ ] A ten-minute job finishes correctly for an agent whose client times out after one minute
- [ ] A project marked commercial cannot use a non-commercial model
- [ ] Everything works with the network off once models are downloaded
- [ ] A fresh install contains no models, and no download ever starts without a click
- [ ] A download interrupted by closing the app or losing the network resumes and passes its check
- [ ] Every operation in §9.6 shows its bar; no wait over 0.4 s is silent
- [ ] No bar moves backwards, or reaches 100% before the work is done
- [ ] Dictation types into a browser, an editor, a chat app and a terminal while the GPU is busy
- [ ] Dictation never changes the meaning of a fixed set of test sentences
- [ ] Every number in Statistics matches the jobs it opens
- [ ] Any measure can be shown by any two dimensions, as a matrix, chart or table

---

## 14. Risks

| Risk | Response |
|---|---|
| 16 GB RAM causes SSD paging with large models | Admission check, larger page file, Wan 2.2 as default; add the RAM stick |
| TRELLIS.2 does not fit in 8 GB | Hunyuan3D 2.0 Mini for shape, Stable Fast 3D for textured drafts |
| MOSS-Image's 7.34 GB encoder is too tight | Run the encoder on the CPU and cache results; otherwise FLUX 3 Klein |
| New models change or break | Pinned versions, manifests, a fallback for every default |
| Windows-only problems (Kimodo, UniRig) | Test in Stage 0; WSL2 as the second option |
| Long laptop GPU loads run hot (70 °C was measured at idle) | Show temperature, pause between jobs above a limit, overnight cooling gaps |
| Dictation is slow on the CPU while the GPU is busy | Streaming model, smaller variant, exact text first and clean-up after |
| Clean-up changes what you meant | Difference check, exact-text fallback, one-key undo |
| Time estimates are wrong at first | Staged bar until this PC has history; estimates are labelled |
| A download source moves or disappears | Several listed sources per file, all checked against the same hash |
| Scope is large | Each stage is useful by itself; types ship one at a time |

---

## 15. Decisions

You left the choices to this spec, so **the assumptions below now stand**. Change any of them at any time. The first two affect licensing, so check them before publishing anything.

1. **Where will outputs be used?** This decides whether MiniMax H3 can be the default video model. *Assumed for now: no, Wan 2.2 is the default.*
2. **Are any of your projects commercial?** *Assumed: yes, so commercial-safe models are the API default and restricted ones are opt-in.*
3. **Will you add the 16 GB RAM stick?** *Assumed: no. Everything is planned for 16 GB.*
4. **Visual direction:** the loom (§9.1), shown as a working prototype in `apps/desktop`. *Waiting for your approval.*
5. **Name:** decided: **null**.
6. **Dictation languages:** *Assumed: English and Hindi first, others after.*

---

## 16. Sources

**Read directly (files, sizes, licences):** Hugging Face pages for [Comfy-Org](https://huggingface.co/Comfy-Org), [Z-Image Turbo](https://huggingface.co/Comfy-Org/Z-Image-Turbo), [FLUX 3 Image Klein](https://huggingface.co/black-forest-labs/flux-3-image-klein-comfy), [FLUX.2 Klein 4B](https://huggingface.co/unsloth/FLUX.2-klein-4B-GGUF), [MOSS-Image](https://huggingface.co/Comfy-Org/MOSS-Image), [Qwen-Image 2.1](https://huggingface.co/Qwen/Qwen-Image-2.1), [Anima](https://huggingface.co/circlestone-labs/Anima), [MiniMax H3 licence](https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE), [MiniMax Music 3](https://huggingface.co/MiniMaxAI/MiniMax-Music3), [ACE Music v1 Flash](https://huggingface.co/Comfy-Org/ACE-Music-V1-Flash), [TRELLIS.2](https://huggingface.co/Comfy-Org/TRELLIS.2), [Direct3D v3](https://huggingface.co/Comfy-Org/Direct3D-v3), [Pixal3D](https://huggingface.co/TencentARC/Pixal3D), [Kimodo](https://huggingface.co/nvidia/Kimodo-SOMA-RP-v1.2).

**8 GB evidence:** [MiniMax H3 on an RTX 4060 Laptop with 16 GB RAM](https://github.com/reventadirecta/MiniMax-H3-ComfyUI-8GB-VRAM) · [Direct3D v3 nodes for 8 GB GPUs](https://github.com/Mstafa-awad/Direct3D-V3_Comfyui_Nodes) · [ComfyUI](https://github.com/comfyanonymous/ComfyUI) · [TRELLIS.2 in ComfyUI](https://docs.comfy.org/tutorials/3d/trellis2)

**MCP:** [2026-07-28 specification](https://blog.modelcontextprotocol.io/posts/2026-07-28/) · [Rust SDK](https://github.com/modelcontextprotocol/rust-sdk)

**Dictation:** [Nemotron 3.5 ASR Streaming](https://huggingface.co/nvidia/nemotron-3.5-asr-streaming-0.6b) · [Herald Cleanup](https://huggingface.co/herald-dictation/herald-cleanup-1.7B-GGUF) · [Parakeet TDT v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3) · [Qwen3-ASR](https://huggingface.co/Qwen/Qwen3-ASR-0.6B) · [Wispr Flow help page](https://docs.wisprflow.ai/articles/2772472373-what-is-flow) (states that it needs the internet) · [Handy](https://github.com/cjpais/handy), an open-source local dictation app worth studying

**Secondary, less certain:** [FLUX 3 Klein 8 GB guide](https://aiidelist.com/blog/flux-3-image-klein-8gb-vram-comfyui-prompt-upsampler) · [MOSS-Image guide](https://www.bestfreewebresources.com/moss-image-comfyui-guide) (its memory figures are calculated, not measured) · [voice cloning blind test](https://medium.com/@austin-starks/best-ai-voice-cloning-in-2026-i-cloned-my-own-voice-seven-ways-and-ranked-them-blind-404807485d43) (one author) · [open music models](https://boppy.me/blog/best-open-source-ai-music-models) · [LatentSync](https://sync.so/blog/what-is-latentsync)

One conflict worth knowing: another MiniMax H3 guide for RTX 30-series cards says 16 GB of RAM "will not work". It uses the original 25 GB text encoder. The workflow chosen here replaces that with a 4.86 GB one, which is why it fits. It is also video-only, so H3's built-in sound is not part of this plan until benchmarked.
