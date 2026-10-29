"""POST /api/salon_parse: rebuild the Salon Details dataset from uploaded source files.

A Vercel Python Function (Phase 4d). The browser uploads the source files to the
private Supabase Storage bucket first; this function receives their storage paths
and the caller's Supabase access token, and:

  1. checks the caller's roles with that token (public.hub_my_roles; hub_admin required),
  2. downloads each file with that same token (Storage RLS applies; no service key),
  3. runs tools/salon-import/parse_sources.py (the port of Marissa's pipeline),
  4. returns {"ok": true, "dataset": ..., "run": ...} for the review screen.

Request:  POST, Authorization: Bearer <access token>, JSON body
          {"files": [{"bucket": "salon-sources", "path": "<object path>"}, ...]}
Errors:   {"ok": false, "error": "<code>", "message": "<plain words>"}, never a stack trace.
Logging:  event names, counts, sizes and timings only; never file contents or values.

Settings (environment): LEADERSHIP_HUB_SUPABASE_URL, LEADERSHIP_HUB_SUPABASE_PUBLISHABLE_KEY,
SALON_SOURCES_BUCKET (default salon-sources), SALON_PARSE_ROLES (default hub_admin),
SALON_PARSE_MAX_FILE_BYTES (default 25 MB), SALON_PARSE_MAX_FILES (default 8).

Local run:  python3 api/salon_parse.py --serve 8787   (uses the same environment)
"""
import json, os, re, shutil, sys, tempfile, threading, time, urllib.error, urllib.parse, urllib.request, zipfile
from http.server import BaseHTTPRequestHandler, HTTPServer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tools', 'salon-import'))

MB = 1024 * 1024
MAX_BODY = 64 * 1024            # the request only carries paths
MAX_RESPONSE = int(4.4 * MB)    # Vercel's response limit is 4.5 MB
TIMEOUT = 20                    # seconds per Supabase call
BUDGET = 45                     # seconds for the whole request (vercel.json maxDuration is 60)
# Object paths: 1 to 4 folders/name, each 1-200 of letters, digits, space and . , ( ) & ' + - _
SEGMENT = re.compile(r"[\w .,()&'+-]{1,200}")


class Refused(Exception):
    def __init__(self, status, code, message):
        super().__init__(message)
        self.status, self.code, self.message = status, code, message


def log(event, **fields):
    # Structured, content-free log line: event name plus counts, sizes and timings.
    print(json.dumps({'salon_parse': event, **fields}), file=sys.stderr, flush=True)


def settings(env=None):
    env = os.environ if env is None else env
    url = (env.get('LEADERSHIP_HUB_SUPABASE_URL') or '').rstrip('/')
    key = env.get('LEADERSHIP_HUB_SUPABASE_PUBLISHABLE_KEY') or ''
    if not url or not key:
        raise Refused(503, 'not_configured', 'The upload service is not configured for this environment.')
    return {
        'url': url, 'key': key,
        'bucket': env.get('SALON_SOURCES_BUCKET') or 'salon-sources',
        'roles': {r.strip() for r in (env.get('SALON_PARSE_ROLES') or 'hub_admin').split(',') if r.strip()},
        'max_file': int(env.get('SALON_PARSE_MAX_FILE_BYTES') or 25 * MB),
        'max_files': int(env.get('SALON_PARSE_MAX_FILES') or 8),
    }


def bearer(headers):
    """The caller's access token, checked before anything else is done."""
    auth = headers.get('Authorization') or ''
    token = auth[len('Bearer '):] if auth.startswith('Bearer ') else ''
    if len(token) < 16 or len(token) > 8192 or not re.fullmatch(r'[\w.-]+', token):
        raise Refused(401, 'signin_required', 'Sign in to the Leadership Hub and try again.')
    return token


def valid_path(path):
    if not isinstance(path, str) or len(path) > 512:
        return False
    parts = path.split('/')
    return 1 <= len(parts) <= 5 and all(SEGMENT.fullmatch(p) and p not in ('.', '..') and p.strip() == p for p in parts)


def parse_request(headers, body, cfg):
    """Strict schema: {"files": [{"bucket": ..., "path": ...}, ...]} and nothing else."""
    if (headers.get('Content-Type') or '').split(';')[0].strip().lower() != 'application/json':
        raise Refused(415, 'bad_request', 'Send the request as JSON.')
    try:
        req = json.loads(body or b'')
    except ValueError:
        raise Refused(400, 'bad_request', 'The request was not valid JSON.')
    if not isinstance(req, dict) or set(req) != {'files'}:
        raise Refused(400, 'bad_request', 'The request must contain only a list of files.')
    files = req['files']
    if not isinstance(files, list) or not files:
        raise Refused(400, 'bad_request', 'No files were given.')
    if len(files) > cfg['max_files']:
        raise Refused(400, 'too_many_files', f'At most {cfg["max_files"]} files can be read at once.')
    out = []
    for f in files:
        if not isinstance(f, dict) or set(f) != {'bucket', 'path'}:
            raise Refused(400, 'bad_request', 'Each file must give only its bucket and path.')
        if f['bucket'] != cfg['bucket']:
            raise Refused(400, 'bad_request', f'Files must come from the {cfg["bucket"]} storage bucket.')
        if not valid_path(f['path']):
            raise Refused(400, 'bad_request', 'A file path is not valid.')
        out.append(f['path'])
    if len(set(out)) != len(out):
        raise Refused(400, 'bad_request', 'The same file was given twice.')
    return out


def _call(cfg, method, path, token, body=None):
    req = urllib.request.Request(cfg['url'] + path, data=body, method=method, headers={
        'apikey': cfg['key'], 'Authorization': f'Bearer {token}', 'Content-Type': 'application/json'})
    return urllib.request.urlopen(req, timeout=TIMEOUT)


def check_roles(cfg, token):
    try:
        with _call(cfg, 'POST', '/rest/v1/rpc/hub_my_roles', token, b'{}') as r:
            roles = json.loads(r.read(64 * 1024) or b'[]')
    except urllib.error.HTTPError as e:
        if e.code in (401, 403):
            raise Refused(401, 'signin_required', 'Your sign-in has expired. Sign in again and retry.')
        raise Refused(503, 'access_check_failed', 'Could not check your access just now. Try again in a minute.')
    except (urllib.error.URLError, TimeoutError, ValueError):
        raise Refused(503, 'access_check_failed', 'Could not check your access just now. Try again in a minute.')
    if not isinstance(roles, list) or not cfg['roles'] & set(roles):
        raise Refused(403, 'forbidden', 'Only Leadership Hub administrators can rebuild Salon Details from source files.')


def download(cfg, token, path, folder, deadline):
    if time.monotonic() > deadline:
        raise Refused(504, 'timeout', 'Reading the files took too long. Try again; if it keeps happening, send the files to the Hub team.')
    quoted = '/'.join(urllib.parse.quote(p, safe='') for p in path.split('/'))
    name = path.rsplit('/', 1)[-1]  # validated: not empty, '.', '..' or containing a slash
    local = os.path.join(folder, name)
    if os.path.exists(local):
        raise Refused(400, 'bad_request', f'Two files are named {name}. Rename one and upload again.')
    try:
        with _call(cfg, 'GET', f'/storage/v1/object/authenticated/{cfg["bucket"]}/{quoted}', token) as r, open(local, 'wb') as out:
            size = 0
            declared = int(r.headers.get('Content-Length') or 0)
            if declared > cfg['max_file']:
                raise Refused(413, 'file_too_large', f'{name} is larger than {cfg["max_file"] // MB} MB.')
            while True:
                if time.monotonic() > deadline:
                    raise Refused(504, 'timeout', 'Reading the files took too long. Try again; if it keeps happening, send the files to the Hub team.')
                chunk = r.read(256 * 1024)
                if not chunk:
                    break
                size += len(chunk)
                if size > cfg['max_file']:
                    raise Refused(413, 'file_too_large', f'{name} is larger than {cfg["max_file"] // MB} MB.')
                out.write(chunk)
    except urllib.error.HTTPError as e:
        if e.code in (400, 404):
            raise Refused(422, 'file_not_found', f'{name} was not found in storage (or you cannot open it). Upload it again.')
        if e.code in (401, 403):
            raise Refused(403, 'forbidden', f'You do not have access to {name}.')
        raise Refused(503, 'storage_failed', 'Could not read the uploaded files just now. Try again in a minute.')
    except (urllib.error.URLError, TimeoutError):
        raise Refused(503, 'storage_failed', 'Could not read the uploaded files just now. Try again in a minute.')
    return size


def rebuild(folder):
    import parse_sources as ps
    from openpyxl.utils.exceptions import InvalidFileException

    events = []
    C = ps.load_config()
    try:
        sources, unknown = ps.find_sources(folder, C)
        for name in unknown:
            events.append(('NOT A SOURCE FILE', name))
        data = ps.build_dataset(sources, C, lambda *a: events.append(tuple(str(x) for x in a)))
        tv = ps.tv_differences(sources['tv_sizes'], C) if 'tv_sizes' in sources else None
        import openpyxl
        wb = openpyxl.load_workbook(sources['salon_workbook'], read_only=True)
        sheetnames = list(wb.sheetnames)
        wb.close()
    except SystemExit as e:
        # The parser's own clear messages: missing, duplicate or unrecognised files, missing sheets.
        raise Refused(422, 'sources_rejected', str(e.code)[:500])
    except (zipfile.BadZipFile, InvalidFileException, OSError):
        raise Refused(422, 'unreadable_file', 'One of the files could not be opened as a spreadsheet. Check it opens in Excel and upload it again.')
    except (KeyError, IndexError, ValueError, TypeError, AttributeError) as e:
        raise Refused(422, 'unexpected_layout', 'A source file is not laid out the way the Salon Details build expects '
                                               f'({type(e).__name__}). Check the newest file against the previous one.')
    return data, ps.run_report(data, sources, C, events, sheetnames, tv)


def rebuild_within(folder, deadline):
    """rebuild() with a time budget: a stuck parse returns a clear 504 before the platform kills it."""
    result = {}
    def work():
        try:
            result['value'] = rebuild(folder)
        except BaseException as e:  # handed back to the request thread
            result['error'] = e
    t = threading.Thread(target=work, daemon=True)
    t.start()
    t.join(max(0.0, deadline - time.monotonic()))
    if t.is_alive():
        raise Refused(504, 'timeout', 'Reading the files took too long. Try again; if it keeps happening, send the files to the Hub team.')
    if 'error' in result:
        raise result['error']
    return result['value']


def handle(headers, body, env=None, budget=BUDGET):
    """Returns (status, payload). Order: token present, settings, request shape, role check
    with Supabase, and only then downloads and parsing."""
    started = time.monotonic()
    deadline = started + budget
    folder = None
    try:
        token = bearer(headers)
        cfg = settings(env)
        paths = parse_request(headers, body, cfg)
        check_roles(cfg, token)
        folder = tempfile.mkdtemp(prefix='salon-parse-')
        sizes = [download(cfg, token, p, folder, deadline) for p in paths]
        log('downloaded', files=len(sizes), bytes=sum(sizes))
        data, run = rebuild_within(folder, deadline)
        payload = {'ok': True, 'dataset': data, 'run': run}
        if len(json.dumps(payload)) > MAX_RESPONSE:
            raise Refused(413, 'result_too_large', 'The rebuilt data is too large to return in one response.')
        log('parsed', ms=int((time.monotonic() - started) * 1000), salons=run['totals']['salons'], rooms=run['totals']['rooms'],
            warnings=sum(len(run[k]) for k in ('unknownSheets', 'unmappedModels', 'unmappedAssetLocations', 'unmappedLeaseRows')))
        return 200, payload
    except Refused as r:
        log('refused', status=r.status, error=r.code, ms=int((time.monotonic() - started) * 1000))
        return r.status, {'ok': False, 'error': r.code, 'message': r.message}
    except Exception as e:  # never send a stack trace to the user
        log('failed', error=type(e).__name__, ms=int((time.monotonic() - started) * 1000))
        return 500, {'ok': False, 'error': 'parse_failed', 'message': 'The files could not be read. Nothing was changed. Try again, or send the files to the Hub team.'}
    finally:
        if folder:
            shutil.rmtree(folder, ignore_errors=True)


class handler(BaseHTTPRequestHandler):
    def _send(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        try:
            length = int(self.headers.get('Content-Length') or 0)
        except ValueError:
            length = MAX_BODY + 1
        if length < 0 or length > MAX_BODY:
            return self._send(413, {'ok': False, 'error': 'bad_request', 'message': 'The request is too large.'})
        self._send(*handle(self.headers, self.rfile.read(length)))

    def _not_allowed(self):
        # No CORS headers on any response: only same-site server code calls this function.
        self._send(405, {'ok': False, 'error': 'method_not_allowed', 'message': 'Use POST.'})

    do_GET = do_PUT = do_PATCH = do_DELETE = do_OPTIONS = do_HEAD = _not_allowed

    def log_message(self, *args):  # no request lines (paths and tokens) in logs
        pass


if __name__ == '__main__':
    if sys.argv[1:2] == ['--serve']:
        port = int(sys.argv[2]) if len(sys.argv) > 2 else 8787
        print(f'serving POST http://127.0.0.1:{port}/', file=sys.stderr)
        HTTPServer(('127.0.0.1', port), handler).serve_forever()
    else:
        sys.exit(__doc__)
