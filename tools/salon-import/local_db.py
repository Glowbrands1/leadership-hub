"""Test the Supabase migrations and the Salon Details import on a local Postgres.

No Supabase project or subscription needed. Uses the Postgres server installed on
this machine, emulates Supabase's roles and auth functions
(supabase/tests/local_supabase_stub.sql), applies supabase/migrations in order,
imports data/private/salon-details.json, and checks:

  1. Round trip: the dataset rebuilt by the database (read the way the page reads
     it, as a signed-in salon viewer) equals the source, value for value, with the
     same types, the same optional fields and the same order.
  2. Counts per table, the 23 discrepancies (status and both values unchanged), the
     47 baseline rooms and the 6 equipment changes.
  3. Access: anonymous visitors, signed-in people without a role, expired roles and
     editors-only are refused; viewers can read but cannot change anything.

The database lives in data/private/local-db (git-ignored) and is removed by `down`.

    python3 -I tools/salon-import/local_db.py check     # up, reset, import, verify, access tests
    python3 -I tools/salon-import/local_db.py down
"""
import json, os, pwd, secrets, shutil, subprocess, sys, uuid

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
DATASET = os.path.join(ROOT, 'data', 'private', 'salon-details.json')
REGISTER = os.path.join(ROOT, 'data', 'private', 'salon-import', 'discrepancies.json')
BASE = os.path.join(ROOT, 'data', 'private', 'local-db')
PGDATA = os.path.join(BASE, 'pgdata')
SOCK = os.path.join(BASE, 'run')
WORK = os.path.join(BASE, 'work')
MIGRATIONS = os.path.join(ROOT, 'supabase', 'migrations')
STUB = os.path.join(ROOT, 'supabase', 'tests', 'local_supabase_stub.sql')
DB = 'hub'
OS_USER = 'pgdev'  # initdb refuses to run as root


def pg_bin(name):
    for d in ('/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin'):
        p = os.path.join(d, name)
        if os.path.exists(p):
            return p
    found = shutil.which(name)
    if not found:
        sys.exit(f'{name} not found: install the PostgreSQL server package.')
    return found


def as_db_owner(cmd):
    if os.geteuid() == 0:
        return ['runuser', '-u', OS_USER, '--'] + cmd
    return cmd


def run(cmd, **kw):
    return subprocess.run(cmd, check=True, text=True, capture_output=True, **kw)


def up():
    for d in (BASE, SOCK, WORK):
        os.makedirs(d, exist_ok=True)
    if os.geteuid() == 0:
        try:
            pwd.getpwnam(OS_USER)
        except KeyError:
            run(['useradd', '--system', '--no-create-home', OS_USER])
        for d in (BASE, SOCK, WORK):
            shutil.chown(d, OS_USER, OS_USER)
        os.chmod(BASE, 0o700)
    if not os.path.exists(os.path.join(PGDATA, 'PG_VERSION')):
        run(as_db_owner([pg_bin('initdb'), '-D', PGDATA, '-U', 'postgres', '--auth=trust', '-E', 'UTF8', '--locale=C.UTF-8']))
    if subprocess.run(as_db_owner([pg_bin('pg_ctl'), '-D', PGDATA, 'status']), capture_output=True).returncode != 0:
        run(as_db_owner([pg_bin('pg_ctl'), '-D', PGDATA, '-w', '-l', os.path.join(BASE, 'server.log'),
                         '-o', f"-c listen_addresses='' -k {SOCK}", 'start']))
    print('local Postgres running (unix socket only, no network listener)')


def down():
    if os.path.exists(os.path.join(PGDATA, 'PG_VERSION')):
        subprocess.run(as_db_owner([pg_bin('pg_ctl'), '-D', PGDATA, '-w', 'stop', '-m', 'fast']), capture_output=True)
    shutil.rmtree(BASE, ignore_errors=True)
    print('local database stopped and removed')


def psql(sql=None, file=None, db=DB, check=True):
    cmd = [pg_bin('psql'), '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-h', SOCK, '-U', 'postgres', '-d', db]
    cmd += ['-f', file] if file else ['-c', sql]
    p = subprocess.run(cmd, text=True, capture_output=True)
    if check and p.returncode != 0:
        raise RuntimeError(p.stderr.strip())
    return p


def reset():
    psql(f'drop database if exists {DB}', db='postgres')
    psql('drop role if exists authenticator, anon, authenticated, service_role', db='postgres')
    psql(f'create database {DB}', db='postgres')
    psql(file=STUB)
    applied = []
    for name in sorted(os.listdir(MIGRATIONS)):
        if name.endswith('.sql'):
            psql(file=os.path.join(MIGRATIONS, name))
            applied.append(name)
    print(f'applied {len(applied)} migrations: {", ".join(applied)}')


def write_private(name, text):
    path = os.path.join(WORK, name)
    with open(path, 'w', encoding='utf-8') as f:
        f.write(text)
    os.chmod(path, 0o644)
    return path


def import_dataset():
    raw = open(DATASET, encoding='utf-8').read()
    reg = json.load(open(REGISTER, encoding='utf-8'))['expected']
    source = {
        'liveSha256': reg['liveSha256'], 'liveVersion': reg.get('liveVersion'),
        'livePublishedApprox': reg.get('livePublishedApprox'), 'baselineSha256': reg['baselineSalonsJsonSha256'],
    }
    tag = 'd' + secrets.token_hex(8)
    assert f'${tag}$' not in raw
    sql = (f"set role service_role;\n"
           f"select salon.load_dataset(${tag}${raw}${tag}$::json, ${tag}${json.dumps(source)}${tag}$::jsonb);\n")
    path = write_private('import.sql', sql)
    try:
        out = psql(file=path).stdout.strip()
    finally:
        os.remove(path)
    print(f'imported dataset (import id {out})')


def as_user(user_id, sql):
    claims = json.dumps({'sub': str(user_id), 'role': 'authenticated'}) if user_id else ''
    role = 'authenticated' if user_id else 'anon'
    return (f"begin; set local role {role}; set local request.jwt.claims = '{claims}'; {sql}; commit;")


def strict_diff(a, b, path='$', any_field_order=False, out=None):
    """Differences between source a and rebuilt b: values, types, fields, and order.

    any_field_order applies to the items of the list being compared: room records are
    the one record type whose field order varies in the source itself.
    """
    out = [] if out is None else out
    if type(a) is not type(b):
        out.append(f'{path}: type {type(a).__name__} became {type(b).__name__}')
    elif isinstance(a, dict):
        if set(a) != set(b):
            out.append(f'{path}: fields {sorted(set(a) ^ set(b))} missing or added')
        elif not any_field_order and list(a) != list(b):
            out.append(f'{path}: field order changed')
        for k in a:
            if k in b:
                strict_diff(a[k], b[k], f'{path}.{k}', k == 'rooms', out)
    elif isinstance(a, list):
        if len(a) != len(b):
            out.append(f'{path}: {len(a)} items became {len(b)}')
        for i, (x, y) in enumerate(zip(a, b)):
            strict_diff(x, y, f'{path}[{i}]', any_field_order, out)
    elif a != b:
        out.append(f'{path}: value changed')
    return out


def verify(viewer):
    source = json.load(open(DATASET, encoding='utf-8'))
    rebuilt = json.loads(psql(as_user(viewer, 'select public.salon_dataset()')).stdout.strip().splitlines()[-1])
    problems = []

    diffs = strict_diff(source, rebuilt)
    print(f'- Round trip (read as a signed-in viewer): {"IDENTICAL" if not diffs else f"{len(diffs)} DIFFERENCES"}'
          f' (values, types, optional fields, list order, salon/model/lease order)')
    problems += diffs[:20]

    S = source['SALONS']
    expected = {
        'salons': len(S),
        'rooms': sum(len(s['rooms']) for s in S.values()),
        'roomsWithBaseline': sum(1 for s in S.values() for r in s['rooms'] if 'baseline' in r),
        'equipment': sum(len(r.get('equip', [])) for s in S.values() for r in s['rooms']),
        'hvacUnits': sum(len(s['hvac']) for s in S.values()),
        'removedBeds': sum(len(s['removed']) for s in S.values()),
        'fixtures': sum(len(s['fixtures']) for s in S.values()),
        'doors': sum(len(s['doors']) for s in S.values()),
        'legendItems': sum(len(s['legend']) for s in S.values()),
        'dataGaps': sum(len(s['gaps']) for s in S.values()),
        'equipmentModels': len(source['MODELS']),
        'leases': len(source['LEASES']),
        'leaseDocuments': sum(len(l['documents']) for l in source['LEASES'].values()),
        'leaseActions': len(source['ACTIONS']),
        'billbacks': len(source['BILLBACKS']),
        'discrepancies': len(source['HUB']['discrepancies']),
        'discrepancyLinks': sum(len(d.get(k, [])) for d in source['HUB']['discrepancies']
                                for k in ('documents', 'hvacTags', 'salons', 'actions', 'rooms', 'serials')),
    }
    tables = {
        'salons': 'salon.salons', 'rooms': 'salon.rooms', 'roomsWithBaseline': 'salon.rooms where baseline is not null',
        'equipment': 'salon.room_equipment', 'hvacUnits': 'salon.hvac_units', 'removedBeds': 'salon.removed_beds',
        'fixtures': 'salon.fixtures', 'doors': 'salon.doors', 'legendItems': 'salon.legend_items', 'dataGaps': 'salon.data_gaps',
        'equipmentModels': 'salon.equipment_models', 'leases': 'salon.leases', 'leaseDocuments': 'salon.lease_documents',
        'leaseActions': 'salon.lease_actions', 'billbacks': 'salon.billbacks', 'discrepancies': 'salon.discrepancies',
        'discrepancyLinks': 'salon.discrepancy_links',
    }
    live = json.loads(psql('select json_build_object(' + ', '.join(f"'{k}', (select count(*) from {t})" for k, t in tables.items()) + ')').stdout.strip())
    recorded = json.loads(psql('select counts from salon.imports order by id desc limit 1').stdout.strip())
    bad = {k: (v, live.get(k)) for k, v in expected.items() if live.get(k) != v or recorded.get(k) != v}
    print('- Row counts: ' + ', '.join(f'{k} {v}' for k, v in expected.items()) + (' ALL MATCH' if not bad else f' MISMATCH {bad}'))
    problems += [f'count {k}: source {v[0]}, database {v[1]}' for k, v in bad.items()]

    db_disc = json.loads(psql("select json_agg(json_build_object('id', id, 'status', status, 'original', original, 'newer', newer) order by sort) from salon.discrepancies").stdout.strip())
    src_disc = [{'id': d['id'], 'status': d['status'], 'original': d['original'], 'newer': d['newer']} for d in source['HUB']['discrepancies']]
    same = db_disc == src_disc
    print(f'- Discrepancies: {len(db_disc)} in database; ids, statuses and both values unchanged: {"yes" if same else "NO"}'
          f' (statuses: {", ".join(f"{s} {n}" for s, n in sorted(__import__("collections").Counter(d["status"] for d in db_disc).items()))})')
    if not same:
        problems.append('discrepancy ids, statuses or values differ from the source')

    equip_changes = psql("select count(*) from salon.rooms r where r.baseline is not null and "
                         "(r.baseline -> 'equip')::jsonb is distinct from coalesce((select jsonb_agg(jsonb_build_object("
                         "'model', e.model, 'sn', e.sn, 'time', e.time, 'variant', e.variant, 'notes', e.notes::jsonb) || "
                         "jsonb_strip_nulls(jsonb_build_object('installed', e.installed, 'mfg', e.mfg, 'article', e.article)) order by e.sort) "
                         "from salon.room_equipment e where e.salon_code = r.salon_code and e.room_sort = r.sort), '[]'::jsonb)").stdout.strip()
    src_changes = sum(1 for s in S.values() for r in s['rooms'] if 'baseline' in r and r['baseline']['equip'] != r.get('equip', []))
    print(f'- Rooms whose equipment differs from the ZIP baseline (newer value shown, original kept): database {equip_changes}, source {src_changes}')
    if int(equip_changes) != src_changes:
        problems.append('equipment-change rooms differ')

    sha = psql('select dataset_sha256 from salon.imports order by id desc limit 1').stdout.strip()
    import hashlib
    file_sha = hashlib.sha256(open(DATASET, 'rb').read()).hexdigest()
    print(f'- Import record: dataset SHA-256 {"matches the source file" if sha == file_sha else "DIFFERS from the source file"}')
    if sha != file_sha:
        problems.append('import hash differs')
    return problems


def access_tests():
    """Each case: who, statement, expected outcome ('ok:<value>' or 'denied')."""
    ids = {k: uuid.uuid4() for k in ('viewer', 'norole', 'expired', 'editor', 'admin')}
    psql('insert into auth.users (id, email) values ' + ', '.join(f"('{v}', '{k}@example.test')" for k, v in ids.items()))
    psql(f"""insert into app.user_roles (user_id, role, expires_at) values
      ('{ids['viewer']}', 'salon_viewer', null),
      ('{ids['expired']}', 'salon_viewer', now() - interval '1 day'),
      ('{ids['editor']}', 'salon_editor', null),
      ('{ids['admin']}', 'hub_admin', null)""")

    cases = [
        ('anonymous', None, 'select public.salon_dataset() is not null', 'denied'),
        ('anonymous', None, 'select count(*) from salon.salons', 'denied'),
        ('anonymous', None, 'select count(*) from app.user_roles', 'denied'),
        ('signed in, no role', ids['norole'], 'select public.salon_dataset() is not null', 'denied'),
        ('signed in, no role', ids['norole'], 'select count(*) from salon.salons', 'ok:0'),
        ('signed in, no role', ids['norole'], 'select count(*) from salon.discrepancies', 'ok:0'),
        ('expired viewer', ids['expired'], 'select public.salon_dataset() is not null', 'denied'),
        ('expired viewer', ids['expired'], 'select count(*) from salon.leases', 'ok:0'),
        ('editor only (no viewer role)', ids['editor'], 'select public.salon_dataset() is not null', 'denied'),
        ('viewer', ids['viewer'], 'select public.salon_dataset() is not null', 'ok:t'),
        ('viewer', ids['viewer'], 'select count(*) from salon.salons', 'ok:15'),
        ('viewer', ids['viewer'], "update salon.discrepancies set status = 'pending' where id = 'D-06'", 'denied'),
        ('viewer', ids['viewer'], "delete from salon.discrepancies", 'denied'),
        ('viewer', ids['viewer'], "insert into salon.data_gaps values ('KS-LAW', 999, 'x')", 'denied'),
        ('viewer', ids['viewer'], 'truncate salon.rooms', 'denied'),
        ('viewer', ids['viewer'], "select salon.load_dataset('{}'::json)", 'denied'),
        ('viewer', ids['viewer'], f"insert into app.user_roles (user_id, role) values ('{ids['viewer']}', 'hub_admin')", 'denied'),
        ('viewer', ids['viewer'], 'select count(*) from app.user_roles', 'ok:1'),
        ('hub admin', ids['admin'], 'select public.salon_dataset() is not null', 'ok:t'),
        ('hub admin', ids['admin'], "update salon.salons set name = 'x'", 'denied'),
    ]
    failures = 0
    print('- Access tests:')
    for who, uid, sql, expect in cases:
        p = psql(as_user(uid, sql), check=False)
        got = 'denied' if p.returncode != 0 else 'ok:' + (p.stdout.strip().splitlines() or [''])[-1]
        passed = (got == expect) if expect != 'denied' else (got == 'denied' and ('permission denied' in p.stderr or 'Not authorized' in p.stderr))
        failures += not passed
        print(f'    {"PASS" if passed else "FAIL"}  {who:30} {sql[:70]:72} -> {got if got != "denied" else "refused"}')
    return ids['viewer'], failures


def check():
    up()
    reset()
    import_dataset()
    viewer, failures = access_tests()
    problems = verify(viewer)
    ok = not problems and not failures
    for p in problems:
        print('    PROBLEM', p)
    print(f'\nResult: {"PASS" if ok else "FAIL"}')
    return 0 if ok else 1


if __name__ == '__main__':
    cmd = sys.argv[1] if len(sys.argv) > 1 else 'check'
    if cmd == 'up':
        up()
    elif cmd == 'down':
        down()
    elif cmd == 'check':
        sys.exit(check())
    else:
        sys.exit(__doc__)
