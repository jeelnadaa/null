/** The line to the core. Everything the window knows comes over it, and other projects use the same API. */
interface Tauri { core: { invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T> }; event: { listen: <T>(name: string, f: (e: { payload: T }) => void) => Promise<() => void> } }
export const tauri = (globalThis as unknown as { __TAURI__?: Tauri }).__TAURI__;
/** Something only the desktop app can do. In a browser it does nothing. */
export const shell = async <T>(cmd: string, args?: Record<string, unknown>): Promise<T | undefined> => tauri?.core.invoke<T>(cmd, args);

let base = '', key = '', ready: () => void = () => {};
/** Resolves once the window knows where the core is. */
export const linked = new Promise<void>((r) => { ready = r; });

export class Refused extends Error { constructor(message: string, readonly status: number, readonly detail: Record<string, unknown>) { super(message); } }

export async function link(): Promise<void> {
  // in development the page runs in a browser, and Vite tells it where the core is
  const at = tauri ? await tauri.core.invoke<{ port: number; key: string }>('connection') : await fetch('/__core').then((r) => (r.ok ? (r.json() as Promise<{ port: number; key: string }>) : Promise.reject(new Error('null is not running'))));
  base = `http://127.0.0.1:${at.port}`; key = at.key; ready();
}

export async function call<T = unknown>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<T> {
  // a form or a file goes as it is; anything else as JSON
  const raw = body instanceof FormData || body instanceof Blob;
  const r = await fetch(`${base}/v1/${path}`, { method, headers: { authorization: `Bearer ${key}`, ...(body === undefined || raw ? {} : { 'content-type': 'application/json' }) }, body: raw ? body : body === undefined ? undefined : JSON.stringify(body) });
  const v = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  if (!r.ok) throw new Refused(String(v.error ?? 'Something went wrong in the core.'), r.status, v);
  return v as T;
}
/** Pictures and players cannot send headers, so these addresses carry the key. It changes at every start. */
export const address = (path: string) => `${base}/v1/${path}${path.includes('?') ? '&' : '?'}key=${key}`;

/** Hears everything that happens. Reconnects by itself and then asks for a fresh start. */
export function hear(on: (type: string, data: never) => void, types: string[], lost: (gone: boolean) => void): void {
  const es = new EventSource(address('events')); let first = true;
  for (const t of types) es.addEventListener(t, (e) => on(t, JSON.parse((e as MessageEvent<string>).data) as never));
  es.onopen = () => { lost(false); if (!first) on('reload', null as never); first = false; };
  es.onerror = () => {
    lost(true);
    // the core restarted with a new port and key
    if (es.readyState === EventSource.CLOSED) setTimeout(() => { link().then(() => { hear(on, types, lost); on('reload', null as never); }).catch(() => hear(on, types, lost)); }, 1500);
  };
}
