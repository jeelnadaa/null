<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="design/logo/null-lockup-on-dark.svg"><img src="design/logo/null-lockup-on-light.svg" alt="null" height="96"></picture></p>

**null** runs image, video, audio, 3D and language models on your own GPU, in one desktop app. You describe something and watch it being woven, thread by thread. Nothing leaves your computer.

> **Status: in development.** There is no release yet. [PROGRESS.md](PROGRESS.md) shows what works today.

## What it does

- **Make** pictures, video, speech, music, sound effects, 3D models and text from one chat window.
- **Follow** every wait with a real progress bar: downloads, loading, every step of a job.
- **Choose** your models. The app ships with none and downloads only what you ask for.
- **Connect** your own projects through a local API, and agents such as Claude Code through MCP.
- **See** what your GPU does: statistics for everything, by model, project and time.

## Documents

| | |
|---|---|
| [SPEC.md](SPEC.md) | What null is and how it works |
| [design/DESIGN.md](design/DESIGN.md) | The loom design: colour, type, motion, logo |
| [PROGRESS.md](PROGRESS.md) | What is built, tested and next |

## Try the interface

Needs [Node.js](https://nodejs.org) 22 or newer.

```sh
cd apps/desktop
npm install
npm run dev
```
