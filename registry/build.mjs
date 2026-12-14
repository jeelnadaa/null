// Resolves every file in source.mjs to an exact size, SHA-256 and pinned revision. Writes models.json.
import { writeFile } from 'node:fs/promises';
import source from './source.mjs';

const UA = { 'User-Agent': 'null-registry/1.0' };
const json = async (url) => {
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
};

const repos = new Map();
const keys = [...new Set(source.flatMap((m) => m.files.map(([r]) => JSON.stringify(r))))];

for (let i = 0; i < keys.length; i += 6) {
  await Promise.all(keys.slice(i, i + 6).map(async (key) => {
    const repo = JSON.parse(key);
    if (typeof repo === 'string') {
      const info = await json(`https://huggingface.co/api/models/${repo}?blobs=true`);
      repos.set(key, {
        gated: info.gated ? `https://huggingface.co/${repo}` : null,
        get: (path) => {
          const f = info.siblings.find((s) => s.rfilename === path);
          if (!f) throw new Error(`${repo} has no file ${path}`);
          const url = `https://huggingface.co/${repo}/resolve/${info.sha}/${path.split('/').map(encodeURIComponent).join('/')}`;
          return { url, size: f.size, sha256: f.lfs?.sha256 ?? null, ...(f.lfs ? {} : { gitSha1: f.blobId ?? null }) };
        },
      });
    } else {
      const rel = await json(`https://api.github.com/repos/${repo.github}/releases/tags/${repo.tag}`);
      repos.set(key, {
        gated: null,
        get: (path) => {
          const a = rel.assets.find((x) => x.name === path);
          if (!a) throw new Error(`${repo.github} release has no ${path}`);
          return { url: a.browser_download_url, size: a.size, sha256: a.digest?.replace('sha256:', '') ?? null };
        },
      });
    }
  }));
  process.stdout.write(`\rresolved ${Math.min(i + 6, keys.length)}/${keys.length} sources`);
}
console.log();

const files = {};
const models = source.map(({ files: list, ...m }) => {
  let gated = null;
  const keysOut = list.map(([repo, path, dest]) => {
    const r = repos.get(JSON.stringify(repo));
    gated ??= r.gated;
    const f = r.get(path);
    if (files[dest] && files[dest].size !== f.size) throw new Error(`Two different files share ${dest}`);
    files[dest] ??= { ...f, repo: typeof repo === 'string' ? repo : null, path };
    return dest;
  });
  const main = typeof list[0][0] === 'string' ? `https://huggingface.co/${list[0][0]}` : `https://github.com/${list[0][0].github}`;
  return { ...m, gated, source: main, files: keysOut, size: keysOut.reduce((s, k) => s + files[k].size, 0) };
});

await writeFile(new URL('./models.json', import.meta.url), JSON.stringify({ version: 1, resolved: new Date().toISOString(), files, models }, null, 1));

const gb = (n) => (n / 1e9).toFixed(1);
const unique = (f) => { const s = new Set(models.filter(f).flatMap((m) => m.files)); return [...s].reduce((n, k) => n + files[k].size, 0); };
console.log(`${models.length} models, ${Object.keys(files).length} files`);
console.log(`start ${gb(unique((m) => m.tier === 'start'))} GB | start+default ${gb(unique((m) => m.tier !== 'optional'))} GB | all ${gb(unique(() => true))} GB`);
console.log('no published hash:', Object.entries(files).filter(([, f]) => !f.sha256 && !f.gitSha1).map(([k]) => k).join(', ') || 'none');
console.log('needs sign-in:', models.filter((m) => m.gated).map((m) => m.id).join(', ') || 'none');
