"""Generate the fictional Salon Details sample dataset.

Writes src/lib/salon/sample-dataset.json: six invented "Sample" salons that use
every part of the page (all bed levels, spa rooms, support rooms, fixtures and
doors, HVAC with retired and unrecorded units, removed beds, leases in each
status, every document type, actions, billbacks, and discrepancies in each
status with both values). Nothing comes from company data: names, addresses,
serials, landlords, lease terms and floor plans are made up here, and phone
numbers use the reserved 555-01xx range. Output is deterministic.

    python3 -I tools/salon-import/make_sample.py
"""
import json, os, random

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
OUT = os.path.join(ROOT, 'src', 'lib', 'salon', 'sample-dataset.json')
rng = random.Random(20261023)

MODELS = {
    'samplel4': {'name': 'Sample Instant 1000', 'short': 'Instant 1000', 'maker': 'Sample Beds Co · Model SI-1000', 'level': 'l4', 'time': '10 min', 'total': 54,
                 'lamps': [['Top', 24, '200w HP', 'SB-200', 'Sample high-pressure lamp'], ['Bottom', 24, '200w HP', 'SB-200', 'Sample high-pressure lamp'], ['Face', 6, '400w', 'SB-F4', 'Sample facial lamp']],
                 'lampNote': 'Sample lamp note: replace lamps as a set.'},
    'samplel3': {'name': 'Sample Supreme 800', 'short': 'Supreme 800', 'maker': 'Sample Beds Co · Model SS-800', 'level': 'l3', 'time': '12 min', 'total': 48,
                 'lamps': [['Top', 22, '160w', 'SB-160', 'Sample reflector lamp'], ['Bottom', 22, '160w', 'SB-160', 'Sample reflector lamp'], ['Shoulder', 4, '100w', 'SB-S1', 'Sample shoulder lamp']]},
    'samplel3b': {'name': 'Sample Stand-Up 9', 'short': 'Stand-Up 9', 'maker': 'Example Tanning Systems', 'level': 'l3', 'time': '9 min', 'total': 48,
                  'lamps': [['Panels', 48, '160w', 'ET-160', 'Sample stand-up lamp']]},
    'samplel2': {'name': 'Sample Classic 500', 'short': 'Classic 500', 'maker': 'Example Tanning Systems', 'level': 'l2', 'time': '15 min', 'total': 40,
                 'lamps': [['Top', 20, '120w', 'ET-120', 'Sample standard lamp'], ['Bottom', 20, '120w', 'ET-120', 'Sample standard lamp']]},
    'samplel1': {'name': 'Sample Basic 300', 'short': 'Basic 300', 'maker': 'Example Tanning Systems', 'level': 'l1', 'time': '20 min', 'total': 32,
                 'lamps': [['Top', 16, '100w', 'ET-100', 'Sample basic lamp'], ['Bottom', 16, '100w', 'ET-100', 'Sample basic lamp']]},
    'samplespray': {'name': 'Sample Spray Booth', 'short': 'Spray Booth', 'maker': 'Sample Sunless Inc.', 'level': 'vpro', 'time': '', 'lamps': [],
                    'lampNote': 'Spray booth: no lamps.'},
    'samplewellness': {'name': 'Sample Red-Light Pod', 'short': 'Red-Light Pod', 'maker': 'Sample Wellness Co', 'level': 'spa', 'time': '20 min', 'lamps': []},
    'samplehydro': {'name': 'Sample Hydro Bed', 'short': 'Hydro Bed', 'maker': 'Sample Wellness Co', 'level': 'spa', 'time': '15 min', 'lamps': []},
    'samplechair': {'name': 'Sample Massage Chair', 'short': 'Massage Chair', 'maker': 'Sample Wellness Co', 'level': 'spa', 'time': '15 min', 'lamps': []},
    'sampleshaper': {'name': 'Sample Body Shaper', 'short': 'Body Shaper', 'maker': 'Sample Wellness Co', 'level': 'spa', 'time': '30 min', 'lamps': []},
}
BY_LEVEL = {}
for k, m in MODELS.items():
    BY_LEVEL.setdefault(m['level'], []).append(k)
SPA_LABEL = {'samplewellness': 'Wellness Room', 'samplehydro': 'Wellness Room', 'samplechair': 'Massage Chair', 'sampleshaper': 'Beauty Shaper'}

SALONS = [
    ('KS-SRG', 'Kansas', 'Sample Ridge', 'KS'), ('KS-SCR', 'Kansas', 'Sample Crossing', 'KS'),
    ('MO-SSQ', 'Missouri', 'Sample Square', 'MO'), ('MO-SMK', 'Missouri', 'Sample Market', 'MO'),
    ('NE-SCM', 'Nebraska', 'Sample Commons', 'NE'), ('NE-SST', 'Nebraska', 'Sample Station', 'NE'),
]
LEVEL_MIX = ['l4', 'l4', 'l3', 'l3', 'l3', 'l2', 'l2', 'l2', 'l1', 'vpro', 'spa', 'spa', 'spa']
MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']


def serial(prefix):
    return f'{prefix}-{rng.randint(10000, 99999)}'


def dims():
    return rng.choice(['', '', f"{rng.randint(7, 10)}' × {rng.randint(7, 11)}'", f"{rng.randint(7, 9)}'{rng.randint(1, 11)} × {rng.randint(8, 10)}'{rng.randint(1, 11)}"])


def equipment_for(level):
    model = rng.choice(BY_LEVEL[level])
    m = MODELS[model]
    e = {'model': model, 'sn': '' if level == 'vpro' else serial('SMP'), 'time': m['time'].replace(' ', '') if rng.random() < 0.6 else m['time'],
         'variant': rng.choice(['', '', '', 'Sample-X']), 'notes': []}
    if rng.random() < 0.08:
        e['notes'] = ['Sample note: acrylics replaced last year.']
    if e['sn'].endswith('7'):  # a few beds carry an asset tag (no extra random draws, so the rest of the sample is unchanged)
        e['asset'] = e['sn'][-3:]
    if rng.random() < 0.15:
        e['installed'] = f'{rng.randint(1, 12)}/{rng.randint(1, 28)}/{rng.randint(19, 25)}'
    if rng.random() < 0.25:
        e['mfg'] = f'{rng.choice(MONTHS)} {rng.randint(1, 28):02d}, {rng.randint(2006, 2022)}'
    return e


def floor_plan(code):
    """Rooms on both sides of two corridors, support rooms at the back, counter at the front."""
    rooms, n = [], 1
    cols = [(0, 92), (172, 88), (260, 88), (428, 92)]  # corridors at x 92-172 and 348-428
    rows = rng.randint(5, 6)
    y0, rh = 70, 64
    for c, (x, w) in enumerate(cols):
        for r in range(rows):
            level = rng.choice(LEVEL_MIX)
            if c in (1, 2) and r == rows - 1 and rng.random() < 0.5:
                level = 'empty'
            room = {'id': str(n), 'x': x, 'y': y0 + r * rh, 'w': w, 'h': rh, 'level': level}
            n += 1
            if level == 'empty':
                room['label'] = 'Empty'
            else:
                room['equip'] = [equipment_for(level)]
                if level == 'spa':
                    room['mapLabel'] = SPA_LABEL[room['equip'][0]['model']]
                if room['equip'][0]['model'] == 'samplel3b':
                    room['standUp'] = True
            d = dims()
            if d or rng.random() < 0.5:
                room['dims'] = d
            rooms.append(room)
    back = [('Storage', 0, 130), ('Laundry', 130, 110), ('Office', 240, 110), ('BR 1', 350, 85), ('BR 2', 435, 85)]
    for label, x, w in back:
        rooms.append({'id': None, 'x': x, 'y': 0, 'w': w, 'h': 70, 'level': 'util', 'label': label, 'dims': ''})
    front_y = y0 + rows * rh
    rooms.append({'id': None, 'x': 172, 'y': front_y, 'w': 176, 'h': 76, 'level': 'util', 'label': 'Front Counter', 'dims': ''})
    rooms.append({'id': None, 'x': 0, 'y': front_y, 'w': 172, 'h': 76, 'level': 'util', 'label': 'Lobby', 'dims': ''})
    rooms.append({'id': None, 'x': 348, 'y': front_y, 'w': 172, 'h': 76, 'level': 'util', 'label': 'Retail', 'dims': ''})
    bottom = front_y + 76
    doors = [{'label': 'Front Door', 'x': 226, 'y': bottom + 2, 'w': 68, 'h': 22}, {'label': 'Back Door', 'x': 40, 'y': -24, 'w': 52, 'h': 22}]
    fixtures = []
    def fx(key, what, x, y):
        fixtures.append({'key': key, 'what': what, 'x': float(x), 'y': float(y), 'inside': True})
    fx('EX', 'Exit sign', 260, bottom - 10); fx('EX', 'Exit sign', 66, 8); fx('EX', 'Exit sign', 132, front_y - 8)
    fx('E', 'Emergency light', 132, 120); fx('E', 'Emergency light', 388, 160)
    fx('F', 'Fire extinguisher', 132, front_y - 30); fx('F', 'Fire extinguisher', 420, 90)
    fx('T', 'Thermostat', 132, 220); fx('T', 'Thermostat', 388, 260)
    fx('TV', 'TV', 186, front_y + 14); fx('TV', 'TV', 14, front_y + 14)
    fx('S', 'Security keypad', 330, bottom - 14); fx('M', 'Modem', 252, 56); fx('R', 'Router', 270, 56)
    counts = {}
    for f in fixtures:
        counts[f['key']] = counts.get(f['key'], 0) + 1
    legend = ['X = Exit sign', 'E = Emergency lights', 'F = Fire Extinguisher', 'T = Thermostat', 'S = Security Key Pad', 'M=Modem  R=Router']
    return rooms, doors, fixtures, counts, legend


def hvac(code, i_salon):
    units = []
    for i in range(1, rng.randint(3, 4) + 1):
        year = rng.randint(2002, 2021)
        tons = rng.choice([5.0, 5.0, 6.0, 7.5, 10.0])
        units.append({'tag': f'{code}-{i}', 'pos': f'Unit {i}', 'make': rng.choice(['Sample Air', 'Example Comfort']), 'model': f'RTU-{int(tons)}{rng.randint(10, 99)}',
                      'tons': tons, 'style': f'{tons:g} Ton', 'sn': serial('HV'), 'type': 'RTU', 'duct': rng.choice(['Duct', '']), 'fuel': 'Gas', 'where': 'Outside - Roof',
                      'mfg': f'{rng.choice(MONTHS)} {year}', 'age': 2026 - year, 'installed': '', 'retired': False, 'retiredDate': ''})
    if i_salon == 1:
        units.append({'tag': f'{code}-R', 'pos': 'Old unit (retired)', 'make': 'Sample Air', 'model': 'RTU-500', 'tons': 5.0, 'style': '5 Ton', 'sn': serial('HV'), 'type': 'RTU',
                      'duct': 'Duct', 'fuel': 'Gas', 'where': 'Outside - Roof', 'mfg': 'Jun 1998', 'age': 28, 'installed': '', 'retired': True, 'retiredDate': 'Mar 2024'})
    if i_salon == 4:
        units[-1].update({'make': '', 'model': '', 'sn': '', 'mfg': '', 'age': None, 'tons': '', 'style': ''})
    return units


def lease(code, name, st, i):
    status = ['WATCH', 'OK', 'ACTION NOW', 'WATCH', 'WATCH', 'OK'][i]
    expires = ['2027-08-31', '2031-03-31', '2026-09-30', '2027-05-31', '2028-12-31', '2030-06-30'][i]
    notice = ['2027-02-28', '', '', '2026-11-30', '2028-06-30', ''][i]
    replaces = ['Landlord', 'Tenant (us)', 'Unsettled — ask before assuming', 'Landlord', 'Shared', 'Tenant (us)'][i]
    limit = ['$1,000 per year', 'None', 'None', '$1,000 per year', '$2,500 per event', 'None'][i]
    town = name.replace('Sample ', '')
    docs = [f'{name} 1.1 Lease.pdf', f'{name} 1.2 First Amendment.pdf', f'{name} 2 Notice of Exercising Option to Renew.pdf']
    if i % 2 == 0:
        docs.append(f'{name} 3 Consent to Assignment.pdf')
    if i in (1, 4):
        docs.append(f'{name} 4 CAM Reconciliation 2025.pdf')
    docs.append(f'Updates/{name} Landlord Letter.pdf')
    return {
        'location': f'{name}, {st}', 'landlord': f'Sample {town} Properties LLC', 'expires': expires,
        'options': ['One 5-year option remaining', 'Two 5-year options remaining', 'None. All options used.', 'One 3-year option remaining', 'None. All options used.', 'One 5-year option remaining'][i],
        'noticeDeadline': notice, 'status': status,
        'requiredAction': ['Sample: decide on the renewal option before the notice date.', 'Sample: no action needed this year.', 'Sample: lease has ended; agree a new term or plan an exit.',
                           'Sample: notice date is close; confirm the plan.', 'Sample: request the CAM reconciliation.', 'Sample: no action needed this year.'][i],
        'owner': 'Sample lease admin', 'center': f'{name} Center', 'landlordFull': f'Sample {town} Properties LLC (fictional)',
        'hvacLease': {'maintains': 'Tenant (us)', 'repairs': ['Tenant (us), up to the limit', 'Tenant (us)', 'Not addressed in the sample lease', 'Tenant (us), up to the limit', 'Shared', 'Tenant (us)'][i],
                      'replaces': replaces, 'costPaidBy': 'Tenant (us)', 'cap': limit, 'frequency': 'Quarterly', 'governing': f'Sample lease Sec. {rng.randint(6, 14)}.{rng.randint(1, 9)}',
                      'gaps': ['Sample gap: replacement responsibility after the cap is not stated.'] if i in (2, 4) else []},
        'share': f'{rng.randint(18, 32) * 100:,} sf / {rng.randint(40, 120) / 10}%', 'termNote': 'Sample term note.' if i == 2 else '', 'optionsNote': '',
        'cam': {'structure': 'Pro-rata share (sample)', 'share': f'{rng.randint(40, 120) / 10}%', 'cap': rng.choice(['5% annual cap', 'None']), 'adminFee': '10%',
                'roofInCam': rng.choice(['Yes', 'No']), 'exclusions': 'Sample exclusions list', 'audit': rng.choice(['90 days after statement', 'None']),
                'objection': '60 days', 'risk': 'Sample risk: no cap on controllable costs.' if i == 3 else ''},
        'directory': {'landlordOfRecord': f'Sample {town} Properties LLC', 'chain': 'Sample management chain', 'manager': 'Sample Property Manager', 'issues': '', 'priority': ''},
        'service': {'contract': 'Sample HVAC service contract', 'cadence': 'Quarterly', 'reporting': 'Sample service reports', 'risk': ''},
        'quick': {'service': ['Us, up to the limit', 'Us', 'Unsettled', 'Us, up to the limit', 'Shared', 'Us'][i], 'replacement': replaces, 'limit': limit,
                  'required': 'Sample: use a licensed contractor and keep records.', 'callFirst': 'Sample: call the property manager first.',
                  'ends': 'Expired 9/30/2026' if i == 2 else expires[5:7].lstrip('0') + '/' + expires[8:].lstrip('0') + '/' + expires[:4]},
        'documents': docs,
    }


def build():
    data = {'MODELS': MODELS, 'SALONS': {}, 'LEASES': {}, 'ACTIONS': [], 'BILLBACKS': [], 'LEASE_META': {}, 'HUB': {}}
    for i, (code, st, name, abbr) in enumerate(SALONS):
        rooms, doors, fixtures, counts, legend = floor_plan(code)
        s = {'code': code, 'state': st, 'name': name, 'brandCode': f'SAMPLE:{abbr}: {name.upper()}', 'phone': f'555-01{10 + i:02d}',
             'address': f'{100 + 10 * i} Sample Street, {name}, {abbr}', 'asOf': '10/01/2026', 'sqft': None if i == 5 else f'{rng.randint(18, 32) * 100:,}',
             'sheet': f'{abbr} - {name.split()[1].upper()[:3]}', 'rooms': rooms, 'fixtures': fixtures, 'doors': doors,
             'removed': [], 'removedNote': '', 'hvac': hvac(code, i), 'tv': {'counter': '55"', 'lobby': rng.choice(['48"', '']), 'note': ''},
             'legend': legend, 'fixCounts': counts,
             'gaps': [f'Rm {rng.randint(1, 20)} dimensions are not on the sample sheet.', 'Sample gap: HVAC service records not on file.'][: 1 + i % 2]}
        if i in (0, 3):
            s['removed'] = [{'rm': str(rng.randint(1, 20)), 'sn': serial('SMP'), 'note': 'Sample: removed and sent to the warehouse', 'level': 'l2'}]
        if i == 0:
            s['baselineGaps'] = ['Sample baseline gap: Rm 3 label differs from the older sheet.']
        if i in (0, 4):
            s['leaseMinTons'] = {'tons': 20, 'note': 'a sample lease minimum of 20 tons'}
        data['SALONS'][code] = s
        data['LEASES'][code] = lease(code, name, abbr, i)

    # Rooms whose older baseline differs: one equipment change, one label-only change.
    ridge = data['SALONS']['KS-SRG']['rooms']
    eq_room = next(r for r in ridge if r.get('equip') and r['level'] in ('l2', 'l3', 'l4'))
    eq_room['baseline'] = {k: eq_room.get(k) for k in ('id', 'x', 'y', 'w', 'h', 'level')} | {'dims': eq_room.get('dims', ''), 'equip': [dict(eq_room['equip'][0], sn=serial('SMP'))]}
    spa_room = next(r for r in ridge if r['level'] == 'spa')
    spa_room['baseline'] = {k: spa_room.get(k) for k in ('id', 'x', 'y', 'w', 'h', 'level')} | {'dims': spa_room.get('dims', ''), 'equip': spa_room['equip']}

    data['ACTIONS'] = [
        {'n': 1, 'action': 'Sample: send renewal notice', 'location': 'Sample Ridge', 'codes': ['KS-SRG'], 'why': 'Sample reason: notice deadline approaching', 'owner': 'Sample lease admin', 'due': '2026-09-15', 'status': 'Open'},
        {'n': 2, 'action': 'Sample: agree new term', 'location': 'Sample Square', 'codes': ['MO-SSQ'], 'why': 'Sample reason: lease has ended', 'owner': 'Sample lease admin', 'due': '2026-11-15', 'status': 'Open'},
        {'n': 3, 'action': 'Sample: request CAM reconciliation', 'location': 'Sample Commons', 'codes': ['NE-SCM'], 'why': 'Sample reason: statement overdue', 'owner': 'Sample accounting', 'due': '2027-01-31', 'status': 'Open'},
        {'n': 4, 'action': 'Sample: collect HVAC service reports', 'location': 'Portfolio-wide', 'codes': [], 'why': 'Sample reason: records incomplete', 'owner': 'Sample facilities', 'due': '2026-12-31', 'status': 'Open'},
    ]
    data['BILLBACKS'] = [
        {'code': 'KS-SCR', 'store': 'Sample Crossing', 'what': 'Sample HVAC repair billback', 'low': 450.0, 'high': 900.0, 'who': 'Sample accounting', 'status': 'Open', 'notes': 'Sample note'},
        {'code': 'MO-SMK', 'store': 'Sample Market', 'what': 'Sample roof leak repair', 'low': 1200.0, 'high': 1800.0, 'who': 'Sample accounting', 'status': 'Open', 'notes': 'Sample note'},
    ]
    data['LEASE_META'] = {'source': 'Sample lease workbook (fictional)', 'folder': 'Sample\\Leases'}
    eq_sn, old_sn = eq_room['equip'][0]['sn'], eq_room['baseline']['equip'][0]['sn']
    data['HUB'] = {
        'generatedAt': '2026-10-23T00:00:00+00:00',
        'live': {'sha256': 'sample', 'version': 'sample', 'publishedApprox': 'sample data'},
        'baseline': {'sha256': 'sample', 'packaged': 'sample data'},
        'differences': {'rooms': 2, 'labelOnly': 1, 'equipment': 1},
        'discrepancies': [
            {'id': 'S-01', 'area': 'equipment', 'status': 'pending', 'title': f'Sample: bed serial changed in Sample Ridge Rm {eq_room["id"]}', 'rooms': [{'salon': 'KS-SRG', 'room': eq_room['id']}],
             'serials': [eq_sn], 'original': f'SN {old_sn}', 'newer': f'SN {eq_sn}', 'evidence': 'Sample evidence: newer sheet shows a different serial.', 'handling': 'Sample: both values shown until confirmed.', 'confirmWith': 'Sample salon manager'},
            {'id': 'S-02', 'area': 'equipment', 'status': 'disputed', 'title': f'Sample: room label differs in Sample Ridge Rm {spa_room["id"]}', 'rooms': [{'salon': 'KS-SRG', 'room': spa_room['id']}],
             'original': 'No label', 'newer': spa_room['mapLabel'], 'evidence': 'Sample evidence: older sheet has no label.', 'handling': 'Sample: newer label shown.', 'confirmWith': 'Sample operations lead'},
            {'id': 'S-03', 'area': 'hvac', 'status': 'unconfirmed', 'title': 'Sample: HVAC unit make and model not recorded', 'hvacTags': [data['SALONS']['NE-SCM']['hvac'][-1]['tag']],
             'original': 'Not recorded', 'newer': 'Not recorded', 'evidence': 'Sample evidence: no nameplate photo.', 'handling': 'Sample: shown as not recorded.', 'confirmWith': 'Sample facilities'},
            {'id': 'S-04', 'area': 'lease', 'status': 'stale', 'title': 'Sample: action status may be out of date', 'salons': ['KS-SRG'], 'actions': [1],
             'original': 'Open as of the sample workbook date', 'newer': 'No newer status', 'evidence': 'Sample evidence: workbook date.', 'handling': 'Sample: shown with an as-of note.', 'confirmWith': 'Sample lease admin'},
            {'id': 'S-05', 'area': 'lease', 'status': 'unconfirmed', 'title': 'Sample: portfolio lease note', 'salons': ['*'],
             'original': 'Sample original value', 'newer': 'Sample newer value', 'evidence': 'Sample evidence.', 'handling': 'Sample handling.', 'confirmWith': 'Sample lease admin'},
            {'id': 'S-06', 'area': 'documents', 'status': 'unconfirmed', 'title': 'Sample: document type to confirm', 'documents': [{'salon': 'MO-SMK', 'file': 'Updates/Sample Market Landlord Letter.pdf'}],
             'original': 'Labeled "Notice"', 'newer': 'Possibly "Lease"', 'evidence': 'Sample evidence.', 'handling': 'Sample: label left as is.', 'confirmWith': 'Sample lease admin'},
        ],
    }
    return data


if __name__ == '__main__':
    data = build()
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
        f.write('\n')
    S = data['SALONS']
    print(f'wrote {os.path.relpath(OUT, ROOT)}: {len(S)} salons, {sum(len(s["rooms"]) for s in S.values())} rooms, '
          f'{sum(len(r.get("equip", [])) for s in S.values() for r in s["rooms"])} equipment, {sum(len(s["hvac"]) for s in S.values())} HVAC, '
          f'{sum(len(l["documents"]) for l in data["LEASES"].values())} documents, {len(data["HUB"]["discrepancies"])} discrepancies')
