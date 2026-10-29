"""Turn Marissa's source files into a Salon Details dataset, and compare datasets.

The parsing is done by her own scripts (tools/salon-import/build/, unchanged: parse.py, dump_leases.py, build_lease.py,
build.py). This tool only finds the five source files by name pattern, stages them where those scripts expect them,
runs them in a scratch folder (nothing is written next to your files), and collects what they print. Her scripts hold the
rules (sheet layouts, the ignore list, the hard-coded items, the 0.15 geometry tolerance), so when she changes them,
point --pipeline at the new folder; nothing here needs to change.

    parse   python3 -I tools/salon-import/parse_sources.py parse --sources <folder> --out dataset.json [--pipeline <folder>] [--report report.json]
    diff    python3 -I tools/salon-import/parse_sources.py diff <A> <B> [--json out.json] [--max 40] [--ignore gaps,documents]

A and B are a dataset .json (from `parse`, or data/private/salon-details.json) or a published page .html (its embedded data).

Source files looked for in --sources (case-sensitive prefix match; exactly one of each, except the optional last):
    SALON DETAILS*.xlsx            the salon sheets
    Assets Export*.csv             the HVAC asset export
    Lease_Portfolio_Master*.xlsx   critical dates, HVAC tracker, CAM, directory, service matrix, action register
    HVAC Quick Reference*.xlsx     quick reference and open billbacks
    lease_docs.json                (optional) the folder listing of lease documents; without it `documents` is left out
TV sizes are hard-coded in her build.py, so there is no TV file.

Needs Python 3 and openpyxl. Never reads or writes anything outside --sources, --out, --report and a scratch folder.
"""
import argparse, glob, hashlib, json, os, re, shutil, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_PIPELINE = os.path.join(HERE, 'build')
STEPS = [['parse.py'], ['dump_leases.py', '../sources'], ['build_lease.py'], ['build.py']]
PATTERNS = [('salon', 'SALON DETAILS*.xlsx', True), ('assets', 'Assets Export*.csv', True), ('leases', 'Lease_Portfolio_Master*.xlsx', True),
            ('hvacref', 'HVAC Quick Reference*.xlsx', True), ('docs', 'lease_docs.json', False)]
# The names her scripts open.
STAGED = {'leases': 'Lease_Portfolio_Master.xlsx', 'hvacref': 'HVAC Quick Reference - Sun Tan City.xlsx'}
TOP_KEYS = ('MODELS', 'SALONS', 'LEASES', 'ACTIONS', 'BILLBACKS', 'LEASE_META')


def fail(msg):
    sys.exit(f'parse_sources: {msg}')


def sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for block in iter(lambda: f.read(1 << 20), b''):
            h.update(block)
    return h.hexdigest()


def find_sources(folder):
    if not os.path.isdir(folder):
        fail(f'--sources {folder} is not a folder')
    found, problems = {}, []
    for key, pattern, required in PATTERNS:
        hits = sorted(p for p in glob.glob(os.path.join(glob.escape(folder), pattern)) if not os.path.basename(p).startswith('~$'))
        if len(hits) > 1:
            problems.append(f'{len(hits)} files match {pattern}: {", ".join(os.path.basename(h) for h in hits)}. Keep exactly one.')
        elif not hits and required:
            problems.append(f'no file matches {pattern}')
        elif hits:
            found[key] = hits[0]
    if problems:
        fail('\n  ' + '\n  '.join(problems))
    return found


def run_pipeline(files, pipeline):
    for _, name in [(None, n[0]) for n in STEPS] + [(None, 'run_build.py')]:
        if not os.path.exists(os.path.join(pipeline, name)):
            fail(f'{os.path.join(pipeline, name)} not found: --pipeline must be a folder with her build scripts')
    warnings, log = [], []
    with tempfile.TemporaryDirectory(prefix='salon-parse-') as tmp:
        work, src = os.path.join(tmp, 'build'), os.path.join(tmp, 'sources')
        os.makedirs(os.path.join(work, 'hvac')), os.makedirs(os.path.join(work, 'leases')), os.makedirs(src)
        for name in os.listdir(pipeline):
            if name.endswith('.py'):
                shutil.copy(os.path.join(pipeline, name), os.path.join(work, name))
        shutil.copy(files['salon'], os.path.join(work, 'salon.xlsx'))
        shutil.copy(files['assets'], os.path.join(work, 'hvac', 'assets.csv'))
        for key, name in STAGED.items():
            shutil.copy(files[key], os.path.join(src, name))
        docs = files.get('docs')
        if docs:
            shutil.copy(docs, os.path.join(work, 'leases', 'docs.json'))
        else:
            with open(os.path.join(work, 'leases', 'docs.json'), 'w') as f:
                f.write('[]')
        for step in STEPS:
            p = subprocess.run([sys.executable, '-I', *step], cwd=work, capture_output=True, text=True)
            if p.returncode != 0:
                fail(f'her script {step[0]} stopped:\n{(p.stdout + p.stderr).strip()[-2000:]}')
            for line in p.stdout.splitlines():
                if line.startswith(('UNMAPPED', '??')):
                    warnings.append(line.strip())
            log.append((step[0], len(p.stdout.splitlines())))
        with open(os.path.join(work, 'salons.json'), encoding='utf-8') as f:
            data = json.load(f)
    missing = [k for k in TOP_KEYS if k not in data]
    if missing:
        fail(f'her build.py output lacks {missing}')
    if not files.get('docs'):
        for lease in data['LEASES'].values():
            lease.pop('documents', None)
    return {k: data[k] for k in TOP_KEYS}, warnings, log


def cmd_parse(args):
    files = find_sources(args.sources)
    data, warnings, log = run_pipeline(files, os.path.abspath(args.pipeline))
    with open(args.out, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
    report = {
        'inputs': {k: {'file': os.path.basename(v), 'sha256': sha256(v)} for k, v in files.items()},
        'pipeline': os.path.abspath(args.pipeline),
        'counts': {
            'salons': len(data['SALONS']), 'rooms': sum(len(s['rooms']) for s in data['SALONS'].values()),
            'beds': sum(len(r.get('equip', [])) for s in data['SALONS'].values() for r in s['rooms']),
            'hvac': sum(len(s['hvac']) for s in data['SALONS'].values()), 'gaps': sum(len(s['gaps']) for s in data['SALONS'].values()),
            'leases': len(data['LEASES']), 'actions': len(data['ACTIONS']), 'billbacks': len(data['BILLBACKS']),
        },
        'documentsProvided': 'docs' in files,
        'warnings': warnings,
    }
    if args.report:
        with open(args.report, 'w', encoding='utf-8') as f:
            json.dump(report, f, indent=1)
    print(f'Wrote {args.out}: ' + ', '.join(f'{v} {k}' for k, v in report['counts'].items()))
    if not report['documentsProvided']:
        print('  lease_docs.json not given: `documents` is left out of every lease.')
    for w in warnings:
        print('  WARNING', w)
    return 0


# ---- compare -------------------------------------------------------------------------------------------------

def embedded_data(html):
    start = html.find('{"MODELS"')
    if start < 0:
        fail('no embedded data found in the page')
    return json.JSONDecoder().raw_decode(html, start)[0]


def load(path):
    with open(path, encoding='utf-8') as f:
        text = f.read()
    return embedded_data(text) if path.lower().endswith(('.html', '.htm')) else json.loads(text)


# What is compared: the page's own data. The Hub's additions are never part of a source rebuild.
HUB_ONLY_TOP = {'HUB', 'meta', 'ids', 'gapctx'}
HUB_ONLY_ROOM = {'baseline'}
HUB_ONLY_SALON = {'baselineGaps'}


def normal(data, ignore):
    out = {k: v for k, v in data.items() if k not in HUB_ONLY_TOP}
    salons = {}
    for code, s in out.get('SALONS', {}).items():
        s = {k: v for k, v in s.items() if k not in HUB_ONLY_SALON}
        s['rooms'] = [{k: v for k, v in r.items() if k not in HUB_ONLY_ROOM} for r in s.get('rooms', [])]
        if 'gaps' in ignore:
            s.pop('gaps', None)
        salons[code] = s
    out['SALONS'] = salons
    if 'documents' in ignore:
        out['LEASES'] = {c: {k: v for k, v in L.items() if k != 'documents'} for c, L in out.get('LEASES', {}).items()}
    return out


def room_key(r, i):
    return r.get('id') or f"[{r.get('label', '') or i}]"


# How lists of records are lined up before comparing (otherwise by position).
KEYED = {
    ('SALONS', '*', 'rooms'): lambda r, i: room_key(r, i),
    ('SALONS', '*', 'hvac'): lambda r, i: r.get('tag', i),
    ('ACTIONS',): lambda r, i: r.get('n', i),
}


def key_fn(path):
    for pattern, fn in KEYED.items():
        if len(pattern) == len(path) and all(p == '*' or p == q for p, q in zip(pattern, path)):
            return fn
    return None


def diff(a, b, path=(), out=None):
    out = [] if out is None else out
    if isinstance(a, dict) and isinstance(b, dict):
        for k in a:
            if k not in b:
                out.append((path + (k,), 'removed', a[k], None))
            else:
                diff(a[k], b[k], path + (k,), out)
        for k in b:
            if k not in a:
                out.append((path + (k,), 'added', None, b[k]))
    elif isinstance(a, list) and isinstance(b, list):
        fn = key_fn(path)
        if fn and all(isinstance(x, dict) for x in a + b):
            ka = {str(fn(x, i)): x for i, x in enumerate(a)}
            kb = {str(fn(x, i)): x for i, x in enumerate(b)}
            for k in ka:
                if k not in kb:
                    out.append((path + (f'[{k}]',), 'removed', ka[k], None))
                else:
                    diff(ka[k], kb[k], path + (f'[{k}]',), out)
            for k in kb:
                if k not in ka:
                    out.append((path + (f'[{k}]',), 'added', None, kb[k]))
            if [str(fn(x, i)) for i, x in enumerate(a) if str(fn(x, i)) in kb] != [str(fn(x, i)) for i, x in enumerate(b) if str(fn(x, i)) in ka]:
                out.append((path, 'reordered', None, None))
        elif path[-1:] == ('documents',) or (path[-1:] == ('codes',)):
            if sorted(map(str, a)) != sorted(map(str, b)):
                out.append((path, 'changed', a, b))
        else:
            for i in range(max(len(a), len(b))):
                if i >= len(b):
                    out.append((path + (f'[{i}]',), 'removed', a[i], None))
                elif i >= len(a):
                    out.append((path + (f'[{i}]',), 'added', None, b[i]))
                else:
                    diff(a[i], b[i], path + (f'[{i}]',), out)
    elif a != b or type(a) is not type(b):
        out.append((path, 'changed', a, b))
    return out


def short(v, n=90):
    t = json.dumps(v, ensure_ascii=False)
    return t if len(t) <= n else t[: n - 1] + '…'


def cmd_diff(args):
    ignore = {x for x in args.ignore.split(',') if x}
    a, b = normal(load(args.a), ignore), normal(load(args.b), ignore)
    rows = diff(a, b)
    by_salon, other = {}, []
    for path, kind, x, y in rows:
        (by_salon.setdefault(path[1], []) if path[:1] == ('SALONS',) and len(path) > 1 else other).append((path, kind, x, y))
    print(f'A = {args.a}\nB = {args.b}\n')
    if not rows:
        print('No differences.')
    for code, items in sorted(by_salon.items()):
        print(f'{code}: {len(items)} differences')
        for path, kind, x, y in items[: args.max]:
            where = '.'.join(path[2:]) or '(salon)'
            print(f'  {kind:9} {where}: {short(x)} -> {short(y)}' if kind == 'changed' else f'  {kind:9} {where}: {short(x if kind == "removed" else y)}')
        if len(items) > args.max:
            print(f'  … {len(items) - args.max} more (raise --max)')
    if other:
        print(f'Everything else: {len(other)} differences')
        for path, kind, x, y in other[: args.max]:
            print(f'  {kind:9} {".".join(path)}: {short(x)} -> {short(y)}' if kind == 'changed' else f'  {kind:9} {".".join(path)}: {short(x if kind == "removed" else y)}')
        if len(other) > args.max:
            print(f'  … {len(other) - args.max} more (raise --max)')
    if args.json:
        with open(args.json, 'w', encoding='utf-8') as f:
            json.dump([{'path': list(p), 'kind': k, 'a': x, 'b': y} for p, k, x, y in rows], f, ensure_ascii=False, indent=1)
    print(f'\n{len(rows)} differences in all' + (f' (written to {args.json})' if args.json else ''))
    return 0 if not rows else 1


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    sub = ap.add_subparsers(dest='cmd', required=True)
    p = sub.add_parser('parse', help='run the pipeline on a folder of source files')
    p.add_argument('--sources', required=True)
    p.add_argument('--out', required=True)
    p.add_argument('--pipeline', default=DEFAULT_PIPELINE)
    p.add_argument('--report')
    p.set_defaults(fn=cmd_parse)
    d = sub.add_parser('diff', help='compare two datasets (.json or a published .html page)')
    d.add_argument('a')
    d.add_argument('b')
    d.add_argument('--json')
    d.add_argument('--max', type=int, default=40)
    d.add_argument('--ignore', default='', help='comma list: gaps, documents')
    d.set_defaults(fn=cmd_diff)
    args = ap.parse_args(argv)
    return args.fn(args)


if __name__ == '__main__':
    sys.exit(main())
