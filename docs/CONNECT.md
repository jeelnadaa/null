# Connect agents and your own projects

Open **Agents → Connect an agent** in null. It shows the exact line for your computer.

## Claude Code

Run this in your project folder. Use the path that null shows you:

```powershell
claude mcp add null -- "C:\Users\you\AppData\Local\null\null.exe" mcp --agent my-project
```

Then ask Claude for what you need: *"Make a 3D model of a wooden crate with null and save it in assets/props."* If null is closed, it opens in the tray by itself.

## What an agent may do

| | At the start |
|---|---|
| Make things, follow its own jobs, run pipelines, search its project, read statistics | Allowed |
| Bring files in, save files to a folder, move things to the bin | Asks you each time |
| Download a model | Always asks you |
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
