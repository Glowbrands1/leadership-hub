"""Tests for parse_sources.py on FICTIONAL source files (make_synthetic_sources.py). No company data is read.

    python3 -I tools/salon-import/test_parse_sources.py            run the tests
    python3 -I tools/salon-import/test_parse_sources.py --update   rewrite fixtures/synthetic-dataset.json after a deliberate change
"""
import contextlib, copy, io, json, os, shutil, sys, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import make_synthetic_sources as syn  # noqa: E402
import parse_sources as ps  # noqa: E402

GOLDEN = os.path.join(HERE, 'fixtures', 'synthetic-dataset.json')


def load(path):
    with open(path, encoding='utf-8') as f:
        return json.load(f)


def parse(folder, out, **kw):
    args = ['parse', '--sources', folder, '--out', out] + [x for k, v in kw.items() for x in (f'--{k}', v)]
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        ps.main(args)
    return buf.getvalue()


class Base(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp(prefix='syn-')
        cls.src = os.path.join(cls.tmp, 'sources')
        syn.write_all(cls.src)
        cls.out = os.path.join(cls.tmp, 'dataset.json')
        cls.report = os.path.join(cls.tmp, 'report.json')
        cls.text = parse(cls.src, cls.out, report=cls.report)
        cls.data = load(cls.out)

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.tmp, ignore_errors=True)


class ParseTests(Base):
    def test_matches_the_committed_golden_dataset(self):
        golden = load(GOLDEN)
        self.assertEqual(self.data, golden, 'the parse changed: if that is deliberate run with --update and review the diff of fixtures/synthetic-dataset.json')

    def test_reads_the_fifteen_salons_and_skips_the_ignored_sheets(self):
        self.assertEqual(len(self.data['SALONS']), 15)
        self.assertNotIn('NE-CRU', self.data['SALONS'])
        self.assertNotIn('KS-OLA', self.data['SALONS'])
        self.assertEqual(sorted(self.data), sorted(ps.TOP_KEYS))

    def test_report_counts_and_hashes(self):
        r = load(self.report)
        self.assertEqual(r['counts']['salons'], 15)
        self.assertTrue(r['documentsProvided'])
        self.assertEqual(sorted(r['inputs']), ['assets', 'docs', 'hvacref', 'leases', 'salon'])
        self.assertTrue(all(len(v['sha256']) == 64 for v in r['inputs'].values()))
        self.assertEqual(r['warnings'], [])

    def test_map_geometry_comes_from_column_widths_and_row_heights(self):
        r1 = self.data['SALONS']['KS-LAW']['rooms'][0]
        self.assertEqual((r1['x'], r1['y'], r1['w'], r1['h']), (0, 0, 72.0, 102.0))   # 10-wide column x 7.2; 4 rows x 15 x 1.7
        self.assertEqual(self.data['SALONS']['KS-LAW']['doors'][0], {'label': 'Front Door', 'x': 72.0, 'y': 229.5, 'w': 216.0, 'h': 51.0})  # a merged range

    def test_header_serials_dims_and_bed_details(self):
        law = self.data['SALONS']['KS-LAW']
        self.assertEqual((law['asOf'], law['phone'], law['brandCode'], law['sqft']), ('Aug 31, 2026', '(402) 555-0100', 'STC 100', '2,000'))
        room1 = law['rooms'][0]
        self.assertEqual(room1['equip'][0]['sn'], 'SYN1000')            # "SN: SYN1000" -> the serial alone
        self.assertEqual(room1['dims'], "8' × 9'")
        spa = next(r for r in law['rooms'] if r['id'] == '8')
        self.assertEqual((spa['level'], spa['equip'][0]['notes']), ('spa', ['Mist']))
        self.assertEqual(law['removed'], [{'rm': '9', 'sn': 'OLDSER1', 'note': 'thrown away', 'level': 'util'}])
        op = self.data['SALONS']['KS-OP']['rooms'][0]['equip'][0]
        self.assertEqual((op['mfg'], op['installed']), ('5/2019', '6/2020'))

    def test_gaps_are_worked_out_by_her_rules(self):
        man = self.data['SALONS']['KS-MAN']['gaps']
        for g in ['Rm 2 Excellence 800: no serial number on the sheet.', 'Sheet says 3 × Hot Pepper but 1 room is listed.', 'Square footage not on the sheet.',
                  'Rm 7 is marked inactive on the map.']:
            self.assertIn(g, man)
        self.assertIn('Sheet last updated Mar 3, 2025.', self.data['SALONS']['KS-OP']['gaps'])
        self.assertIn('No dimensions table on the sheet for any room.', self.data['SALONS']['KS-OP']['gaps'])
        self.assertTrue(self.data['SALONS']['KS-MAN']['rooms'][2]['standUp'])

    def test_hvac_leases_actions_and_billbacks(self):
        law = self.data['SALONS']['KS-LAW']
        self.assertEqual([u['tag'] for u in law['hvac']], ['KS-LAW-1', 'KS-LAW-2RTU', 'KS-LAW-3-R'])
        self.assertTrue(law['hvac'][2]['retired'])
        self.assertEqual((law['hvac'][0]['mfg'], law['hvac'][0]['age'], law['hvac'][0]['tons']), ('Mar 2021', 5, 7.5))
        self.assertEqual(law['hvac'][1]['installed'], 'Oct 2019')
        lease = self.data['LEASES']['KS-LAW']
        self.assertEqual(lease['expires'], '2030-03-28')
        self.assertEqual(self.data['LEASES']['NE-GI']['hvacLease']['gaps'], ['Invented gap one 0', 'Invented gap two 0'])
        self.assertEqual(lease['documents'], ['Lawrence Amendment 1.pdf', 'Lawrence Lease 2021.pdf'])
        self.assertEqual([a['codes'] for a in self.data['ACTIONS']], [['KS-LAW', 'KS-MAN'], ['NE-KEA']])
        self.assertEqual([b['code'] for b in self.data['BILLBACKS']], ['KS-LAW', 'NE-OC'])


class InputProblemTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix='syn-')
        self.src = os.path.join(self.tmp, 's')
        syn.write_all(self.src)

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def fails(self, *args):
        err = io.StringIO()
        with self.assertRaises(SystemExit) as cm, contextlib.redirect_stderr(err), contextlib.redirect_stdout(io.StringIO()):
            ps.main(list(args))
        return str(cm.exception)

    def test_a_missing_required_file_is_named(self):
        os.remove(os.path.join(self.src, 'Assets Export (synthetic).csv'))
        self.assertIn('no file matches Assets Export*.csv', self.fails('parse', '--sources', self.src, '--out', os.path.join(self.tmp, 'o.json')))

    def test_two_candidates_are_refused_rather_than_guessed(self):
        shutil.copy(os.path.join(self.src, 'Assets Export (synthetic).csv'), os.path.join(self.src, 'Assets Export old.csv'))
        msg = self.fails('parse', '--sources', self.src, '--out', os.path.join(self.tmp, 'o.json'))
        self.assertIn('2 files match Assets Export*.csv', msg)
        self.assertIn('Keep exactly one', msg)

    def test_a_missing_folder(self):
        self.assertIn('is not a folder', self.fails('parse', '--sources', os.path.join(self.tmp, 'nope'), '--out', os.path.join(self.tmp, 'o.json')))

    def test_documents_are_left_out_when_no_folder_listing_is_given(self):
        os.remove(os.path.join(self.src, 'lease_docs.json'))
        out = os.path.join(self.tmp, 'o.json')
        text = parse(self.src, out, report=os.path.join(self.tmp, 'r.json'))
        self.assertIn('lease_docs.json not given', text)
        self.assertTrue(all('documents' not in L for L in load(out)['LEASES'].values()))
        self.assertFalse(load(os.path.join(self.tmp, 'r.json'))['documentsProvided'])

    def test_an_unmapped_location_is_a_warning_not_a_silent_drop(self):
        with open(os.path.join(self.src, 'Assets Export (synthetic).csv'), 'a', encoding='utf-8') as f:
            f.write('NE Nowhere,NE-NOW-1,Sample Air,RTU-1,5,5 Ton,SYNX,RTU,,Gas,Roof,1/1/2020,,No,\n')
        out, rep = os.path.join(self.tmp, 'o.json'), os.path.join(self.tmp, 'r.json')
        text = parse(self.src, out, report=rep)
        self.assertIn('WARNING UNMAPPED LOCATION NE Nowhere', text)
        self.assertEqual(load(rep)['warnings'], ['UNMAPPED LOCATION NE Nowhere'])

    def test_a_script_that_stops_is_reported_with_its_own_message(self):
        os.remove(os.path.join(self.src, 'Lease_Portfolio_Master.xlsx'))
        shutil.copy(os.path.join(self.src, 'HVAC Quick Reference - Sun Tan City.xlsx'), os.path.join(self.src, 'Lease_Portfolio_Master.xlsx'))  # wrong workbook
        msg = self.fails('parse', '--sources', self.src, '--out', os.path.join(self.tmp, 'o.json'))
        self.assertIn('her script', msg)

    def test_a_pipeline_folder_without_her_scripts_is_refused(self):
        self.assertIn('--pipeline must be a folder with her build scripts', self.fails('parse', '--sources', self.src, '--out', os.path.join(self.tmp, 'o.json'), '--pipeline', self.tmp))


class DiffTests(Base):
    def run_diff(self, a, b, *extra):
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            code = ps.main(['diff', a, b, *extra])
        return code, buf.getvalue()

    def write(self, name, data):
        p = os.path.join(self.tmp, name)
        with open(p, 'w', encoding='utf-8') as f:
            json.dump(data, f)
        return p

    def test_identical_datasets_have_no_differences_and_the_hub_additions_are_ignored(self):
        hub = copy.deepcopy(self.data)
        hub['HUB'] = {'discrepancies': []}
        hub['meta'] = {'rooms': {}}
        hub['SALONS']['KS-LAW']['baselineGaps'] = ['x']
        hub['SALONS']['KS-LAW']['rooms'][0]['baseline'] = {'id': '1'}
        code, text = self.run_diff(self.out, self.write('hub.json', hub))
        self.assertEqual(code, 0)
        self.assertIn('No differences.', text)

    def test_a_published_page_html_can_be_compared(self):
        page = '<html><script>var DATA=' + json.dumps(self.data) + ';</script></html>'
        p = os.path.join(self.tmp, 'page.html')
        with open(p, 'w', encoding='utf-8') as f:
            f.write(page)
        self.assertEqual(self.run_diff(self.out, p)[0], 0)

    def test_changes_additions_removals_are_reported_by_record(self):
        b = copy.deepcopy(self.data)
        law = b['SALONS']['KS-LAW']
        law['rooms'][0]['equip'][0]['sn'] = 'CHANGED'
        law['rooms'].pop(1)
        law['rooms'].append({'id': '99', 'x': 0, 'y': 0, 'w': 1, 'h': 1, 'level': 'empty', 'label': 'Empty', 'dims': ''})
        law['hvac'].pop(0)
        law['phone'] = '(402) 555-0199'
        b['LEASES']['KS-LAW']['status'] = 'Expired'
        b['ACTIONS'][0]['status'] = 'Done'
        code, text = self.run_diff(self.out, self.write('b.json', b))
        self.assertEqual(code, 1)
        self.assertIn('changed   rooms.[1].equip.[0].sn: "SYN1000" -> "CHANGED"', text)
        self.assertIn('removed   rooms.[2]', text)
        self.assertIn('added     rooms.[99]', text)
        self.assertIn('removed   hvac.[KS-LAW-1]', text)
        self.assertIn('changed   phone: "(402) 555-0100" -> "(402) 555-0199"', text)
        self.assertIn('changed LEASES.KS-LAW.status'.replace('changed ', 'changed   '), text)
        self.assertIn('ACTIONS.[1].status', text)

    def test_a_reordered_list_is_flagged_and_ignore_options_work(self):
        b = copy.deepcopy(self.data)
        b['SALONS']['KS-LAW']['rooms'].reverse()
        b['SALONS']['KS-LAW']['gaps'] = ['different']
        b['LEASES']['KS-LAW']['documents'] = ['Other.pdf']
        _, text = self.run_diff(self.out, self.write('c.json', b))
        self.assertIn('reordered', text)
        code, text = self.run_diff(self.out, self.write('c.json', b), '--ignore', 'gaps,documents')
        self.assertNotIn('documents', text)
        self.assertNotIn('gaps', text)

    def test_json_output_lists_every_difference(self):
        b = copy.deepcopy(self.data)
        b['SALONS']['KS-LAW']['sqft'] = '9'
        out = os.path.join(self.tmp, 'diff.json')
        self.run_diff(self.out, self.write('d.json', b), '--json', out)
        self.assertEqual(load(out), [{'path': ['SALONS', 'KS-LAW', 'sqft'], 'kind': 'changed', 'a': '2,000', 'b': '9'}])


if __name__ == '__main__':
    if '--update' in sys.argv:
        sys.argv.remove('--update')
        tmp = tempfile.mkdtemp(prefix='syn-')
        syn.write_all(os.path.join(tmp, 's'))
        parse(os.path.join(tmp, 's'), GOLDEN)
        shutil.rmtree(tmp)
        print(f'Rewrote {GOLDEN}')
        sys.exit(0)
    unittest.main(verbosity=1)
