# Connect agents and your own projects

Open **Agents → Connect an agent** in null. It shows the exact line for your computer.

## Claude Code

Run this in your project folder. Use the path that null shows you:

```powershell
claude mcp add null -- "C:\Users\you\AppData\Local\null\null.exe" mcp --agent my-project
```

Then ask Claude for what you need: *"Make a 3D model of a wooden crate with null and save it in assets/props."* If null is closed, it opens in the tray by itself.

## What an agent can use

| Tool | What it does |
|---|---|
| `list_capabilities` | What can be made now, which models are ready, and every setting each model has |
| `create` | Make something, or change a result by giving it as `source`. Leave out the task and null's small model chooses it, once Qwen3.5 2B is downloaded |
| `add_mask` | Mark boxes or ovals of a picture; with `image.edit`, only those change |
| `get_job`, `wait_for_job`, `cancel_job` | Follow a job, with a small preview of pictures |
| `list_pipelines`, `run_pipeline` | Saved chains of steps |
| `search_library`, `get_asset` | Find results, with the file's path and its versions |
| `import_asset`, `export_asset`, `delete_asset` | Bring a file in, save copies out, move to the bin |
| `request_model` | Ask you to download a model |
| `get_system`, `get_stats` | The graphics card, the queue, and numbers |

Settings an agent can pass include a part of a recording to change (`start`, `end`), how much may change, Wan's step reuse, voices and languages, and a described voice for Qwen3-TTS VoiceDesign. To speak in the voice of a recording (`sample`), null always asks you first, whatever the agent says.

## What an agent may do

| | At the start |
|---|---|
| Make things, follow its own jobs, run pipelines, search its project, read statistics | Allowed |
| Bring files in, save files to a folder, move things to the bin | Asks you each time |
| Download a model | Always asks you |
| Speak in the voice of a recording | Always asks you |
| Change settings, see other projects, read your dictation, delete for good | Never |

Change the first two rows for each agent, add folders it may use without asking, and set limits for jobs, graphics time and space. If you do not answer a question, the answer is no.

## Your own programs

Choose **My own program** and make a key. It is shown once.

```ts
const null_ = (path: string, init: RequestInit = {}) =>
  fetch(`http://127.0.0.1:5190/v1/${path}`, { ...init, headers: { authorization: `Bearer ${process.env.NULL_KEY}`, 'content-type': 'application/json' } }).then((r) => r.json());

const job = await null_('jobs', { method: 'POST', body: JSON.stringify({ capability: 'image.generate', prompt: 'isometric reading room, morning light', quality: 'quality' }) });
let now = job;
while (now.state === 'queued' || now.state === 'running') { await new Promise((r) => setTimeout(r, 500)); now = await null_(`jobs/${job.id}`); }
console.log(now.asset.path);
```

| | |
|---|---|
| `GET /v1/capabilities` | What can be made, and which models are ready |
| `POST /v1/jobs` | Start something. Returns `409 model_required` if a model is missing |
| `GET /v1/jobs/{id}`, `DELETE /v1/jobs/{id}` | Follow it, or stop it |
| `GET /v1/jobs/{id}/events` | Live progress as server-sent events |
| `GET /v1/jobs/{id}/preview` | The newest live picture |
| `POST /v1/assets` (form upload), `GET /v1/assets/{id}/file` | Files in and out |
| `GET /v1/stats`, `GET /v1/system` | Numbers, and the state of the computer |
| `/mcp` | The same tools over MCP (streamable HTTP) |

null listens on this computer only. Websites are refused, even with a key, unless you add their address to that connection.
