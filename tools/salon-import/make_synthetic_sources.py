"""Write FICTIONAL source files in the layouts Marissa's pipeline reads (tools/salon-import/build/).

Used to test parse_sources.py without company data. Everything here is invented: serials, phone numbers (the reserved
555-01xx range), street addresses, landlords, lease terms and amounts. The sheet names, salon codes and bed model names
are the ones her scripts expect, because the scripts hard-code them.

Files written to the folder given:
  SALON DETAILS (synthetic).xlsx         17 sheets (15 salons, plus the ignored Crunch and KS - OLA) and two extra
                                         sheets the pipeline never reads ('O-Q St (Closed)', 'OLD WORNALL!')
  Assets Export (synthetic).csv          the HVAC asset export
  Lease_Portfolio_Master.xlsx            critical dates, HVAC tracker, CAM, directory, service matrix, action register
  HVAC Quick Reference - Sun Tan City.xlsx   quick reference + open billbacks
  lease_docs.json                        the folder listing of lease files

    python3 -I tools/salon-import/make_synthetic_sources.py <folder>
"""
import csv, datetime, json, os, sys

import openpyxl
from openpyxl.styles import Font, PatternFill
from openpyxl.utils import get_column_letter as GL

# sheet title -> salon code (the pipeline's own table)
SHEETS = {
    'KS - LAW': 'KS-LAW', 'KS - MAN': 'KS-MAN', 'KS - OP': 'KS-OP', 'KS - OLA': 'KS-OLA', 'KS - SHA': 'KS-SHA',
    'MO - LIB': 'MO-LIB', 'MO - StJoe': 'MO-STJ', 'MO-Wornall': 'MO-WOR',
    'NE - GI': 'NE-GI', 'NE - KEARNEY': 'NE-KEA', 'NE - L27': 'NE-L27', 'NE - L-O': 'NE-LO', 'NE - L-PL': 'NE-LPL',
    'NE - O-C': 'NE-OC', 'NE - O-M': 'NE-OM', 'NE - O-P': 'NE-OP', 'Crunch': 'NE-CRU',
}
FILL = {'l4': 'FFFF0000', 'l3': 'FFFFFF00', 'l2': 'FF99CC00', 'l1': 'FF00CCFF', 'spa': 'FFFF9900'}
LEGEND = ['X = Exit sign', 'E = Emergency lights', 'F = Fire Extinguisher', 'T = Thermostat', 'S = Security Key Pad', 'M=Modem  R=Router']

# Bed models by the name the sheets use (the pipeline matches them with regular expressions).
BEDS = {
    'l4': [('Open Sun 1050', '12 min')],
    'l3': [('Affinity 700 AP', '12 min'), ('Excellence 800', '10 min')],
    'l2': [('Passion 40/3 Turbo', '15 min'), ('Hot Pepper', '15 min')],
    'l1': [('Kiss XS2/35T', '20 min'), ('Ambition 250', '15 min')],
    'vpro': [('Versa Pro', '')],
    'spa': [('HydroMassage Bed', '15 min'), ('Fujimi Massage Chair', '15 min')],
}


def sheet(ws, spec):
    """One salon sheet in the layout parse.py reads: header, map, legend, bed list and (right of the map) the dimensions table."""
    ws['A1'] = f"As of: {spec['asOf']}"
    ws['C1'] = spec['phone']
    ws['E1'] = spec['brand']
    ws['A2'] = spec['address']
    map_cols = spec.get('mapCols', 10)
    for c in range(1, map_cols + 1):
        ws.column_dimensions[GL(c)].width = spec.get('colw', 10)
    for r in range(3, 40):
        ws.row_dimensions[r].height = spec.get('rowh', 15)
    # Rooms on the map: (col1, col2, row1, row2, text, fill)
    for c1, c2, r1, r2, text, fill in spec['rooms']:
        cell = ws.cell(r1, c1, text)
        if (c2, r2) != (c1, r1):
            ws.merge_cells(start_row=r1, start_column=c1, end_row=r2, end_column=c2)
        if fill:
            cell.fill = PatternFill(fill_type='solid', fgColor=fill)
    for col, row, text in spec.get('fixtures', []):
        ws.cell(row, col, text)
    for c1, c2, r1, r2, text in spec.get('doors', []):
        ws.cell(r1, c1, text)
        if (c2, r2) != (c1, r1):
            ws.merge_cells(start_row=r1, start_column=c1, end_row=r2, end_column=c2)
    if spec.get('sqft'):
        ws.cell(11, 2, f"{spec['sqft']} sq ft")
    # Dimensions table right of the map: header at (row 3, dim_col), room numbers one column left.
    dim_col = map_cols + 3
    if spec.get('dims'):
        ws.cell(3, dim_col, 'Dimensions')
        for i, (rm, d) in enumerate(spec['dims'].items()):
            ws.cell(4 + i, dim_col - 1, rm)
            ws.cell(4 + i, dim_col, d)
    legend_row = spec.get('legendRow', 22)
    ws.cell(legend_row, 2, spec.get('legend', LEGEND)[0])
    for i, text in enumerate(spec.get('legend', LEGEND)[1:]):
        ws.cell(legend_row + 1 + i // 3, 2 + (i % 3) * 3, text)
    # Bed list below the legend: level label (col B), "n ea" (col B), model (col C), "Rm n" + SN (cols B, D).
    r = legend_row + 4
    for block in spec.get('beds', []):
        ws.cell(r, 2, block['level'])
        r += 1
        if block.get('count') is not None:
            ws.cell(r, 2, f"{block['count']} ea")
            r += 1
        ws.cell(r, 3, block['model'])
        if block.get('time'):
            ws.cell(r, 6, block['time'])
        r += 1
        for rm, sn, extras in block['rooms']:
            ws.cell(r, 2, f'Rm {rm}')
            if sn is not None:
                ws.cell(r, 4, f'SN: {sn}' if sn else 'SN:')
            for j, e in enumerate(extras):
                ws.cell(r, 5 + j, e)
            r += 1
    # Removed beds, in the block to the right of the map: "Rm n", "SN: x", note.
    rr = legend_row + 4
    for rm, sn, note in spec.get('removed', []):
        ws.cell(rr, map_cols + 1, f'Rm {rm}')
        ws.cell(rr, map_cols + 2, f'SN: {sn}')
        if note:
            ws.cell(rr, map_cols + 3, note)
        rr += 1


def salon_spec(i, name, rooms_per_level=(1, 1, 1, 1)):
    """A small invented salon: one room per level in a row of cells, with serials 'SYN-<salon>-<room>'."""
    base = 1000 * (i + 1)
    levels = ['l4', 'l3', 'l2', 'l1']
    rooms, beds, dims = [], [], {}
    for k, lv in enumerate(levels):
        rid = str(k + 1)
        rooms.append((2 + k, 2 + k, 3, 6, f'Rm {rid} - {lv.upper()}', FILL[lv]))
        model, tm = BEDS[lv][i % len(BEDS[lv])]
        beds.append({'level': {'l4': 'Lvl 4', 'l3': 'Lvl 3', 'l2': 'Lvl 2', 'l1': 'Lvl 1'}[lv], 'model': model, 'time': tm,
                     'rooms': [(rid, f'SYN{base + k}', [])]})
        dims[rid] = f"{8 + k}' x {9 + k}'"
    rooms.append((2, 3, 8, 9, 'Rm 5 - office', None))
    rooms.append((4, 5, 8, 9, 'Rm 6 - Empty', None))
    return {
        'asOf': 'Aug 31, 2026', 'phone': f'(402) 555-01{i:02d}', 'brand': f'STC {100 + i}', 'address': f'{100 + i} Sample Street, Testville',
        'rooms': rooms, 'fixtures': [(1, 4, 'X'), (1, 8, 'E')], 'doors': [(3, 5, 12, 13, 'Front Door')], 'sqft': f'{2000 + i * 100:,}',
        'dims': dims, 'beds': beds, 'removed': [],
    }


def detailed_specs():
    """Three salons that use more of the layout: spa rooms, stand-up, inactive room, blank serial, removed bed, count mismatch."""
    a = salon_spec(0, 'Lawrence')
    a['rooms'].append((6, 7, 8, 9, 'Rm 7 - Lvl 2', FILL['l2']))  # on the map, no equipment: a gap
    a['beds'].append({'level': 'Spa', 'model': 'HydroMassage Bed', 'time': '15 min', 'rooms': [('8', 'SYNSPA1', ['mist'])]})
    a['rooms'].append((8, 9, 8, 9, 'Rm 8 - Hydro beds', FILL['spa']))
    a['dims']['8'] = "7' x 8'"
    a['removed'] = [('9', 'OLDSER1', 'thrown away')]
    b = salon_spec(1, 'Manhattan')
    b['beds'][1]['rooms'].append(('2', '', []))                      # a second bed in room 2 with a blank serial
    b['beds'][2]['count'] = 3                                        # the sheet says 3 beds but 1 room is listed
    b['rooms'][2] = (4, 4, 3, 6, 'Rm 3 - Lvl 2 stand up', FILL['l2'])
    b['rooms'].append((4, 5, 8, 9, 'Rm 7 - inactive', None))
    b['sqft'] = None
    c = salon_spec(2, 'Overland Park')
    c['asOf'] = 'Mar 3, 2025'                                        # a stale sheet date
    c['dims'] = {}                                                   # no dimension table
    c['beds'][0]['rooms'] = [('1', 'SYNVP1', ['Mnf Date: 5/2019', 'Install: 6/2020'])]
    return {'KS - LAW': a, 'KS - MAN': b, 'KS - OP': c}


def write_salon_workbook(path):
    wb = openpyxl.Workbook()
    wb.remove(wb.active)
    specs = detailed_specs()
    for i, title in enumerate(SHEETS):
        ws = wb.create_sheet(title)
        sheet(ws, specs.get(title) or salon_spec(i, title))
        if title in ('KS - OLA',):
            ws.sheet_state = 'hidden'
    wb.create_sheet('O-Q St (Closed)').sheet_state = 'hidden'
    wb['O-Q St (Closed)']['A1'] = 'Closed salon: not read'
    wb.create_sheet('OLD WORNALL!')['A1'] = 'Old sheet: not read'
    wb.save(path)


LOCATIONS = {  # asset-export location -> (salon code)
    'NE Grand Island': 'NE-GI', 'KC Wornall': 'MO-WOR', 'MO St. Joseph': 'MO-STJ', 'NE Omaha Center': 'NE-OC', 'NE Lincoln 27th St': 'NE-L27',
    'KC Liberty': 'MO-LIB', 'KS Lawrence': 'KS-LAW', 'NE Omaha Pacific': 'NE-OP', 'NE Kearney': 'NE-KEA', 'KS Shawnee': 'KS-SHA',
    'NE Omaha Maple': 'NE-OM', 'NE Lincoln Pine Lake': 'NE-LPL', 'KS Overland Park': 'KS-OP', 'KS Manhattan': 'KS-MAN', 'NE Lincoln O Street': 'NE-LO',
}


def write_assets(path):
    cols = ['Location', 'Tag Number', 'Manufacturer', 'Model', 'HVAC Size', 'Style', 'Serial #', 'HVAC Type', 'HVAC Sub Type', 'HVAC Heat Fuel type',
            'HVAC Physical Location', 'HVAC Manufactured Date', 'Install Date', 'Retired', 'Retired Date']
    with open(path, 'w', newline='', encoding='utf-8-sig') as f:
        w = csv.writer(f)
        w.writerow(cols)
        for i, (loc, code) in enumerate(LOCATIONS.items()):
            w.writerow([loc, f'{code}-1', 'Sample Air', f'RTU-{700 + i}', '7.5', '7.5 Ton', f'SYNHV{i:03d}', 'RTU', '', 'Gas', 'Outside - Roof', f'3/14/20{15 + i % 8}',
                        '', 'No', ''])
            w.writerow([loc, f'{code}-2RTU', 'Sample Air', f'RTU-{800 + i}', '5', '5 Ton', '' if i == 3 else f'SYNHV{i:03d}B', 'RTU', '', 'Gas', 'Outside - Roof', '6/2/2012',
                        '10/20/2019', 'No', ''])
        w.writerow(['KS Lawrence', 'KS-LAW-3-R', 'Sample Air', 'RTU-1', '4', '4 Ton', 'SYNHVOLD', 'RTU', '', 'Gas', 'Outside - Roof', '1/1/2005', '', 'Yes', '2/9/2024'])


LEASE_NAMES = {  # lease-workbook location text -> salon code (the pipeline matches by prefix or substring)
    'Grand Island': 'NE-GI', 'Kearney': 'NE-KEA', 'Lawrence': 'KS-LAW', 'Liberty': 'MO-LIB', 'Lincoln 27th': 'NE-L27', 'Lincoln 6900': 'NE-LO',
    'Lincoln Pine Lake': 'NE-LPL', 'Manhattan': 'KS-MAN', 'Omaha Center': 'NE-OC', 'Omaha Maple': 'NE-OM', 'Omaha Pacific': 'NE-OP',
    'Overland Park': 'KS-OP', 'Shawnee': 'KS-SHA', 'St. Joseph': 'MO-STJ', 'Wornall': 'MO-WOR',
}


def write_lease_master(path):
    wb = openpyxl.Workbook()
    wb.remove(wb.active)
    when = lambda y, m, d: datetime.datetime(y, m, d)

    cd = wb.create_sheet('Critical Dates')
    cd.append(['Sample lease portfolio: critical dates']); cd.append(['Invented data']); cd.append(['Location', 'Landlord', 'Expires', 'Term', 'Options', 'Notice deadline', 'Days', 'Status', 'Required action', 'Owner'])
    for i, loc in enumerate(LEASE_NAMES):
        cd.append([loc, f'Sample Landlord {i} LLC', when(2028 + i % 5, 1 + i % 12, 28), '5 yrs', f'Two 5-year options (invented {i})', when(2027 + i % 5, 1 + i % 12, 1), '',
                   'Active' if i % 4 else 'Renewal needed', f'Confirm renewal path {i}', 'Sample Owner'])

    ht = wb.create_sheet('HVAC Tracker')
    ht.append(['HVAC responsibilities']); ht.append(['Invented data']); ht.append(['Location', 'Landlord', 'Maintains', 'Repairs', 'Replaces', 'Cost paid by', 'Cap', 'Frequency', 'Governing', 'Gaps', 'Share', 'Term', 'Options'])
    for i, loc in enumerate(LEASE_NAMES):
        ht.append([f'{loc}\nSample Center {i}\nSuite {i + 1}', f'Sample Landlord {i} LLC\nof Testville', 'Tenant', 'Tenant', 'Landlord', 'Tenant', f'${1000 + i * 100}', 'Quarterly',
                   'Section 7.2', f'1) Invented gap one {i}\n2) Invented gap two {i}' if i % 3 == 0 else '', '12.5%', 'Term note', 'Options note'])

    cam = wb.create_sheet('CAM & Cost Controls')
    cam.append(['CAM']); cam.append(['Invented']); cam.append(['Location', 'Structure', 'Share', 'Cap', 'Admin fee', 'Roof in CAM', 'Exclusions', 'Audit', 'Objection', 'Risk'])
    for i, loc in enumerate(LEASE_NAMES):
        cam.append([loc, 'NNN', f'{10 + i}%', '5% annual', '10%', 'No', 'Capital items', '90 days', '30 days', 'Low'])

    di = wb.create_sheet('Landlord Directory')
    di.append(['Directory']); di.append(['Invented']); di.append(['Location', 'Landlord of record', 'Chain', 'Manager', 'Issues', 'Priority'])
    for i, loc in enumerate(LEASE_NAMES):
        di.append([loc, f'Sample Landlord {i} LLC', 'Sample Holdings', f'Manager {i} (555-0150)', '', 'Medium'])

    sf = wb.create_sheet('Service Frequency Matrix')
    sf.append(['Service']); sf.append(['Invented']); sf.append(['Location', 'Contract', 'Cadence', 'Reporting', 'Risk'])
    for i, loc in enumerate(LEASE_NAMES):
        sf.append([loc, 'Sample Mechanical', 'Quarterly', 'Email', 'Low'])

    ar = wb.create_sheet('Action Register')
    ar.append(['Action register']); ar.append(['Invented']); ar.append(['#', 'Action', 'Location', 'Why', 'Owner', 'Due', 'Status'])
    ar.append([1, 'Send notice letter', 'Lawrence, Manhattan', 'Option window opens', 'Sample Owner', when(2026, 12, 15), 'Open'])
    ar.append([2, 'Request CAM reconciliation', 'Kearney', 'Invented reason', 'Sample Owner', when(2027, 2, 1), 'In progress'])
    ar.append(['Notes', 'ignored row'])
    wb.save(path)


def write_hvac_reference(path):
    wb = openpyxl.Workbook()
    wb.remove(wb.active)
    q = wb.create_sheet('HVAC Quick Reference')
    q.append(['HVAC quick reference']); q.append(['Invented']); q.append(['Key']); q.append(['Location', 'Service', 'Replacement', 'Limit', 'Required', 'Call first', 'Ends'])
    q.append(['Key', 'ignored'])
    q.append(['Green means fine', ''])
    for i, loc in enumerate(LEASE_NAMES):
        q.append([loc, 'Tenant services', 'Landlord replaces', f'${5000 + i * 500}', 'Notice in writing', 'Property manager', 'End of term'])
    b = wb.create_sheet('Open Billbacks')
    b.append(['Open billbacks']); b.append(['Invented']); b.append(['Store', 'What', 'Low', 'High', 'Who', 'Status', 'Notes'])
    b.append(['Lawrence', 'Invented compressor repair', 1200, 1800, 'Sample Landlord 2 LLC', 'Open', 'Invented note'])
    b.append(['Omaha Center', 'Invented roof patch', 300, 450, 'Sample Landlord 9 LLC', 'Disputed', ''])
    b.append(['Total', '', 1500, 2250, '', '', ''])
    wb.save(path)


def write_all(dest):
    os.makedirs(dest, exist_ok=True)
    write_salon_workbook(os.path.join(dest, 'SALON DETAILS (synthetic).xlsx'))
    write_assets(os.path.join(dest, 'Assets Export (synthetic).csv'))
    write_lease_master(os.path.join(dest, 'Lease_Portfolio_Master.xlsx'))
    write_hvac_reference(os.path.join(dest, 'HVAC Quick Reference - Sun Tan City.xlsx'))
    docs = ['Lawrence Lease 2021.pdf', 'Lawrence Amendment 1.pdf', 'Updates/Manhattan Renewal Notice.pdf', 'Omaha Center Lease.pdf', 'Unfiled Letter.pdf']
    with open(os.path.join(dest, 'lease_docs.json'), 'w', encoding='utf-8') as f:
        json.dump(docs, f)


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    write_all(sys.argv[1])
    print(f'Wrote the synthetic sources to {sys.argv[1]}')
