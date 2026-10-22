"""Look for real Salon Details data where it must not be.

1. Build output (.next, .next-salon-v2): must contain none of it. The page reads
   the private dataset at request time, so nothing should be baked into a build.
2. Files git would commit: must contain none of it either. The discrepancy
   register, source files and working docs live in data/private/ (git-ignored).

Sentinels are taken from data/private/salon-details.json at run time; none are
stored here. Exit code 1 if build output or any committable file contains any.

    python3 -I tools/salon-import/check_leaks.py
"""
import json, os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))


def sentinels(data):
    out = {}
    def add(kind, value, minlen):
        v = (value or '').strip()
        if len(v) >= minlen:
            out[v] = kind
    for s in data['SALONS'].values():
        add('address', s['address'], 12)
        add('phone', s['phone'], 10)
        for r in s['rooms']:
            for e in r.get('equip', []):
                add('equipment serial', e['sn'], 6)
        for u in s['hvac']:
            add('HVAC serial', u['sn'], 6)
        for x in s['removed']:
            add('removed-bed serial', x['sn'], 6)
    for L in data['LEASES'].values():
        add('landlord', L['landlord'], 10)
        add('landlord', L['directory'].get('landlordOfRecord'), 10)
        add('lease text', L['requiredAction'][:60], 30)
        add('lease text', L['cam'].get('risk', '')[:60], 30)
        for g in L['hvacLease'].get('gaps', []):
            add('lease text', g[:60], 30)
        for f in L['documents']:
            add('lease document', f[:40], 20)
    for a in data['ACTIONS']:
        add('action text', a['why'][:60], 30)
    for b in data['BILLBACKS']:
        add('billback text', b['notes'][:60], 25)
    return out


def scan(paths, needles):
    hits = {}
    for p in paths:
        try:
            blob = open(p, 'rb').read()
        except OSError:
            continue
        found = [n for n in needles if n.encode('utf-8') in blob]
        if found:
            hits[p] = found
    return hits


def walk(d):
    for base, dirs, files in os.walk(d):
        for f in files:
            yield os.path.join(base, f)


def main():
    data = json.load(open(os.path.join(ROOT, 'data', 'private', 'salon-details.json'), encoding='utf-8'))
    needles = sentinels(data)
    print(f'Checking for {len(needles)} real identifiers taken from the private dataset.\n')

    failed = False
    for d in ('.next', '.next-salon-v2'):
        full = os.path.join(ROOT, d)
        if not os.path.isdir(full):
            print(f'- {d}: not built (skipped)')
            continue
        files = [p for p in walk(full) if f'{os.sep}cache{os.sep}' not in p]
        hits = scan(files, needles)
        print(f'- {d}: scanned {len(files)} files (excluding the local build cache): {"NO real data found" if not hits else f"{len(hits)} FILES CONTAIN REAL DATA"}')
        for p, found in hits.items():
            failed = True
            print(f'    {os.path.relpath(p, ROOT)}: {len(found)} hit(s), e.g. {needles[found[0]]}')

    tracked = subprocess.run(['git', 'ls-files', '--cached', '--others', '--exclude-standard'], cwd=ROOT, capture_output=True, text=True).stdout.split()
    hits = scan([os.path.join(ROOT, p) for p in tracked], needles)
    print(f'\n- Files git would commit: {len(tracked)} checked: {"NO real data found" if not hits else f"{len(hits)} FILES CONTAIN REAL DATA"}')
    for p, found in sorted(hits.items()):
        failed = True
        kinds = sorted({needles[n] for n in found})
        print(f'    {os.path.relpath(p, ROOT)}: {len(found)} ({", ".join(kinds)})')
    sys.exit(1 if failed else 0)


if __name__ == '__main__':
    main()
