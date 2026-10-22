"""Reconcile the Hub's private dataset against Marissa's live page and the ZIP baseline.

Prints a Markdown report (counts only; no lease amounts). Exits non-zero if the
dataset no longer matches the live page or a discrepancy points at nothing.

    python3 -I tools/salon-import/reconcile.py [> report.md]
"""
import collections, json, os, sys, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
DATASET = os.path.join(ROOT, 'data', 'private', 'salon-details.json')
ORIGINALS = os.path.join(ROOT, 'data', 'private', 'salon-import', 'originals')
LIVE = os.path.join(ORIGINALS, 'STC_Salon_Details.html')
ZIP = os.path.join(ORIGINALS, 'STC-Salon-Details-Build.zip')


def embedded(html):
    i = html.find('{"MODELS"')
    return json.JSONDecoder().raw_decode(html, i)[0]


def strip_hub(d):
    d = json.loads(json.dumps(d))
    d.pop('HUB', None)
    for s in d['SALONS'].values():
        s.pop('baselineGaps', None)
        for r in s['rooms']:
            r.pop('baseline', None)
    return d


def salon_counts(s, models):
    rooms = [r for r in s['rooms'] if r.get('id')]
    eq = [e for r in rooms for e in r.get('equip', [])]
    lvl = lambda e: models[e['model']]['level']
    return {
        'rooms': len(rooms),
        'equipment': len(eq),
        'uv': sum(1 for r in rooms if r['level'] in ('l1', 'l2', 'l3', 'l4')),
        'spray': sum(1 for r in rooms if r['level'] == 'vpro'),
        'spa': sum(len(r.get('equip', [])) for r in rooms if r['level'] == 'spa'),
        'empty': sum(1 for r in rooms if r['level'] == 'empty'),
        'serials': sum(1 for e in eq if e['sn']),
        'blankSerials': sum(1 for e in eq if not e['sn']),
        'removed': len(s['removed']),
        'hvacActive': sum(1 for u in s['hvac'] if not u['retired']),
        'hvacRetired': sum(1 for u in s['hvac'] if u['retired']),
        'gaps': len(s['gaps']),
    }


def main():
    data = json.load(open(DATASET, encoding='utf-8'))
    live = embedded(open(LIVE, encoding='utf-8').read())
    with zipfile.ZipFile(ZIP) as z:
        base = json.loads(z.read('STC-Salon-Details-Build/output/salons.json'))
    failures = []

    out = ['# Salon Details data reconciliation', '']
    same_as_live = strip_hub(data) == live
    out.append(f'- Dataset (minus Hub fields) identical to the live page data: **{"yes" if same_as_live else "NO"}**')
    if not same_as_live:
        failures.append('dataset differs from the live page')
    for key in ('MODELS', 'LEASES', 'ACTIONS', 'BILLBACKS', 'LEASE_META'):
        same = data[key] == base[key]
        out.append(f'- {key} identical to the ZIP baseline: **{"yes" if same else "NO"}**')
    baseline_rooms = sum(1 for s in data['SALONS'].values() for r in s['rooms'] if 'baseline' in r)
    restored = all(
        r['baseline'] == base['SALONS'][c]['rooms'][i]
        for c, s in data['SALONS'].items() for i, r in enumerate(s['rooms']) if 'baseline' in r
    )
    out.append(f'- Room records carrying the ZIP baseline copy: **{baseline_rooms}**; every copy equals the ZIP record: **{"yes" if restored else "NO"}**')
    if not restored:
        failures.append('a baseline copy does not match the ZIP')

    out += ['', '## Per salon (live values; ZIP value in brackets where different)', '',
            '| Code | Salon | Rooms | Equipment | UV | Spray | Spa | Empty | Serials | Blank serials | Off-floor | HVAC active/retired | Lease | Docs | Gaps |',
            '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|']
    totals = collections.Counter()
    for code, s in data['SALONS'].items():
        c = salon_counts(s, data['MODELS'])
        b = salon_counts(base['SALONS'][code], base['MODELS'])
        totals.update(c)
        cell = lambda k: f'{c[k]}' + (f' [{b[k]}]' if b[k] != c[k] else '')
        lease = data['LEASES'].get(code)
        out.append(f"| {code} | {s['name']} | {cell('rooms')} | {cell('equipment')} | {cell('uv')} | {cell('spray')} | {cell('spa')} | {cell('empty')} | "
                   f"{cell('serials')} | {cell('blankSerials')} | {cell('removed')} | {c['hvacActive']}/{c['hvacRetired']} | {'yes' if lease else 'MISSING'} | "
                   f"{len(lease['documents']) if lease else 0} | {cell('gaps')} |")
        if not lease:
            failures.append(f'{code} has no lease record')
    out.append(f"| **Total** | | {totals['rooms']} | {totals['equipment']} | {totals['uv']} | {totals['spray']} | {totals['spa']} | {totals['empty']} | "
               f"{totals['serials']} | {totals['blankSerials']} | {totals['removed']} | {totals['hvacActive']}/{totals['hvacRetired']} | {len(data['LEASES'])} | "
               f"{sum(len(l['documents']) for l in data['LEASES'].values())} | {totals['gaps']} |")

    # Duplicate serials, found independently of the discrepancy register
    active = collections.defaultdict(list)
    for code, s in data['SALONS'].items():
        for r in s['rooms']:
            for e in r.get('equip', []):
                if e['sn']:
                    active[e['sn']].append(f"{code} Rm {r['id']}")
    hv = collections.defaultdict(list)
    for code, s in data['SALONS'].items():
        for u in s['hvac']:
            if u['sn'] and not u['retired']:
                hv[u['sn']].append(f"{code} {u['tag']}")
    dups = {k: v for k, v in active.items() if len(v) > 1}
    hdups = {k: v for k, v in hv.items() if len(v) > 1}
    out += ['', '## Duplicate serials detected in the data', '']
    for k, v in sorted(dups.items()):
        out.append(f'- Equipment {k}: {", ".join(v)}')
    for k, v in sorted(hdups.items()):
        out.append(f'- HVAC {k}: {", ".join(v)}')

    # Every discrepancy must point at something real, and every duplicate must be registered
    reg = data['HUB']['discrepancies']
    registered_serials = {sn for d in reg for sn in d.get('serials', [])}
    out += ['', '## Discrepancy register coverage', '']
    for d in reg:
        problems = []
        for ref in d.get('rooms', []):
            s = data['SALONS'].get(ref['salon'])
            if not s or not any(r.get('id') == ref['room'] for r in s['rooms']):
                problems.append(f"room {ref['salon']} {ref['room']} not found")
        for c in d.get('salons', []):
            if c != '*' and c not in data['SALONS']:
                problems.append(f'salon {c} not found')
        for t in d.get('hvacTags', []):
            if not any(u['tag'] == t for s in data['SALONS'].values() for u in s['hvac']):
                problems.append(f'HVAC {t} not found')
        for n in d.get('actions', []):
            if not any(a['n'] == n for a in data['ACTIONS']):
                problems.append(f'action #{n} not found')
        for ref in d.get('documents', []):
            if ref['file'] not in data['LEASES'].get(ref['salon'], {}).get('documents', []):
                problems.append(f"document of {ref['salon']} not found")
        out.append(f"- {d['id']} ({d['status']}): {'ok' if not problems else 'PROBLEM: ' + '; '.join(problems)}")
        failures += [f"{d['id']}: {p}" for p in problems]
    unregistered = [k for k in list(dups) + list(hdups) if k not in registered_serials]
    out.append(f"- Duplicate serials not in the register: **{', '.join(unregistered) if unregistered else 'none'}**")
    failures += [f'unregistered duplicate serial {k}' for k in unregistered]

    out += ['', f"**Result: {'PASS' if not failures else 'FAIL'}**"] + [f'- {f}' for f in failures]
    print('\n'.join(out))
    sys.exit(1 if failures else 0)


if __name__ == '__main__':
    main()
