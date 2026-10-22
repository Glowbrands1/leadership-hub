"""Build the private dataset the Hub's Salon Details page reads.

Inputs (all git-ignored, kept in data/private/salon-import/):
  - originals/STC_Salon_Details.html        Marissa's live page (the displayed values)
  - originals/STC-Salon-Details-Build.zip   the ZIP; its output/salons.json is the baseline
  - discrepancies.json                      the discrepancy register

Output (git-ignored): data/private/salon-details.json

Nothing is resolved here. Room records that differ between the live page and the
baseline keep the baseline copy under "baseline"; discrepancy entries are attached
so the page can show them as pending or disputed. Run from the repo root:

    python3 -I tools/salon-import/make_dataset.py
"""
import argparse, datetime, hashlib, json, os, sys, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
PRIVATE = os.path.join(ROOT, 'data', 'private', 'salon-import')
ZIP_SALONS = 'STC-Salon-Details-Build/output/salons.json'


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def embedded_data(html):
    start = html.find('{"MODELS"')
    if start < 0:
        sys.exit('Could not find the embedded data in the live page.')
    data, _ = json.JSONDecoder().raw_decode(html, start)
    return data


def without(d, key):
    return {k: v for k, v in d.items() if k != key}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--live', default=os.path.join(PRIVATE, 'originals', 'STC_Salon_Details.html'))
    ap.add_argument('--zip', default=os.path.join(PRIVATE, 'originals', 'STC-Salon-Details-Build.zip'))
    ap.add_argument('--discrepancies', default=os.path.join(PRIVATE, 'discrepancies.json'))
    ap.add_argument('--out', default=os.path.join(ROOT, 'data', 'private', 'salon-details.json'))
    ap.add_argument('--allow-unexpected', action='store_true', help='continue when input hashes or counts differ from discrepancies.json')
    args = ap.parse_args()

    reg = json.load(open(args.discrepancies, encoding='utf-8'))
    exp = reg['expected']
    problems = []

    live_bytes = open(args.live, 'rb').read()
    if sha256(live_bytes) != exp['liveSha256']:
        problems.append('live page hash differs from the audited version')
    live = embedded_data(live_bytes.decode('utf-8'))

    with zipfile.ZipFile(args.zip) as z:
        base_bytes = z.read(ZIP_SALONS)
    if sha256(base_bytes) != exp['baselineSalonsJsonSha256']:
        problems.append('baseline salons.json hash differs from the audited version')
    base = json.loads(base_bytes)

    # Everything except SALONS must match exactly; the audit found no other differences.
    for key in ('MODELS', 'LEASES', 'ACTIONS', 'BILLBACKS', 'LEASE_META'):
        if live.get(key) != base.get(key):
            problems.append(f'{key} differs between the live page and the baseline')
    if set(live['SALONS']) != set(base['SALONS']):
        problems.append('salon codes differ')

    rooms_diff = label_only = equipment = 0
    for code, salon in live['SALONS'].items():
        b = base['SALONS'][code]
        if len(salon['rooms']) != len(b['rooms']):
            problems.append(f'{code}: room count differs')
            continue
        for room, broom in zip(salon['rooms'], b['rooms']):
            if room == broom:
                continue
            rooms_diff += 1
            if without(room, 'mapLabel') == broom:
                label_only += 1
            else:
                equipment += 1
            room['baseline'] = broom  # original source value kept for comparison
        if salon['gaps'] != b['gaps']:
            salon['baselineGaps'] = b['gaps']

    counts = (rooms_diff, label_only, equipment)
    if counts != (exp['roomRecordDifferences'], exp['labelOnlyDifferences'], exp['equipmentDifferences']):
        problems.append(f'room differences {counts} do not match the audited counts')

    if problems:
        print('Checks that did not pass:\n  - ' + '\n  - '.join(problems))
        if not args.allow_unexpected:
            sys.exit(1)

    live['HUB'] = {
        'generatedAt': datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'),
        'live': {'sha256': sha256(live_bytes), 'version': exp['liveVersion'], 'publishedApprox': exp['livePublishedApprox']},
        'baseline': {'sha256': sha256(base_bytes), 'packaged': exp['baselinePackaged']},
        'differences': {'rooms': rooms_diff, 'labelOnly': label_only, 'equipment': equipment},
        'discrepancies': reg['items'],
    }
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    with open(args.out, 'w', encoding='utf-8') as f:
        json.dump(live, f, ensure_ascii=False, separators=(',', ':'))
    print(f'Wrote {os.path.relpath(args.out, ROOT)}: {len(live["SALONS"])} salons, '
          f'{rooms_diff} room records with a baseline copy ({label_only} label-only, {equipment} equipment), '
          f'{len(reg["items"])} discrepancy entries.')


if __name__ == '__main__':
    main()
