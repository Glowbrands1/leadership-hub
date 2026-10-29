"""Tests for parse_sources.py (no real data, no network).

    python3 -I -m unittest discover -s tools/salon-import/tests -v

The golden test runs Marissa's unmodified scripts (build/*.py) and the port on the
same synthetic sources and requires byte-identical output.
"""
import contextlib, copy, csv, io, json, os, shutil, subprocess, sys, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
TOOLS = os.path.dirname(HERE)
sys.path[:0] = [TOOLS, HERE]

import openpyxl  # noqa: E402
from openpyxl.styles import PatternFill  # noqa: E402

import make_synthetic_sources as synth  # noqa: E402
import parse_sources as ps  # noqa: E402

BUILD = os.path.join(TOOLS, 'build')


def run_her_pipeline(sources, work):
    """Her four steps, as run_build.py runs them, on copies of her scripts."""
    b = os.path.join(work, 'build')
    os.makedirs(os.path.join(b, 'hvac'))
    os.makedirs(os.path.join(b, 'leases'))
    os.makedirs(os.path.join(work, 'sources'))
    for f in ('parse.py', 'dump_leases.py', 'build_lease.py', 'build.py'):
        shutil.copy(os.path.join(BUILD, f), b)
    shutil.copy(os.path.join(sources, 'SALON DETAILS (synthetic).xlsx'), os.path.join(b, 'salon.xlsx'))
    shutil.copy(os.path.join(sources, 'Assets Export 20990101.csv'), os.path.join(b, 'hvac', 'assets.csv'))
    shutil.copy(os.path.join(sources, 'lease_docs.json'), os.path.join(b, 'leases', 'docs.json'))
    for f in ('Lease_Portfolio_Master.xlsx', 'HVAC Quick Reference - Sun Tan City.xlsx'):
        shutil.copy(os.path.join(sources, f), os.path.join(work, 'sources'))
    for step in (['parse.py'], ['dump_leases.py', '../sources'], ['build_lease.py'], ['build.py']):
        subprocess.run([sys.executable, *step], cwd=b, check=True, capture_output=True)
    return open(os.path.join(b, 'salons.json'), 'rb').read()


def quiet_build(sources, C=None):
    warnings = []
    data = ps.build_dataset(ps.find_sources(sources, C or ps.load_config())[0], C or ps.load_config(), lambda *a: warnings.append(' '.join(map(str, a))))
    return data, warnings


class Synthetic(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp(prefix='salon-parse-')
        cls.sources = synth.write_all(os.path.join(cls.tmp, 'sources'))
        cls.data, cls.warnings = quiet_build(cls.sources)

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def test_golden_byte_identical_to_her_pipeline(self):
        hers = run_her_pipeline(self.sources, os.path.join(self.tmp, 'her'))
        out = os.path.join(self.tmp, 'mine.json')
        ps.write_json(self.data, out)
        mine = open(out, 'rb').read()
        if mine != hers:
            a, b = json.loads(hers), json.loads(mine)
            self.fail(f'output differs from her pipeline; first differing salon: '
                      f'{next((k for k in a["SALONS"] if a["SALONS"][k] != b["SALONS"].get(k)), "(not in SALONS)")}')

    def test_synthetic_sources_exercise_every_rule(self):
        S = self.data['SALONS']
        gaps = [g for s in S.values() for g in s['gaps']]
        shapes = ['is on the map as', 'is marked Empty on the map but', 'is marked inactive', 'is colored/labeled Level',
                  "but the room isn't drawn", 'no serial number', 'No dimensions on file', "Dimension table lists rm",
                  'Empty rooms:', 'Sheet says', 'Square footage not on the sheet', 'Emergency lights are in the legend',
                  'Sheet last updated', 'No HVAC units', 'make, model and serial not recorded']
        for shape in shapes:
            self.assertTrue(any(shape in g for g in gaps), shape)
        rooms = [r for s in S.values() for r in s['rooms']]
        beds = [e for r in rooms for e in r.get('equip', [])]
        self.assertEqual({r['level'] for r in rooms}, {'l1', 'l2', 'l3', 'l4', 'vpro', 'spa', 'empty', 'util'})
        self.assertTrue(any(r.get('inactive') for r in rooms) and any(r.get('standUp') for r in rooms))
        self.assertEqual({e['variant'] for e in beds}, {'', '440X', 'EP9000MAX'})
        for k in ('mfg', 'installed', 'article'):
            self.assertTrue(any(k in e for e in beds), k)
        self.assertTrue(any(f['inside'] for s in S.values() for f in s['fixtures']))
        self.assertTrue(any(s['removed'] for s in S.values()) and any(s['doors'] for s in S.values()))
        self.assertTrue(any(u['retired'] for s in S.values() for u in s['hvac']))
        self.assertIn('leaseMinTons', S['KS-LAW'])

    def test_skipped_and_ignored_sheets(self):
        self.assertEqual(len(self.data['SALONS']), 15)
        self.assertNotIn('KS-OLA', self.data['SALONS'])
        self.assertNotIn('NE-CRU', self.data['SALONS'])
        self.assertFalse([w for w in self.warnings if w.startswith('UNKNOWN SHEET')])

    def test_deterministic(self):
        again, _ = quiet_build(self.sources)
        self.assertEqual(json.dumps(again), json.dumps(self.data))

    def test_warnings_for_unmapped_inputs(self):
        self.assertIn('UNMAPPED LOCATION NE Somewhere Else', self.warnings)
        self.assertIn('?? CD Somewhere Unknown', self.warnings)
        self.assertIn('UNASSIGNED DOCUMENTS 1', self.warnings)

    def test_config_override(self):
        cfg = os.path.join(self.tmp, 'cfg.json')
        json.dump({'TV': {'KS-LAW': ['60"', '', 'From config']}, 'MINTONS': {}}, open(cfg, 'w'))
        data, _ = quiet_build(self.sources, ps.load_config(cfg))
        self.assertEqual(data['SALONS']['KS-LAW']['tv'], {'counter': '60"', 'lobby': '', 'note': 'From config'})
        self.assertNotIn('leaseMinTons', data['SALONS']['KS-LAW'])
        json.dump({'NOPE': 1}, open(cfg, 'w'))
        with self.assertRaises(SystemExit):
            ps.load_config(cfg)

    def test_cli_out_and_self_diff_is_zero(self):
        out, rep = os.path.join(self.tmp, 'cli.json'), os.path.join(self.tmp, 'rep.json')
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            ps.main(['--sources', self.sources, '--out', out])
            ps.main(['--sources', self.sources, '--diff-against', out, '--report', rep])
        report = json.load(open(rep))
        self.assertEqual(report['summary']['changes'], 0)
        self.assertEqual(report['changes'], [])
        run = report['run']
        self.assertEqual(run['sources']['salon_workbook'], 'SALON DETAILS (synthetic).xlsx')
        self.assertEqual(run['ignoredSheets'], ['UV Beds', 'Beds', 'O-Q St (Closed)', 'OLD WORNALL!'])
        self.assertEqual(run['skippedSalonSheets'], ['KS - OLA', 'Crunch'])
        self.assertEqual((run['unknownSheets'], run['unmappedModels']), ([], []))
        self.assertEqual(run['unmappedAssetLocations'], ['NE Somewhere Else'])
        self.assertEqual(run['unmappedLeaseRows'], [{'sheet': 'CD', 'location': 'Somewhere Unknown'}])
        self.assertEqual(run['unassignedDocuments'], 1)
        self.assertEqual(run['totals']['salons'], 15)
        self.assertEqual(run['counts']['KS-LAW']['rooms'], len(self.data['SALONS']['KS-LAW']['rooms']))
        # The synthetic TV workbook says Lawrence 55 / 48" with no note: same as her typed table, so no difference.
        self.assertEqual((run['tvDifferences'], run['tvUnmatchedStores']), ([], []))

    def test_strict_mode_refuses_warnings(self):
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            with self.assertRaises(SystemExit) as e:
                ps.main(['--sources', self.sources, '--out', os.path.join(self.tmp, 'x.json'), '--strict'])
        self.assertIn('UNMAPPED LOCATION', str(e.exception))


class TvCheck(unittest.TestCase):
    def test_sizes_normalised_and_differences_reported(self):
        self.assertEqual([ps._size(v) for v in (42, 42.0, '42', '42"', ' 42 " ', '42 in', '', None, 'n/a')],
                         ['42"', '42"', '42"', '42"', '42"', '42"', '', '', 'n/a'])
        tmp = tempfile.mkdtemp()
        try:
            path = os.path.join(tmp, 'tv.xlsx')
            wb = openpyxl.Workbook()
            ws = wb.active
            for row in [['Store', 'TV 1', 'TV 2', 'Notes'], ['KS Lawrence ', 55, '50', None], ['kearney', '55"', None, 'new'], ['Nowhere', 1, 2, None]]:
                ws.append(row)
            wb.save(path)
            diffs, unmatched = ps.tv_differences(path, ps.load_config())
        finally:
            shutil.rmtree(tmp)
        self.assertEqual(diffs, [{'salon': 'KS-LAW', 'field': 'lobby', 'config': '48"', 'workbook': '50"'},
                                 {'salon': 'NE-KEA', 'field': 'note', 'config': '', 'workbook': 'new'}])
        self.assertEqual(unmatched, ['Nowhere'])


class SourceDetection(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix='salon-detect-')
        self.src = synth.write_all(os.path.join(self.tmp, 's'))
        self.C = ps.load_config()

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_recognised_by_structure_not_name(self):
        renames = {'SALON DETAILS (synthetic).xlsx': 'salon (Nov 2026).xlsx', 'Assets Export 20990101.csv': 'assets-new.csv',
                   'Lease_Portfolio_Master.xlsx': 'master v2.xlsx', 'HVAC Quick Reference - Sun Tan City.xlsx': 'quick.xlsx',
                   'lease_docs.json': 'docs.json', 'STC TV sizes.xlsx': 'screens.xlsx'}
        for a, b in renames.items():
            os.rename(os.path.join(self.src, a), os.path.join(self.src, b))
        found, unknown = ps.find_sources(self.src, self.C)
        self.assertEqual({k: os.path.basename(v) for k, v in found.items()},
                         {'salon_workbook': 'salon (Nov 2026).xlsx', 'assets': 'assets-new.csv', 'lease_master': 'master v2.xlsx',
                          'hvac_quickref': 'quick.xlsx', 'lease_docs': 'docs.json', 'tv_sizes': 'screens.xlsx'})
        self.assertEqual(unknown, [])

    def test_wrong_shape_is_not_a_source_and_missing_is_an_error(self):
        os.remove(os.path.join(self.src, 'Assets Export 20990101.csv'))
        with open(os.path.join(self.src, 'other.csv'), 'w') as f:
            f.write('Name,Value\na,1\n')
        with self.assertRaises(SystemExit) as e:
            ps.find_sources(self.src, self.C)
        self.assertIn('assets', str(e.exception))
        self.assertIn('other.csv', str(e.exception))

    def test_unreadable_file_is_named_not_a_crash(self):
        with open(os.path.join(self.src, 'broken.xlsx'), 'wb') as f:
            f.write(b'not a zip')
        found, unknown = ps.find_sources(self.src, self.C)
        self.assertEqual(unknown, ['broken.xlsx (could not be opened)'])
        self.assertEqual(len(found), 6)

    def test_two_files_of_the_same_kind_is_an_error(self):
        shutil.copy(os.path.join(self.src, 'Lease_Portfolio_Master.xlsx'), os.path.join(self.src, 'Lease master copy.xlsx'))
        with self.assertRaises(SystemExit) as e:
            ps.find_sources(self.src, self.C)
        self.assertIn('lease_master', str(e.exception))

    def test_office_lock_files_are_ignored(self):
        open(os.path.join(self.src, '~$Lease_Portfolio_Master.xlsx'), 'w').close()
        ps.find_sources(self.src, self.C)

    def test_missing_salon_sheet_is_an_error_and_unknown_sheet_warns(self):
        path = os.path.join(self.src, 'SALON DETAILS (synthetic).xlsx')
        wb = openpyxl.load_workbook(path)
        wb['NE - O-P'].title = 'NE - O-P (renamed)'
        wb.save(path)
        with self.assertRaises(SystemExit) as e:
            quiet_build(self.src)
        self.assertIn('NE - O-P', str(e.exception))
        wb['NE - O-P (renamed)'].title = 'NE - O-P'
        wb.create_sheet('NE - NEW SALON')
        warnings = []
        ps.check_sheets(wb, ps.load_config(), lambda *a: warnings.append(' '.join(a)))
        self.assertEqual(warnings, ['UNKNOWN SHEET NE - NEW SALON'])


class HerConstants(unittest.TestCase):
    def test_read_from_her_scripts(self):
        C = ps.load_config()
        self.assertEqual(len(C.MODELS), 30)
        self.assertEqual(C.MODELS['kbl7900']['lamps'][0][0], 'Bench')
        self.assertEqual(C.MODELS['affinity800']['lamps'][-1][:2], ['Starters', 58])  # built by her st() helper
        self.assertEqual(len(C.SHEETS), 17)
        self.assertEqual(C.SKIP, {'NE-CRU', 'KS-OLA'})
        self.assertEqual(len(C.TV), 15)
        self.assertEqual(set(C.MINTONS), {'NE-L27', 'KS-LAW', 'NE-OP'})
        self.assertEqual(C.FILL_LEVEL['THEME'], 'spa')
        self.assertEqual(C.LOC2CODE['Meridian Park'], 'NE-LO')
        self.assertTrue(C.LEASE_META['source'].startswith('Lease_Portfolio_Master.xlsx'))
        self.assertIn('MO-STJ', C.NOTES)


def sheet_to_dataset(build, assets_rows=()):
    """Parse one hand-built sheet through her parse + build steps (code KS-LAW)."""
    C = ps.load_config()
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = 'KS - LAW'
    ws['B1'], ws['E1'], ws['H1'], ws['B2'] = 'STC 1', '(555) 010-0001', 'As of: Aug 31, 2026', '1 Test St'
    build(ws)
    P = json.loads(json.dumps({'KS-LAW': ps.parse_sheet(ws, 'KS-LAW', 'Kansas', 'Lawrence', C)}, default=str))
    with tempfile.NamedTemporaryFile('w', suffix='.csv', delete=False, newline='') as f:
        w = csv.writer(f)
        w.writerow(['Tag Number', 'Location', 'Manufacturer', 'Model', 'Serial #', 'HVAC Size', 'HVAC Manufactured Date', 'Style', 'HVAC Type',
                    'HVAC Sub Type', 'HVAC Heat Fuel type', 'HVAC Physical Location', 'Install Date', 'Retired', 'Retired Date'])
        w.writerows(assets_rows)
    try:
        warnings = []
        return ps.build_salons(P, f.name, C, lambda *a: warnings.append(a))['KS-LAW'], warnings
    finally:
        os.remove(f.name)


def legend(ws, row=10):
    ws.cell(row, 2, 'X = Exit Sign')


class Rules(unittest.TestCase):
    def test_geometry_from_widths_heights_and_merges(self):
        def build(ws):
            ws.column_dimensions['B'].width = 10
            ws.column_dimensions['C'].width = 5
            ws.row_dimensions[3].height = 20
            ws.merge_cells('C3:D4')
            ws['C3'] = 'Rm 1'
            ws['C3'].fill = PatternFill(fill_type='solid', fgColor='FFFF0000')
            legend(ws)
        s, _ = sheet_to_dataset(build)
        r = s['rooms'][0]
        # x: column B (10) x 7.2; w: C (5) + D (default 8.43) x 7.2; h: rows 3 (20) + 4 (12.75) x 1.7.
        # Her wording quotes the raw cell text when the room has no description.
        self.assertEqual((r['x'], r['y'], r['w'], r['h']), (72.0, 0.0, round((5 + 8.43) * 7.2, 1), round((20 + 12.75) * 1.7, 1)))
        self.assertEqual(r['level'], 'l4')  # fill colour, no bed listed
        self.assertIn('Rm 1 is on the map as “Rm 1” but has no equipment or serial listed.', s['gaps'])

    def test_fixture_tokens(self):
        def build(ws):
            ws['B3'], ws['C3'], ws['D3'], ws['E3'] = 'EF', 'TTT', 'X F', 'Rm 2 EX'
            legend(ws)
        s, _ = sheet_to_dataset(build)
        keys = [f['key'] for f in s['fixtures']]
        self.assertEqual(keys, ['E', 'F', 'T', 'T', 'T', 'EX', 'F', 'EX'])
        self.assertTrue(s['fixtures'][-1]['inside'])
        self.assertEqual(s['fixCounts'], {'E': 1, 'F': 2, 'T': 3, 'EX': 2})

    def test_serial_normalisation_beds_and_removed(self):
        def build(ws):
            ws['B3'] = 'Rm 1'
            legend(ws, 5)
            ws['B7'], ws['C7'] = 'Lvl 3', 'Affinity 800'
            ws['B8'], ws['C8'], ws['D8'] = 'Rm 1', 'SN: 12 34)', 'Mnf Date: 2019'
            ws['B9'], ws['C9'], ws['D9'] = 'Rm 1', 'SN:', 'AB-9'
            ws['B10'], ws['C10'], ws['D10'] = 'Rm 2', 'SN 777', 'thrown away'
        s, _ = sheet_to_dataset(build)
        beds = s['rooms'][0]['equip']
        self.assertEqual([b['sn'] for b in beds], ['1234', 'AB-9'])
        self.assertEqual(beds[0]['mfg'], '2019')
        self.assertEqual(beds[0]['time'], '12 min')  # model default when the sheet gives none
        self.assertEqual(s['removed'][0]['rm'], '2')
        self.assertEqual(s['removed'][0]['sn'], '777')

    def test_unmapped_model_warns_and_is_skipped(self):
        def build(ws):
            ws['B3'] = 'Rm 1'
            legend(ws, 5)
            ws['B7'], ws['C7'] = 'Lvl 3', 'Mystery Tanner 9000'
            ws['B8'], ws['C8'] = 'Rm 1', 'SN: 1'
        s, warnings = sheet_to_dataset(build)
        self.assertEqual(warnings, [('UNMAPPED MODEL', 'KS-LAW', 'Mystery Tanner 9000')])
        self.assertNotIn('equip', [k for k in s['rooms'][0] if s['rooms'][0].get('equip')])

    def test_hvac_rows(self):
        row = lambda tag, inst, size='5', mfg='3/1/2010 0:00', retired='No': [tag, 'KS Lawrence', 'Acme', 'M1', 'S1', size, mfg, 'Pkg', 'RTU',
                                                                           'Duct', 'Gas', 'Roof', inst, retired, '6/1/2024' if retired == 'Yes' else '']
        s, _ = sheet_to_dataset(legend, [row('LAW-1', '4/1/2026 0:00'), row('LAW-2-R', '5/2/2015', '', '', 'Yes'), row('LAW-RooftopRTU', '')])
        u1, u2, u3 = s['hvac']
        self.assertEqual((u1['pos'], u1['mfg'], u1['age'], u1['installed'], u1['tons']), ('Unit 1', 'Mar 2010', 16, '', 5.0))
        self.assertEqual((u2['pos'], u2['installed'], u2['retired'], u2['retiredDate'], u2['tons'], u2['age']), ('Unit 2 (retired)', 'May 2015', True, 'Jun 2024', '', None))
        self.assertEqual(u3['pos'], 'Rooftop')


class Leases(unittest.TestCase):
    def test_lease_helpers_through_build_leases(self):
        C = ps.load_config()
        hdr = [['t'], ['n'], ['h']]
        d = {'master': {'Critical Dates': hdr + [['Pine Lake (Example)', 'L', '2027-01-31 00:00:00', '', '1x5', '', '', 'Active', 'Act', 'Kim']],
                        'HVAC Tracker': hdr + [['Pine Lake\nCenter A\n', 'L\nLLC', 'T', 'T', 'L', 'T', 'cap', 'Q', 'gov', '1) One\n2) Two\n 10) Ten', 's', 'tn', 'on']],
                        'CAM & Cost Controls': hdr, 'Landlord Directory': hdr, 'Service Frequency Matrix': hdr,
                        'Action Register': hdr + [['3', 'Do', 'Pine Lake, Nowhere', 'why', 'Kim', '2026-12-01 00:00:00', 'Open'], ['x']]},
             'hvacref': {'HVAC Quick Reference': hdr + [['hdr']], 'Open Billbacks': hdr + [['Total'], ['Pine Lake', 'Fan', '', '20', 'T', 'Open', '']]}}
        out = ps.build_leases(d, ['Lincoln Pine Lake lease.pdf', 'Other.pdf'], C, lambda *a: None)
        L = out['leases']['NE-LPL']
        self.assertEqual((L['expires'], L['noticeDeadline'], L['center'], L['landlordFull']), ('2027-01-31', '', 'Center A', 'L LLC'))
        self.assertEqual(L['hvacLease']['gaps'], ['One', 'Two', 'Ten'])
        self.assertEqual(L['documents'], ['Lincoln Pine Lake lease.pdf'])
        self.assertEqual(out['actions'], [{'n': 3, 'action': 'Do', 'location': 'Pine Lake, Nowhere', 'codes': ['NE-LPL'], 'why': 'why',
                                           'owner': 'Kim', 'due': '2026-12-01', 'status': 'Open'}])
        self.assertEqual(out['billbacks'][0]['low'], 0.0)
        self.assertEqual(out['unassignedDocs'], ['Other.pdf'])


class Diff(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp(prefix='salon-diff-')
        cls.base, _ = quiet_build(synth.write_all(os.path.join(cls.tmp, 's')))

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def diff(self, mutate, tol=ps.GEOMETRY_TOLERANCE):
        new = copy.deepcopy(self.base)
        mutate(new)
        return ps.diff_datasets(self.base, new, tol)

    def test_unchanged_is_zero(self):
        self.assertEqual(self.diff(lambda d: None)['summary']['changes'], 0)

    def test_geometry_within_tolerance_is_unchanged(self):
        def move(d, by):
            r = d['SALONS']['KS-LAW']['rooms'][0]
            r['x'] = round(r['x'] + by, 1)
            f = d['SALONS']['KS-LAW']['fixtures'][0]
            f['y'] = round(f['y'] - by, 1)
        self.assertEqual(self.diff(lambda d: move(d, 0.1))['summary']['changes'], 0)
        rep = self.diff(lambda d: move(d, 0.2))
        self.assertEqual(rep['summary']['byTable'], {'rooms': {'add': 0, 'change': 1, 'remove': 0}, 'fixtures': {'add': 0, 'change': 1, 'remove': 0}})
        self.assertEqual(list(rep['changes'][0]['fields']), ['x'])
        self.assertEqual(rep['summary']['geometryMoves'], 2)
        self.assertEqual(rep['geometryMoves'][0]['table'], 'rooms')

    def test_field_change_add_and_remove(self):
        def mutate(d):
            d['SALONS']['KS-LAW']['phone'] = '(555) 000-0000'
            d['SALONS']['KS-MAN']['hvac'].pop(0)
            d['SALONS']['KS-MAN']['hvac'].append(dict(d['SALONS']['KS-OP']['hvac'][0], tag='MAN-9'))
            d['BILLBACKS'][0]['status'] = 'Paid'
        rep = self.diff(mutate)
        kinds = sorted((c['table'], c['kind'], c['key']) for c in rep['changes'])
        self.assertEqual(kinds[0], ('billbacks', 'change', 'KS-LAW: Compressor'))
        self.assertIn(('hvac', 'add', 'MAN-9'), kinds)
        self.assertIn(('hvac', 'remove', 'MAN-1'), kinds)
        self.assertIn(('salons', 'change', 'KS-LAW'), kinds)
        self.assertEqual(rep['summary']['bySalon']['KS-MAN'], 2)

    def test_bed_matched_by_serial_when_moved_between_rooms(self):
        def mutate(d):
            rooms = d['SALONS']['KS-LAW']['rooms']
            src = next(r for r in rooms if r.get('equip') and r['equip'][0]['sn'])
            dst = next(r for r in rooms if r.get('id') and 'equip' not in r and r is not src)
            dst['equip'] = [src['equip'].pop(0)]
        rep = self.diff(mutate)
        beds = [c for c in rep['changes'] if c['table'] == 'equipment']
        self.assertEqual(len(beds), 1)
        self.assertEqual(beds[0]['kind'], 'change')
        self.assertEqual(list(beds[0]['fields']), ['room'])

    def test_hub_fields_are_ignored(self):
        def mutate(d):
            d['SALONS']['KS-LAW']['rooms'][0]['baseline'] = {'x': 1}
            d['SALONS']['KS-LAW']['baselineGaps'] = ['x']
            d['HUB'] = {'anything': True}
        self.assertEqual(self.diff(mutate)['summary']['changes'], 0)

    def test_unnumbered_rooms_match_by_label_and_nearest_position(self):
        def mutate(d):
            rooms = d['SALONS']['KS-LAW']['rooms']
            office = [r for r in rooms if not r.get('id')]
            office.reverse()  # order changes must not matter
            rooms[:] = [r for r in rooms if r.get('id')] + office
        self.assertEqual(self.diff(mutate)['summary']['changes'], 0)


if __name__ == '__main__':
    unittest.main()
