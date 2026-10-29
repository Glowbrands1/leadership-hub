"""Tests for the Vercel Python Function api/salon_parse.py against a fake Supabase.

The stub answers the two calls the function makes (rpc hub_my_roles, Storage
download) for a few tokens, and serves synthetic source files. No network.

    python3 -I -m unittest discover -s tools/salon-import/tests -v
"""
import contextlib, importlib.util, io, json, os, shutil, sys, tempfile, threading, time, unittest, urllib.parse, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
sys.path[:0] = [os.path.dirname(HERE), HERE]

import make_synthetic_sources as synth  # noqa: E402
import parse_sources as ps  # noqa: E402

spec = importlib.util.spec_from_file_location('salon_parse', os.path.join(ROOT, 'api', 'salon_parse.py'))
fn = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fn)

KEY = 'publishable-test-key'
TOKENS = {'admin-token-xxxxxxxx': ['hub_admin'], 'viewer-token-xxxxxxx': ['salon_viewer'], 'norole-token-xxxxxxx': []}
EXPIRED = 'expired-token-xxxxxxx'
BROKEN_ROLES = 'roles-500-token-xxxxx'


class FakeSupabase(BaseHTTPRequestHandler):
    files = {}      # object path in bucket salon-sources -> bytes
    calls = []

    def log_message(self, *a):
        pass

    def _reply(self, status, body=b'', ctype='application/json'):
        self.send_response(status)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _token(self):
        if self.headers.get('apikey') != KEY:
            return None
        return (self.headers.get('Authorization') or '').removeprefix('Bearer ')

    def do_POST(self):
        self.rfile.read(int(self.headers.get('Content-Length') or 0))
        token = self._token()
        FakeSupabase.calls.append(('POST', self.path))
        if self.path != '/rest/v1/rpc/hub_my_roles':
            return self._reply(404)
        if token == BROKEN_ROLES:
            return self._reply(500, b'{"message":"boom"}')
        if token not in TOKENS:
            return self._reply(401, b'{"message":"JWT expired"}')
        self._reply(200, json.dumps(TOKENS[token]).encode())

    def do_GET(self):
        token = self._token()
        FakeSupabase.calls.append(('GET', self.path))
        prefix = '/storage/v1/object/authenticated/salon-sources/'
        if token not in TOKENS:
            return self._reply(400, b'{"error":"invalid jwt"}')
        if not self.path.startswith(prefix):
            return self._reply(404)
        name = urllib.parse.unquote(self.path[len(prefix):])
        if name not in self.files:
            return self._reply(400, b'{"error":"not_found"}')
        self._reply(200, self.files[name], 'application/octet-stream')


class Function(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp(prefix='salon-fn-')
        src = synth.write_all(os.path.join(cls.tmp, 'sources'))
        cls.names = sorted(os.listdir(src))
        FakeSupabase.files = {f'uploads/2026-10-29/{n}': open(os.path.join(src, n), 'rb').read() for n in cls.names}
        FakeSupabase.files['uploads/bad.xlsx'] = b'this is not a spreadsheet'
        FakeSupabase.files['uploads/copy/Lease_Portfolio_Master.xlsx'] = FakeSupabase.files['uploads/2026-10-29/Lease_Portfolio_Master.xlsx']
        cls.expected, _ = (lambda C: (ps.build_dataset(ps.find_sources(src, C)[0], C, lambda *a: None), None))(ps.load_config())
        cls.server = ThreadingHTTPServer(('127.0.0.1', 0), FakeSupabase)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.env = {'LEADERSHIP_HUB_SUPABASE_URL': f'http://127.0.0.1:{cls.server.server_port}', 'LEADERSHIP_HUB_SUPABASE_PUBLISHABLE_KEY': KEY}

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def call(self, token='admin-token-xxxxxxxx', paths=None, env=None, body=None, headers=None, budget=fn.BUDGET):
        files = [{'bucket': 'salon-sources', 'path': p} for p in (paths if paths is not None else [f'uploads/2026-10-29/{n}' for n in self.names])]
        h = {'Content-Type': 'application/json'}
        if token:
            h['Authorization'] = f'Bearer {token}'
        h.update(headers or {})
        err = io.StringIO()
        FakeSupabase.calls.clear()
        with contextlib.redirect_stderr(err):
            status, payload = fn.handle(h, body if body is not None else json.dumps({'files': files}).encode(), self.env if env is None else env, budget)
        self.logs = err.getvalue()
        return status, payload

    def test_admin_gets_the_rebuilt_dataset(self):
        status, payload = self.call()
        self.assertEqual(status, 200, payload)
        self.assertTrue(payload['ok'])
        self.assertEqual(payload['dataset'], self.expected)
        self.assertEqual(payload['run']['sources']['salon_workbook'], 'SALON DETAILS (synthetic).xlsx')
        self.assertEqual(payload['run']['totals']['salons'], 15)

    def test_logs_hold_no_file_contents_or_tokens(self):
        self.call()
        self.assertIn('"salon_parse": "parsed"', self.logs)
        for needle in ('(555)', 'Example Ave', 'SN', 'admin-token', 'Example Landlord', 'uploads/'):
            self.assertNotIn(needle, self.logs)

    def test_refusals(self):
        cases = [
            ({'token': None}, 401, 'signin_required'),
            ({'token': EXPIRED}, 401, 'signin_required'),
            ({'token': 'viewer-token-xxxxxxx'}, 403, 'forbidden'),
            ({'token': 'norole-token-xxxxxxx'}, 403, 'forbidden'),
            ({'token': BROKEN_ROLES}, 503, 'access_check_failed'),
            ({'env': {}}, 503, 'not_configured'),
            ({'body': b'not json'}, 400, 'bad_request'),
            ({'token': 'has spaces in it xxxxx'}, 401, 'signin_required'),
            ({'paths': []}, 400, 'bad_request'),
            ({'paths': ['../etc/passwd']}, 400, 'bad_request'),
            ({'paths': ['uploads/./x.xlsx']}, 400, 'bad_request'),
            ({'paths': ['/abs.xlsx']}, 400, 'bad_request'),
            ({'paths': ['a\\b.xlsx']}, 400, 'bad_request'),
            ({'paths': ['a\nb.xlsx']}, 400, 'bad_request'),
            ({'paths': ['x.xlsx', 'x.xlsx']}, 400, 'bad_request'),
            ({'paths': [f'f{i}.xlsx' for i in range(9)]}, 400, 'too_many_files'),
            ({'paths': ['uploads/missing.xlsx']}, 422, 'file_not_found'),
            ({'paths': ['uploads/bad.xlsx']}, 422, 'sources_rejected'),  # 'bad.xlsx (could not be opened)' + missing sources
        ]
        for kw, status, code in cases:
            with self.subTest(**{k: str(v)[:40] for k, v in kw.items()}):
                got, payload = self.call(**kw)
                self.assertEqual((got, payload['error']), (status, code), payload)
                self.assertFalse(payload['ok'])
                self.assertNotIn('Traceback', payload['message'])

    def test_nothing_is_fetched_before_the_role_check_passes(self):
        self.call(token=None)
        self.assertEqual(FakeSupabase.calls, [])
        self.call(token='short')
        self.assertEqual(FakeSupabase.calls, [])
        self.call(headers={'Authorization': 'Basic abcdefabcdefabcdef'}, token=None)
        self.assertEqual(FakeSupabase.calls, [])
        self.call(token='viewer-token-xxxxxxx')
        self.assertEqual(FakeSupabase.calls, [('POST', '/rest/v1/rpc/hub_my_roles')])
        self.call(token=EXPIRED)
        self.assertEqual(FakeSupabase.calls, [('POST', '/rest/v1/rpc/hub_my_roles')])
        self.call(body=b'{"files": []}')  # shape is checked before the role check too
        self.assertEqual(FakeSupabase.calls, [])

    def test_strict_request_shape(self):
        f = {'bucket': 'salon-sources', 'path': 'uploads/a.xlsx'}
        cases = [
            ({'headers': {'Content-Type': 'text/plain'}}, 415),
            ({'headers': {'Content-Type': 'application/x-www-form-urlencoded'}}, 415),
            ({'body': json.dumps({'files': [f], 'extra': 1}).encode()}, 400),
            ({'body': json.dumps({'files': [dict(f, salon='KS-LAW')]}).encode()}, 400),
            ({'body': json.dumps({'files': [{'path': 'uploads/a.xlsx'}]}).encode()}, 400),
            ({'body': json.dumps([f]).encode()}, 400),
            ({'body': json.dumps({'files': 'uploads/a.xlsx'}).encode()}, 400),
            ({'paths': ['a/b/c/d/e/f.xlsx']}, 400),
            ({'paths': ['uploads/<script>.xlsx']}, 400),
            ({'paths': ['uploads/a.xlsx ']}, 400),
            ({'paths': ['uploads//a.xlsx']}, 400),
            ({'paths': ['x' * 600]}, 400),
        ]
        for kw, status in cases:
            with self.subTest(**{k: str(v)[:50] for k, v in kw.items()}):
                got, payload = self.call(**kw)
                self.assertEqual(got, status, payload)
                self.assertEqual(FakeSupabase.calls, [])

    def test_accepted_path_shapes(self):
        for p in ['a.xlsx', "uploads/2026-10-29/SALON DETAILS (Aug 31, 2026).xlsx", 'u/1/2/3/Assets Export 20261006.csv', "x/Kurt's & Co+1.xlsx"]:
            self.assertTrue(fn.valid_path(p), p)

    def test_responses_never_echo_the_token(self):
        for kw in ({}, {'token': 'viewer-token-xxxxxxx'}, {'paths': ['uploads/missing.xlsx']}):
            _, payload = self.call(**kw)
            self.assertNotIn('token-xxxx', json.dumps(payload))

    def test_parse_time_budget(self):
        orig = fn.rebuild
        fn.rebuild = lambda folder: time.sleep(3)
        try:
            status, payload = self.call(budget=1)
        finally:
            fn.rebuild = orig
        self.assertEqual((status, payload['error']), (504, 'timeout'))

    def test_download_time_budget(self):
        status, payload = self.call(budget=0)
        self.assertEqual((status, payload['error']), (504, 'timeout'))
        self.assertEqual(FakeSupabase.calls, [('POST', '/rest/v1/rpc/hub_my_roles')])

    def test_wrong_bucket_is_refused(self):
        body = json.dumps({'files': [{'bucket': 'salon-documents', 'path': 'x.xlsx'}]}).encode()
        self.assertEqual(self.call(body=body)[1]['error'], 'bad_request')

    def test_missing_source_named_in_plain_words(self):
        paths = [f'uploads/2026-10-29/{n}' for n in self.names if not n.endswith('.csv')]
        status, payload = self.call(paths=paths)
        self.assertEqual((status, payload['error']), (422, 'sources_rejected'))
        self.assertIn('missing source files: assets', payload['message'])

    def test_two_files_of_one_kind(self):
        paths = [f'uploads/2026-10-29/{n}' for n in self.names] + ['uploads/copy/Lease_Portfolio_Master.xlsx']
        self.assertEqual(self.call(paths=paths)[1]['error'], 'bad_request')  # same file name twice

    def test_file_too_large(self):
        env = dict(self.env, SALON_PARSE_MAX_FILE_BYTES='1000')
        status, payload = self.call(env=env)
        self.assertEqual((status, payload['error']), (413, 'file_too_large'))

    def test_corrupt_workbook_among_valid_files(self):
        FakeSupabase.files['uploads/bad/SALON DETAILS (synthetic).xlsx'] = b'PK\x03\x04 broken zip'
        paths = [f'uploads/2026-10-29/{n}' for n in self.names if not n.startswith('SALON')] + ['uploads/bad/SALON DETAILS (synthetic).xlsx']
        status, payload = self.call(paths=paths)
        self.assertEqual(status, 422)
        self.assertIn(payload['error'], ('unreadable_file', 'sources_rejected'))

    def test_unexpected_crash_is_a_plain_500(self):
        orig = fn.rebuild
        fn.rebuild = lambda folder: 1 / 0
        try:
            status, payload = self.call()
        finally:
            fn.rebuild = orig
        self.assertEqual((status, payload['error']), (500, 'parse_failed'))
        self.assertIn('"error": "ZeroDivisionError"', self.logs)
        self.assertNotIn('Traceback', self.logs)

    def test_http_handler_end_to_end(self):
        os.environ.update(self.env)
        try:
            srv = ThreadingHTTPServer(('127.0.0.1', 0), fn.handler)
            threading.Thread(target=srv.serve_forever, daemon=True).start()
            url = f'http://127.0.0.1:{srv.server_port}/api/salon_parse'
            body = json.dumps({'files': [{'bucket': 'salon-sources', 'path': f'uploads/2026-10-29/{n}'} for n in self.names]}).encode()
            req = urllib.request.Request(url, data=body, method='POST', headers={'Authorization': 'Bearer admin-token-xxxxxxxx', 'Content-Type': 'application/json'})
            with contextlib.redirect_stderr(io.StringIO()), urllib.request.urlopen(req, timeout=60) as r:
                self.assertEqual(r.status, 200)
                self.assertEqual(r.headers['Cache-Control'], 'no-store')
                self.assertEqual(json.loads(r.read())['dataset'], self.expected)
            for method in ('GET', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'):
                with self.assertRaises(urllib.error.HTTPError) as e:
                    urllib.request.urlopen(urllib.request.Request(url, method=method, headers={'Origin': 'https://evil.example'}), timeout=10)
                self.assertEqual(e.exception.code, 405, method)
                self.assertEqual(json.loads(e.exception.read())['error'], 'method_not_allowed')
                self.assertFalse([h for h in e.exception.headers if h.lower().startswith('access-control')], method)
            big = urllib.request.Request(url, data=b'{' + b' ' * 70000 + b'}', method='POST', headers={'Authorization': 'Bearer admin-token-xxxxxxxx', 'Content-Type': 'application/json'})
            with self.assertRaises(urllib.error.HTTPError) as e:
                urllib.request.urlopen(big, timeout=10)
            self.assertEqual(e.exception.code, 413)
            srv.shutdown()
        finally:
            for k in self.env:
                os.environ.pop(k, None)


if __name__ == '__main__':
    unittest.main()
