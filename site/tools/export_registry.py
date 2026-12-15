"""Refreshes the page's model and task lists from the registry, so the site never states a model, size or licence
the app does not have. Run from the repo root after a release that changes the registry:

    python site/tools/export_registry.py

Then update the counts it prints where index.html states them (models section, FAQ)."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
reg = json.loads((ROOT / 'registry/models.json').read_text(encoding='utf-8'))['models']
caps = json.loads((ROOT / 'registry/capabilities.json').read_text(encoding='utf-8'))['capabilities']
by_id = {m['id']: m for m in reg}

# a voice that is part of Kokoro is not a model of its own
models = [{k: m.get(k) for k in ('name', 'variant', 'type', 'does', 'size', 'licence', 'licenceName', 'tier')} for m in reg if not m.get('hidden')]
(ROOT / 'site/js/models.json').write_text(json.dumps(models, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')

out = []
for c in caps:
    w = c['ways'][0] if c['ways'] else {}
    out.append({'id': c['id'], 'kind': c['kind'], 'label': c['label'], 'needs': c.get('needs'), 'revises': bool(c.get('revises')),
                'model': by_id.get(w.get('model'), {}).get('name', w.get('model')), 'ms': sum(p.get('ms', 0) for p in (w.get('phases') or []))})
(ROOT / 'site/js/capabilities.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')

start = sum(1 for m in models if m['tier'] == 'start')
print(f'{len(models)} models ({start} to start with), {len(out)} tasks. index.html says 61 and 12: update it if these differ.')
