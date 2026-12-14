# Progress

Updated with every step. **Done** means built, tested and pushed.

| Part | State |
|---|---|
| Specification, design, logo | Done |
| Interface, with a simulated engine | Done |
| Model manager (standalone page) | Done |
| Engines running on a real GPU | Done for 8 of 10 capabilities, see measurements |
| Core: storage, queue, GPU lane, API | Built and tested, engines being connected |
| Interface connected to the core | Planned |
| MCP server | Built, not yet tried with a real agent |
| Desktop app and GPU check | Planned |
| Installers and auto-update | Planned |
| Builds for Windows, macOS and Linux | Planned |

## Measured on an RTX 3070 Ti Laptop (8 GB) with 16 GB of memory

| Job | Model | Time | Most graphics memory |
|---|---|---|---|
| Image, 1024 × 1024 | Z-Image Turbo | 18 s | 7.3 GB |
| Cut-out | BiRefNet v2 | 4 s | 5.0 GB |
| Video, 2 s at 832 × 480 | Wan 2.2 5B | 5 min | 7.3 GB |
| Twice the frames | RIFE | 4 s | 5.6 GB |
| Picture to 3D | TRELLIS.2 | about 2.5 min, or 18 min at full detail | 7.9 GB |
| Sound effect, 8 s | Stable Audio 3 | 10 s | 2.3 GB |
| Speech, 8 s | Qwen3-TTS | 25 s | 5.2 GB |
| Speech, 6 s | Kokoro | 7 s with loading | under 1 GB |
| Live dictation | Nemotron streaming | 3.5 times faster than speech, on the processor | none |

## Log

- **14 December 2026:** the core in Rust: storage, queue, graphics lane, downloads, engine installer, library, agents, pipelines, dictation and the local API. Only one null can run at a time. 37 tests.

- **14 December 2026:** specification, loom design, logo, working interface, model manager with 61 models.
