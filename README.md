<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="design/logo/null-lockup-on-dark.svg"><img src="design/logo/null-lockup-on-light.svg" alt="null" height="96"></picture></p>

**null** makes pictures, video, sound, speech, 3D models and text on your own graphics card, in one desktop app. You describe something and watch it being woven, thread by thread. Nothing leaves your computer.

![A loaf of bread being woven from live pictures, at step 7 of 8](docs/images/weaving.webp)

> **Status:** an early version. It is used and measured on Windows with an NVIDIA card. The macOS and Linux apps build, but have not been tried yet. [PROGRESS.md](PROGRESS.md) shows what is tested.

## What it does

| | |
|---|---|
| **Pictures** | Make, edit with words, or paint where to change and nothing else changes (a small area is edited up close, so it keeps its detail); upscale four times, cut out the background |
| **Video** | From words, from a picture, change an existing clip of up to a minute (its sound is kept, and its parts fade into each other), and smoother motion |
| **Sound** | Speech in 58 voices and eight languages, with [laugh] and [sigh] tags, in the voice of a recording you may use, or in a new voice you describe; songs with real singing and lyrics written for you; music, sound effects, transcription with subtitles. Change one sentence and only that sentence is spoken again; change one part of a song and the rest stays exactly as it was |
| **3D** | A textured model (GLB) from one picture, and changes to it in words, also to models made elsewhere |
| **Words** | Questions, writing, changes to a text, and descriptions of pictures. It knows which model in null is best for what |
| **Dictation** | Hold a key in any app, speak, let go. It runs on the processor, so it never waits for the graphics card |

- **Every wait has a real bar.** Steps, live pictures and time left come from the engine.
- **Nothing downloads without your click.** null ships without models and engines, and shows the size first.
- **Choose the model yourself, with its real settings.** Each model says what it is good at; ones that are not here yet download from the same menu. Models → *Which model for what* compares them.
- **Pipelines** chain steps, such as words to picture to cut-out to 3D model, or a written intro that is spoken and given a jingle. Ten come built in. Each step can use its own model and settings. Start one from the task menu under the prompt box, from Ctrl+K, from the Pipelines screen, or let it start by itself when a file lands in a folder, every day at a time, or every hour.
- **Before and after** for every change: drag across a picture or a clip, or switch between two recordings at the same moment. Each file lists the versions it came from and the ones made from it.
- **Auto understands you.** Simple rules pick the task, and when they are not sure, a small model on the processor (Qwen3.5 2B, once downloaded) reads your words in about a second.
- **Statistics** show what you made, how long it took and which model did best. They never contain your words.
- **Agents and your own projects** can use it, each with its own rules. [How to connect them](docs/CONNECT.md).

![A toy train as a 3D model, made from one generated picture](docs/images/model.webp)

![The library, with real results](docs/images/library.webp)

## Install

Get the installer for your system from the [releases page](https://github.com/jeelnadaa/null/releases/latest). null then keeps itself up to date.

| System | File |
|---|---|
| Windows 10 and 11 | `null_…_x64-setup.exe` |
| macOS 13 or newer | `null_…_aarch64.dmg` (Apple silicon) or `null_…_x64.dmg` |
| Linux | `null_….AppImage`, `.deb` or `.rpm` |

You need an NVIDIA card with 6 GB or more (8 GB is better), or a Mac with Apple silicon. null checks this at the first start and explains what to fix. [Connect your graphics card](docs/GPU.md) has the full guide.

## How fast is it?

Measured on a laptop with an RTX 3070 Ti (8 GB) and 16 GB of memory, with nothing else using the card. The full list is in [PROGRESS.md](PROGRESS.md).

| | |
|---|---|
| Picture, 1024 × 1024 | 15 to 30 s |
| Edit a picture | 33 s |
| Picture to 3D model | 2 min |
| Two seconds of video | 5 min |
| Spoken sentence to text in your app | 0.2 s, or 0.9 s cleaned up |

## Documents

| | |
|---|---|
| [docs/GPU.md](docs/GPU.md) | Connect your graphics card |
| [docs/CONNECT.md](docs/CONNECT.md) | Use null from Claude Code, other agents and your own code |
| [docs/BUILD.md](docs/BUILD.md) | Build it, test it, release it |
| [SPEC.md](SPEC.md) | What null is and how it works |
| [design/DESIGN.md](design/DESIGN.md) | The loom design |
| [PROGRESS.md](PROGRESS.md) | What is built, tested and next |
| [site/](site/) | The landing page. Cloudflare serves it from [wrangler.jsonc](wrangler.jsonc): import this repository in Workers, with no build command and `npx wrangler deploy` |

## Licence

null is free software under the [GNU General Public License, version 3 or later](LICENSE). Models are not part of null: each one you download has its own licence, which the Models screen shows before you download it.
