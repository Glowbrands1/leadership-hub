"""Fictional source files in the shape of Marissa's five sources (no company data).

Writes the salon workbook, assets export, Lease Portfolio Master, HVAC Quick
Reference, TV sizes workbook and lease document list into a folder. Sheet names,
salon codes, model names and location names are the pipeline's configuration (they
are in build/*.py); every value (phones, addresses, serials, landlords, dates, text)
is invented. Deterministic: the same files every run.

    python3 -I tools/salon-import/tests/make_synthetic_sources.py <folder>
"""
import csv, datetime, json, os, sys

import openpyxl
from openpyxl.styles import Font, PatternFill

# Her real sheet names (config), in workbook order, plus the sheets she skips.
SALON_SHEETS = ['KS - LAW', 'KS - MAN', 'KS - OP', 'KS - OLA', 'KS - SHA', 'MO - LIB', 'MO - StJoe', 'MO-Wornall', 'NE - GI',
                'NE - KEARNEY', 'NE - L27', 'NE - L-O', 'NE - L-PL', 'NE - O-C', 'NE - O-M', 'NE - O-P', 'Crunch']
EXTRA_SHEETS = ['UV Beds', 'Beds', 'O-Q St (Closed)', 'OLD WORNALL!']
FILLS = ['FFFF0000', 'FFFFFF00', 'FF99CC00', 'FF00CCFF', 'FFFF9900', 'FF93C47D', 'FF00FFFF']
# Model names as they appear on her sheets; each maps through her MODEL_RX.
MODELS = [('Lvl 4', 'KBL 7900', '10 min'), ('Lvl 3', 'Affinity 800', '12 min'), ('Lvl 2', 'Passion 40/3', ''),
          ('Lvl 1', 'Kiss XS2', '20 min'), ('VPRO', 'Versa Pro', ''), ('Spa', 'Hydro Massage', '15 min'),
          ('Lvl 3', 'Esprit 770', '10 min'), ('Lvl 2', 'Hot Pepper', '15 min'), ('Lvl 1', 'Santa Barbara', ''),
          ('Spa', 'Ovation Red Light', ''), ('Lvl 4', 'Open Sun 1050', '12 min'), ('Spa', 'Fujimi Massage Chair', '')]
LEASE_LOCATIONS = {'KS-LAW': 'Lawrence', 'KS-MAN': 'Manhattan', 'KS-OP': 'Overland Park', 'KS-SHA': 'Shawnee', 'MO-LIB': 'Liberty',
                   'MO-STJ': 'St. Joseph', 'MO-WOR': 'Wornall', 'NE-GI': 'Grand Island', 'NE-KEA': 'Kearney', 'NE-L27': 'Lincoln 27th',
                   'NE-LO': 'Lincoln 6900', 'NE-LPL': 'Lincoln Pine Lake', 'NE-OC': 'Omaha Center', 'NE-OM': 'Omaha Maple', 'NE-OP': 'Omaha Pacific'}
ASSET_LOCATIONS = {'KS-LAW': 'KS Lawrence', 'KS-MAN': 'KS Manhattan', 'KS-OP': 'KS Overland Park', 'KS-SHA': 'KS Shawnee',
                   'MO-LIB': 'KC Liberty', 'MO-STJ': 'MO St. Joseph', 'MO-WOR': 'KC Wornall', 'NE-GI': 'NE Grand Island',
                   'NE-KEA': 'NE Kearney', 'NE-L27': 'NE Lincoln 27th St', 'NE-LO': 'NE Lincoln O Street', 'NE-LPL': 'NE Lincoln Pine Lake',
                   'NE-OC': 'NE Omaha Center', 'NE-OM': 'NE Omaha Maple', 'NE-OP': 'NE Omaha Pacific'}


def fill(c):
    return PatternFill(fill_type='solid', fgColor=c)


# Her map-width overrides (build/parse.py MAPCOL_OVERRIDE): these maps must stay narrow.
NARROW = {'MO-Wornall': 7, 'NE - O-M': 8, 'NE - L-O': 8}


def salon_sheet(ws, i):
    """One salon floor plan. i varies the layout, content and edge cases per sheet."""
    ws['B1'] = f'STC {1000 + i}'
    ws['E1'] = f'(555) 010-{1000 + i:04d}'
    ws['H1'] = 'As of: ' + ('Aug 31, 2026' if i % 5 else 'Jan 15, 2025')
    ws['B2'] = f'{100 + i} Example Ave, Sampletown'
    widths = [3, 9 + i % 3, 10, 8.5, 11, 9, 12, 7, 10, 9, 8, 6, 8, 14]
    for c, w in enumerate(widths, start=1):
        if c % 4 != 0:  # leave some columns at the default width
            ws.column_dimensions[openpyxl.utils.get_column_letter(c)].width = w
    for r in range(3, 12):
        if r % 3:
            ws.row_dimensions[r].height = 14.25 + (r + i) % 4 * 6
    # Map: rooms as merged, filled cells.
    rooms = [('B3:C4', 'Rm 1', FILLS[i % 7]), ('D3:E4', 'Rm 2 EX', FILLS[(i + 1) % 7]), ('F3:G4', 'Rm 3 Empty', None),
             ('H3:I4', 'Rm 4', FILLS[(i + 2) % 7]), ('B5:C6', 'Rm 5 Lvl 2', 'FF99CC00'), ('D5:E6', 'Rm 6 inactive', 'FF00CCFF'),
             ('F5:G6', 'Rm 7 Stand up', FILLS[(i + 3) % 7]), ('H5:I6', 'Office', None), ('B7:C8', 'Rm - Storage room', None),
             ('D7:E8', 'Rm 8 Lvl 3', 'FFFFFF00'), ('F7:G7', 'Lobby F', None), ('H7:H8', 'Rm 9 vpro', None)]
    if i % 4 == 1:
        rooms.append(('B9:C10', 'Rm 10 Product room', None))
    maxcol = NARROW.get(ws.title, 11)
    fits = lambda rng: openpyxl.utils.range_boundaries(rng if ':' in rng else f'{rng}:{rng}')[2] <= maxcol
    for rng, text, colour in rooms:
        if not fits(rng):
            continue
        ws.merge_cells(rng)
        cell = ws[rng.split(':')[0]]
        cell.value = text
        if colour:
            cell.fill = fill(colour)
    ws['D9'] = 'Front Door EX'
    ws.merge_cells('D9:E9')
    ws['F9'] = 'Back Door'
    if i % 4 != 1:
        ws['G10'] = 'EF'
    for ref, text in [('I7', 'X F'), ('H10', 'TTT')]:
        if fits(ref):
            ws[ref] = text
    if i % 6:
        ws['B11' if maxcol < 9 else 'I9'] = f'{1500 + 25 * i:,} sq ft'
    # Dimensions table (column N, numbers in M), right of the map.
    ws['N3'] = 'Dimensions'
    dims = [('1', '9 x 10'), ('2', "8'6 x 9'"), ('4', '10 x 10'), ('5', ''), ('7', '7 x 8'), ('8', '9 x 9'), ('Office', '10 x 12')]
    if i % 3 == 2:
        dims.append(('14', '8 x 8'))
    for k, (rm, d) in enumerate(dims[: 6 + i % 2]):
        ws.cell(4 + k, 13, rm)
        ws.cell(4 + k, 14, d or None)
    # Side-column removed bed block.
    ws.cell(14, 12, 'Rm 11').fill = fill('FFFFFF00')
    ws.cell(14, 13, f'SN: R{i:02d}-77')
    ws.cell(14, 14, '<-- moved to storage')
    # Legend.
    legend_row = 16
    ws.cell(legend_row, 2, 'X = Exit Sign')
    ws.cell(legend_row, 5, 'F = Fire Extinguisher')
    ws.cell(legend_row + 1, 2, 'E = Emergency Light' if i % 2 else 'T = Thermostat')
    # Bed list.
    r = legend_row + 3
    rooms_with_beds = ['1', '2', '3', '4', '7', '8', '9'] + (['12'] if i % 5 == 3 else [])
    for k, rid in enumerate(rooms_with_beds):
        level, model, time = MODELS[(i + k) % len(MODELS)]
        ws.cell(r, 2, level)
        if k % 3 == 0:
            ws.cell(r, 1, f'{1 + (k + i) % 3}ea')
        ws.cell(r, 3, model).font = Font(bold=True)
        if model.startswith('Hydro'):
            ws.cell(r, 4, '440X').font = Font(bold=True)
        if time:
            ws.cell(r, 6, time)
        r += 1
        bed = ws.cell(r, 2, f'Rm {rid}')
        bed.fill = fill(FILLS[(i + k) % 7])
        sn = '' if (i + k) % 9 == 4 else f'SN: S{i:02d}{k:02d}{rid}'
        ws.cell(r, 3, sn or 'SN:')
        if not sn:
            ws.cell(r, 4, None)
        extras = [f'Mnf Date: {2015 + k}', f'Install Date: {k + 1}/2021', f'Article {700 + k}', 'mist', 'N/A note']
        if model.startswith('Fujimi'):
            extras = ['EP 9000 max'] + extras
        for e, text in enumerate(extras[: (i + k) % 5]):
            ws.cell(r, 5 + e, text)
        r += 1
        if k == 2:
            ws.cell(r, 2, f'Rm {rid}')
            ws.cell(r, 3, f'SN: X{i:02d}99')
            ws.cell(r, 4, 'brought back to office')
            r += 1
    return ws


def salon_workbook(path):
    wb = openpyxl.Workbook()
    wb.remove(wb.active)
    for i, title in enumerate(SALON_SHEETS):
        salon_sheet(wb.create_sheet(title), i)
    wb['KS - OLA'].sheet_state = 'hidden'
    for title in EXTRA_SHEETS:
        ws = wb.create_sheet(title)
        ws['A1'] = f'{title} (ignored)'
        ws['B3'] = 'Rm 1'
    wb.save(path)


def assets_csv(path):
    header = ['Status', 'Tag Number', 'Location', 'Manufacturer', 'Model', 'Serial #', 'HVAC Size', 'HVAC Manufactured Date', 'Style',
              'HVAC Type', 'HVAC Sub Type', 'HVAC Heat Fuel type', 'HVAC Physical Location', 'Install Date', 'Retired', 'Retired Date']
    rows = []
    for i, (code, loc) in enumerate(ASSET_LOCATIONS.items()):
        short = code.split('-')[1]
        n = 1 + i % 3 if i != 7 else 0
        for u in range(n):
            retired = u == 2
            rows.append(['Active', f'{short}-{u + 1}' + ('-R' if retired else ''), loc, '' if (i + u) % 7 == 3 else 'Example Air',
                         f'EX-{u}{i}', '' if (i + u) % 8 == 5 else f'SNH{i:02d}{u}', '' if (i + u) % 6 == 1 else str(3 + u + 0.5 * (i % 2)),
                         f'{1 + (i + u) % 12}/1/{2008 + i} 0:00' if (i + u) % 5 else '', 'Package', 'Rooftop', 'Ducted', 'Gas', 'Roof',
                         ['4/1/2026 0:00', f'{1 + u}/15/{2012 + i} 0:00', ''][(i + u) % 3], 'Yes' if retired else 'No',
                         f'6/30/{2020 + i % 5}' if retired else ''])
    rows.append(['Active', 'ZZ-1', 'NE Somewhere Else', 'Example Air', 'EX', 'SNZ', '4', '', 'Split', '', '', '', '', '', 'No', ''])
    rows.append(['Active', 'LAW-RooftopUnitRTU', 'KS Lawrence', 'Example Air', 'EX-9', 'SNL9', '7.5', '3/1/2019 0:00', 'Package', '', '', '', '', '', 'No', ''])
    with open(path, 'w', newline='', encoding='utf-8-sig') as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(rows)


def lease_master(path):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = 'Start Here'
    ws['A1'] = 'Synthetic lease portfolio (fictional)'
    sheets = {
        'Critical Dates': ['Location', 'Landlord', 'Expires', 'Term', 'Options', 'Notice', 'Days', 'Status', 'Required action', 'Owner'],
        'HVAC Tracker': ['Location', 'Landlord', 'Maintains', 'Repairs', 'Replaces', 'Cost paid by', 'Cap', 'Frequency', 'Governing', 'Gaps',
                         'Share', 'Term note', 'Options note'],
        'CAM & Cost Controls': ['Location', 'Structure', 'Share', 'Cap', 'Admin fee', 'Roof in CAM', 'Exclusions', 'Audit', 'Objection', 'Risk'],
        'Landlord Directory': ['Location', 'Landlord of record', 'Chain', 'Manager', 'Issues', 'Priority'],
        'Service Frequency Matrix': ['Location', 'Contract', 'Cadence', 'Reporting', 'Risk'],
        'Action Register': ['#', 'Action', 'Location', 'Why', 'Owner', 'Due', 'Status'],
    }
    for title, header in sheets.items():
        ws = wb.create_sheet(title)
        ws.append([f'{title} (synthetic)'])
        ws.append(['Fictional values for tests'])
        ws.append([None])  # empty row: dropped by the dump
        ws.append(header)
    codes = list(LEASE_LOCATIONS.items())
    for i, (code, loc) in enumerate(codes):
        name = loc if i % 4 else f'{loc} (Example Plaza)'
        wb['Critical Dates'].append([name, f'Example Landlord {i} LLC', datetime.datetime(2027 + i % 4, 1 + i % 12, 28), '5 yrs',
                                     f'{i % 3} x 5 yr', datetime.datetime(2026 + i % 3, 1 + i % 12, 1) if i % 5 else 'TBD', i * 10,
                                     ['Active', 'Notice due', 'Holdover'][i % 3], f'Do step {i}', ['Kim', 'Lee', 'Sam'][i % 3]])
        wb['HVAC Tracker'].append([f'{loc}\nExample Center {i}\n', f'Landlord {i}\nLLC', 'Tenant', 'Tenant', 'Landlord', 'Tenant',
                                   f'${500 + i}', 'Quarterly', 'Sec. 9', f'1) Gap one for {i}\n2) Gap two\n 10) Gap ten', f'{i}%', 'Note', 'Opt'])
        wb['CAM & Cost Controls'].append([loc, 'NNN', f'{i}.5%', '5%', '10%', 'Yes' if i % 2 else 'No', 'Roof', 'Annual', '60 days', 'Low'])
        wb['Landlord Directory'].append([loc, f'Owner {i}', 'Chain', f'Manager {i}', 'None', ['High', 'Low'][i % 2]])
        wb['Service Frequency Matrix'].append([loc, 'Yes', 'Quarterly', 'Email', 'Low' if i % 3 else ''])
    wb['Critical Dates'].append(['Somewhere Unknown', 'X', '', '', '', '', '', '', '', ''])
    for n in range(1, 6):
        locs = ', '.join(list(LEASE_LOCATIONS.values())[n: n + n % 3 + 1]) + (', Nowhere' if n == 4 else '')
        wb['Action Register'].append([n, f'Action {n}', locs, f'Because {n}', 'Kim', datetime.datetime(2026, 11, n) if n % 2 else '', 'Open'])
    wb['Action Register'].append(['Notes', 'not an action'])
    wb.save(path)


def hvac_quickref(path):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = 'HVAC Quick Reference'
    for row in [['HVAC quick reference (synthetic)'], ['Fictional'], ['Updated'], ['Location', 'Service', 'Replacement', 'Limit', 'Required', 'Call first', 'Ends']]:
        ws.append(row)
    for i, loc in enumerate(LEASE_LOCATIONS.values()):
        ws.append([loc, 'Tenant', 'Landlord', f'${1000 + i}', 'Annual PM', f'Example HVAC {i}', f'2030-0{1 + i % 9}-01'])
    ws.append(['Key'])
    ws.append(['Green = fine'])
    ws.append(['Questions? Ask the office'])
    ws = wb.create_sheet('Open Billbacks')
    for row in [['Open billbacks (synthetic)'], ['Fictional'], ['Store', 'What', 'Low', 'High', 'Who', 'Status', 'Notes']]:
        ws.append(row)
    ws.append([None])
    ws.append(['Lawrence', 'Compressor', 1200, 1500.5, 'Landlord', 'Open', 'Sent invoice'])
    ws.append(['Kearney', 'Thermostat', '', 300, 'Tenant', 'Paid', ''])
    ws.append(['Nowhere', 'Filter', 50, 80, 'Tenant', 'Open', 'No salon'])
    ws.append(['Total', '', 1250, 1880.5])
    ws.append(['Low and high are estimates'])
    wb.save(path)


def tv_sizes(path):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append(['Store', 'TV 1 (behind counter)', 'TV 2 (lobby wall)', 'Notes'])
    ws.append(['Lawrence ', '55', '48"', ''])
    wb.save(path)


def lease_docs(path):
    docs = ['Lawrence Lease 2019 (example).pdf', 'Updates/Kearney Amendment (example).pdf', 'Omaha Center Lease (example).pdf',
            'Center extension (example).pdf', '06_ShoppesatAk (example).pdf', 'Unmatched file (example).pdf', 'Wornall Lease (example).pdf']
    json.dump(docs, open(path, 'w', encoding='utf-8'), indent=1)


def write_all(folder):
    os.makedirs(folder, exist_ok=True)
    salon_workbook(os.path.join(folder, 'SALON DETAILS (synthetic).xlsx'))
    assets_csv(os.path.join(folder, 'Assets Export 20990101.csv'))
    lease_master(os.path.join(folder, 'Lease_Portfolio_Master.xlsx'))
    hvac_quickref(os.path.join(folder, 'HVAC Quick Reference - Sun Tan City.xlsx'))
    tv_sizes(os.path.join(folder, 'STC TV sizes.xlsx'))
    lease_docs(os.path.join(folder, 'lease_docs.json'))
    return folder


if __name__ == '__main__':
    write_all(sys.argv[1] if len(sys.argv) > 1 else 'synthetic-sources')
