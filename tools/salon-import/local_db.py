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
# LOCAL_DB_DATASET=sample runs everything on the fictional sample set (no company
# data needed, works in any environment); the default is the real private dataset.
SAMPLE = os.environ.get('LOCAL_DB_DATASET') == 'sample'
DATASET = os.path.join(ROOT, 'src', 'lib', 'salon', 'sample-dataset.json') if SAMPLE else os.path.join(ROOT, 'data', 'private', 'salon-details.json')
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


def import_dataset(force=False):
    raw = open(DATASET, encoding='utf-8').read()
    reg = {'liveSha256': None, 'baselineSalonsJsonSha256': None} if SAMPLE else json.load(open(REGISTER, encoding='utf-8'))['expected']
    source = {
        'liveSha256': reg['liveSha256'], 'liveVersion': reg.get('liveVersion'),
        'livePublishedApprox': reg.get('livePublishedApprox'), 'baselineSha256': reg['baselineSalonsJsonSha256'],
    }
    tag = 'd' + secrets.token_hex(8)
    assert f'${tag}$' not in raw
    sql = (f"set role service_role;\n"
           f"select salon.load_dataset(${tag}${raw}${tag}$::json, ${tag}${json.dumps(source)}${tag}$::jsonb, {'true' if force else 'false'});\n")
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
    out = psql(as_user(viewer, 'select public.salon_dataset()')).stdout
    rebuilt = json.loads(out[out.index('{'):])  # whole output: the JSON may span lines (indented sources)
    problems = []
    # The page's keys are compared strictly; `meta` (row versions) is an extra key the page ignores.
    meta = rebuilt.pop('meta', None)
    ids = rebuilt.pop('ids', None)
    gapctx = rebuilt.pop('gapctx', None)
    if gapctx is None:
        problems.append('gapctx key missing from salon_dataset()')
    print(f'- Row metadata: {"present" if meta is not None else "MISSING"} beside the page keys (checked below)')
    if meta is None:
        problems.append('meta key missing from salon_dataset()')

    diffs = strict_diff(source, rebuilt)
    print(f'- Round trip (read as a signed-in viewer): {"IDENTICAL" if not diffs else f"{len(diffs)} DIFFERENCES"}'
          f' (values, types, optional fields, list order, salon/model/lease order)')
    problems += diffs[:20]

    if meta is not None:
        tbl = {'salons': 'salon.salons', 'rooms': 'salon.rooms', 'room_equipment': 'salon.room_equipment', 'hvac_units': 'salon.hvac_units',
               'removed_beds': 'salon.removed_beds', 'fixtures': 'salon.fixtures', 'doors': 'salon.doors', 'legend_items': 'salon.legend_items',
               'leases': 'salon.leases', 'lease_documents': 'salon.lease_documents', 'lease_actions': 'salon.lease_actions',
               'billbacks': 'salon.billbacks', 'equipment_models': 'salon.equipment_models', 'discrepancies': 'salon.discrepancies',
               'manual_gap_notes': 'salon.manual_gap_notes'}
        natural = {'salons': 'code', 'leases': 'salon_code', 'equipment_models': 'model_key', 'discrepancies': 'id'}
        bad_meta = []
        for t, name in tbl.items():
            want = int(psql(f'select count(*) from {name}').stdout.strip())
            keys = json.loads(psql(f"select coalesce(json_agg({natural.get(t, 'id')}::text), '[]') from {name}").stdout.strip())
            m = meta.get(t, {})
            if len(m) != want or set(m) != set(keys):
                bad_meta.append(f'{t}: {len(m)} meta entries for {want} rows')
            for row in m.values():
                if set(row) != {'version', 'origin', 'updated_by', 'updated_at'}:
                    bad_meta.append(f'{t}: unexpected meta fields {sorted(row)}')
                    break
        fresh = [t for t, m in meta.items() if t in tbl and any(r['version'] != 1 or r['origin'] != 'import' or r['updated_by'] is not None for r in m.values())]
        print(f'- Row metadata: one entry per row in {len(tbl)} tables, fields version/origin/updated_by/updated_at'
              f'{"" if not bad_meta else " MISMATCH " + str(bad_meta)}; freshly loaded rows are version 1, origin import: {"yes" if not fresh else "NO " + str(fresh)}')
        problems += bad_meta + [f'{t}: freshly loaded rows are not version 1 / import' for t in fresh]

    if ids is None:
        problems.append('ids key missing from salon_dataset()')
    else:
        # ids.hvac_units[code][i] must be the row behind SALONS[code].hvac[i] (same tag, same order).
        rows = json.loads(psql("select coalesce(json_object_agg(c, t), '{}') from (select salon_code c, json_agg(json_build_object('id', id, 'tag', tag) order by sort) t "
                               "from salon.hvac_units group by salon_code) x").stdout.strip())
        bad_ids = [c for c, s_ in source['SALONS'].items()
                   if [r['tag'] for r in rows.get(c, [])] != [u['tag'] for u in s_['hvac']] or [r['id'] for r in rows.get(c, [])] != ids['hvac_units'].get(c, [])]
        bad_rooms = [c for c, s_ in source['SALONS'].items() if len(ids.get('rooms', {}).get(c, [])) != len(s_['rooms'])
                     or [len(x) for x in ids.get('room_equipment', {}).get(c, [])] != [len(r_.get('equip', [])) for r_ in s_['rooms']]]
        bed_sn = json.loads(psql("select coalesce(json_object_agg(e.id, e.sn), '{}') from salon.room_equipment e").stdout.strip())
        bad_beds = [c for c, s_ in source['SALONS'].items() for i, r_ in enumerate(s_['rooms'])
                    if [bed_sn.get(b_) for b_ in ids['room_equipment'].get(c, [[]] * len(s_['rooms']))[i]] != [e_['sn'] for e_ in r_.get('equip', [])]]
        bad_fdl = [c for c, s_ in source['SALONS'].items()
                   if len(ids.get('fixtures', {}).get(c, [])) != len(s_['fixtures']) or len(ids.get('doors', {}).get(c, [])) != len(s_['doors'])
                   or len(ids.get('legend_items', {}).get(c, [])) != len(s_['legend'])]
        print(f'- Row ids: ids.fixtures / doors / legend_items have one id per row at every salon: {"yes" if not bad_fdl else "NO " + str(bad_fdl)}')
        problems += [f'ids fixtures/doors/legend mismatch for {c}' for c in bad_fdl]
        print(f'- Row ids: ids.rooms / ids.room_equipment line up with every room and bed (same order, same serials): {"yes" if not bad_rooms and not bad_beds else "NO " + str(bad_rooms + bad_beds)}')
        problems += [f'ids rooms/beds mismatch for {c}' for c in bad_rooms + bad_beds]
        print(f'- Row ids: ids.hvac_units lines up with each salon\'s hvac list (same order, same tags): {"yes" if not bad_ids else "NO " + str(bad_ids)}')
        problems += [f'ids.hvac_units mismatch for {c}' for c in bad_ids]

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


_SRC = json.load(open(DATASET, encoding='utf-8'))
SALON_COUNT = len(_SRC['SALONS'])
FIRST_DISCREPANCY = _SRC['HUB']['discrepancies'][0]['id']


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
        ('viewer', ids['viewer'], 'select count(*) from salon.salons', f'ok:{SALON_COUNT}'),
        ('viewer', ids['viewer'], f"update salon.discrepancies set status = 'pending' where id = '{FIRST_DISCREPANCY}'", 'denied'),
        ('viewer', ids['viewer'], "delete from salon.discrepancies", 'denied'),
        ('viewer', ids['viewer'], "insert into salon.data_gaps values ('KS-LAW', 999, 'x')", 'denied'),
        ('viewer', ids['viewer'], 'truncate salon.rooms', 'denied'),
        ('viewer', ids['viewer'], "select salon.load_dataset('{}'::json)", 'denied'),
        ('viewer', ids['viewer'], f"insert into app.user_roles (user_id, role) values ('{ids['viewer']}', 'hub_admin')", 'denied'),
        ('viewer', ids['viewer'], 'select count(*) from app.user_roles', 'ok:1'),
        ('hub admin', ids['admin'], 'select public.salon_dataset() is not null', 'ok:t'),
        ('anonymous', None, 'select public.hub_my_roles()', 'denied'),
        ('viewer', ids['viewer'], 'select public.hub_my_roles()', 'ok:{salon_viewer}'),
        ('signed in, no role', ids['norole'], 'select public.hub_my_roles()', 'ok:{}'),
        ('expired viewer', ids['expired'], 'select public.hub_my_roles()', 'ok:{}'),
        ('hub admin', ids['admin'], 'select public.hub_my_roles()', 'ok:{hub_admin}'),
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
    return ids['viewer'], failures, ids


def as_role(role, user_id, sql):
    claims = json.dumps({'sub': str(user_id), 'role': role}) if user_id else ''
    return f"begin; set local role {role}; set local request.jwt.claims = '{claims}'; {sql}; commit;"


def editing_tests(ids):
    """Phase 1 foundation: ids, metadata, audit, the write RPC pattern, the loader guard."""
    extra = {k: uuid.uuid4() for k in ('editor_expired', 'viewer_editor')}
    psql('insert into auth.users (id, email) values ' + ', '.join(f"('{v}', '{k}@example.test')" for k, v in extra.items()))
    psql(f"""insert into app.user_roles (user_id, role, expires_at) values
      ('{extra['editor_expired']}', 'salon_editor', now() - interval '1 day'),
      ('{extra['viewer_editor']}', 'salon_viewer', null),
      ('{extra['viewer_editor']}', 'salon_editor', null)""")
    unit_id, version, make = psql("select id, version, make from salon.hvac_units order by salon_code, sort limit 1").stdout.strip().split('|')
    rpc = lambda v, changes: f"select public.salon_update_hvac_unit('{unit_id}', {v}, '{json.dumps(changes)}'::jsonb)"
    failures = 0

    def case(label, who, role, uid, sql, expect_ok=None, expect_err=None):
        nonlocal failures
        p = psql(as_role(role, uid, sql), check=False)
        out = (p.stdout.strip().splitlines() or [''])[-1]
        if expect_err is not None:
            ok = p.returncode != 0 and expect_err in p.stderr
        else:
            ok = p.returncode == 0 and (expect_ok is None or out == expect_ok)
        failures += not ok
        print(f'    {"PASS" if ok else "FAIL"}  {who:26} {label:62} -> {"refused" if p.returncode else out[:40]}')
        if not ok and p.returncode:
            print('          ' + p.stderr.strip().splitlines()[0][:150])
        return out

    def scalar(sql):
        return psql(sql).stdout.strip()

    def scrub_audit(sql):
        # Test clean-up only: the log refuses UPDATE/DELETE/TRUNCATE for every role and even for
        # the owner in replica mode, so the guards are switched off for this one transaction and
        # put back (as ALWAYS triggers). A DBA would never do this in production.
        psql('alter table app.audit_log disable trigger audit_log_no_update_delete, disable trigger audit_log_no_truncate; '
             + sql + '; alter table app.audit_log enable always trigger audit_log_no_update_delete, enable always trigger audit_log_no_truncate')

    print('- Editing foundation tests:')
    print(f'    (unit {unit_id[:8]}.. at version {version}, make "{make}")')
    tables = ['rooms', 'room_equipment', 'hvac_units', 'removed_beds', 'fixtures', 'doors', 'legend_items',
              'lease_documents', 'lease_actions', 'billbacks']
    missing = [t for t in tables if int(scalar(f"select count(*) from salon.{t} where id is null or source_snapshot is null")) != 0]
    unique = [t for t in tables if scalar(f"select count(distinct id) = count(*) from salon.{t}") != 't']
    ok = not missing and not unique
    failures += not ok
    print(f'    {"PASS" if ok else "FAIL"}  every row has a unique id and an import snapshot {missing or unique or ""}')

    case('viewer cannot call the write RPC', 'viewer', 'authenticated', ids['viewer'], rpc(version, {'make': 'X'}), expect_err='Not authorized')
    case('no-role user cannot call it', 'signed in, no role', 'authenticated', ids['norole'], rpc(version, {'make': 'X'}), expect_err='Not authorized')
    case('anonymous cannot call it', 'anonymous', 'anon', None, rpc(version, {'make': 'X'}), expect_err='permission denied')
    case('expired editor is refused', 'expired editor', 'authenticated', extra['editor_expired'], rpc(version, {'make': 'X'}), expect_err='Not authorized')
    case('editor cannot write tables directly', 'editor', 'authenticated', ids['editor'], "update salon.hvac_units set make = 'X'", expect_err='permission denied')
    case('editor cannot touch the audit log', 'editor', 'authenticated', ids['editor'], "delete from app.audit_log", expect_err='permission denied')
    for label, changes, msg in [
        ('tons text', {'tons': 'abc'}, 'tons must be a number'), ('tons negative', {'tons': -1}, 'tons must be a number'),
        ('retired text', {'retired': 'yes'}, 'retired must be true or false'), ('mfg format', {'mfg': '2019-03'}, 'mfg must look like'),
        ('blank tag', {'tag': '  '}, 'tag cannot be blank'), ('number in a text field', {'make': 5}, 'make must be text')]:
        case(f'validation: {label} refused', 'editor', 'authenticated', ids['editor'], rpc(version, changes), expect_err=msg)
    case('validation: blank tons and "Mar 2019" accepted', 'editor', 'authenticated', ids['editor'],
         "select public.salon_update_hvac_unit('%s', %s, '{\"tons\":\"\",\"mfg\":\"Mar 2019\"}'::jsonb)->>'version'" % (unit_id, version), expect_ok='2')
    scalar(f"update salon.hvac_units set version = 1, origin = 'import', make = '{make}', mfg = (source_snapshot ->> 'mfg'), tons = (source_snapshot -> 'tons')::json where id = '{unit_id}'")
    scrub_audit("truncate app.audit_log")
    case('field outside the whitelist is refused', 'editor', 'authenticated', ids['editor'], rpc(version, {'age': 3}), expect_err='cannot be edited')
    case('empty change is refused', 'editor', 'authenticated', ids['editor'], rpc(version, {}), expect_err='No changes given')
    case('unknown id is SL404', 'editor', 'authenticated', ids['editor'], f"select public.salon_update_hvac_unit('{uuid.uuid4()}', 1, '{{\"make\":\"X\"}}'::jsonb)", expect_err='no longer exists')
    case('editor edits a unit (version 1 -> 2)', 'editor', 'authenticated', ids['editor'], rpc(version, {'make': 'Edited Make', 'tons': 4.5}) .replace('select ', "select (") + ")->>'version'", expect_ok='2')
    case('stale version is a conflict', 'editor', 'authenticated', ids['editor'], rpc(version, {'make': 'Other'}), expect_err='Someone else changed this')
    case('second edit with the new version works', 'admin', 'authenticated', ids['admin'], rpc(2, {'retired': True}).replace('select ', "select (") + ")->>'version'", expect_ok='3')
    case('editor+viewer combined role works', 'viewer and editor', 'authenticated', extra['viewer_editor'], rpc(3, {'model': 'Edited Model'}).replace('select ', "select (") + ")->>'version'", expect_ok='4')

    # QA: an end user setting the old audit-skip / batch GUCs must still be audited under their own id.
    before_n = int(scalar("select count(*) from app.audit_log"))
    case('GUC forgery: editor sets bulk_load and batch_id, edit still audited', 'editor', 'authenticated', ids['editor'],
         "select set_config('salon.bulk_load','on',true), set_config('salon.batch_id','%s',true); %s" % (uuid.uuid4(), rpc(4, {'sn': 'FORGED'}).replace('select ', "select (") + ")->>'version'"), expect_ok='5')
    forged = scalar(f"select count(*) from app.audit_log where user_id = '{ids['editor']}' and batch_id is null and (after ->> 'sn') = 'FORGED'")
    ok = int(scalar("select count(*) from app.audit_log")) == before_n + 1 and forged == '1'
    failures += not ok
    print(f'    {"PASS" if ok else "FAIL"}  forged GUCs wrote an audit row under the editor, with no batch id')
    scalar(f"update salon.hvac_units set sn = (source_snapshot ->> 'sn'), version = 4 where id = '{unit_id}'")
    scrub_audit("delete from app.audit_log where (after ->> 'sn') = 'FORGED'")
    audit = scalar(f"select count(*) from app.audit_log where table_name = 'hvac_units' and row_id = '{unit_id}' and action = 'update' and user_id is not null")
    ok = audit == '3'
    failures += not ok
    print(f'    {"PASS" if ok else "FAIL"}  three successful edits wrote three audit rows with the user ({audit})')
    first = scalar(f"select before ->> 'make' || ' -> ' || (after ->> 'make') from app.audit_log where row_id = '{unit_id}' order by id limit 1")
    ok = first == f'{make} -> Edited Make'
    failures += not ok
    print(f'    {"PASS" if ok else "FAIL"}  audit row keeps before and after values ({first})')
    snap = scalar(f"select (source_snapshot ->> 'make') = '{make}' and origin = 'manual' and version = 4 from salon.hvac_units where id = '{unit_id}'")
    failures += snap != 't'
    print(f'    {"PASS" if snap == "t" else "FAIL"}  import snapshot is kept; the row is now origin manual at version 4')
    out = psql(as_user(ids['viewer'], 'select public.salon_dataset()')).stdout
    m = json.loads(out[out.index('{'):])['meta']['hvac_units'][unit_id]
    ok = m['version'] == 4 and m['origin'] == 'manual' and m['updated_by'] == str(ids['editor']) and m['updated_at']
    failures += not ok
    print(f'    {"PASS" if ok else "FAIL"}  salon_dataset() meta shows the edit: version 4, origin manual, last edited by the user ({m["version"]}, {m["origin"]})')
    # Eight editors save the same unit at the same version at once: exactly one wins, seven get SL409.
    race_id, race_v = scalar("select id, version from salon.hvac_units where id <> '%s' order by salon_code, sort limit 1" % unit_id).split('|')
    procs = []
    for i in range(8):
        sql = as_role('authenticated', ids['editor'], "select public.salon_update_hvac_unit('%s', %s, '{\"sn\":\"RACE-%d\"}'::jsonb)->>'version'" % (race_id, race_v, i))
        procs.append(subprocess.Popen([pg_bin('psql'), '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-h', SOCK, '-U', 'postgres', '-d', DB, '-c', sql],
                                      text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE))
    results = [(p_.communicate(), p_.returncode) for p_ in procs]
    won = sum(1 for (_, _), rc in results if rc == 0)
    conflicts = sum(1 for (_, err), rc in results if rc != 0 and 'Someone else changed this' in err)
    final = scalar(f"select version from salon.hvac_units where id = '{race_id}'")
    ok = won == 1 and conflicts == 7 and final == str(int(race_v) + 1)
    failures += not ok
    print(f'    {"PASS" if ok else "FAIL"}  8 simultaneous edits of one unit: {won} won, {conflicts} told "Someone else changed this", version {race_v} -> {final}')
    scalar(f"update salon.hvac_units set sn = (source_snapshot ->> 'sn'), version = {race_v}, origin = 'import', updated_by = null, updated_at = null where id = '{race_id}'")

    # Salon header and TV sizes: public.salon_update_salon (same pattern as the HVAC function).
    code, sv, tv0 = scalar("select code, version, tv::jsonb::text from salon.salons order by sort limit 1").split('|', 2)
    srpc = lambda v, changes, c=None: f"select public.salon_update_salon('{c or code}', {v}, '{json.dumps(changes)}'::jsonb)"
    for who, role, uid, label in [('viewer', 'authenticated', ids['viewer'], 'viewer'), ('signed in, no role', 'authenticated', ids['norole'], 'no-role user'),
                                  ('expired editor', 'authenticated', extra['editor_expired'], 'expired editor')]:
        case(f'salon edit: {label} refused', who, role, uid, srpc(sv, {'phone': '555-0100'}), expect_err='Not authorized')
    case('salon edit: anonymous refused', 'anonymous', 'anon', None, srpc(sv, {'phone': '555-0100'}), expect_err='permission denied')
    case('salon edit: editor cannot write the table directly', 'editor', 'authenticated', ids['editor'], "update salon.salons set phone = 'x'", expect_err='permission denied')
    for label, changes, msg in [
        ('phone with too few digits', {'phone': '12345'}, 'phone must have at least 7 digits'), ('sqft not a number', {'sqft': '2.5k'}, 'sqft must be a whole number'),
        ('sqft leading zero', {'sqft': '02,800'}, 'sqft must be a whole number'), ('tv size without inch mark', {'tv_counter': '55'}, 'tv_counter must be a size like 55'),
        ('tv lobby text', {'tv_lobby': 'big'}, 'tv_lobby must be a size like 55'), ('blank brand code', {'brand_code': ' '}, 'brand_code cannot be blank'),
        ('blank sheet', {'sheet': ''}, 'sheet cannot be blank'), ('number in a text field', {'address': 5}, 'address must be text'),
        ('address too long', {'address': 'x' * 201}, 'address is too long'), ('line break in a note', {'removed_note': 'a\nb'}, 'cannot contain line breaks'),
        ('name is not editable', {'name': 'X'}, 'cannot be edited'), ('state is not editable', {'state': 'X'}, 'cannot be edited'), ('empty change', {}, 'No changes given')]:
        case(f'salon edit validation: {label} refused', 'editor', 'authenticated', ids['editor'], srpc(sv, changes), expect_err=msg)
    case('salon edit: unknown salon is SL404', 'editor', 'authenticated', ids['editor'], srpc(1, {'phone': '555-0100'}, 'ZZ-NOPE'), expect_err='no longer exists')
    keys = scalar(f"select tv::jsonb from salon.salons where code = '{code}'")
    out = case('salon edit: TV size, blank sqft, note saved (1 -> 2)', 'editor', 'authenticated', ids['editor'],
               srpc(sv, {'tv_counter': '55"', 'sqft': '', 'removed_note': ' moved to storage ', 'phone': '(402) 555-0100'}).replace('select ', 'select (') + ")::text", expect_ok=None)
    reply = json.loads(out) if out.startswith('{') else {}
    ok = set(reply) == {'code', 'version', 'updated_at'} and reply.get('version') == 2
    failures += not ok
    print(f'    {"PASS" if ok else "FAIL"}  salon edit reply holds only code, version, updated_at ({sorted(reply)})')
    row = json.loads(scalar(f"select json_build_object('tv', tv, 'keys', (select array_agg(k) from json_object_keys(tv) k), 'sqft', sqft, 'note', removed_note, 'origin', origin, 'v', version, 'by', updated_by) from salon.salons where code = '{code}'"))
    old_tv = json.loads(tv0)
    ok = (row['keys'] == ['counter', 'lobby', 'note'] and row['tv']['counter'] == '55"' and row['tv']['lobby'] == old_tv.get('lobby', '')
          and row['tv']['note'] == old_tv.get('note', '') and row['sqft'] is None and row['note'] == 'moved to storage' and row['origin'] == 'manual'
          and row['v'] == 2 and row['by'] == str(ids['editor']))
    failures += not ok
    print(f'    {"PASS" if ok else "FAIL"}  tv keeps its shape (counter, lobby, note) and untouched TV values; blank sqft stored as null; text trimmed; origin manual')
    case('salon edit: stale version is a conflict', 'editor', 'authenticated', ids['editor'], srpc(sv, {'phone': '555-0199'}), expect_err='Someone else changed this')
    case('salon edit: only a TV note changes the note and nothing else of tv', 'editor', 'authenticated', ids['editor'],
         srpc(2, {'tv_note': 'wall mount'}).replace('select ', 'select (') + ")->>'version'", expect_ok='3')
    tv_after = json.loads(scalar(f"select tv from salon.salons where code = '{code}'"))
    ok = tv_after == {'counter': '55"', 'lobby': old_tv.get('lobby', ''), 'note': 'wall mount'}
    failures += not ok
    print(f'    {"PASS" if ok else "FAIL"}  a TV note edit leaves counter and lobby as they were ({tv_after})')
    audit_n = scalar(f"select count(*) from app.audit_log where table_name = 'salons' and row_id = '{code}' and action = 'update' and user_id = '{ids['editor']}'")
    ok = audit_n == '2'
    failures += not ok
    print(f'    {"PASS" if ok else "FAIL"}  two salon edits wrote two audit rows with the editor id ({audit_n})')
    procs = []
    for i in range(8):
        sql = as_role('authenticated', ids['editor'], f"select public.salon_update_salon('{code}', 3, '{{\"address\":\"{i} Race St\"}}'::jsonb)->>'version'")
        procs.append(subprocess.Popen([pg_bin('psql'), '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-h', SOCK, '-U', 'postgres', '-d', DB, '-c', sql],
                                      text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE))
    results = [(p_.communicate(), p_.returncode) for p_ in procs]
    won = sum(1 for (_, _), rc in results if rc == 0)
    conflicts = sum(1 for (_, err), rc in results if rc != 0 and 'Someone else changed this' in err)
    ok = won == 1 and conflicts == 7 and scalar(f"select version from salon.salons where code = '{code}'") == '4'
    failures += not ok
    print(f'    {"PASS" if ok else "FAIL"}  8 simultaneous salon edits: {won} won, {conflicts} told "Someone else changed this"')
    case('salon edit: an edited salon blocks an unforced load', 'service role', 'service_role', None, "select salon.load_dataset('{}'::json)", expect_err='refusing to overwrite')

    # Display names for 'Last edited by' (names only; no email; no write grants).
    scalar(f"insert into app.profiles (user_id, display_name) values ('{ids['editor']}', 'Edie Editor'), ('{ids['viewer']}', 'Vic Viewer')")
    case('display names: viewer reads names', 'viewer', 'authenticated', ids['viewer'], "select public.hub_display_names() ->> '%s'" % ids['editor'], expect_ok='Edie Editor')
    case('display names: result holds names only', 'viewer', 'authenticated', ids['viewer'], "select count(*) from json_each_text(public.hub_display_names()) where value like '%@%'", expect_ok='0')
    case('display names: no-role user refused', 'signed in, no role', 'authenticated', ids['norole'], 'select public.hub_display_names()', expect_err='Not authorized')
    case('display names: expired viewer refused', 'expired viewer', 'authenticated', ids['expired'], 'select public.hub_display_names()', expect_err='Not authorized')
    case('display names: anonymous refused', 'anonymous', 'anon', None, 'select public.hub_display_names()', expect_err='permission denied')
    case('display names: viewer cannot write profiles', 'viewer', 'authenticated', ids['viewer'], "update app.profiles set display_name = 'x'", expect_err='permission denied')
    case('display names: editor cannot insert profiles', 'editor', 'authenticated', ids['editor'], "insert into app.profiles values (gen_random_uuid(), 'x')", expect_err='permission denied')
    case('display names: no-role user reads no profile rows', 'signed in, no role', 'authenticated', ids['norole'], 'select count(*) from app.profiles', expect_ok='0')
    case('display names: blank name refused by the table', 'service role', 'service_role', None, "insert into app.profiles values ('%s', '  ')" % ids['admin'], expect_err='violates check constraint')
    # ---- History and restore (spec 8.5) -----------------------------------------------
    def call(uid, sql, role='authenticated'):
        p_ = psql(as_role(role, uid, sql), check=False)
        return p_.returncode, p_.stdout.strip().splitlines()[-1] if p_.stdout.strip() else '', p_.stderr

    def jcall(uid, sql, role='authenticated'):
        p_ = psql(as_role(role, uid, sql), check=False)
        assert p_.returncode == 0, p_.stderr
        text = p_.stdout
        start = min(i for i in (text.find('{'), text.find('[')) if i >= 0)
        return json.JSONDecoder().raw_decode(text[start:])[0]

    def check(ok, label):
        nonlocal failures
        failures += not ok
        print(f'    {"PASS" if ok else "FAIL"}  {label}')

    H = extra['viewer_editor']  # can read history (editor + viewer)
    # The log is append-only for every role.
    for stmt in ["update app.audit_log set action = 'insert'", "delete from app.audit_log", "truncate app.audit_log"]:
        case(f'audit log is append-only: {stmt.split()[0]} refused for service_role', 'service role', 'service_role', None, stmt, expect_err='permission denied')
        p_ = psql(stmt, check=False)
        check(p_.returncode != 0 and 'append-only' in p_.stderr, f'audit log: {stmt.split()[0]} refused even for the database owner (trigger)')
    # Nobody without editor + viewer can read history or call the restore functions.
    t3 = psql("select id || '|' || version || '|' || make || '|' || salon_code || '|' || sort || '|' || tag from salon.hvac_units where id not in ('%s', '%s') order by salon_code, sort limit 1" % (unit_id, race_id)).stdout.strip()
    uid3, v3, make3, sal3, sort3, tag3 = t3.split('|')
    hist = lambda t, i: f"select public.salon_history('{t}', '{i}')"
    for who, role, uid, label in [('viewer', 'authenticated', ids['viewer'], 'viewer'), ('signed in, no role', 'authenticated', ids['norole'], 'no-role user'),
                                  ('expired editor', 'authenticated', extra['editor_expired'], 'expired editor'), ('editor only (no viewer role)', 'authenticated', ids['editor'], 'editor without viewer role')]:
        case(f'history: {label} refused', who, role, uid, hist('hvac_units', uid3), expect_err='Not authorized')
        case(f'removed records: {label} refused', who, role, uid, f"select public.salon_removed_records('hvac_units', '{sal3}')", expect_err='Not authorized')
    case('history: anonymous refused', 'anonymous', 'anon', None, hist('hvac_units', uid3), expect_err='permission denied')
    for fn, args in [('salon_restore_value', f"'hvac_units', '{uid3}', 1, 'make', 1"), ('salon_revert_to_source', f"'hvac_units', '{uid3}', 1, 'make'"),
                     ('salon_restore_row', "'hvac_units', 1"), ('salon_add_hvac_unit', f"'{sal3}', '{{\"tag\":\"Z\"}}'::jsonb"), ('salon_remove_hvac_unit', f"'{uid3}', 1")]:
        case(f'{fn}: viewer refused', 'viewer', 'authenticated', ids['viewer'], f'select public.{fn}({args})', expect_err='Not authorized')
        case(f'{fn}: anonymous refused', 'anonymous', 'anon', None, f'select public.{fn}({args})', expect_err='permission denied')
    case('history: table outside the allow-list refused', 'viewer and editor', 'authenticated', H, hist('audit_log', '1'), expect_err='History is not available')
    case('history: editors cannot read the log table directly', 'editor', 'authenticated', ids['editor'], 'select count(*) from app.audit_log', expect_ok='0')

    # Edit twice, restore, revert.
    e1 = jcall(ids['editor'], f"select public.salon_update_hvac_unit('{uid3}', {v3}, '{{\"make\":\"Alpha\",\"mfg\":\"Mar 2019\"}}'::jsonb)")
    e2 = jcall(ids['editor'], f"select public.salon_update_hvac_unit('{uid3}', {e1['version']}, '{{\"make\":\"Beta\"}}'::jsonb)")
    h = jcall(H, hist('hvac_units', uid3))
    cols = [[c['column'] for c in x['changes']] for x in h['entries']]
    check(len(h['entries']) == 2 and cols == [['make'], ['make', 'mfg']] and h['entries'][0]['source'] == 'edit' and h['entries'][0]['by'] == 'Edie Editor',
          f'history: newest first, who (display name), changed fields only ({cols})')
    check('source_snapshot' not in json.dumps(h['entries']) and '@' not in json.dumps(h['entries']), 'history: no source_snapshot and no email in the reply')
    check(h['source'] is not None and h['source']['make'] == make3, 'history: reply carries the imported (source) values')
    newest = h['entries'][0]
    case('restore: stale expected version is a conflict', 'editor', 'authenticated', ids['editor'], f"select public.salon_restore_value('hvac_units', '{uid3}', {e1['version']}, 'make', {newest['id']})", expect_err='Someone else changed this')
    r1 = jcall(ids['editor'], f"select public.salon_restore_value('hvac_units', '{uid3}', {e2['version']}, 'make', {newest['id']})")
    now_make = scalar(f"select make from salon.hvac_units where id = '{uid3}'")
    check(now_make == 'Alpha' and r1['version'] == int(v3) + 3 and set(r1) == {'id', 'version', 'updated_at'},
          f'restore: value is back ("{now_make}"), version {v3} -> {r1["version"]}, reply holds only id/version/updated_at')
    h = jcall(H, hist('hvac_units', uid3))
    check(len(h['entries']) == 3 and h['entries'][0]['source'] == 'restore' and h['entries'][1]['source'] == 'edit', 'history: the restore is its own entry marked as a restore; history only grew')
    case('restore: value already in place is refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_restore_value('hvac_units', '{uid3}', {r1['version']}, 'make', {newest['id']})", expect_err='already in place')
    case('restore: field not in that entry is refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_restore_value('hvac_units', '{uid3}', {r1['version']}, 'age', {newest['id']})", expect_err='no earlier value')
    case('restore: entry of another record is refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_restore_value('hvac_units', '{unit_id}', 1, 'make', {newest['id']})", expect_err='does not exist')
    # Validation is re-applied: an old entry holding a value the rules refuse cannot be restored.
    scalar(f"insert into app.audit_log (user_id, table_name, row_id, action, before, after) select '{ids['editor']}', 'hvac_units', '{uid3}', 'update', "
           f"to_jsonb(u) || '{{\"mfg\":\"garbage\"}}'::jsonb, to_jsonb(u) from salon.hvac_units u where u.id = '{uid3}'")
    bad_id = scalar("select max(id) from app.audit_log")
    case('restore: validation re-applied (old value the rules refuse)', 'editor', 'authenticated', ids['editor'], f"select public.salon_restore_value('hvac_units', '{uid3}', {r1['version']}, 'mfg', {bad_id})", expect_err='mfg must look like')
    scrub_audit(f"delete from app.audit_log where id = {bad_id}")
    rv = jcall(ids['editor'], f"select public.salon_revert_to_source('hvac_units', '{uid3}', {r1['version']}, 'make')")
    check(scalar(f"select make from salon.hvac_units where id = '{uid3}'") == make3, f'revert to source: imported value "{make3}" is back (version {rv["version"]})')
    case('revert to source: already the imported value is refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_revert_to_source('hvac_units', '{uid3}', {rv['version']}, 'make')", expect_err='already in place')
    kinds = scalar(f"select string_agg(kind, ',' order by id) from app.audit_log where table_name = 'hvac_units' and row_id = '{uid3}'")
    check(kinds == 'edit,edit,restore,revert', f'audit rows carry the kind: {kinds}')
    check(scalar(f"select restored_from = {newest['id']} from app.audit_log where table_name = 'hvac_units' and row_id = '{uid3}' and kind = 'restore'") == 't', 'audit row of a restore points at the entry it restored from')
    # A user cannot label their own edit as a restore by setting the (signed) setting themselves.
    forged = '{"kind":"restore","ref":1,"tx":"1","sig":"abc"}'
    cur_v = scalar(f"select version from salon.hvac_units where id = '{uid3}'")
    call(ids['editor'], f"select set_config('salon.change', '{forged}', true), public.salon_update_hvac_unit('{uid3}', {cur_v}, '{{\"sn\":\"LABEL-FORGE\"}}'::jsonb)")
    check(scalar(f"select kind from app.audit_log where table_name = 'hvac_units' and row_id = '{uid3}' order by id desc limit 1") == 'edit', 'forged kind setting is ignored: the edit is still recorded as an edit')
    # Salon (tv) history and restore keep the tv shape.
    sh = jcall(H, hist('salons', code))
    tv_entry = next(x for x in sh['entries'] if any(c['column'] == 'tv_note' for c in x['changes']))
    sver = scalar(f"select version from salon.salons where code = '{code}'")
    jcall(ids['editor'], f"select public.salon_restore_value('salons', '{code}', {sver}, 'tv_note', {tv_entry['id']})")
    tv_now = json.loads(scalar(f"select tv from salon.salons where code = '{code}'"))
    check(list(tv_now) == ['counter', 'lobby', 'note'] and tv_now['note'] == old_tv.get('note', ''), f'salon history: tv_note restored, tv keeps its shape ({tv_now})')

    # Add, remove, bring back.
    case('add: duplicate tag at the salon refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_add_hvac_unit('{sal3}', jsonb_build_object('tag', '{tag3}'))", expect_err='already used')
    case('add: blank tag refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_add_hvac_unit('{sal3}', '{{\"tag\":\"  \"}}'::jsonb)", expect_err='tag cannot be blank')
    case('add: bad tons refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_add_hvac_unit('{sal3}', '{{\"tag\":\"N-0\",\"tons\":\"x\"}}'::jsonb)", expect_err='tons must be a number')
    case('add: field outside the list refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_add_hvac_unit('{sal3}', '{{\"tag\":\"N-0\",\"age\":3}}'::jsonb)", expect_err='cannot be set on a new unit')
    case('add: unknown salon is SL404', 'editor', 'authenticated', ids['editor'], "select public.salon_add_hvac_unit('ZZ-NOPE', '{\"tag\":\"N-0\"}'::jsonb)", expect_err='no longer exists')
    max_sort = int(scalar(f"select max(sort) from salon.hvac_units where salon_code = '{sal3}'"))
    a1 = jcall(ids['editor'], f"select public.salon_add_hvac_unit('{sal3}', '{{\"tag\":\"NEW-1\",\"pos\":\"Roof N\",\"tons\":3.5,\"mfg\":\"Jan 2024\"}}'::jsonb)")
    row = json.loads(scalar(f"select json_build_object('sort', sort, 'origin', origin, 'v', version, 'by', updated_by, 'snap', source_snapshot is null) from salon.hvac_units where id = '{a1['id']}'"))
    check(set(a1) == {'id', 'version', 'updated_at'} and row['origin'] == 'manual' and row['v'] == 1 and row['sort'] == max_sort + 1 and row['by'] == str(ids['editor']) and row['snap'],
          f'add: origin manual, version 1, appended at position {row["sort"]}, no imported original, reply keys {sorted(a1)}')
    check(scalar(f"select count(*) from app.audit_log where table_name = 'hvac_units' and row_id = '{a1['id']}' and action = 'insert' and user_id = '{ids['editor']}'") == '1', 'add: audited as an insert by the editor')
    out = jcall(ids['viewer'], 'select public.salon_dataset()')
    mine = [u for u in out['SALONS'][sal3]['hvac'] if u['tag'] == 'NEW-1']
    check(len(mine) == 1 and mine[0]['age'] is None and mine[0]['tons'] == 3.5 and out['ids']['hvac_units'][sal3][-1] == a1['id'] and a1['id'] in out['meta']['hvac_units'],
          'add: the new unit shows in the dataset (page shape, ids and meta line up)')
    # Eight people add at once: all succeed, positions are distinct.
    procs = []
    for i in range(8):
        sql = as_role('authenticated', ids['editor'], f"select public.salon_add_hvac_unit('{sal3}', '{{\"tag\":\"PAR-{i}\"}}'::jsonb)->>'id'")
        procs.append(subprocess.Popen([pg_bin('psql'), '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-h', SOCK, '-U', 'postgres', '-d', DB, '-c', sql], text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE))
    res_ = [(q.communicate(), q.returncode) for q in procs]
    sorts = scalar(f"select count(distinct sort) = count(*) from salon.hvac_units where salon_code = '{sal3}' and tag like 'PAR-%'")
    check(all(rc == 0 for _, rc in res_) and sorts == 't' and scalar(f"select count(*) from salon.hvac_units where salon_code = '{sal3}' and tag like 'PAR-%'") == '8', '8 simultaneous adds: all saved, 8 distinct positions')
    # Remove one (keeps the full before-image), restore it with the same id and position.
    tgt = scalar(f"select id || '|' || version || '|' || sort || '|' || tag from salon.hvac_units where salon_code = '{sal3}' and tag = 'PAR-3'")
    tid, tver, tsort, ttag = tgt.split('|')
    case('remove: stale version is a conflict', 'editor', 'authenticated', ids['editor'], f"select public.salon_remove_hvac_unit('{tid}', {int(tver) + 5})", expect_err='Someone else changed this')
    case('remove: unknown unit is SL404', 'editor', 'authenticated', ids['editor'], f"select public.salon_remove_hvac_unit('{uuid.uuid4()}', 1)", expect_err='no longer exists')
    rm = jcall(ids['editor'], f"select public.salon_remove_hvac_unit('{tid}', {tver})")
    check(rm == {'id': tid, 'removed': True} and scalar(f"select count(*) from salon.hvac_units where id = '{tid}'") == '0', 'remove: the unit is gone from the dataset table')
    full = json.loads(scalar(f"select before from app.audit_log where table_name = 'hvac_units' and row_id = '{tid}' and action = 'delete'"))
    check(full['tag'] == ttag and full['sort'] == int(tsort) and 'source_snapshot' in full, 'remove: the audit log keeps the full before-image (id, position, fields, imported original)')
    rl = jcall(H, f"select public.salon_removed_records('hvac_units', '{sal3}')")
    check(len(rl) == 1 and rl[0]['row_id'] == tid and ttag in rl[0]['label'], f'removed records: listed with a label ({rl[0]["label"] if rl else ""})')
    hd = jcall(H, hist('hvac_units', tid))
    check(any(x['action'] == 'delete' and len(x['changes']) >= 10 for x in hd['entries']), 'history of a removed record still shows the removal')
    # A unit added after the removal must not take the removed position, even when the removed unit was the last one.
    last = scalar(f"select id || '|' || version || '|' || sort from salon.hvac_units where salon_code = '{sal3}' order by sort desc limit 1")
    lid, lver, lsort = last.split('|')
    jcall(ids['editor'], f"select public.salon_remove_hvac_unit('{lid}', {lver})")
    a2 = jcall(ids['editor'], f"select public.salon_add_hvac_unit('{sal3}', '{{\"tag\":\"AFTER-LAST\"}}'::jsonb)")
    check(int(scalar(f"select sort from salon.hvac_units where id = '{a2['id']}'")) > int(lsort), 'add after removing the last unit does not reuse its position')
    aud = scalar(f"select id from app.audit_log where table_name = 'hvac_units' and row_id = '{tid}' and action = 'delete'")
    case('restore record: viewer refused', 'viewer', 'authenticated', ids['viewer'], f"select public.salon_restore_row('hvac_units', {aud})", expect_err='Not authorized')
    case('restore record: an update entry is not a removed record', 'editor', 'authenticated', ids['editor'], f"select public.salon_restore_row('hvac_units', {newest['id']})", expect_err='not a removed record')
    rr = jcall(ids['editor'], f"select public.salon_restore_row('hvac_units', {aud})")
    back = json.loads(scalar(f"select json_build_object('id', id, 'sort', sort, 'tag', tag, 'v', version, 'origin', origin, 'snap', source_snapshot is not null) from salon.hvac_units where id = '{tid}'"))
    check(back['id'] == tid and back['sort'] == int(tsort) and back['tag'] == ttag and back['v'] == int(tver) + 1 and back['snap'] == (full.get('source_snapshot') is not None) and set(rr) == {'id', 'version', 'updated_at'},
          f'restore record: same id, same position {tsort}, version {tver} -> {back["v"]}')
    # An imported unit keeps its imported original through remove + restore, so 'Revert to source' still works.
    iv = scalar(f"select version from salon.hvac_units where id = '{uid3}'")
    jcall(ids['editor'], f"select public.salon_remove_hvac_unit('{uid3}', {iv})")
    aud3 = scalar(f"select max(id) from app.audit_log where table_name = 'hvac_units' and row_id = '{uid3}' and action = 'delete'")
    jcall(ids['editor'], f"select public.salon_restore_row('hvac_units', {aud3})")
    pos3 = scalar(f"select sort from salon.hvac_units where id = '{uid3}'")
    iv2 = scalar(f"select version from salon.hvac_units where id = '{uid3}'")
    jcall(ids['editor'], f"select public.salon_update_hvac_unit('{uid3}', {iv2}, '{{\"make\":\"After restore\"}}'::jsonb)")
    jcall(ids['editor'], f"select public.salon_revert_to_source('hvac_units', '{uid3}', {int(iv2) + 1}, 'make')")
    check(pos3 == sort3 and scalar(f"select make from salon.hvac_units where id = '{uid3}'") == make3,
          f'restore record: an imported unit comes back at position {pos3} with its imported original, so Revert to source still works')
    case('restore record: a second restore is refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_restore_row('hvac_units', {aud})", expect_err='already back')
    check(scalar(f"select kind || ',' || restored_from from app.audit_log where table_name = 'hvac_units' and row_id = '{tid}' and action = 'insert' order by id desc limit 1") == f'restore,{aud}', 'restore record: audited as a restore pointing at the removal')
    rl = jcall(H, f"select public.salon_removed_records('hvac_units', '{sal3}')")
    check(all(x['row_id'] != tid for x in rl), 'removed records: a restored record no longer appears')

    # ---- 2c-2b: limits, tag uniqueness, empty salon, owner hardening ---------------------------
    p_ = psql("set session_replication_role = replica; delete from app.audit_log", check=False)
    check(p_.returncode != 0 and 'append-only' in p_.stderr, 'audit log: the owner cannot skip the guard with session_replication_role = replica')
    p_ = psql("set session_replication_role = replica; truncate app.audit_log", check=False)
    check(p_.returncode != 0 and 'append-only' in p_.stderr, 'audit log: nor truncate it that way')
    uid_l = uid3
    cur_l = scalar(f"select version from salon.hvac_units where id = '{uid_l}'")
    for label, changes, msg in [
        ('tag over 40', {'tag': 'T' * 41}, 'tag is too long (at most 40 characters)'), ('make over 60', {'make': 'm' * 61}, 'make is too long (at most 60 characters)'),
        ('location over 200', {'location_note': 'w' * 201}, 'location_note is too long (at most 200 characters)'), ('5000-char tag', {'tag': 'T' * 5000}, 'is too long'),
        ('100000-char make', {'make': 'm' * 100000}, 'is too long'), ('line break in model', {'model': 'a\nb'}, 'cannot contain line breaks'),
        ('tab in sn', {'sn': 'a\tb'}, 'cannot contain line breaks'), ('tons over 1000', {'tons': 1001}, 'tons must be at most 1000')]:
        case(f'hvac limits: {label} refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_update_hvac_unit('{uid_l}', {cur_l}, '{json.dumps(changes)}'::jsonb)", expect_err=msg)
    case('hvac limits: add with a 5000-char tag refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_add_hvac_unit('{sal3}', '{json.dumps({'tag': 'T' * 5000})}'::jsonb)", expect_err='is too long')
    case('hvac limits: values at the limit are accepted', 'editor', 'authenticated', ids['editor'],
         f"select (public.salon_update_hvac_unit('{uid_l}', {cur_l}, '{json.dumps({'make': 'm' * 60, 'location_note': 'w' * 200, 'tons': 1000})}'::jsonb)->>'version')::int > 0", expect_ok='t')
    scalar(f"update salon.hvac_units set make = (source_snapshot ->> 'make'), location_note = (source_snapshot ->> 'location_note'), tons = (source_snapshot -> 'tons')::json, version = {cur_l}, origin = 'import' where id = '{uid_l}'")
    # Tag uniqueness ignores case and surrounding spaces, on add and on edit.
    other = scalar(f"select tag from salon.hvac_units where salon_code = '{sal3}' and id <> '{uid_l}' order by sort limit 1")
    case('tag unique: add with the same tag in another case refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_add_hvac_unit('{sal3}', jsonb_build_object('tag', ' {other.lower()}  '))", expect_err='already used')
    case('tag unique: renaming a unit to another unit\'s tag (other case) refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_update_hvac_unit('{uid_l}', {cur_l}, jsonb_build_object('tag', '{other.upper()}'))", expect_err='already used')
    case('tag unique: keeping or re-saving its own tag is fine', 'editor', 'authenticated', ids['editor'], f"select (public.salon_update_hvac_unit('{uid_l}', {cur_l}, jsonb_build_object('tag', upper('{tag3}'))))->>'version'", expect_ok=str(int(cur_l) + 1))
    scalar(f"update salon.hvac_units set tag = '{tag3}', version = {cur_l}, origin = 'import' where id = '{uid_l}'")
    # A salon with no HVAC units at all: everything removed can be listed and restored, and a unit can be added.
    empty_sal = scalar("select code from salon.salons where code not in (select salon_code from salon.hvac_units) order by sort limit 1")
    if not empty_sal:
        empty_sal = scalar("select salon_code from salon.hvac_units group by salon_code order by count(*) limit 1")
    rows_e = [r.split('|') for r in scalar(f"select string_agg(id || '|' || version || '|' || sort, E'\\n' order by sort) from salon.hvac_units where salon_code = '{empty_sal}'").splitlines() if r]
    for rid, rver, _ in rows_e:
        jcall(ids['editor'], f"select public.salon_remove_hvac_unit('{rid}', {rver})")
    check(scalar(f"select count(*) from salon.hvac_units where salon_code = '{empty_sal}'") == '0', f'empty salon: every unit of {empty_sal} removed ({len(rows_e)})')
    rl = jcall(H, f"select public.salon_removed_records('hvac_units', '{empty_sal}')")
    check(len(rl) == len(rows_e), f'empty salon: all {len(rl)} removed units are listed')
    ae = jcall(ids['editor'], f"select public.salon_add_hvac_unit('{empty_sal}', '{{\"tag\":\"EMPTY-NEW\"}}'::jsonb)")
    check(ae['version'] == 1, 'empty salon: a unit can be added')
    jcall(ids['editor'], f"select public.salon_remove_hvac_unit('{ae['id']}', 1)")
    for r_ in jcall(H, f"select public.salon_removed_records('hvac_units', '{empty_sal}')"):
        jcall(ids['editor'], f"select public.salon_restore_row('hvac_units', {r_['audit_id']})")
    back_sorts = [int(x) for x in scalar(f"select string_agg(sort::text, ',' order by sort) from salon.hvac_units where salon_code = '{empty_sal}'").split(',')]
    check(back_sorts == sorted([int(x[2]) for x in rows_e] + [max([int(x[2]) for x in rows_e] or [0]) + 1]) or back_sorts[:len(rows_e)] == sorted(int(x[2]) for x in rows_e),
          f'empty salon: everything removed is back at its old position(s) {back_sorts}')

    # ---- 2c-3: restoring a removed unit must not duplicate a tag; Equipment (beds) --------------
    ux = scalar(f"select id || '|' || version || '|' || tag from salon.hvac_units where salon_code = '{sal3}' order by sort limit 1 offset 1")
    xid, xver, xtag = ux.split('|')
    jcall(ids['editor'], f"select public.salon_remove_hvac_unit('{xid}', {xver})")
    dup = jcall(ids['editor'], f"select public.salon_add_hvac_unit('{sal3}', jsonb_build_object('tag', '{xtag}'))")
    check(bool(dup['id']), 'tag reuse: a new unit may take the tag of a removed one')
    jcall(ids['editor'], f"select public.salon_remove_hvac_unit('{dup['id']}', 1)")
    aud_x = scalar(f"select id from app.audit_log where table_name = 'hvac_units' and row_id = '{xid}' and action = 'delete' order by id desc limit 1")
    aud_d = scalar(f"select id from app.audit_log where table_name = 'hvac_units' and row_id = '{dup['id']}' and action = 'delete' order by id desc limit 1")
    jcall(ids['editor'], f"select public.salon_restore_row('hvac_units', {aud_x})")
    case('tag reuse: restoring the second unit with the same tag is refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_restore_row('hvac_units', {aud_d})", expect_err='already used at this salon. Rename that unit first')
    check(scalar(f"select count(*) from salon.hvac_units where salon_code = '{sal3}' and lower(btrim(tag)) = lower('{xtag}')") == '1', 'tag reuse: only one unit holds the tag')
    # restore_value on the tag column goes through update, so it is guarded too.
    xcur = scalar(f"select version from salon.hvac_units where id = '{xid}'")
    jcall(ids['editor'], f"select public.salon_update_hvac_unit('{xid}', {xcur}, jsonb_build_object('tag', 'RENAMED-X'))")
    jcall(ids['editor'], f"select public.salon_add_hvac_unit('{sal3}', jsonb_build_object('tag', '{xtag}'))")
    rename_entry = scalar(f"select id from app.audit_log where table_name = 'hvac_units' and row_id = '{xid}' and action = 'update' order by id desc limit 1")
    case('tag reuse: restore_value of the old tag is refused while another unit has it', 'editor', 'authenticated', ids['editor'],
         f"select public.salon_restore_value('hvac_units', '{xid}', {int(xcur) + 1}, 'tag', {rename_entry})", expect_err='already used at this salon')

    # Beds
    bed = psql("select e.id || '|' || e.version || '|' || e.salon_code || '|' || e.sn || '|' || e.model || '|' || r.id || '|' || e.sort from salon.room_equipment e "
               "join salon.rooms r on r.salon_code = e.salon_code and r.sort = e.room_sort order by e.salon_code, e.room_sort, e.sort limit 1").stdout.strip()
    bid, bver, bsal, bsn, bmodel, broom, bsort = bed.split('|')
    other_bed = psql(f"select e.id || '|' || e.version || '|' || e.sn from salon.room_equipment e where e.salon_code = '{bsal}' and e.id <> '{bid}' and e.sn <> '' order by e.room_sort, e.sort limit 1").stdout.strip()
    obid, obver, obsn = other_bed.split('|')
    model2 = scalar(f"select model_key from salon.equipment_models where model_key <> '{bmodel}' order by sort limit 1")
    bupd = lambda v, ch, i=None: f"select public.salon_update_bed('{i or bid}', {v}, '{json.dumps(ch)}'::jsonb)"
    for who, role, uid, label in [('viewer', 'authenticated', ids['viewer'], 'viewer'), ('signed in, no role', 'authenticated', ids['norole'], 'no-role user'),
                                  ('expired editor', 'authenticated', extra['editor_expired'], 'expired editor')]:
        case(f'bed edit: {label} refused', who, role, uid, bupd(bver, {'sn': 'X'}), expect_err='Not authorized')
        case(f'bed add: {label} refused', who, role, uid, f"select public.salon_add_bed('{broom}', '{{\"model\":\"{bmodel}\"}}'::jsonb)", expect_err='Not authorized')
        case(f'bed remove: {label} refused', who, role, uid, f"select public.salon_remove_bed('{bid}', {bver})", expect_err='Not authorized')
    for fn, args in [('salon_update_bed', f"'{bid}', 1, '{{\"sn\":\"X\"}}'::jsonb"), ('salon_add_bed', f"'{broom}', '{{\"model\":\"{bmodel}\"}}'::jsonb"), ('salon_remove_bed', f"'{bid}', 1")]:
        case(f'{fn}: anonymous refused', 'anonymous', 'anon', None, f'select public.{fn}({args})', expect_err='permission denied')
    case('bed edit: editor cannot write the table directly', 'editor', 'authenticated', ids['editor'], "update salon.room_equipment set sn = 'x'", expect_err='permission denied')
    for label, ch, msg in [
        ('unknown model', {'model': 'nope'}, 'is not a known bed model'), ('blank model', {'model': ' '}, 'model cannot be blank'), ('model over 60', {'model': 'm' * 61}, 'model is too long'),
        ('sn over 60', {'sn': 's' * 61}, 'sn is too long (at most 60 characters)'), ('time over 40', {'time': 't' * 41}, 'time is too long'), ('variant over 60', {'variant': 'v' * 61}, 'variant is too long'),
        ('installed over 40', {'installed': 'i' * 41}, 'installed is too long'), ('number in a text field', {'sn': 5}, 'sn must be text'), ('newline in sn', {'sn': 'a\nb'}, 'sn cannot contain line breaks'),
        ('notes not a list', {'notes': 'x'}, 'notes must be a list of text'), ('note not text', {'notes': [1]}, 'notes must be a list of text'),
        ('21 notes', {'notes': ['n'] * 21}, 'notes has too many items'), ('note over 200', {'notes': ['n' * 201]}, 'notes has a note longer than 200'), ('newline in a note', {'notes': ['a\nb']}, 'notes cannot contain line breaks'),
        ('level is not a bed field', {'level': 'l1'}, 'cannot be edited'), ('empty change', {}, 'No changes given')]:
        case(f'bed validation: {label} refused', 'editor', 'authenticated', ids['editor'], bupd(bver, ch), expect_err=msg)
    case('bed edit: unknown bed is SL404', 'editor', 'authenticated', ids['editor'], bupd(1, {'sn': 'X'}, str(uuid.uuid4())), expect_err='no longer exists')
    case('bed edit: serial already used by another bed at the salon (any case) refused', 'editor', 'authenticated', ids['editor'], bupd(bver, {'sn': f' {obsn.lower()} '}), expect_err='already used by another bed')
    b1 = jcall(ids['editor'], bupd(bver, {'model': model2, 'sn': 'BED-NEW-1', 'time': '15 min', 'notes': [' first ', '', 'second'], 'installed': '', 'mfg': 'Jan 1, 2020'}))
    row = json.loads(scalar(f"select json_build_object('model', model, 'sn', sn, 'notes', notes, 'installed', installed, 'mfg', mfg, 'origin', origin, 'v', version, 'by', updated_by) from salon.room_equipment where id = '{bid}'"))
    check(set(b1) == {'id', 'version', 'updated_at'} and row['model'] == model2 and row['notes'] == ['first', 'second'] and row['installed'] is None and row['mfg'] == 'Jan 1, 2020' and row['origin'] == 'manual' and row['v'] == 2 and row['by'] == str(ids['editor']),
          f'bed edit: saved, trimmed, blank notes dropped, cleared installed is NULL, reply keys {sorted(b1)}')
    ds = jcall(ids['viewer'], 'select public.salon_dataset()')
    rooms_ = ds['SALONS'][bsal]['rooms']
    ridx = next(i for i, r_ in enumerate(rooms_) if ds['ids']['rooms'][bsal][i] == broom)
    beds_ = rooms_[ridx]['equip']
    bi = ds['ids']['room_equipment'][bsal][ridx].index(bid)
    check(beds_[bi]['sn'] == 'BED-NEW-1' and 'installed' not in beds_[bi] and beds_[bi]['notes'] == ['first', 'second'], 'bed edit: the dataset shows the edit; a cleared optional field is left out; ids line up with rooms and beds')
    case('bed edit: stale version is a conflict', 'editor', 'authenticated', ids['editor'], bupd(bver, {'sn': 'BED-NEW-2'}), expect_err='Someone else changed this')
    bh = jcall(H, f"select public.salon_history('room_equipment', '{bid}')")
    cols_ = sorted(c['column'] for c in bh['entries'][0]['changes'])
    check(len(bh['entries']) == 1 and {'model', 'mfg', 'notes', 'sn', 'time'} <= set(cols_) and bh['source'] is not None and bh['source']['sn'] == bsn,
          f'bed history: one entry with the changed fields only ({cols_}), source values included')
    notes_entry = bh['entries'][0]['id']
    rn = jcall(ids['editor'], f"select public.salon_restore_value('room_equipment', '{bid}', 2, 'notes', {notes_entry})")
    check(scalar(f"select notes::jsonb = '[]'::jsonb or notes::jsonb = (select (before -> 'notes') from app.audit_log where id = {notes_entry}) from salon.room_equipment where id = '{bid}'") == 't' and rn['version'] == 3, 'bed restore: notes list restored from history as a new edit')
    rs = jcall(ids['editor'], f"select public.salon_revert_to_source('room_equipment', '{bid}', 3, 'sn')")
    check(scalar(f"select sn from salon.room_equipment where id = '{bid}'") == bsn and rs['version'] == 4, 'bed revert to source: the imported serial is back')
    jcall(ids['editor'], bupd(4, {'sn': 'TMP-SN'}))
    sn_entry = scalar(f"select id from app.audit_log where table_name = 'room_equipment' and row_id = '{bid}' and action = 'update' order by id desc limit 1")
    jcall(ids['editor'], f"select public.salon_update_bed('{obid}', {obver}, jsonb_build_object('sn', '{bsn}'))")
    if bsn.strip():
        case('bed restore: restoring a serial another bed now holds is refused', 'editor', 'authenticated', ids['editor'],
             f"select public.salon_restore_value('room_equipment', '{bid}', 5, 'sn', {sn_entry})", expect_err='already used by another bed')
    jcall(ids['editor'], f"select public.salon_update_bed('{obid}', {int(obver) + 1}, jsonb_build_object('sn', '{obsn}'))")
    jcall(ids['editor'], bupd(5, {'sn': bsn}))
    # Add a bed; position never reuses a removed bed's; room that had no list now has one.
    # Rooms listed as Empty or Utility have no card on the Equipment tab, so beds cannot be added to them (yet).
    for lvl in ('empty', 'util'):
        r_ = psql(f"select id || '|' || coalesce(room_id, '') from salon.rooms where level = '{lvl}' and room_id is not null order by salon_code, sort limit 1").stdout.strip()
        if r_:
            rid_, rn_ = r_.split('|')
            case(f'bed add: a room listed as {lvl} is refused with a clear message', 'editor', 'authenticated', ids['editor'],
                 f"select public.salon_add_bed('{rid_}', jsonb_build_object('model', '{bmodel}'))", expect_err=f'Rm {rn_} is listed as {"Empty" if lvl == "empty" else "Utility"} on the plan')
            check(scalar(f"select count(*) from salon.room_equipment e join salon.rooms r on r.id = '{rid_}' and r.salon_code = e.salon_code and r.sort = e.room_sort") == '0', f'bed add: nothing was saved for the {lvl} room')
    # A bed room that has no bed and no list yet: building one from a room that had a single bed.
    fx = psql("select r.id || '|' || r.salon_code || '|' || r.sort from salon.rooms r where r.level in ('l1','l2','l3','l4','vpro','spa') and (select count(*) from salon.room_equipment e where e.salon_code = r.salon_code and e.room_sort = r.sort) = 1 order by r.salon_code desc, r.sort desc limit 1").stdout.strip()
    if fx:
        erid, esal, esort = fx.split('|')
        scalar(f"delete from salon.room_equipment where salon_code = '{esal}' and room_sort = {esort}")
        scalar(f"update salon.rooms set equip_present = false where id = '{erid}'")
        ab = jcall(ids['editor'], f"select public.salon_add_bed('{erid}', jsonb_build_object('model', '{bmodel}', 'sn', 'ADD-1'))")
        row = json.loads(scalar(f"select json_build_object('sort', e.sort, 'origin', e.origin, 'v', e.version, 'snap', e.source_snapshot is null, 'present', r.equip_present) from salon.room_equipment e join salon.rooms r on r.id = '{erid}' where e.id = '{ab['id']}'"))
        check(row['sort'] >= 1 and row['origin'] == 'manual' and row['v'] == 1 and row['snap'] and row['present'], 'bed add: a bed room with no list gets one: origin manual, no imported original, equip_present set')
        ds_ = jcall(ids['viewer'], 'select public.salon_dataset()')
        rs_ = ds_['SALONS'][esal]['rooms'][ds_['ids']['rooms'][esal].index(erid)]
        check(len(rs_.get('equip', [])) == 1 and rs_['level'] in ('l1', 'l2', 'l3', 'l4', 'vpro', 'spa'), 'bed add: the new bed is in a room the Equipment tab shows')
    case('bed add: model required', 'editor', 'authenticated', ids['editor'], f"select public.salon_add_bed('{broom}', '{{\"sn\":\"Q\"}}'::jsonb)", expect_err='model cannot be blank')
    case('bed add: off-list field refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_add_bed('{broom}', jsonb_build_object('model', '{bmodel}', 'level', 'l1'))", expect_err='cannot be set on a new bed')
    case('bed add: unknown room is SL404', 'editor', 'authenticated', ids['editor'], f"select public.salon_add_bed('{uuid.uuid4()}', jsonb_build_object('model', '{bmodel}'))", expect_err='no longer exists')
    case('bed add: duplicate serial at the salon refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_add_bed('{broom}', jsonb_build_object('model', '{bmodel}', 'sn', upper('{obsn}')))", expect_err='already used by another bed')
    ab2 = jcall(ids['editor'], f"select public.salon_add_bed('{broom}', jsonb_build_object('model', '{bmodel}', 'sn', ''))")
    ab3 = jcall(ids['editor'], f"select public.salon_add_bed('{broom}', jsonb_build_object('model', '{bmodel}', 'sn', ''))")
    check(ab2['id'] != ab3['id'], 'bed add: blank serials may repeat')
    procs = []
    for i in range(8):
        sql = as_role('authenticated', ids['editor'], f"select public.salon_add_bed('{broom}', jsonb_build_object('model', '{bmodel}', 'sn', 'PAR-{i}'))->>'id'")
        procs.append(subprocess.Popen([pg_bin('psql'), '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-h', SOCK, '-U', 'postgres', '-d', DB, '-c', sql], text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE))
    res_ = [(q.communicate(), q.returncode) for q in procs]
    broom_row = psql(f"select salon_code || '|' || sort from salon.rooms where id = '{broom}'").stdout.strip().split('|')
    nsorts = scalar(f"select count(distinct sort) = count(*) from salon.room_equipment where salon_code = '{broom_row[0]}' and room_sort = {broom_row[1]}")
    check(all(rc == 0 for _, rc in res_) and nsorts == 't', '8 simultaneous bed adds in one room: all saved, distinct positions')
    procs = []
    cur_bv = scalar(f"select version from salon.room_equipment where id = '{bid}'")
    for i in range(8):
        sql = as_role('authenticated', ids['editor'], f"select public.salon_update_bed('{bid}', {cur_bv}, '{{\"time\":\"{i} min\"}}'::jsonb)->>'version'")
        procs.append(subprocess.Popen([pg_bin('psql'), '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-h', SOCK, '-U', 'postgres', '-d', DB, '-c', sql], text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE))
    res_ = [(q.communicate(), q.returncode) for q in procs]
    won = sum(1 for (_, _), rc in res_ if rc == 0)
    conflicts = sum(1 for (_, err), rc in res_ if rc != 0 and 'Someone else changed this' in err)
    check(won == 1 and conflicts == 7, f'8 simultaneous bed edits: {won} won, {conflicts} told "Someone else changed this"')
    # A removed bed cannot come back into a room that is now listed as Empty/Utility (it would be invisible).
    rv_r = scalar(f"select version from salon.room_equipment where id = '{ab2['id']}'")
    jcall(ids['editor'], f"select public.salon_remove_bed('{ab2['id']}', {rv_r})")
    aud_r = scalar(f"select max(id) from app.audit_log where table_name = 'room_equipment' and row_id = '{ab2['id']}' and action = 'delete'")
    orig_level = scalar(f"select level from salon.rooms where id = '{broom}'")
    scalar(f"update salon.rooms set level = 'util' where id = '{broom}'")
    case('bed restore record: refused while its room is listed as Utility', 'editor', 'authenticated', ids['editor'], f"select public.salon_restore_row('room_equipment', {aud_r})", expect_err='then restore the bed')
    scalar(f"update salon.rooms set level = '{orig_level}' where id = '{broom}'")
    jcall(ids['editor'], f"select public.salon_restore_row('room_equipment', {aud_r})")
    # Remove, list, restore.
    rv_ = scalar(f"select version from salon.room_equipment where id = '{ab2['id']}'")
    case('bed remove: stale version is a conflict', 'editor', 'authenticated', ids['editor'], f"select public.salon_remove_bed('{ab2['id']}', {int(rv_) + 3})", expect_err='Someone else changed this')
    case('bed remove: unknown bed is SL404', 'editor', 'authenticated', ids['editor'], f"select public.salon_remove_bed('{uuid.uuid4()}', 1)", expect_err='no longer exists')
    sole = psql(f"select r.id || '|' || r.salon_code || '|' || r.sort from salon.rooms r where (select count(*) from salon.room_equipment e where e.salon_code = r.salon_code and e.room_sort = r.sort) = 1 order by r.salon_code, r.sort limit 1").stdout.strip()
    srid, ssal, ssort = sole.split('|')
    sbed = psql(f"select id || '|' || version || '|' || sort || '|' || sn from salon.room_equipment where salon_code = '{ssal}' and room_sort = {ssort}").stdout.strip()
    sbid, sbver, sbsort, sbsn = sbed.split('|')
    jcall(ids['editor'], f"select public.salon_remove_bed('{sbid}', {sbver})")
    ds = jcall(ids['viewer'], 'select public.salon_dataset()')
    ridx = ds['ids']['rooms'][ssal].index(srid)
    check(ds['SALONS'][ssal]['rooms'][ridx].get('equip') == [], 'bed remove: a room whose last bed was removed reads equip [] (the list stays present)')
    full = json.loads(scalar(f"select before from app.audit_log where table_name = 'room_equipment' and row_id = '{sbid}' and action = 'delete'"))
    check(full['sn'] == sbsn and full['sort'] == int(sbsort) and 'source_snapshot' in full and full['room_sort'] == int(ssort), 'bed remove: the audit log keeps the full before-image (position, room, imported original)')
    rl = jcall(H, f"select public.salon_removed_records('room_equipment', '{ssal}')")
    mine = [x for x in rl if x['row_id'] == sbid]
    check(len(mine) == 1 and mine[0]['room_row_id'] == srid and 'Rm' in mine[0]['label'], f'removed beds: listed with the room and a label ({mine[0]["label"] if mine else ""})')
    aud_b = scalar(f"select id from app.audit_log where table_name = 'room_equipment' and row_id = '{sbid}' and action = 'delete'")
    case('bed restore record: viewer refused', 'viewer', 'authenticated', ids['viewer'], f"select public.salon_restore_row('room_equipment', {aud_b})", expect_err='Not authorized')
    rr = jcall(ids['editor'], f"select public.salon_restore_row('room_equipment', {aud_b})")
    back = json.loads(scalar(f"select json_build_object('sort', sort, 'v', version, 'snap', source_snapshot is not null, 'sn', sn) from salon.room_equipment where id = '{sbid}'"))
    check(back['sort'] == int(sbsort) and back['v'] == int(sbver) + 1 and back['snap'] and back['sn'] == sbsn and set(rr) == {'id', 'version', 'updated_at'}, f'bed restore record: same id, same position {sbsort}, version +1, imported original kept')
    case('bed restore record: a second restore is refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_restore_row('room_equipment', {aud_b})", expect_err='already back')
    # A removed bed whose serial another bed now holds cannot come back until that is changed.
    sb2 = psql(f"select id || '|' || version from salon.room_equipment where id = '{sbid}'").stdout.strip().split('|')
    jcall(ids['editor'], f"select public.salon_remove_bed('{sb2[0]}', {sb2[1]})")
    jcall(ids['editor'], f"select public.salon_add_bed('{srid}', jsonb_build_object('model', '{bmodel}', 'sn', '{sbsn}'))")
    aud_b2 = scalar(f"select max(id) from app.audit_log where table_name = 'room_equipment' and row_id = '{sbid}' and action = 'delete'")
    if sbsn.strip():
        case('bed restore record: serial now held by another bed is refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_restore_row('room_equipment', {aud_b2})", expect_err='already used by another bed')
    # Rooms: removing every bed then restoring all keeps positions.
    case('history: room_equipment is allowed, a table outside the list is not', 'viewer and editor', 'authenticated', H, hist('rooms_x', '1'), expect_err='History is not available')

    # ---- asset tag on beds, and the loader never drops a field silently ------------------------
    asset_bed = psql("select e.id || '|' || e.version || '|' || e.asset || '|' || e.salon_code from salon.room_equipment e where e.asset is not null order by e.salon_code, e.room_sort, e.sort limit 1").stdout.strip()
    check(bool(asset_bed), 'asset: the sample has beds that carry an asset tag, loaded from the source')
    if asset_bed:
        aid, aver, aval, asal = asset_bed.split('|')
        ds = jcall(ids['viewer'], 'select public.salon_dataset()')
        has = [e_ for r_ in ds['SALONS'][asal]['rooms'] for e_ in r_.get('equip', []) if e_.get('asset') == aval]
        keys_ = list(has[0]) if has else []
        check(bool(has) and keys_.index('asset') == keys_.index('notes') + 1, f'asset: shows in the dataset right after notes ({keys_})')
        case('asset: over 40 refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_update_bed('{aid}', {aver}, jsonb_build_object('asset', '{'a' * 41}'))", expect_err='asset is too long (at most 40 characters)')
        case('asset: line break refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_update_bed('{aid}', {aver}, jsonb_build_object('asset', E'a\\nb'))", expect_err='asset cannot contain line breaks')
        ra = jcall(ids['editor'], f"select public.salon_update_bed('{aid}', {aver}, jsonb_build_object('asset', ' NEW-AST '))")
        check(scalar(f"select asset from salon.room_equipment where id = '{aid}'") == 'NEW-AST', 'asset: edited and trimmed')
        jcall(ids['editor'], f"select public.salon_update_bed('{aid}', {ra['version']}, jsonb_build_object('asset', ''))")
        ds = jcall(ids['viewer'], 'select public.salon_dataset()')
        gone = [e_ for r_ in ds['SALONS'][asal]['rooms'] for e_ in r_.get('equip', []) if e_.get('asset') == 'NEW-AST']
        check(scalar(f"select asset is null from salon.room_equipment where id = '{aid}'") == 't' and not gone, 'asset: cleared to NULL, so the key leaves the dataset')
        ah = jcall(H, f"select public.salon_history('room_equipment', '{aid}')")
        check(ah['source'].get('asset') == aval and any(c['column'] == 'asset' for x in ah['entries'] for c in x['changes']), 'asset: in history and in the source values')
        jcall(ids['editor'], f"select public.salon_revert_to_source('room_equipment', '{aid}', {int(ra['version']) + 1}, 'asset')")
        check(scalar(f"select asset from salon.room_equipment where id = '{aid}'") == aval, 'asset: revert to source brings the imported tag back')
        arm_ = scalar(f"select id from salon.rooms where salon_code = '{asal}' and level in ('l1','l2','l3','l4','vpro','spa') order by sort limit 1")
        ab_ = jcall(ids['editor'], f"select public.salon_add_bed('{arm_}', jsonb_build_object('model', '{bmodel}', 'asset', 'ADD-AST'))")
        check(scalar(f"select asset from salon.room_equipment where id = '{ab_['id']}'") == 'ADD-AST', 'asset: can be set on a new bed')
    # The loader refuses an unknown field anywhere, naming where it is, and changes nothing.
    src_ = json.load(open(DATASET, encoding='utf-8'))
    first = next(iter(src_['SALONS']))
    mutations = [
        ('bed', lambda d: next(e_ for r_ in d['SALONS'][first]['rooms'] for e_ in r_.get('equip', [])).update({'surprise': 1}), f'SALONS.{first}.rooms['),
        ('room', lambda d: d['SALONS'][first]['rooms'][0].update({'surprise': 1}), f'SALONS.{first}.rooms[0]'),
        ('salon', lambda d: d['SALONS'][first].update({'surprise': 1}), f'SALONS.{first}'),
        ('hvac unit', lambda d: d['SALONS'][first]['hvac'][0].update({'surprise': 1}), f'SALONS.{first}.hvac[0]'),
        ('fixture', lambda d: d['SALONS'][first]['fixtures'][0].update({'surprise': 1}), f'SALONS.{first}.fixtures[0]'),
        ('lease record', lambda d: next(iter(d['LEASES'].values())).update({'surprise': 1}), 'LEASES.'),
        ('top level', lambda d: d.update({'SURPRISE': 1}), '$'),
    ]
    before_counts = scalar("select (select count(*) from salon.rooms) || '/' || (select count(*) from salon.room_equipment)")
    for label, mutate, where in mutations:
        d_ = json.loads(json.dumps(src_))
        mutate(d_)
        tag_ = 'd' + secrets.token_hex(8)
        sql_ = f"set role service_role;\nselect salon.load_dataset(${tag_}${json.dumps(d_)}${tag_}$::json, '{{}}'::jsonb, true);\n"
        path_ = write_private('unknown.sql', sql_)
        try:
            p_ = psql(file=path_, check=False)
        finally:
            os.remove(path_)
        check(p_.returncode != 0 and 'Unknown field "' in p_.stderr and 'surprise' in p_.stderr.lower() and where in p_.stderr, f'loader: an unknown field on a {label} is refused with its path ({(p_.stderr.strip().splitlines() or [""])[0][:110]})')
    check(scalar("select (select count(*) from salon.rooms) || '/' || (select count(*) from salon.room_equipment)") == before_counts, 'loader: the refused loads changed nothing')

    # ---- Safety & Systems: fixtures, doors, legend items ---------------------------------------
    S4 = psql("select salon_code from salon.fixtures group by salon_code order by count(*) desc, salon_code limit 1").stdout.strip()
    fcounts = lambda: json.loads(scalar(f"select fix_counts::text from salon.salons where code = '{S4}'"))
    fx = psql(f"select id || '|' || version || '|' || fixture_key || '|' || sort from salon.fixtures where salon_code = '{S4}' order by sort limit 1").stdout.strip()
    fxid, fxver, fxkey, fxsort = fx.split('|')
    dr = psql(f"select id || '|' || version || '|' || sort from salon.doors where salon_code = '{S4}' order by sort limit 1").stdout.strip()
    drid, drver, drsort = dr.split('|')
    lg = psql(f"select id || '|' || version || '|' || sort from salon.legend_items where salon_code = '{S4}' order by sort limit 1").stdout.strip()
    lgid, lgver, lgsort = lg.split('|')
    ZERO = '00000000-0000-4000-8000-000000000000'
    fams = [('fixture', 'salon_update_fixture', 'salon_add_fixture', 'salon_remove_fixture', fxid, '{"x":10}', '{"fixture_key":"EX","x":1,"y":1}'),
            ('door', 'salon_update_door', 'salon_add_door', 'salon_remove_door', drid, '{"x":10}', '{"label":"D","x":1,"y":1,"w":2,"h":2}'),
            ('legend item', 'salon_update_legend_item', 'salon_add_legend_item', 'salon_remove_legend_item', lgid, '{"item":"X = y"}', '{"item":"X = y"}')]
    for name, upd, add, rem, rid, uj, aj in fams:
        for who, role, uid, label in [('viewer', 'authenticated', ids['viewer'], 'viewer'), ('signed in, no role', 'authenticated', ids['norole'], 'no-role user'),
                                      ('expired editor', 'authenticated', extra['editor_expired'], 'expired editor')]:
            case(f'{name} update: {label} refused', who, role, uid, f"select public.{upd}('{rid}', 1, '{uj}'::jsonb)", expect_err='Not authorized')
            case(f'{name} add: {label} refused', who, role, uid, f"select public.{add}('{S4}', '{aj}'::jsonb)", expect_err='Not authorized')
            case(f'{name} remove: {label} refused', who, role, uid, f"select public.{rem}('{rid}', 1)", expect_err='Not authorized')
        for fn, args in [(upd, f"'{rid}', 1, '{uj}'::jsonb"), (add, f"'{S4}', '{aj}'::jsonb"), (rem, f"'{rid}', 1")]:
            case(f'{fn}: anonymous refused', 'anonymous', 'anon', None, f'select public.{fn}({args})', expect_err='permission denied')
        case(f'{name} update: unknown id is SL404', 'editor', 'authenticated', ids['editor'], f"select public.{upd}('{ZERO}', 1, '{uj}'::jsonb)", expect_err='no longer exists')
        case(f'{name} remove: unknown id is SL404', 'editor', 'authenticated', ids['editor'], f"select public.{rem}('{ZERO}', 1)", expect_err='no longer exists')
        case(f'{name} add: unknown salon is SL404', 'editor', 'authenticated', ids['editor'], f"select public.{add}('ZZ-NOPE', '{aj}'::jsonb)", expect_err='no longer exists')
    case('fixtures/doors/legend: editor cannot write the tables directly', 'editor', 'authenticated', ids['editor'], "update salon.fixtures set x = 1", expect_err='permission denied')
    for label, fn, args, msg in [
        ('fixture key with a space', 'salon_update_fixture', ('fixture_key', 'E X'), 'fixture_key must be letters or digits'), ('fixture key too long', 'salon_update_fixture', ('fixture_key', 'ABCDEFG'), 'fixture_key is too long'),
        ('blank what', 'salon_update_fixture', ('what', ' '), 'what cannot be blank'), ('x negative', 'salon_update_fixture', ('x', -1001), 'x must be a number between -1000 and 5000'),
        ('y over 5000', 'salon_update_fixture', ('y', 5001), 'y must be a number between -1000 and 5000'), ('x as text', 'salon_update_fixture', ('x', '5'), 'x must be a number'),
        ('x with 4 decimals', 'salon_update_fixture', ('x', 1.2345), 'x can have at most 3 decimals'), ('inside as text', 'salon_update_fixture', ('inside', 'yes'), 'inside must be true or false'),
        ('off-list field', 'salon_update_fixture', ('sort', 1), 'cannot be edited'),
        ('door w zero', 'salon_update_door', ('w', 0), 'w must be a number between 1 and 5000'), ('door h over 5000', 'salon_update_door', ('h', 5001), 'h must be a number between 1 and 5000'),
        ('door label blank', 'salon_update_door', ('label', ''), 'label cannot be blank'), ('door label 41', 'salon_update_door', ('label', 'L' * 41), 'label is too long (at most 40 characters)'),
        ('door label newline', 'salon_update_door', ('label', 'a\nb'), 'cannot contain line breaks'), ('door off-list', 'salon_update_door', ('version', 9), 'cannot be edited'),
        ('legend blank', 'salon_update_legend_item', ('item', ' '), 'item cannot be blank'), ('legend 201', 'salon_update_legend_item', ('item', 'L' * 201), 'item is too long (at most 200 characters)'),
        ('legend newline', 'salon_update_legend_item', ('item', 'a\nb'), 'cannot contain line breaks'), ('legend number', 'salon_update_legend_item', ('item', 5), 'item must be text')]:
        rid_ = fxid if 'fixture' in fn else drid if 'door' in fn else lgid
        ver_ = fxver if 'fixture' in fn else drver if 'door' in fn else lgver
        case(f'safety validation: {label} refused', 'editor', 'authenticated', ids['editor'], f"select public.{fn}('{rid_}', {ver_}, '{json.dumps({args[0]: args[1]})}'::jsonb)", expect_err=msg)
    case('safety validation: empty change refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_update_door('{drid}', {drver}, '{{}}'::jsonb)", expect_err='No changes given')
    case('fixture add: key, x and y are required', 'editor', 'authenticated', ids['editor'], f"select public.salon_add_fixture('{S4}', '{{\"fixture_key\":\"EX\"}}'::jsonb)", expect_err='x is required')
    case('door add: every field is required', 'editor', 'authenticated', ids['editor'], f"select public.salon_add_door('{S4}', '{{\"label\":\"D\",\"x\":1,\"y\":1,\"w\":2}}'::jsonb)", expect_err='h is required')
    # Fixtures keep salons.fix_counts consistent.
    c0 = fcounts()
    n_key = c0.get(fxkey, 0)
    new_key = 'AP' if 'AP' not in c0 else 'SW'
    if new_key in c0:
        new_key = 'P'
    f1 = jcall(ids['editor'], f"select public.salon_update_fixture('{fxid}', {fxver}, jsonb_build_object('fixture_key', '{new_key}', 'x', 33.5))")
    c1 = fcounts()
    exp = dict(c0)
    exp[fxkey] = exp.get(fxkey, 0) - 1
    if exp[fxkey] <= 0:
        del exp[fxkey]
    exp[new_key] = exp.get(new_key, 0) + 1
    check(c1 == exp and [k for k in c1 if k in c0] == [k for k in c0 if k in c1], f'fixture edit: changing the key moves one count ({fxkey} -> {new_key}), card order kept {list(c1)}')
    check(set(f1) == {'id', 'version', 'updated_at'} and scalar(f"select x from salon.fixtures where id = '{fxid}'") == '33.5', 'fixture edit: saved, reply keys id/version/updated_at')
    case('fixture edit: stale version is a conflict', 'editor', 'authenticated', ids['editor'], f"select public.salon_update_fixture('{fxid}', {fxver}, jsonb_build_object('x', 1))", expect_err='Someone else changed this')
    fa = jcall(ids['editor'], f"select public.salon_add_fixture('{S4}', jsonb_build_object('fixture_key', 'EX', 'x', 5, 'y', 6))")
    frow = json.loads(scalar(f"select json_build_object('what', what, 'inside', inside, 'origin', origin, 'v', version, 'sort', sort, 'snap', source_snapshot is null) from salon.fixtures where id = '{fa['id']}'"))
    c2 = fcounts()
    check(frow['what'] and frow['inside'] and frow['origin'] == 'manual' and frow['v'] == 1 and frow['snap'] and c2.get('EX', 0) == c1.get('EX', 0) + 1, f'fixture add: default text "{frow["what"]}", inside, origin manual, count +1')
    jcall(ids['editor'], f"select public.salon_remove_fixture('{fa['id']}', 1)")
    check(fcounts().get('EX', 0) == c1.get('EX', 0), 'fixture remove: count -1')
    # A key that reaches 0 is dropped; a brand-new key is appended at the end.
    only = jcall(ids['editor'], f"select public.salon_add_fixture('{S4}', jsonb_build_object('fixture_key', 'TTT', 'what', 'Test thing', 'x', 1, 'y', 1))")
    check(list(fcounts())[-1] == 'TTT' and fcounts()['TTT'] == 1, 'fixture add: a key the salon did not have is appended at the end of the counts')
    jcall(ids['editor'], f"select public.salon_remove_fixture('{only['id']}', 1)")
    check('TTT' not in fcounts(), 'fixture remove: a key whose count reaches 0 is dropped')
    # Restore a removed fixture: same id and position, count +1.
    aud_f = scalar(f"select max(id) from app.audit_log where table_name = 'fixtures' and row_id = '{fa['id']}' and action = 'delete'")
    rf = jcall(ids['editor'], f"select public.salon_restore_row('fixtures', {aud_f})")
    back = json.loads(scalar(f"select json_build_object('sort', sort, 'v', version, 'x', x) from salon.fixtures where id = '{fa['id']}'"))
    check(back['sort'] == frow['sort'] and back['v'] == 2 and set(rf) == {'id', 'version', 'updated_at'} and fcounts().get('EX', 0) == c1.get('EX', 0) + 1, f'fixture restore record: same id and position {frow["sort"]}, count +1')
    case('fixture restore record: a second restore is refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_restore_row('fixtures', {aud_f})", expect_err='already back')
    fh = jcall(H, f"select public.salon_history('fixtures', '{fxid}')")
    check(len(fh['entries']) == 1 and {c['column'] for c in fh['entries'][0]['changes']} == {'fixture_key', 'x'} and fh['source']['fixture_key'] == fxkey, 'fixture history: changed fields and the imported values')
    before_rev = fcounts().get(fxkey, 0)
    jcall(ids['editor'], f"select public.salon_revert_to_source('fixtures', '{fxid}', {f1['version']}, 'fixture_key')")
    check(fcounts().get(fxkey, 0) == before_rev + 1 and scalar(f"select fixture_key from salon.fixtures where id = '{fxid}'") == fxkey, 'fixture revert to source: the imported key is back and the counts follow')
    rl = jcall(H, f"select public.salon_removed_records('fixtures', '{S4}')")
    check(isinstance(rl, list) and all('label' in x for x in rl), 'fixture removed list answers')
    # Doors.
    d1 = jcall(ids['editor'], f"select public.salon_update_door('{drid}', {drver}, jsonb_build_object('label', ' Back Door ', 'x', 12.25, 'w', 40))")
    check(scalar(f"select label from salon.doors where id = '{drid}'") == 'Back Door' and set(d1) == {'id', 'version', 'updated_at'}, 'door edit: saved and trimmed')
    da = jcall(ids['editor'], f"select public.salon_add_door('{S4}', jsonb_build_object('label', 'Side', 'x', 1, 'y', 2, 'w', 3, 'h', 4))")
    jcall(ids['editor'], f"select public.salon_remove_door('{da['id']}', 1)")
    ar = scalar(f"select max(id) from app.audit_log where table_name = 'doors' and row_id = '{da['id']}' and action = 'delete'")
    jcall(ids['editor'], f"select public.salon_restore_row('doors', {ar})")
    check(scalar(f"select label || '|' || version from salon.doors where id = '{da['id']}'") == 'Side|2', 'door remove + restore: same id, version +1')
    dh = jcall(H, f"select public.salon_history('doors', '{drid}')")
    jcall(ids['editor'], f"select public.salon_restore_value('doors', '{drid}', {d1['version']}, 'label', {dh['entries'][0]['id']})")
    check(scalar(f"select label from salon.doors where id = '{drid}'") != 'Back Door', 'door restore_value: the old label is back')
    # Legend items.
    l1 = jcall(ids['editor'], f"select public.salon_update_legend_item('{lgid}', {lgver}, jsonb_build_object('item', ' NEW = thing '))")
    check(scalar(f"select item from salon.legend_items where id = '{lgid}'") == 'NEW = thing', 'legend edit: saved and trimmed')
    la = jcall(ids['editor'], f"select public.salon_add_legend_item('{S4}', jsonb_build_object('item', 'Z = zed'))")
    check(int(scalar(f"select sort from salon.legend_items where id = '{la['id']}'")) > int(lgsort), 'legend add: appended after the existing items')
    ds = jcall(ids['viewer'], 'select public.salon_dataset()')
    check(ds['SALONS'][S4]['legend'][-1] == 'Z = zed' and ds['ids']['legend_items'][S4][-1] == la['id'] and ds['ids']['fixtures'][S4][0] == fxid and ds['ids']['doors'][S4][0] == drid, 'ids.fixtures/doors/legend_items line up with the dataset order')
    # Empty state: remove every legend item of a salon, list them, restore all.
    legs = [r_.split('|') for r_ in scalar(f"select string_agg(id || '|' || version, E'\\n' order by sort) from salon.legend_items where salon_code = '{S4}'").splitlines()]
    for rid_, ver_ in legs:
        jcall(ids['editor'], f"select public.salon_remove_legend_item('{rid_}', {ver_})")
    check(scalar(f"select count(*) from salon.legend_items where salon_code = '{S4}'") == '0', 'legend: a salon can have no legend items at all')
    lrl = jcall(H, f"select public.salon_removed_records('legend_items', '{S4}')")
    check(len(lrl) == len(legs), f'legend: all {len(lrl)} removed items are listed')
    ne = jcall(ids['editor'], f"select public.salon_add_legend_item('{S4}', jsonb_build_object('item', 'Brand new'))")
    for x_ in lrl:
        jcall(ids['editor'], f"select public.salon_restore_row('legend_items', {x_['audit_id']})")
    check(scalar(f"select count(*) from salon.legend_items where salon_code = '{S4}'") == str(len(legs) + 1), 'legend: everything removed is back, the new item kept')
    # Parallel.
    procs = []
    for i in range(8):
        sql = as_role('authenticated', ids['editor'], f"select public.salon_add_fixture('{S4}', jsonb_build_object('fixture_key', 'EX', 'x', {i}, 'y', 1))->>'id'")
        procs.append(subprocess.Popen([pg_bin('psql'), '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-h', SOCK, '-U', 'postgres', '-d', DB, '-c', sql], text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE))
    res_ = [(q.communicate(), q.returncode) for q in procs]
    cnt_ex = scalar(f"select count(*) from salon.fixtures where salon_code = '{S4}' and fixture_key = 'EX'")
    check(all(rc == 0 for _, rc in res_) and scalar(f"select count(distinct sort) = count(*) from salon.fixtures where salon_code = '{S4}'") == 't' and fcounts().get('EX', 0) == int(cnt_ex), '8 simultaneous fixture adds: all saved, distinct positions, counts exact')
    procs = []
    cur_fv = scalar(f"select version from salon.fixtures where id = '{fxid}'")
    for i in range(8):
        sql = as_role('authenticated', ids['editor'], f"select public.salon_update_fixture('{fxid}', {cur_fv}, '{{\"x\":{i + 100}}}'::jsonb)->>'version'")
        procs.append(subprocess.Popen([pg_bin('psql'), '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-h', SOCK, '-U', 'postgres', '-d', DB, '-c', sql], text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE))
    res_ = [(q.communicate(), q.returncode) for q in procs]
    won = sum(1 for (_, _), rc in res_ if rc == 0)
    check(won == 1 and sum(1 for (_, e_), rc in res_ if rc and 'Someone else changed this' in e_) == 7, f'8 simultaneous fixture edits: {won} won, the rest told "Someone else changed this"')

    # ---- Floor Plan / Dimensions: rooms --------------------------------------------------------
    ROOMQ = ("select r.id || '|' || r.version || '|' || r.salon_code || '|' || r.sort || '|' || coalesce(r.room_id, '') || '|' || r.level from salon.rooms r where %s order by r.salon_code, r.sort limit 1")
    bedroom = psql(ROOMQ % "r.room_id is not null and r.level in ('l1','l2','l3','l4','vpro','spa') and exists (select 1 from salon.room_equipment e where e.salon_code = r.salon_code and e.room_sort = r.sort)").stdout.strip()
    brid, brver, brsal, brsort, brnum, brlevel = bedroom.split('|')
    quiet = psql(ROOMQ % f"r.salon_code = '{brsal}' and r.room_id is not null and r.level = 'empty' and not exists (select 1 from salon.room_equipment e where e.salon_code = r.salon_code and e.room_sort = r.sort)").stdout.strip() \
        or psql(ROOMQ % "r.room_id is not null and r.level = 'empty'").stdout.strip()
    qrid, qrver, qrsal, qrsort, qrnum, qrlevel = quiet.split('|')
    rupd = lambda i, v, ch: f"select public.salon_update_room('{i}', {v}, '{json.dumps(ch)}'::jsonb)"
    for who, role, uid, label in [('viewer', 'authenticated', ids['viewer'], 'viewer'), ('signed in, no role', 'authenticated', ids['norole'], 'no-role user'), ('expired editor', 'authenticated', extra['editor_expired'], 'expired editor')]:
        case(f'room update: {label} refused', who, role, uid, rupd(brid, brver, {'dims': '9x9'}), expect_err='Not authorized')
        case(f'room add: {label} refused', who, role, uid, f"select public.salon_add_room('{brsal}', '{{\"level\":\"empty\",\"x\":1,\"y\":1,\"w\":2,\"h\":2}}'::jsonb)", expect_err='Not authorized')
        case(f'room remove: {label} refused', who, role, uid, f"select public.salon_remove_room('{qrid}', {qrver})", expect_err='Not authorized')
    case('room: anonymous refused', 'anonymous', 'anon', None, rupd(brid, brver, {'dims': '9x9'}), expect_err='permission denied')
    case('room: editor cannot write the table directly', 'editor', 'authenticated', ids['editor'], "update salon.rooms set x = 1", expect_err='permission denied')
    for label, ch, msg in [
        ('level not in the list', {'level': 'l9'}, 'level must be one of'), ('room number with a space', {'room_id': '1 2'}, 'room_id must be letters or digits'),
        ('room number too long', {'room_id': '123456789'}, 'room_id is too long'), ('dims over 40', {'dims': 'd' * 41}, 'dims is too long'), ('label newline', {'label': 'a\nb'}, 'cannot contain line breaks'),
        ('x too small', {'x': -1001}, 'x must be a number between -1000 and 5000'), ('w zero', {'w': 0}, 'w must be a number between 1 and 5000'), ('h over 5000', {'h': 5001}, 'h must be a number between 1 and 5000'),
        ('y with 4 decimals', {'y': 1.2345}, 'y can have at most 3 decimals'), ('stand_up as text', {'stand_up': 'yes'}, 'stand_up must be true or false'), ('off-list field', {'baseline': {}}, 'cannot be edited'),
        ('empty change', {}, 'No changes given')]:
        case(f'room validation: {label} refused', 'editor', 'authenticated', ids['editor'], rupd(brid, brver, ch), expect_err=msg)
    case('room: unknown id is SL404', 'editor', 'authenticated', ids['editor'], rupd(ZERO, 1, {'dims': 'x'}), expect_err='no longer exists')
    nbeds = int(scalar(f"select count(*) from salon.room_equipment where salon_code = '{brsal}' and room_sort = {brsort}"))
    case('room level: Empty refused while the room has beds', 'editor', 'authenticated', ids['editor'], rupd(brid, brver, {'level': 'empty'}), expect_err=f'Rm {brnum} has {nbeds} bed')
    case('room level: Utility refused while the room has beds', 'editor', 'authenticated', ids['editor'], rupd(brid, brver, {'level': 'util'}), expect_err='Remove them first, then set the room to Utility')
    case('room number: a bed room cannot lose its number', 'editor', 'authenticated', ids['editor'], rupd(brid, brver, {'room_id': ''}), expect_err='A bed room needs a room number')
    other_num = scalar(f"select room_id from salon.rooms where salon_code = '{brsal}' and room_id is not null and id <> '{brid}' order by sort limit 1")
    case('room number: a number already used at the salon is refused', 'editor', 'authenticated', ids['editor'], rupd(brid, brver, {'room_id': other_num}), expect_err=f'Rm {other_num} already exists')
    new_level = 'l1' if brlevel != 'l1' else 'l2'
    r1 = jcall(ids['editor'], rupd(brid, brver, {'level': new_level, 'dims': ' 9 by 10 ', 'label': 'Front', 'x': 11.5, 'stand_up': True, 'inactive': True}))
    row = json.loads(scalar(f"select json_build_object('level', level, 'dims', dims, 'label', label, 'x', x, 'su', stand_up, 'ina', inactive, 'v', version, 'origin', origin, 'by', updated_by, 'present', equip_present) from salon.rooms where id = '{brid}'"))
    check(set(r1) == {'id', 'version', 'updated_at'} and row['level'] == new_level and row['dims'] == '9 by 10' and row['label'] == 'Front' and row['x'] == 11.5 and row['su'] is True and row['ina'] is True and row['origin'] == 'manual' and row['by'] == str(ids['editor']),
          'room edit: a bed room changes to another bed level; trimmed text, geometry, flags saved; reply keys id/version/updated_at')
    ds = jcall(ids['viewer'], 'select public.salon_dataset()')
    rr_ = ds['SALONS'][brsal]['rooms'][ds['ids']['rooms'][brsal].index(brid)]
    check(rr_['standUp'] is True and rr_['inactive'] is True and rr_['level'] == new_level and len(rr_.get('equip', [])) == nbeds, 'room edit: the dataset shows it and the room keeps all its beds')
    r2 = jcall(ids['editor'], rupd(brid, r1['version'], {'dims': '', 'label': '', 'stand_up': False, 'inactive': False}))
    rr_ = jcall(ids['viewer'], 'select public.salon_dataset()')['SALONS'][brsal]['rooms'][ds['ids']['rooms'][brsal].index(brid)]
    check(all(k not in rr_ for k in ('dims', 'label', 'standUp', 'inactive')) and scalar(f"select dims is null and label is null and stand_up is null and inactive is null from salon.rooms where id = '{brid}'") == 't', 'room edit: cleared text and unchecked flags are NULL, so the keys leave the dataset')
    case('room edit: stale version is a conflict', 'editor', 'authenticated', ids['editor'], rupd(brid, brver, {'dims': 'x'}), expect_err='Someone else changed this')
    rh = jcall(H, f"select public.salon_history('rooms', '{brid}')")
    hist_cols = {c['column'] for x in rh['entries'] for c in x['changes']}
    check({'level', 'dims', 'label', 'x', 'stand_up', 'inactive'} <= hist_cols and rh['source']['level'] == brlevel, f'room history: the changed fields and the imported values ({sorted(hist_cols)})')
    lvl_entry = next(x['id'] for x in rh['entries'] if any(c['column'] == 'level' for c in x['changes']) and x['action'] == 'update')
    jcall(ids['editor'], f"select public.salon_restore_value('rooms', '{brid}', {r2['version']}, 'level', {lvl_entry})")
    check(scalar(f"select level from salon.rooms where id = '{brid}'") == brlevel, 'room restore_value: the old level is back')
    jcall(ids['editor'], f"select public.salon_restore_value('rooms', '{brid}', {int(r2['version']) + 1}, 'stand_up', {lvl_entry})") if False else None
    # An Empty room can become a bed room only with a number; a bed room is then visible with its (possibly zero) beds.
    if qrnum:
        q1 = jcall(ids['editor'], rupd(qrid, qrver, {'level': 'l1'}))
        check(scalar(f"select level from salon.rooms where id = '{qrid}'") == 'l1', 'room level: an Empty room with a number can become a bed room')
        jcall(ids['editor'], rupd(qrid, q1['version'], {'level': 'empty'}))
        check(scalar(f"select level from salon.rooms where id = '{qrid}'") == 'empty', 'room level: and back to Empty while it has no beds')
    # Referenced by the discrepancy register: cannot be renumbered or removed.
    ref_room = psql("select r.id || '|' || r.version || '|' || r.room_id from salon.rooms r join salon.discrepancy_links k on k.kind = 'rooms' and k.salon_code = r.salon_code and k.room_id = r.room_id limit 1").stdout.strip()
    if ref_room:
        rfid, rfver, rfnum = ref_room.split('|')
        case('room number: a room named in the register cannot be renumbered', 'editor', 'authenticated', ids['editor'], rupd(rfid, rfver, {'room_id': 'ZZ99'}), expect_err='is referenced by item')
        case('room remove: a room named in the register cannot be removed', 'editor', 'authenticated', ids['editor'], f"select public.salon_remove_room('{rfid}', {rfver})", expect_err='is referenced by item')
    # Add and remove a room.
    case('room add: level, x, y, w and h are required', 'editor', 'authenticated', ids['editor'], f"select public.salon_add_room('{brsal}', '{{\"level\":\"empty\",\"x\":1,\"y\":1,\"w\":2}}'::jsonb)", expect_err='h is required')
    case('room add: off-list field refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_add_room('{brsal}', '{{\"level\":\"empty\",\"x\":1,\"y\":1,\"w\":2,\"h\":2,\"baseline\":{{}}}}'::jsonb)", expect_err='cannot be set on a new room')
    case('room add: a bed room needs a number', 'editor', 'authenticated', ids['editor'], f"select public.salon_add_room('{brsal}', '{{\"level\":\"l1\",\"x\":1,\"y\":1,\"w\":2,\"h\":2}}'::jsonb)", expect_err='A bed room needs a room number')
    case('room add: a number already used is refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_add_room('{brsal}', jsonb_build_object('level', 'empty', 'room_id', '{other_num}', 'x', 1, 'y', 1, 'w', 2, 'h', 2))", expect_err='already exists')
    case('room add: unknown salon is SL404', 'editor', 'authenticated', ids['editor'], "select public.salon_add_room('ZZ-NOPE', '{\"level\":\"empty\",\"x\":1,\"y\":1,\"w\":2,\"h\":2}'::jsonb)", expect_err='no longer exists')
    max_rsort = int(scalar(f"select max(sort) from salon.rooms where salon_code = '{brsal}'"))
    ar = jcall(ids['editor'], f"select public.salon_add_room('{brsal}', jsonb_build_object('level', 'l2', 'room_id', 'N1', 'x', 10, 'y', 20, 'w', 80, 'h', 60, 'dims', '8x9'))")
    arow = json.loads(scalar(f"select json_build_object('sort', sort, 'origin', origin, 'v', version, 'present', equip_present, 'snap', source_snapshot is null, 'baseline', baseline is null) from salon.rooms where id = '{ar['id']}'"))
    check(arow['sort'] == max_rsort + 1 and arow['origin'] == 'manual' and arow['v'] == 1 and not arow['present'] and arow['snap'] and arow['baseline'], 'room add: appended, origin manual, no beds list, no imported original')
    ds = jcall(ids['viewer'], 'select public.salon_dataset()')
    nr = ds['SALONS'][brsal]['rooms'][-1]
    check(nr['id'] == 'N1' and 'equip' not in nr and ds['ids']['rooms'][brsal][-1] == ar['id'], 'room add: the new room is last in the dataset and the ids line up')
    ab_room = jcall(ids['editor'], f"select public.salon_add_bed('{ar['id']}', jsonb_build_object('model', '{bmodel}'))")
    case('room remove: refused while the room has a bed', 'editor', 'authenticated', ids['editor'], f"select public.salon_remove_room('{ar['id']}', 1)", expect_err='still has 1 bed')
    jcall(ids['editor'], f"select public.salon_remove_bed('{ab_room['id']}', 1)")
    case('room remove: stale version is a conflict', 'editor', 'authenticated', ids['editor'], f"select public.salon_remove_room('{ar['id']}', 9)", expect_err='Someone else changed this')
    case('room remove: unknown id is SL404', 'editor', 'authenticated', ids['editor'], f"select public.salon_remove_room('{ZERO}', 1)", expect_err='no longer exists')
    jcall(ids['editor'], f"select public.salon_remove_room('{ar['id']}', 1)")
    check(scalar(f"select count(*) from salon.rooms where id = '{ar['id']}'") == '0', 'room remove: gone once its beds are gone')
    rl = jcall(H, f"select public.salon_removed_records('rooms', '{brsal}')")
    mine = [x for x in rl if x['row_id'] == ar['id']]
    check(len(mine) == 1 and 'Rm N1' in mine[0]['label'], f'removed rooms: listed with a label ({mine[0]["label"] if mine else ""})')
    aud_r = scalar(f"select max(id) from app.audit_log where table_name = 'rooms' and row_id = '{ar['id']}' and action = 'delete'")
    ar2 = jcall(ids['editor'], f"select public.salon_add_room('{brsal}', jsonb_build_object('level', 'empty', 'room_id', 'N1', 'x', 1, 'y', 1, 'w', 2, 'h', 2))")
    case('room restore record: refused while another room has its number', 'editor', 'authenticated', ids['editor'], f"select public.salon_restore_row('rooms', {aud_r})", expect_err='Rm N1 already exists')
    jcall(ids['editor'], f"select public.salon_remove_room('{ar2['id']}', 1)")
    case('room restore record: viewer refused', 'viewer', 'authenticated', ids['viewer'], f"select public.salon_restore_row('rooms', {aud_r})", expect_err='Not authorized')
    jcall(ids['editor'], f"select public.salon_restore_row('rooms', {aud_r})")
    back = json.loads(scalar(f"select json_build_object('sort', sort, 'v', version, 'dims', dims, 'room_id', room_id) from salon.rooms where id = '{ar['id']}'"))
    check(back['sort'] == arow['sort'] and back['v'] == 2 and back['dims'] == '8x9' and back['room_id'] == 'N1', 'room restore record: same id, position, details; version +1')
    case('room restore record: a second restore is refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_restore_row('rooms', {aud_r})", expect_err='already back')
    # An imported room removed and restored keeps its imported original and baseline.
    if qrnum and not scalar(f"select 1 from salon.discrepancy_links where kind = 'rooms' and salon_code = '{qrsal}' and room_id = '{qrnum}' limit 1"):
        cur_q = scalar(f"select version from salon.rooms where id = '{qrid}'")
        jcall(ids['editor'], f"select public.salon_remove_room('{qrid}', {cur_q})")
        aq = scalar(f"select max(id) from app.audit_log where table_name = 'rooms' and row_id = '{qrid}' and action = 'delete'")
        jcall(ids['editor'], f"select public.salon_restore_row('rooms', {aq})")
        check(scalar(f"select source_snapshot is not null and sort = {qrsort} from salon.rooms where id = '{qrid}'") == 't', 'room restore record: an imported room comes back at its position with its imported original')
    # Beds stay visible: every bed is in a bed room.
    hidden = scalar("select count(*) from salon.room_equipment e join salon.rooms r on r.salon_code = e.salon_code and r.sort = e.room_sort where r.level in ('empty','util')")
    check(hidden == '0', 'rooms: no bed sits in an Empty or Utility room')
    procs = []
    cur_rv = scalar(f"select version from salon.rooms where id = '{brid}'")
    for i in range(8):
        sql = as_role('authenticated', ids['editor'], f"select public.salon_update_room('{brid}', {cur_rv}, '{{\"w\":{i + 50}}}'::jsonb)->>'version'")
        procs.append(subprocess.Popen([pg_bin('psql'), '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-h', SOCK, '-U', 'postgres', '-d', DB, '-c', sql], text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE))
    res_ = [(q.communicate(), q.returncode) for q in procs]
    won = sum(1 for (_, _), rc in res_ if rc == 0)
    check(won == 1 and sum(1 for (_, e_), rc in res_ if rc and 'Someone else changed this' in e_) == 7, f'8 simultaneous room edits: {won} won, the rest told "Someone else changed this"')
    procs = []
    for i in range(8):
        sql = as_role('authenticated', ids['editor'], f"select public.salon_add_room('{brsal}', jsonb_build_object('level', 'empty', 'room_id', 'P{i}', 'x', {i}, 'y', 1, 'w', 2, 'h', 2))->>'id'")
        procs.append(subprocess.Popen([pg_bin('psql'), '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-h', SOCK, '-U', 'postgres', '-d', DB, '-c', sql], text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE))
    res_ = [(q.communicate(), q.returncode) for q in procs]
    check(all(rc == 0 for _, rc in res_) and scalar(f"select count(distinct sort) = count(*) from salon.rooms where salon_code = '{brsal}'") == 't', '8 simultaneous room adds: all saved at distinct positions')

    # ---- Lease: lease facts, documents, actions, billbacks --------------------------------------
    LC = psql("select salon_code from salon.leases order by sort limit 1").stdout.strip()
    lv0 = scalar(f"select version from salon.leases where salon_code = '{LC}'")
    lupd = lambda v, ch, c=None: f"select public.salon_update_lease('{c or LC}', {v}, '{json.dumps(ch)}'::jsonb)"
    for who, role, uid, label in [('viewer', 'authenticated', ids['viewer'], 'viewer'), ('signed in, no role', 'authenticated', ids['norole'], 'no-role user'), ('expired editor', 'authenticated', extra['editor_expired'], 'expired editor')]:
        case(f'lease edit: {label} refused', who, role, uid, lupd(lv0, {'owner': 'X'}), expect_err='Not authorized')
        case(f'lease document add: {label} refused', who, role, uid, f"select public.salon_add_lease_document('{LC}', '{{\"file_name\":\"a.pdf\"}}'::jsonb)", expect_err='Not authorized')
        case(f'lease action add: {label} refused', who, role, uid, "select public.salon_add_lease_action('{\"action\":\"x\"}'::jsonb)", expect_err='Not authorized')
        case(f'billback add: {label} refused', who, role, uid, "select public.salon_add_billback('{\"code\":\"%s\",\"store\":\"s\",\"what\":\"w\",\"low\":1,\"high\":2}'::jsonb)" % LC, expect_err='Not authorized')
    for fn, args in [('salon_update_lease', f"'{LC}', 1, '{{\"owner\":\"X\"}}'::jsonb"), ('salon_add_lease_document', f"'{LC}', '{{\"file_name\":\"a.pdf\"}}'::jsonb"), ('salon_remove_lease_document', f"'{ZERO}', 1"),
                     ('salon_add_lease_action', "'{\"action\":\"x\"}'::jsonb"), ('salon_remove_lease_action', f"'{ZERO}', 1"), ('salon_add_billback', "'{}'::jsonb"), ('salon_remove_billback', f"'{ZERO}', 1")]:
        case(f'{fn}: anonymous refused', 'anonymous', 'anon', None, f'select public.{fn}({args})', expect_err='permission denied')
    case('lease: editor cannot write the tables directly', 'editor', 'authenticated', ids['editor'], "update salon.leases set owner = 'x'", expect_err='permission denied')
    for label, ch, msg in [
        ('expires not a date', {'expires': 'soon'}, 'expires must be a date like 2027-06-30'), ('expires impossible date', {'expires': '2027-02-30'}, 'expires must be a date'), ('notice deadline US format', {'notice_deadline': '6/30/2027'}, 'notice_deadline must be a date'),
        ('location blank', {'location': ' '}, 'location cannot be blank'), ('status over 40', {'status': 's' * 41}, 'status is too long (at most 40 characters)'), ('options over 400', {'options': 'o' * 401}, 'options is too long'),
        ('term note over 1000', {'term_note': 't' * 1001}, 'term_note is too long'), ('control character', {'term_note': 'a\u0001b'}, 'term_note cannot contain control characters'),
        ('number in a text field', {'owner': 5}, 'owner must be text'), ('nested text over 1000', {'cam_cap': 'c' * 1001}, 'cam_cap is too long'), ('nested number', {'cam_cap': 5}, 'cam_cap must be text'),
        ('gaps not a list', {'hvac_gaps': 'x'}, 'hvac_gaps must be a list of text'), ('gaps item not text', {'hvac_gaps': [1]}, 'hvac_gaps must be a list of text'),
        ('31 gaps', {'hvac_gaps': ['g'] * 31}, 'hvac_gaps has too many items'), ('gap over 600', {'hvac_gaps': ['g' * 601]}, 'hvac_gaps has an item longer than 600'),
        ('off-list field', {'sort': 1}, 'cannot be edited'), ('nested object itself', {'cam': {}}, 'cannot be edited'), ('empty change', {}, 'No changes given'),
        ('tab in a short field (owner)', {'owner': 'a\tb'}, 'owner cannot contain line breaks or control characters'), ('line break in a short field (status)', {'status': 'a\nb'}, 'status cannot contain line breaks'),
        ('line break in a short nested field (cam_share)', {'cam_share': 'a\nb'}, 'cam_share cannot contain line breaks'), ('line break in location', {'location': 'a\nb'}, 'location cannot contain line breaks')]:
        case(f'lease validation: {label} refused', 'editor', 'authenticated', ids['editor'], lupd(lv0, ch), expect_err=msg)
    case('lease edit: unknown lease is SL404', 'editor', 'authenticated', ids['editor'], lupd(1, {'owner': 'X'}, 'ZZ-NOPE'), expect_err='no longer exists')
    hv_keys0 = json.loads(scalar(f"select json_agg(k) from (select json_object_keys(hvac_lease) k from salon.leases where salon_code = '{LC}') x"))
    cam0 = json.loads(scalar(f"select cam::text from salon.leases where salon_code = '{LC}'"))
    l1 = jcall(ids['editor'], lupd(lv0, {'expires': '2030-01-31', 'location': ' New Place ', 'hvac_maintains': ' Landlord ', 'cam_cap': 'Capped at 3%', 'quick_limit': 'line one\nline two',
                                         'hvac_gaps': [' first ', '', 'second'], 'term_note': 'multi\nline'}))
    row = json.loads(scalar(f"select json_build_object('expires', expires, 'location', location, 'hm', hvac_lease ->> 'maintains', 'gaps', hvac_lease -> 'gaps', 'hk', (select json_agg(k) from json_object_keys(hvac_lease) k), "
                            f"'cam', cam, 'ql', quick ->> 'limit', 'tn', term_note, 'v', version, 'origin', origin, 'by', updated_by) from salon.leases where salon_code = '{LC}'"))
    cam_exp = dict(cam0)
    cam_exp['cap'] = 'Capped at 3%'
    check(set(l1) == {'code', 'version', 'updated_at'} and row['expires'] == '2030-01-31' and row['location'] == 'New Place' and row['hm'] == 'Landlord' and row['gaps'] == ['first', 'second']
          and row['hk'] == hv_keys0 and row['cam'] == cam_exp and list(row['cam']) == list(cam0) and row['ql'] == 'line one\nline two' and row['tn'] == 'multi\nline' and row['origin'] == 'manual' and row['by'] == str(ids['editor']),
          'lease edit: facts and nested fields saved, trimmed, blank list items dropped, line breaks kept in long text; nested objects keep their keys and order; untouched nested values unchanged')
    ds = jcall(ids['viewer'], 'select public.salon_dataset()')
    check(ds['LEASES'][LC]['cam']['cap'] == 'Capped at 3%' and ds['LEASES'][LC]['hvacLease']['gaps'] == ['first', 'second'] and ds['meta']['leases'][LC]['version'] == 2, 'lease edit: the dataset shows it and meta.leases carries the version')
    case('lease edit: stale version is a conflict', 'editor', 'authenticated', ids['editor'], lupd(lv0, {'owner': 'X'}), expect_err='Someone else changed this')
    lh = jcall(H, f"select public.salon_history('leases', '{LC}')")
    lcols = {c['column'] for x in lh['entries'] for c in x['changes']}
    check({'expires', 'location', 'hvac_maintains', 'cam_cap', 'quick_limit', 'hvac_gaps', 'term_note'} <= lcols and 'cam' not in lcols and lh['source']['cam_cap'] == cam0['cap'], f'lease history: flat field names incl. nested ones, with imported values ({sorted(lcols)[:6]}...)')
    jcall(ids['editor'], f"select public.salon_restore_value('leases', '{LC}', {l1['version']}, 'cam_cap', {lh['entries'][0]['id']})")
    check(json.loads(scalar(f"select cam::text from salon.leases where salon_code = '{LC}'")) == cam0, 'lease restore_value: the old nested value is back, the cam object is as before')
    jcall(ids['editor'], f"select public.salon_revert_to_source('leases', '{LC}', {int(l1['version']) + 1}, 'hvac_maintains')")
    check(scalar(f"select hvac_lease ->> 'maintains' from salon.leases where salon_code = '{LC}'") == lh['source']['hvac_maintains'], 'lease revert to source: the imported nested value is back')
    # A nested key the stored object does not have yet is appended (never "saved" without effect).
    psql(f"update salon.leases set cam = (cam::jsonb - 'risk')::json where salon_code = '{LC}'")
    lvn = scalar(f"select version from salon.leases where salon_code = '{LC}'")
    jcall(ids['editor'], lupd(lvn, {'cam_risk': 'Appended risk'}))
    camn = json.loads(scalar(f"select cam::text from salon.leases where salon_code = '{LC}'"))
    check(camn.get('risk') == 'Appended risk' and list(camn)[-1] == 'risk' and {k: v for k, v in camn.items() if k != 'risk'} == {k: v for k, v in cam0.items() if k != 'risk'},
          'lease edit: a nested key missing from the stored object is appended, the other keys are untouched')
    psql(f"update salon.leases set cam = '{json.dumps(cam0)}'::json where salon_code = '{LC}'")
    # Long text keeps its line breaks; short text does not.
    lvl_ = scalar(f"select version from salon.leases where salon_code = '{LC}'")
    jcall(ids['editor'], lupd(lvl_, {'required_action': 'one\ntwo', 'dir_issues': 'a\nb'}))
    check(scalar(f"select required_action from salon.leases where salon_code = '{LC}'") == 'one\ntwo', 'lease edit: long text (required action) keeps its line breaks')
    procs = []
    cur_lv = scalar(f"select version from salon.leases where salon_code = '{LC}'")
    for i in range(8):
        sql = as_role('authenticated', ids['editor'], f"select public.salon_update_lease('{LC}', {cur_lv}, '{{\"owner\":\"P{i}\"}}'::jsonb)->>'version'")
        procs.append(subprocess.Popen([pg_bin('psql'), '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-h', SOCK, '-U', 'postgres', '-d', DB, '-c', sql], text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE))
    res_ = [(q.communicate(), q.returncode) for q in procs]
    won = sum(1 for (_, _), rc in res_ if rc == 0)
    check(won == 1 and sum(1 for (_, e_), rc in res_ if rc and 'Someone else changed this' in e_) == 7, f'8 simultaneous lease edits: {won} won, the rest told "Someone else changed this"')
    # Documents
    dd = psql(f"select id || '|' || version || '|' || file_name || '|' || sort from salon.lease_documents where salon_code = '{LC}' order by sort limit 1").stdout.strip()
    ddid, ddver, ddname, ddsort = dd.split('|')
    ref_doc = psql("select d.id || '|' || d.version || '|' || d.salon_code || '|' || d.file_name from salon.lease_documents d join salon.discrepancy_links k on k.kind = 'documents' and k.salon_code = d.salon_code and k.file_name = d.file_name limit 1").stdout.strip()
    case('lease document: duplicate name (any case) refused on add', 'editor', 'authenticated', ids['editor'], f"select public.salon_add_lease_document('{LC}', jsonb_build_object('file_name', upper('{ddname}')))", expect_err='already listed')
    case('lease document: blank name refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_add_lease_document('{LC}', '{{\"file_name\":\" \"}}'::jsonb)", expect_err='file_name cannot be blank')
    case('lease document: off-list field refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_add_lease_document('{LC}', '{{\"file_name\":\"a.pdf\",\"sort\":1}}'::jsonb)", expect_err='cannot be set on a new document')
    case('lease document: unknown lease is SL404', 'editor', 'authenticated', ids['editor'], "select public.salon_add_lease_document('ZZ-NOPE', '{\"file_name\":\"a.pdf\"}'::jsonb)", expect_err='no longer exists')
    nd = jcall(ids['editor'], f"select public.salon_add_lease_document('{LC}', '{{\"file_name\":\" New Amendment.pdf \"}}'::jsonb)")
    check(scalar(f"select file_name || '|' || origin || '|' || (sort > {ddsort})::text from salon.lease_documents where id = '{nd['id']}'") == 'New Amendment.pdf|manual|true', 'lease document add: trimmed, origin manual, appended')
    rn = jcall(ids['editor'], f"select public.salon_update_lease_document('{nd['id']}', 1, '{{\"file_name\":\"New Amendment 2.pdf\"}}'::jsonb)")
    jcall(ids['editor'], f"select public.salon_remove_lease_document('{nd['id']}', {rn['version']})")
    auddoc = scalar(f"select max(id) from app.audit_log where table_name = 'lease_documents' and row_id = '{nd['id']}' and action = 'delete'")
    nd2 = jcall(ids['editor'], f"select public.salon_add_lease_document('{LC}', '{{\"file_name\":\"New Amendment 2.pdf\"}}'::jsonb)")
    case('lease document restore record: refused while the name is listed again', 'editor', 'authenticated', ids['editor'], f"select public.salon_restore_row('lease_documents', {auddoc})", expect_err='already listed for this lease')
    jcall(ids['editor'], f"select public.salon_remove_lease_document('{nd2['id']}', 1)")
    jcall(ids['editor'], f"select public.salon_restore_row('lease_documents', {auddoc})")
    check(scalar(f"select file_name || '|' || version from salon.lease_documents where id = '{nd['id']}'") == 'New Amendment 2.pdf|3', 'lease document restore record: same id, name and place, version +1')
    if ref_doc:
        rdid, rdver, rdsal, rdname = ref_doc.split('|')
        case('lease document: a file named in the register cannot be renamed', 'editor', 'authenticated', ids['editor'], f"select public.salon_update_lease_document('{rdid}', {rdver}, '{{\"file_name\":\"zz.pdf\"}}'::jsonb)", expect_err='is named in item')
        case('lease document: a file named in the register cannot be removed', 'editor', 'authenticated', ids['editor'], f"select public.salon_remove_lease_document('{rdid}', {rdver})", expect_err='is named in item')
    # Actions
    ac = psql("select a.id || '|' || a.version || '|' || a.n from salon.lease_actions a where not exists (select 1 from salon.discrepancy_links k where k.kind = 'actions' and k.action_n = a.n) order by a.sort limit 1").stdout.strip()
    acid, acver, acn = ac.split('|')
    ref_ac = psql("select a.id || '|' || a.version || '|' || a.n from salon.lease_actions a join salon.discrepancy_links k on k.kind = 'actions' and k.action_n = a.n limit 1").stdout.strip()
    for label, ch, msg in [('action blank', {'action': ' '}, 'action cannot be blank'), ('due not a date', {'due': 'Friday'}, 'due must be a date'), ('status over 40', {'status': 's' * 41}, 'status is too long'),
                           ('codes not salon codes', {'codes': ['NOPE-1']}, 'codes must be salon codes that exist'), ('codes not a list', {'codes': 'KS'}, 'codes must be a list of text'), ('n is not editable', {'n': 9}, 'cannot be edited')]:
        case(f'lease action validation: {label} refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_update_lease_action('{acid}', {acver}, '{json.dumps(ch)}'::jsonb)", expect_err=msg)
    max_n = int(scalar("select max(n) from salon.lease_actions"))
    na = jcall(ids['editor'], f"select public.salon_add_lease_action(jsonb_build_object('action', ' Call the landlord ', 'codes', jsonb_build_array('{LC}'), 'due', '2030-03-01'))")
    nrow = json.loads(scalar(f"select json_build_object('n', n, 'status', status, 'codes', codes, 'action', action, 'origin', origin) from salon.lease_actions where id = '{na['id']}'"))
    check(nrow['n'] == max_n + 1 and nrow['status'] == 'Open' and nrow['codes'] == [LC] and nrow['action'] == 'Call the landlord' and nrow['origin'] == 'manual', 'lease action add: next number, status Open, codes list, trimmed')
    jcall(ids['editor'], f"select public.salon_update_lease_action('{na['id']}', 1, '{{\"status\":\"Done\",\"codes\":[]}}'::jsonb)")
    jcall(ids['editor'], f"select public.salon_remove_lease_action('{na['id']}', 2)")
    na2 = jcall(ids['editor'], "select public.salon_add_lease_action('{\"action\":\"Another\"}'::jsonb)")
    check(int(scalar(f"select n from salon.lease_actions where id = '{na2['id']}'")) == max_n + 2, 'lease action: a removed action number is never reused')
    audac = scalar(f"select max(id) from app.audit_log where table_name = 'lease_actions' and row_id = '{na['id']}' and action = 'delete'")
    jcall(ids['editor'], f"select public.salon_restore_row('lease_actions', {audac})")
    check(scalar(f"select n || '|' || status || '|' || version from salon.lease_actions where id = '{na['id']}'") == f'{max_n + 1}|Done|3', 'lease action restore record: same id and number, details as removed, version +1')
    jcall(ids['editor'], f"select public.salon_remove_lease_action('{na2['id']}', 1)")
    if ref_ac:
        raid, raver, ran = ref_ac.split('|')
        case('lease action: an action named in the register cannot be removed', 'editor', 'authenticated', ids['editor'], f"select public.salon_remove_lease_action('{raid}', {raver})", expect_err='is named in item')
    ah_ = jcall(H, f"select public.salon_history('lease_actions', '{na['id']}')")
    check(len(ah_['entries']) >= 2, 'lease action history: edit and removal/restore entries')
    # Billbacks
    bb = psql("select id || '|' || version from salon.billbacks order by sort limit 1").stdout.strip()
    bbid, bbver = bb.split('|')
    for label, ch, msg in [('code not a salon', {'code': 'NOPE-1'}, 'code must be a salon code that exists'), ('low negative', {'low': -1}, 'low must be an amount between 0 and 10000000'), ('high as text', {'high': '5'}, 'high must be an amount'),
                           ('3 decimals', {'low': 1.234}, 'low can have at most 2 decimals'), ('store blank', {'store': ''}, 'store cannot be blank'), ('low above high', {'low': 99999999}, 'low must be an amount')]:
        case(f'billback validation: {label} refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_update_billback('{bbid}', {bbver}, '{json.dumps(ch)}'::jsonb)", expect_err=msg)
    case('billback: low above high refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_update_billback('{bbid}', {bbver}, jsonb_build_object('low', {float(scalar(f"select high from salon.billbacks where id = '{bbid}'")) + 1}))", expect_err='low cannot be more than high')
    case('billback add: required fields', 'editor', 'authenticated', ids['editor'], f"select public.salon_add_billback('{{\"code\":\"{LC}\",\"store\":\"S\",\"what\":\"W\",\"low\":1}}'::jsonb)", expect_err='high is required')
    case('billback add: low above high refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_add_billback('{{\"code\":\"{LC}\",\"store\":\"S\",\"what\":\"W\",\"low\":5,\"high\":2}}'::jsonb)", expect_err='low cannot be more than high')
    b1 = jcall(ids['editor'], f"select public.salon_update_billback('{bbid}', {bbver}, '{{\"status\":\"Paid\",\"high\":1234.5,\"notes\":\"two\\nlines\"}}'::jsonb)")
    check(scalar(f"select status || '|' || high from salon.billbacks where id = '{bbid}'") == 'Paid|1234.5', 'billback edit: saved')
    nb = jcall(ids['editor'], f"select public.salon_add_billback('{{\"code\":\"{LC}\",\"store\":\" Store \",\"what\":\"Fix roof\",\"low\":100,\"high\":250.75}}'::jsonb)")
    check(scalar(f"select store || '|' || status || '|' || origin from salon.billbacks where id = '{nb['id']}'") == 'Store|Open|manual', 'billback add: trimmed, status Open, origin manual')
    jcall(ids['editor'], f"select public.salon_remove_billback('{nb['id']}', 1)")
    audb = scalar(f"select max(id) from app.audit_log where table_name = 'billbacks' and row_id = '{nb['id']}' and action = 'delete'")
    jcall(ids['editor'], f"select public.salon_restore_row('billbacks', {audb})")
    check(scalar(f"select what || '|' || version from salon.billbacks where id = '{nb['id']}'") == 'Fix roof|2', 'billback restore record: same id and details, version +1')
    bh = jcall(H, f"select public.salon_history('billbacks', '{bbid}')")
    jcall(ids['editor'], f"select public.salon_restore_value('billbacks', '{bbid}', {b1['version']}, 'status', {bh['entries'][0]['id']})")
    check(scalar(f"select status from salon.billbacks where id = '{bbid}'") != 'Paid', 'billback restore_value: the old status is back')
    # ids
    ds = jcall(ids['viewer'], 'select public.salon_dataset()')
    check(len(ds['ids']['lease_actions']) == len(ds['ACTIONS']) and len(ds['ids']['billbacks']) == len(ds['BILLBACKS']) and all(len(ds['ids']['lease_documents'].get(c, [])) == len(l['documents']) for c, l in ds['LEASES'].items()),
          'ids.lease_documents / lease_actions / billbacks line up with the dataset')
    rl = jcall(H, "select public.salon_removed_records('lease_actions', '*')")
    check(isinstance(rl, list), 'removed actions list answers (portfolio-wide)')

    # ---- Data gaps: typed notes, resolved findings, settings, discrepancy actions ---------------
    GS = psql("select salon_code from salon.data_gaps group by salon_code order by count(*) desc, salon_code limit 1").stdout.strip()
    gaps_ = [r_ for r_ in scalar(f"select string_agg(item, E'\\n' order by sort) from salon.data_gaps where salon_code = '{GS}'").splitlines() if r_]
    for who, role, uid, label in [('viewer', 'authenticated', ids['viewer'], 'viewer'), ('signed in, no role', 'authenticated', ids['norole'], 'no-role user'), ('expired editor', 'authenticated', extra['editor_expired'], 'expired editor')]:
        case(f'gap note add: {label} refused', who, role, uid, f"select public.salon_add_gap_note('{GS}', '{{\"text\":\"x\"}}'::jsonb)", expect_err='Not authorized')
        case(f'gap resolve: {label} refused', who, role, uid, f"select public.salon_resolve_gap('{GS}', jsonb_build_object('gap', 'x', 'note', 'n'))", expect_err='Not authorized')
        case(f'discrepancy action: {label} refused', who, role, uid, "select public.salon_resolve_discrepancy('S-01', 1, 'confirm_newer', 'n')", expect_err='Not authorized')
    for fn, args in [('salon_add_gap_note', f"'{GS}', '{{\"text\":\"x\"}}'::jsonb"), ('salon_remove_gap_note', f"'{ZERO}', 1"), ('salon_resolve_gap', f"'{GS}', '{{\"gap\":\"x\",\"note\":\"n\"}}'::jsonb"),
                     ('salon_reopen_gap', f"'{ZERO}', 1"), ('salon_resolve_discrepancy', "'S-01', 1, 'confirm_newer', 'n'"), ('salon_update_setting', "'stale_year', 1, '\"2027\"'::jsonb")]:
        case(f'{fn}: anonymous refused', 'anonymous', 'anon', None, f'select public.{fn}({args})', expect_err='permission denied')
    case('gap tables: editor cannot write them directly', 'editor', 'authenticated', ids['editor'], "update salon.gap_resolutions set note = 'x'", expect_err='permission denied')
    # Typed notes
    for label, expr, msg in [('blank', "'\" \"'", 'text cannot be blank'), ('over 300', f"'\"{'n' * 301}\"'", 'text is too long (at most 300 characters)'),
                             ('newline', "'\"a\\nb\"'", 'cannot contain line breaks'), ('number', "'5'", 'text must be text')]:
        case(f'gap note: {label} refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_add_gap_note('{GS}', jsonb_build_object('text', {expr}::jsonb))", expect_err=msg)
    case('gap note: unknown salon is SL404', 'editor', 'authenticated', ids['editor'], "select public.salon_add_gap_note('ZZ-NOPE', '{\"text\":\"x\"}'::jsonb)", expect_err='no longer exists')
    gn = jcall(ids['editor'], f"select public.salon_add_gap_note('{GS}', '{{\"text\":\" Call the landlord about the roof \"}}'::jsonb)")
    check(scalar(f"select text || '|' || origin || '|' || version from salon.manual_gap_notes where id = '{gn['id']}'") == 'Call the landlord about the roof|manual|1', 'gap note add: trimmed, origin manual')
    ds = jcall(ids['viewer'], 'select public.salon_dataset()')
    check(any(n_['id'] == gn['id'] and n_['text'] == 'Call the landlord about the roof' for n_ in ds['gapctx']['notes'][GS]) and gn['id'] in ds['meta']['manual_gap_notes'], 'gap note: shows in gapctx.notes and meta')
    gn2 = jcall(ids['editor'], f"select public.salon_update_gap_note('{gn['id']}', 1, '{{\"text\":\"Roof call done?\"}}'::jsonb)")
    case('gap note update: stale version is a conflict', 'editor', 'authenticated', ids['editor'], f"select public.salon_update_gap_note('{gn['id']}', 1, '{{\"text\":\"zz\"}}'::jsonb)", expect_err='Someone else changed this')
    gh = jcall(H, f"select public.salon_history('manual_gap_notes', '{gn['id']}')")
    jcall(ids['editor'], f"select public.salon_restore_value('manual_gap_notes', '{gn['id']}', {gn2['version']}, 'text', {gh['entries'][0]['id']})")
    check(scalar(f"select text from salon.manual_gap_notes where id = '{gn['id']}'") == 'Call the landlord about the roof', 'gap note restore_value: the old text is back')
    jcall(ids['editor'], f"select public.salon_remove_gap_note('{gn['id']}', 3)")
    rl = jcall(H, f"select public.salon_removed_records('manual_gap_notes', '{GS}')")
    check(len(rl) == 1 and 'roof' in rl[0]['label'], 'gap note remove: listed')
    jcall(ids['editor'], f"select public.salon_restore_row('manual_gap_notes', {rl[0]['audit_id']})")
    check(scalar(f"select count(*) from salon.manual_gap_notes where id = '{gn['id']}'") == '1', 'gap note restore record: back with the same id')
    # Resolved findings
    if gaps_:
        g0 = gaps_[0].replace("'", "''")
        case('gap resolve: a note is required', 'editor', 'authenticated', ids['editor'], f"select public.salon_resolve_gap('{GS}', jsonb_build_object('gap', '{g0}'))", expect_err='note is required')
        case('gap resolve: a blank note is refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_resolve_gap('{GS}', jsonb_build_object('gap', '{g0}', 'note', ' '))", expect_err='note cannot be blank')
        case('gap resolve: a note over 500 is refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_resolve_gap('{GS}', jsonb_build_object('gap', '{g0}', 'note', '{'n' * 501}'))", expect_err='note is too long')
        case('gap resolve: a finding that is not stored for the salon is refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_resolve_gap('{GS}', jsonb_build_object('gap', 'Not a real finding', 'note', 'n'))", expect_err='not in this salon')
        case('gap resolve: off-list field refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_resolve_gap('{GS}', jsonb_build_object('gap', '{g0}', 'note', 'n', 'sort', 1))", expect_err='cannot be set on a resolution')
        gr = jcall(ids['editor'], f"select public.salon_resolve_gap('{GS}', jsonb_build_object('gap', '{g0}', 'note', ' Checked on site '))")
        check(scalar(f"select note || '|' || origin || '|' || updated_by from salon.gap_resolutions where id = '{gr['id']}'") == f"Checked on site|manual|{ids['editor']}", 'gap resolve: saved with the note, origin manual, who did it')
        case('gap resolve: the same finding twice is refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_resolve_gap('{GS}', jsonb_build_object('gap', '{g0}', 'note', 'again'))", expect_err='already marked resolved')
        ds = jcall(ids['viewer'], 'select public.salon_dataset()')
        rs_ = [x for x in ds['gapctx']['resolved'][GS] if x['id'] == gr['id']]
        check(len(rs_) == 1 and rs_[0]['gap'] == gaps_[0] and rs_[0]['note'] == 'Checked on site' and rs_[0]['by'] == str(ids['editor']) and ds['SALONS'][GS]['gaps'] == gaps_, 'gap resolve: gapctx.resolved carries it; the stored findings themselves are unchanged')
        jcall(ids['editor'], f"select public.salon_reopen_gap('{gr['id']}', 1)")
        check(scalar(f"select count(*) from salon.gap_resolutions where id = '{gr['id']}'") == '0', 'gap reopen: the resolution is removed')
        gr2 = jcall(ids['editor'], f"select public.salon_resolve_gap('{GS}', jsonb_build_object('gap', '{g0}', 'note', 'second time'))")
        aud_gr = scalar(f"select max(id) from app.audit_log where table_name = 'gap_resolutions' and row_id = '{gr['id']}' and action = 'delete'")
        case('gap reopen: restoring the old resolution is refused while the finding is resolved again', 'editor', 'authenticated', ids['editor'], f"select public.salon_restore_row('gap_resolutions', {aud_gr})", expect_err='already marked resolved')
        jcall(ids['editor'], f"select public.salon_reopen_gap('{gr2['id']}', 1)")
        jcall(ids['editor'], f"select public.salon_restore_row('gap_resolutions', {aud_gr})")
        check(scalar(f"select note from salon.gap_resolutions where id = '{gr['id']}'") == 'Checked on site', 'gap resolution restore record: the first resolution is back with its note')
        jcall(ids['editor'], f"select public.salon_reopen_gap('{gr['id']}', 2)")
    # Settings (hub_admin only)
    sv = scalar("select version from salon.settings where key = 'stale_year'")
    case('setting: an editor (not admin) is refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_update_setting('stale_year', {sv}, '\"2027\"'::jsonb)", expect_err='Only a Leadership Hub administrator')
    case('setting: a viewer is refused', 'viewer', 'authenticated', ids['viewer'], f"select public.salon_update_setting('stale_year', {sv}, '\"2027\"'::jsonb)", expect_err='Only a Leadership Hub administrator')
    case('setting: not a year is refused', 'admin', 'authenticated', ids['admin'], f"select public.salon_update_setting('stale_year', {sv}, '\"abcd\"'::jsonb)", expect_err='stale_year must be a year like 2026')
    case('setting: 1999 is refused', 'admin', 'authenticated', ids['admin'], f"select public.salon_update_setting('stale_year', {sv}, '\"1999\"'::jsonb)", expect_err='stale_year must be a year')
    case('setting: a number is refused', 'admin', 'authenticated', ids['admin'], f"select public.salon_update_setting('stale_year', {sv}, '2027'::jsonb)", expect_err='stale_year must be a year')
    case('setting: another key is refused', 'admin', 'authenticated', ids['admin'], f"select public.salon_update_setting('other', 1, '\"2027\"'::jsonb)", expect_err='cannot be edited')
    st = jcall(ids['admin'], f"select public.salon_update_setting('stale_year', {sv}, '\"2027\"'::jsonb)")
    ds = jcall(ids['viewer'], 'select public.salon_dataset()')
    check(set(st) == {'key', 'version', 'updated_at'} and ds['gapctx']['settings']['stale_year'] == '2027' and ds['meta']['settings']['stale_year']['version'] == st['version'], 'setting: admin changed stale_year; viewers see it in gapctx')
    case('setting: stale version is a conflict', 'admin', 'authenticated', ids['admin'], f"select public.salon_update_setting('stale_year', {sv}, '\"2028\"'::jsonb)", expect_err='Someone else changed this')
    check(scalar(f"select count(*) from app.audit_log where table_name = 'settings' and row_id = 'stale_year' and user_id = '{ids['admin']}'") == '1', 'setting: audited under the admin with the key as row id')
    jcall(ids['admin'], f"select public.salon_update_setting('stale_year', {st['version']}, '\"2026\"'::jsonb)")
    cv = scalar("select version from salon.settings where key = 'computed_gaps'")
    check(ds['gapctx']['settings']['computed_gaps'] == 'off', 'setting: rule-based gaps are OFF by default (the Gaps tabs match the published page)')
    case('setting: computed_gaps: an editor is refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_update_setting('computed_gaps', {cv}, '\"on\"'::jsonb)", expect_err='Only a Leadership Hub administrator')
    case('setting: computed_gaps: only on or off', 'admin', 'authenticated', ids['admin'], f"select public.salon_update_setting('computed_gaps', {cv}, '\"maybe\"'::jsonb)", expect_err='computed_gaps must be on or off')
    case('setting: computed_gaps: a boolean is refused', 'admin', 'authenticated', ids['admin'], f"select public.salon_update_setting('computed_gaps', {cv}, 'true'::jsonb)", expect_err='computed_gaps must be on or off')
    case('setting: computed_gaps: stale version is a conflict', 'admin', 'authenticated', ids['admin'], f"select public.salon_update_setting('computed_gaps', 99, '\"on\"'::jsonb)", expect_err='Someone else changed this')
    on_ = jcall(ids['admin'], f"select public.salon_update_setting('computed_gaps', {cv}, '\"on\"'::jsonb)")
    check(jcall(ids['viewer'], 'select public.salon_dataset()')['gapctx']['settings']['computed_gaps'] == 'on', 'setting: admin turned rule-based gaps on; viewers see it in gapctx')
    jcall(ids['admin'], f"select public.salon_update_setting('computed_gaps', {on_['version']}, '\"off\"'::jsonb)")
    # Discrepancy actions
    dq = psql("select id || '|' || version || '|' || status || '|' || original || '|' || newer from salon.discrepancies order by sort limit 1").stdout.strip()
    did, dver, dstatus, dorig, dnewer = dq.split('|')
    for label, args, msg in [('unknown action', f"'{did}', {dver}, 'shrug', 'n'", 'action must be one of'), ('blank note', f"'{did}', {dver}, 'confirm_newer', ' '", 'note cannot be blank'),
                             ('note over 500', f"'{did}', {dver}, 'confirm_newer', '{'n' * 501}'", 'note is too long')]:
        case(f'discrepancy action: {label} refused', 'editor', 'authenticated', ids['editor'], f'select public.salon_resolve_discrepancy({args})', expect_err=msg)
    case('discrepancy action: unknown item is SL404', 'editor', 'authenticated', ids['editor'], "select public.salon_resolve_discrepancy('NOPE-9', 1, 'confirm_newer', 'n')", expect_err='no longer exists')
    d1 = jcall(ids['editor'], f"select public.salon_resolve_discrepancy('{did}', {dver}, 'confirm_newer', ' Marissa confirmed ')")
    drow = json.loads(scalar(f"select json_build_object('status', status, 'note', resolution_note, 'by', resolved_by, 'at', resolved_at is not null, 'orig', original, 'newer', newer, 'v', version) from salon.discrepancies where id = '{did}'"))
    check(drow['status'] == 'confirmed' and drow['note'] == 'Marissa confirmed' and drow['by'] == str(ids['editor']) and drow['at'] and drow['orig'] == dorig and drow['newer'] == dnewer and set(d1) == {'id', 'version', 'updated_at'},
          'discrepancy: Confirm newer -> confirmed with the note, who and when; both source values untouched')
    ds = jcall(ids['viewer'], 'select public.salon_dataset()')
    check(next(x for x in ds['HUB']['discrepancies'] if x['id'] == did)['status'] == 'confirmed' and ds['gapctx']['discrepancies'][did]['note'] == 'Marissa confirmed', 'discrepancy: the dataset shows the status and gapctx the resolution note')
    case('discrepancy: confirming twice is refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_resolve_discrepancy('{did}', {d1['version']}, 'confirm_newer', 'again')", expect_err='already confirmed')
    case('discrepancy: stale version is a conflict', 'editor', 'authenticated', ids['editor'], f"select public.salon_resolve_discrepancy('{did}', {dver}, 'keep_original', 'x')", expect_err='Someone else changed this')
    d2 = jcall(ids['editor'], f"select public.salon_resolve_discrepancy('{did}', {d1['version']}, 'keep_original', 'Original is right')")
    check(scalar(f"select status from salon.discrepancies where id = '{did}'") == 'resolved', 'discrepancy: Keep original -> resolved')
    d3 = jcall(ids['editor'], f"select public.salon_resolve_discrepancy('{did}', {d2['version']}, 'mark_disputed', 'Landlord disagrees')")
    check(scalar(f"select status from salon.discrepancies where id = '{did}'") == 'disputed', 'discrepancy: Mark disputed -> disputed')
    jcall(ids['editor'], f"select public.salon_resolve_discrepancy('{did}', {d3['version']}, 'reopen', 'Looking again')")
    drow = json.loads(scalar(f"select json_build_object('status', status, 'by', resolved_by, 'at', resolved_at) from salon.discrepancies where id = '{did}'"))
    check(drow['status'] == dstatus and drow['by'] is None and drow['at'] is None, f'discrepancy: Reopen returns to the imported status ({dstatus}) and clears who/when; the history keeps every step')
    dh = jcall(H, f"select public.salon_history('discrepancies', '{did}')")
    check(len(dh['entries']) == 4 and all('status' in {c['column'] for c in x['changes']} for x in dh['entries']), 'discrepancy history: four entries, each with the status change')
    case('discrepancy: history entries cannot be restored (actions only)', 'editor', 'authenticated', ids['editor'], f"select public.salon_restore_value('discrepancies', '{did}', 5, 'status', {dh['entries'][0]['id']})", expect_err='Restore is not available')
    procs = []
    cur_dv = scalar(f"select version from salon.discrepancies where id = '{did}'")
    for i in range(8):
        sql = as_role('authenticated', ids['editor'], f"select public.salon_resolve_discrepancy('{did}', {cur_dv}, 'confirm_newer', 'race {i}')->>'version'")
        procs.append(subprocess.Popen([pg_bin('psql'), '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-h', SOCK, '-U', 'postgres', '-d', DB, '-c', sql], text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE))
    res_ = [(q.communicate(), q.returncode) for q in procs]
    won = sum(1 for (_, _), rc in res_ if rc == 0)
    check(won == 1 and sum(1 for (_, e_), rc in res_ if rc and 'Someone else changed this' in e_) == 7, f'8 simultaneous discrepancy actions: {won} won, the rest told "Someone else changed this"')


    case('audit log: admin can read it', 'admin', 'authenticated', ids['admin'], "select count(*) > 0 from app.audit_log", expect_ok='t')
    case('audit log: viewer sees nothing', 'viewer', 'authenticated', ids['viewer'], 'select count(*) from app.audit_log', expect_ok='0')
    case('config tables: viewer reads sheets', 'viewer', 'authenticated', ids['viewer'], 'select count(*) from salon.source_sheets', expect_ok='19')
    case('config tables: closed sheet has its exact workbook name', 'viewer', 'authenticated', ids['viewer'], "select count(*) from salon.source_sheets where sheet_name = 'O-Q St (Closed)' and ignored", expect_ok='1')
    case('config tables: no-role sees nothing', 'signed in, no role', 'authenticated', ids['norole'], 'select count(*) from salon.fill_levels', expect_ok='0')
    case('config tables: viewer cannot edit', 'viewer', 'authenticated', ids['viewer'], "update salon.fill_levels set level = 'x'", expect_err='permission denied')

    case('loader refuses to wipe edited data', 'service role', 'service_role', None, "select salon.load_dataset('{}'::json)", expect_err='refusing to overwrite')
    case('loader keeps the old, unguarded entry point closed', 'service role', 'service_role', None, "select salon.load_dataset_unchecked('{}'::json, '{}'::jsonb)", expect_err='permission denied')
    case('editors cannot run the loader', 'editor', 'authenticated', ids['editor'], "select salon.load_dataset('{}'::json, '{}'::jsonb, true)", expect_err='permission denied')
    edited_left = scalar(f"select version from salon.hvac_units where id = '{unit_id}'")
    failures += edited_left != '4'
    print(f'    {"PASS" if edited_left == "4" else "FAIL"}  the refused load left the edit in place (version {edited_left})')

    import_dataset(force=True)
    left = scalar("select count(*) from salon.hvac_units where version > 1 or origin = 'manual'")
    gone = scalar(f"select count(*) from salon.hvac_units where id = '{unit_id}'")
    ok = left == '0' and gone == '0'
    failures += not ok
    print(f'    {"PASS" if ok else "FAIL"}  forced load restores the baseline (edited rows left {left}); audit not flooded: '
          f'{scalar("select count(*) from app.audit_log")} rows')

    # QA: a delete leaves no edited row behind, but it is audited, and that blocks an unforced load.
    scalar("delete from salon.hvac_units where id = (select id from salon.hvac_units limit 1)")
    case('loader refuses after a person deletes a row', 'service role', 'service_role', None, "select salon.load_dataset('{}'::json)", expect_err='refusing to overwrite')
    import_dataset(force=True)
    forced = scalar("select forced from salon.imports order by id desc limit 1")
    ok = forced == 't' and scalar("select loaded_by is null from salon.imports order by id desc limit 1") == 't'
    failures += not ok
    print(f'    {"PASS" if ok else "FAIL"}  a forced load that wiped edits is recorded as forced in salon.imports')
    # ---- Room lock: a bed can never end up in an Empty/Utility room, whatever the interleaving (QA R1) ----
    import time as _time

    def overlap(first_sql, second_sql, first_uid, second_uid, hold=3):
        """Session A runs first_sql, then sleeps `hold` seconds before it commits; session B starts 1s later."""
        a_sql = as_role('authenticated', first_uid, f"{first_sql}; select pg_sleep({hold})")
        pa = subprocess.Popen([pg_bin('psql'), '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-h', SOCK, '-U', 'postgres', '-d', DB, '-c', a_sql],
                              text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        _time.sleep(1)
        t0 = _time.time()
        pb = psql(as_role('authenticated', second_uid, second_sql), check=False)
        waited = _time.time() - t0
        ao, ae = pa.communicate()
        return pa.returncode, ae, pb.returncode, pb.stderr, waited

    def fresh_bed_room(num):
        r = jcall(ids['editor'], f"select public.salon_add_room('{brsal}', jsonb_build_object('level', 'l2', 'room_id', '{num}', 'x', 5, 'y', 5, 'w', 30, 'h', 30))")
        return r['id'], r['version']

    lk_id, lk_ver = fresh_bed_room('LK1')
    arc, aerr, brc, berr, waited = overlap(rupd(lk_id, lk_ver, {'level': 'empty'}), f"select public.salon_add_bed('{lk_id}', jsonb_build_object('model', '{bmodel}'))", ids['editor'], ids['editor'])
    nb = int(scalar(f"select count(*) from salon.room_equipment e join salon.rooms r on r.salon_code = e.salon_code and r.sort = e.room_sort where r.id = '{lk_id}'"))
    lvl = scalar(f"select level from salon.rooms where id = '{lk_id}'")
    check(arc == 0 and lvl == 'empty' and brc != 0 and 'Empty' in berr and nb == 0 and waited > 1.5,
          f'room lock: add_bed waits for a room becoming Empty (waited {waited:.1f}s), then is refused; room Empty with {nb} beds')
    lk2_id, lk2_ver = fresh_bed_room('LK2')
    arc, aerr, brc, berr, waited = overlap(f"select public.salon_remove_room('{lk2_id}', {lk2_ver})", f"select public.salon_add_bed('{lk2_id}', jsonb_build_object('model', '{bmodel}'))", ids['editor'], ids['editor'])
    check(arc == 0 and brc != 0 and 'no longer exists' in berr and scalar(f"select count(*) from salon.rooms where id = '{lk2_id}'") == '0'
          and scalar(f"select count(*) from salon.room_equipment e where e.salon_code = '{brsal}' and not exists (select 1 from salon.rooms r where r.salon_code = e.salon_code and r.sort = e.room_sort)") == '0',
          'room lock: add_bed waits for a room being removed, then is refused (no orphan bed)')
    lk3_id, lk3_ver = fresh_bed_room('LK3')
    lb = jcall(ids['editor'], f"select public.salon_add_bed('{lk3_id}', jsonb_build_object('model', '{bmodel}'))")
    jcall(ids['editor'], f"select public.salon_remove_bed('{lb['id']}', {lb['version']})")
    bed_entry = scalar(f"select max(id) from app.audit_log where table_name = 'room_equipment' and action = 'delete' and row_id = '{lb['id']}'")
    arc, aerr, brc, berr, waited = overlap(rupd(lk3_id, lk3_ver, {'level': 'util'}), f"select public.salon_restore_row('room_equipment', {bed_entry})", ids['editor'], ids['editor'])
    check(arc == 0 and brc != 0 and 'Utility' in berr and scalar(f"select count(*) from salon.room_equipment where id = '{lb['id']}'") == '0',
          'room lock: restoring a bed waits for the room becoming Utility, then is refused')
    lk4_id, lk4_ver = fresh_bed_room('LK4')
    arc, aerr, brc, berr, waited = overlap(f"select public.salon_add_bed('{lk4_id}', jsonb_build_object('model', '{bmodel}'))", rupd(lk4_id, lk4_ver, {'level': 'empty'}), ids['editor'], ids['editor'])
    check(arc == 0 and brc != 0 and 'has 1 bed' in berr and scalar(f"select level from salon.rooms where id = '{lk4_id}'") == 'l2',
          'room lock: the reverse order also holds (the room change waits for the bed, then is refused)')
    for rid_ in (lk_id, lk3_id, lk4_id):
        pass

    # ---- Exact blank values: "" stays "" and NULL stays NULL through edit, restore and revert (QA R2) ----
    case('exact blank: the signed mark is not something a caller can set', 'editor', 'authenticated', ids['editor'],
         "select set_config('salon.change', '{\"kind\":\"restore\",\"ref\":1,\"tx\":\"1\",\"sig\":\"x\"}', true); select salon._exact_restore()", expect_err='permission denied')
    # Make the sample carry real empty strings (like Marissa's MO-STJ rooms): the column and its imported original agree.
    psql("""update salon.rooms set dims = '', source_snapshot = jsonb_set(source_snapshot, '{dims}', '""') where id = (select id from salon.rooms where dims is not null order by salon_code, sort limit 1);
            update salon.rooms set map_label = '', source_snapshot = jsonb_set(source_snapshot, '{map_label}', '""') where id = (select id from salon.rooms where map_label is not null order by salon_code desc, sort limit 1);
            update salon.rooms set label = '', source_snapshot = jsonb_set(source_snapshot, '{label}', '""') where id = (select id from salon.rooms where label is not null order by salon_code, sort desc limit 1);
            update salon.room_equipment set installed = '', article = '', source_snapshot = source_snapshot || '{"installed": "", "article": ""}' where id = (select id from salon.room_equipment where installed is not null order by salon_code, sort limit 1);
            update salon.salons set sqft = '', source_snapshot = jsonb_set(source_snapshot, '{sqft}', '""') where code = (select code from salon.salons where sqft is not null order by code limit 1)""")
    empties = scalar("select (select count(*) from salon.rooms where dims = '') + (select count(*) from salon.rooms where map_label = '') + (select count(*) from salon.rooms where label = '') "
                     "+ (select count(*) from salon.room_equipment where installed = '' or article = '') + (select count(*) from salon.salons where sqft = '')")
    check(int(empties) >= 3, f'exact blank: the sample now holds {empties} empty-string values next to NULLs')
    base_core = json.loads(scalar('select salon.build_dataset_core()'))
    spec = {
        'rooms': {'x': 7, 'y': 7, 'w': 9, 'h': 9, 'label': 'zz', 'dims': 'zz', 'map_label': 'zz', 'stand_up': 'toggle', 'inactive': 'toggle', 'room_id': 'RQ9', 'level': 'level'},
        'room_equipment': {'sn': 'ZZ-ROUNDTRIP', 'time': 'zz', 'variant': 'zz', 'notes': ['zz'], 'installed': 'zz', 'mfg': 'zz', 'article': 'zz', 'asset': 'zz'},
        'fixtures': {'what': 'zz', 'x': 7, 'y': 7, 'inside': 'toggle'},
        'doors': {'label': 'zz', 'x': 7, 'y': 7, 'w': 7, 'h': 7},
        'hvac_units': {'make': 'zz', 'model': 'zz', 'sn': 'ZZ-ROUNDTRIP', 'style': 'zz', 'type': 'zz', 'duct': 'zz', 'fuel': 'zz', 'location_note': 'zz', 'pos': 'zz'},
        'salons': {'brand_code': 'zz', 'phone': '555-123-4567', 'address': 'zz', 'sqft': '1,234', 'as_of': 'zz', 'sheet': 'zz', 'removed_note': 'zz', 'tv_counter': '61"', 'tv_lobby': '61"', 'tv_note': 'zz'},
    }
    fns = {'rooms': ('salon_update_room', 'uuid'), 'room_equipment': ('salon_update_bed', 'uuid'), 'fixtures': ('salon_update_fixture', 'uuid'),
           'doors': ('salon_update_door', 'uuid'), 'hvac_units': ('salon_update_hvac_unit', 'uuid'), 'salons': ('salon_update_salon', 'text')}
    rt_sql = f"""
      create temp table rt (tbl text, col text, outcome text, msg text);
      set local request.jwt.claims = '{json.dumps({"sub": str(ids["editor"]), "role": "authenticated"})}';
      do $do$
      declare
        spec jsonb := $spec${json.dumps(spec)}$spec$;
        fns jsonb := $fns${json.dumps({k: list(v) for k, v in fns.items()})}$fns$;
        t text; r record; c record; alt jsonb; curv jsonb; ver integer; rep jsonb; fn text; ty text;
      begin
        for t in select jsonb_object_keys(spec) order by 1 loop
          fn := fns -> t ->> 0; ty := fns -> t ->> 1;
          for r in execute format('select %s as id, version, to_jsonb(tt) as j from salon.%I tt where source_snapshot is not null order by 1', salon._row_key_sql(t), t) loop
            ver := r.version;
            for c in select key, value from jsonb_each(spec -> t) loop
              alt := c.value;
              curv := r.j -> c.key;
              if alt = '"toggle"'::jsonb then alt := to_jsonb(not (case when jsonb_typeof(curv) = 'boolean' then (curv)::text::boolean else false end)); end if;
              if alt = '"level"'::jsonb then alt := to_jsonb(case when curv #>> '{{}}' = 'l1' then 'l2' else 'l1' end); end if;
              begin
                execute format('select public.%I(%L::%s, %s, %L::jsonb)', fn, r.id, ty, ver, jsonb_build_object(c.key, alt)) into rep;
              exception when others then
                insert into rt values (t, c.key, 'refused', sqlerrm);
                continue;
              end;
              ver := (rep ->> 'version')::integer;
              begin
                execute format('select public.salon_revert_to_source(%L, %L, %s, %L)', t, r.id, ver, c.key) into rep;
                ver := (rep ->> 'version')::integer;
                insert into rt values (t, c.key, 'ok', null);
              exception when others then
                insert into rt values (t, c.key, 'REVERT FAILED', sqlerrm);
                exit;
              end;
            end loop;
          end loop;
        end loop;
      end
      $do$;
      select coalesce(json_agg(json_build_object('tbl', tbl, 'col', col, 'outcome', outcome, 'n', n, 'msg', msg)), '[]'::json)
      from (select tbl, col, outcome, count(*) as n, min(msg) as msg from rt group by 1, 2, 3) q;"""
    p_ = psql(f"begin; {rt_sql}; commit;", check=False)
    check(p_.returncode == 0, f'exact blank: edit-then-revert of every editable column of every row ran ({p_.stderr.strip()[:200]})')
    summary = json.loads(p_.stdout[p_.stdout.index('['):]) if p_.returncode == 0 else []
    bad = [x for x in summary if x['outcome'] == 'REVERT FAILED']
    done = {(x['tbl'], x['col']) for x in summary if x['outcome'] == 'ok'}
    never = [f'{t_}.{c_}' for t_, cols in spec.items() for c_ in cols if (t_, c_) not in done]
    check(not bad, f'exact blank: every revert worked {bad[:3]}')
    check(not never, f'exact blank: every listed column was edited and reverted at least once (never: {never}; why: {[(x["tbl"], x["col"], x["msg"]) for x in summary if x["outcome"] == "refused" and f"{x["tbl"]}.{x["col"]}" in never][:6]})')
    after_core = json.loads(scalar('select salon.build_dataset_core()'))
    diffs = []
    strict_diff(base_core, after_core, out=diffs)
    check(not diffs, f'exact blank: after edit-then-revert of everything build_dataset_core is identical to before (strict, incl. "" vs missing) {diffs[:3]}')
    # And through History: restore the empty-string value from an older entry puts "" back, not NULL.
    erid = scalar("select id from salon.rooms where dims = '' order by salon_code, sort limit 1")
    ev = scalar(f"select version from salon.rooms where id = '{erid}'")
    e1_ = jcall(ids['editor'], rupd(erid, ev, {'dims': '8 x 8'}))
    e2_ = jcall(ids['editor'], rupd(erid, e1_['version'], {'dims': ''}))
    check(scalar(f"select dims is null from salon.rooms where id = '{erid}'") == 't', 'exact blank: typing a blank still stores NULL ("not on file")')
    eh_ = jcall(H, f"select public.salon_history('rooms', '{erid}')")
    first_entry = next(x['id'] for x in eh_['entries'] if any(c['column'] == 'dims' and c['after'] == '8 x 8' and c['before'] == '' for c in x['changes']))
    jcall(ids['editor'], f"select public.salon_restore_value('rooms', '{erid}', {e2_['version']}, 'dims', {first_entry})")
    check(scalar(f"select dims = '' from salon.rooms where id = '{erid}'") == 't', 'exact blank: History restore of the imported empty string puts "" back (not NULL)')

    # ---- Documents (Phase 3): private bucket, storage policies, register / list / remove / restore / history ----
    def new_path(ext='pdf', code=None):
        return f"{code or brsal}/{uuid.uuid4()}.{ext}"

    def put_object(path, size=1234, mime='application/pdf'):
        psql(f"insert into storage.objects (bucket_id, name, metadata) values ('salon-documents', '{path}', '{json.dumps({'size': size, 'mimetype': mime})}'::jsonb)")

    bucket = json.loads(scalar("select json_build_object('public', public, 'limit', file_size_limit, 'types', allowed_mime_types) from storage.buckets where id = 'salon-documents'"))
    check(bucket['public'] is False and bucket['limit'] == 26214400 and len(bucket['types']) == 5 and 'application/pdf' in bucket['types'] and 'image/jpeg' in bucket['types'],
          'documents: the bucket is private, 25 MB, five file types')
    ins = lambda path, uid_: f"insert into storage.objects (bucket_id, name, owner, metadata) values ('salon-documents', '{path}', '{uid_}', '{{\"size\": 10, \"mimetype\": \"application/pdf\"}}'::jsonb)"
    for who, role, uid_, label in [('viewer', 'authenticated', ids['viewer'], 'viewer'), ('signed in, no role', 'authenticated', ids['norole'], 'no-role user'), ('expired editor', 'authenticated', extra['editor_expired'], 'expired editor')]:
        case(f'storage policy: {label} cannot upload', who, role, uid_, ins(new_path(), uid_), expect_err='row-level security')
    case('storage policy: anonymous cannot upload', 'anonymous', 'anon', None, ins(new_path(), ids['editor']), expect_err='row-level security')
    case('storage policy: editor cannot upload under an unknown salon', 'editor', 'authenticated', ids['editor'], ins(new_path(code='ZZ-NOPE'), ids['editor']), expect_err='row-level security')
    case('storage policy: editor cannot use a path that is not <code>/<uuid>.<ext>', 'editor', 'authenticated', ids['editor'], ins(f'{brsal}/my file.pdf', ids['editor']), expect_err='row-level security')
    case('storage policy: editor cannot upload another file type', 'editor', 'authenticated', ids['editor'], ins(new_path('exe'), ids['editor']), expect_err='row-level security')
    case('storage policy: editor cannot upload outside the salon folders', 'editor', 'authenticated', ids['editor'], ins(f'{uuid.uuid4()}.pdf', ids['editor']), expect_err='row-level security')
    good = new_path()
    case('storage policy: editor can upload a pdf under a salon code', 'editor', 'authenticated', ids['editor'], ins(good, ids['editor']))
    case('storage policy: viewer can read the object list', 'viewer', 'authenticated', ids['viewer'], f"select count(*) from storage.objects where name = '{good}'", expect_ok='1')
    case('storage policy: a signed-in user with no role sees no objects', 'signed in, no role', 'authenticated', ids['norole'], f"select count(*) from storage.objects where name = '{good}'", expect_ok='0')
    case('storage policy: nobody can delete an object through the API', 'editor', 'authenticated', ids['editor'],
         f"with d as (delete from storage.objects where name = '{good}' returning 1) select count(*) from d", expect_ok='0')
    case('storage policy: nobody can rename or overwrite an object through the API', 'editor', 'authenticated', ids['editor'],
         f"with d as (update storage.objects set name = '{new_path()}' where name = '{good}' returning 1) select count(*) from d", expect_ok='0')
    check(scalar(f"select count(*) from storage.objects where name = '{good}'") == '1', 'storage policy: the object is still there')

    reg = lambda code, path, name: f"select public.salon_register_file('{code}', '{path}', '{name.replace(chr(39), chr(39) * 2)}')"
    for who, role, uid_, label in [('viewer', 'authenticated', ids['viewer'], 'viewer'), ('signed in, no role', 'authenticated', ids['norole'], 'no-role user'), ('expired editor', 'authenticated', extra['editor_expired'], 'expired editor')]:
        case(f'register file: {label} refused', who, role, uid_, reg(brsal, good, 'Lease.pdf'), expect_err='Not authorized')
    case('file list: viewer allowed', 'viewer', 'authenticated', ids['viewer'], f"select public.salon_files('{brsal}')", expect_ok='[]')
    case('file list: no-role user refused', 'signed in, no role', 'authenticated', ids['norole'], f"select public.salon_files('{brsal}')", expect_err='Not authorized')
    case('register file: anonymous refused', 'anonymous', 'anon', None, reg(brsal, good, 'Lease.pdf'), expect_err='permission denied')
    for label, nm, msg in [('blank name', '  ', 'name cannot be blank'), ('121-character name', 'a' * 117 + '.pdf', 'name is too long'), ('slash in name', 'a/b.pdf', 'cannot contain line breaks, slashes'),
                           ('no extension', 'Lease', 'Only PDF, Word'), ('exe extension', 'run.exe', 'Only PDF, Word'), ('name type differs from the file', 'Lease.docx', 'file type does not match its name')]:
        case(f'register file: {label} refused', 'editor', 'authenticated', ids['editor'], reg(brsal, good, nm), expect_err=msg)
    case('register file: a path of another salon is refused', 'editor', 'authenticated', ids['editor'], reg('ZZ-NOPE', good, 'Lease.pdf'), expect_err='file location is not valid')
    case('register file: a path that is not ours is refused', 'editor', 'authenticated', ids['editor'], reg(brsal, 'somewhere/else.pdf', 'Lease.pdf'), expect_err='file location is not valid')
    case('register file: an object that was never uploaded is refused', 'editor', 'authenticated', ids['editor'], reg(brsal, new_path(), 'Lease.pdf'), expect_err='was not received')
    big = new_path(); put_object(big, 26214401)
    case('register file: over 25 MB refused (read from the stored object)', 'editor', 'authenticated', ids['editor'], reg(brsal, big, 'Big.pdf'), expect_err='too large')
    empty_ = new_path(); put_object(empty_, 0)
    case('register file: an empty file refused', 'editor', 'authenticated', ids['editor'], reg(brsal, empty_, 'Empty.pdf'), expect_err='file is empty')
    wrong = new_path('docx'); put_object(wrong, 100, 'application/pdf')
    case('register file: stored type that does not match the extension refused', 'editor', 'authenticated', ids['editor'], reg(brsal, wrong, 'Doc.docx'), expect_err='file type does not match')
    f1 = jcall(ids['editor'], reg(brsal, good, "Owner's lease (signed).PDF"))
    frow = json.loads(scalar(f"select json_build_object('name', name, 'size', size_bytes, 'mime', mime, 'by', uploaded_by, 'origin', origin, 'v', version, 'sort', sort, 'removed', removed_at) from salon.lease_files where id = '{f1['id']}'"))
    check(set(f1) == {'id', 'version', 'updated_at'} and frow['name'] == "Owner's lease (signed).PDF" and frow['size'] == 10 and frow['mime'] == 'application/pdf' and frow['by'] == str(ids['editor'])
          and frow['origin'] == 'manual' and frow['v'] == 1 and frow['removed'] is None, 'register file: saved with size and type from the stored object, uploader, origin manual; reply id/version/updated_at')
    case('register file: the same object twice refused', 'editor', 'authenticated', ids['editor'], reg(brsal, good, 'Again.pdf'), expect_err='already added')
    vf = jcall(ids['viewer'], f"select public.salon_files('{brsal}')")
    ef = jcall(H, f"select public.salon_files('{brsal}')")
    check(len(vf) == 1 and vf[0]['name'] == frow['name'] and vf[0]['uploaded_by'] is None and ef[0]['uploaded_by'] == str(ids['editor']), 'file list: viewers see the file without who uploaded it; editors also see who')
    case('file list: viewers cannot ask for removed files', 'viewer', 'authenticated', ids['viewer'], f"select public.salon_files('{brsal}', true)", expect_err='Not authorized')
    check(jcall(ids['viewer'], f"select public.salon_file_path('{f1['id']}')")['path'] == good, 'file path: a viewer can get the path to sign')
    case('file path: no-role user refused', 'signed in, no role', 'authenticated', ids['norole'], f"select public.salon_file_path('{f1['id']}')", expect_err='Not authorized')
    case('file path: unknown id is SL404', 'editor+viewer', 'authenticated', H, f"select public.salon_file_path('{ZERO}')", expect_err='no longer exists')
    case('file table: no direct reads for a no-role user', 'signed in, no role', 'authenticated', ids['norole'], 'select count(*) from salon.lease_files', expect_ok='0')
    case('file table: editors cannot write it directly', 'editor', 'authenticated', ids['editor'], "update salon.lease_files set name = 'x'", expect_err='permission denied')
    for who, role, uid_, label in [('viewer', 'authenticated', ids['viewer'], 'viewer'), ('signed in, no role', 'authenticated', ids['norole'], 'no-role user'), ('expired editor', 'authenticated', extra['editor_expired'], 'expired editor')]:
        case(f'remove file: {label} refused', who, role, uid_, f"select public.salon_remove_file('{f1['id']}', 1)", expect_err='Not authorized')
        case(f'restore file: {label} refused', who, role, uid_, f"select public.salon_restore_file('{f1['id']}', 1)", expect_err='Not authorized')
    case('remove file: stale version is a conflict', 'editor', 'authenticated', ids['editor'], f"select public.salon_remove_file('{f1['id']}', 7)", expect_err='Someone else changed this')
    case('remove file: unknown id is SL404', 'editor', 'authenticated', ids['editor'], f"select public.salon_remove_file('{ZERO}', 1)", expect_err='no longer exists')
    case('restore file: a file that is on file is refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_restore_file('{f1['id']}', 1)", expect_err='already back')
    f2 = jcall(ids['editor'], f"select public.salon_remove_file('{f1['id']}', 1)")
    check(f2['version'] == 2 and scalar(f"select removed_by = '{ids['editor']}' and removed_at is not null from salon.lease_files where id = '{f1['id']}'") == 't', 'remove file: marked removed with who and when')
    check(scalar(f"select count(*) from storage.objects where name = '{good}'") == '1', 'remove file: the stored object is NOT deleted')
    check(jcall(ids['viewer'], f"select public.salon_files('{brsal}')") == [] and len(jcall(H, f"select public.salon_files('{brsal}', true)")) == 1, 'remove file: gone for viewers, listed as removed for editors')
    case('file path: a removed file cannot be downloaded', 'viewer', 'authenticated', ids['viewer'], f"select public.salon_file_path('{f1['id']}')", expect_err='no longer exists')
    case('remove file: removing twice is refused', 'editor', 'authenticated', ids['editor'], f"select public.salon_remove_file('{f1['id']}', 2)", expect_err='already removed')
    case('restore file: stale version is a conflict', 'editor', 'authenticated', ids['editor'], f"select public.salon_restore_file('{f1['id']}', 1)", expect_err='Someone else changed this')
    f3 = jcall(ids['editor'], f"select public.salon_restore_file('{f1['id']}', 2)")
    check(f3['version'] == 3 and scalar(f"select removed_at is null and removed_by is null from salon.lease_files where id = '{f1['id']}'") == 't' and len(jcall(ids['viewer'], f"select public.salon_files('{brsal}')")) == 1,
          'restore file: back on file for viewers')
    fh = jcall(H, f"select public.salon_file_history('{brsal}')")
    check([x['action'] for x in fh] == ['restored', 'removed', 'uploaded'] and all(x['name'] == frow['name'] and x['by'] == str(ids['editor']) for x in fh), f'file history: uploaded, removed, restored, newest first {[x["action"] for x in fh]}')
    case('file history: viewer-only refused', 'viewer', 'authenticated', ids['viewer'], f"select public.salon_file_history('{brsal}')", expect_err='Not authorized')
    kinds_ = scalar(f"select string_agg(kind, ',' order by id) from app.audit_log where table_name = 'lease_files' and row_id = '{f1['id']}'")
    check(kinds_ == 'edit,edit,restore', f'file audit: upload, remove and restore are all in the log with their kinds ({kinds_})')
    # The per-salon limit of 100 files on file.
    psql(f"""insert into salon.lease_files (salon_code, sort, storage_path, name, size_bytes, mime, origin)
             select '{brsal}', 100 + g, '{brsal}/' || gen_random_uuid() || '.pdf', 'Filler ' || g || '.pdf', 10, 'application/pdf', 'manual' from generate_series(1, 98) g""")
    hundredth = new_path(); put_object(hundredth)
    jcall(ids['editor'], reg(brsal, hundredth, 'Hundredth.pdf'))
    over = new_path(); put_object(over)
    case('register file: the 101st file at a salon is refused', 'editor', 'authenticated', ids['editor'], reg(brsal, over, 'Over.pdf'), expect_err='already has 100 files')
    n_before = scalar("select count(*) from salon.lease_files")
    import_dataset(force=True)  # leave a fresh baseline for the closing verify
    check(scalar("select count(*) from salon.lease_files") == n_before and scalar(f"select count(*) from storage.objects where name = '{good}'") == '1',
          'documents: a forced baseline reload keeps every uploaded file (they are not part of the baseline)')
    return failures


class Harness:
    """A few helpers for tests that need the database as different people (used by the import tests)."""

    def __init__(self, ids):
        self.ids = ids
        self.failures = 0

    def scalar(self, sql):
        return psql(sql).stdout.strip()

    def check(self, ok, label):
        self.failures += not ok
        print(f'    {"PASS" if ok else "FAIL"}  {label}')

    def run(self, uid, sql, role='authenticated'):
        return psql(as_role(role, uid, sql), check=False)

    def case(self, label, uid, sql, expect_ok=None, expect_err=None, role='authenticated'):
        p = self.run(uid, sql, role)
        out = (p.stdout.strip().splitlines() or [''])[-1]
        ok = (p.returncode != 0 and expect_err in p.stderr) if expect_err is not None else (p.returncode == 0 and (expect_ok is None or out == expect_ok))
        self.failures += not ok
        print(f'    {"PASS" if ok else "FAIL"}  {label} -> {"refused" if p.returncode else out[:40]}')
        if not ok:
            print('          ' + (p.stderr.strip().splitlines() or [out])[0][:200])
        return out

    def j(self, uid, sql, role='authenticated'):
        p = self.run(uid, sql, role)
        assert p.returncode == 0, p.stderr
        text = p.stdout
        start = min(i for i in (text.find('{'), text.find('[')) if i >= 0)
        return json.JSONDecoder().raw_decode(text[start:])[0]

    def jfile(self, uid, sql, role='authenticated', check=True):
        """Like j, for a statement too large for the command line (written to a file first)."""
        path = write_private('call.sql', as_role(role, uid, sql))
        try:
            p = psql(file=path, check=False)
        finally:
            os.remove(path)
        if p.returncode != 0:
            if check:
                raise AssertionError(p.stderr)
            return p
        text = p.stdout
        start = min(i for i in (text.find('{'), text.find('[')) if i >= 0)
        return json.JSONDecoder().raw_decode(text[start:])[0]

    def dataset(self):
        """What a signed-in viewer's page is built from, without the Hub's extra keys."""
        d = self.j(self.ids['viewer'], 'select public.salon_dataset()')
        for k in ('meta', 'ids', 'gapctx'):
            d.pop(k, None)
        return d

    def preview(self, candidate, uid=None):
        tag = 'c' + secrets.token_hex(6)
        raw = json.dumps(candidate, ensure_ascii=False)
        return self.jfile(uid or self.ids['admin'], f"select public.salon_import_preview(${tag}${raw}${tag}$::json)")

    def apply(self, review, choices=None, note='Test import', uid=None, check=True):
        tag = 'c' + secrets.token_hex(6)
        return self.jfile(uid or self.ids['admin'], f"select public.salon_import_apply('{review}', ${tag}${json.dumps(choices or {})}${tag}$::jsonb, '{note}')", check=check)


def source_copy():
    return json.loads(json.dumps(_SRC))


def model_tests(ids):
    """Bed Models & Lamps: edit, add, remove, history and restore."""
    import subprocess as _sp, time as _time
    h = Harness(ids)
    admin, editor, viewer, norole = ids['admin'], ids['editor'], ids['viewer'], ids['norole']
    print('- Bed model tests:')
    # an editor who can read history, and an expired editor
    both = uuid.uuid4()
    gone = uuid.uuid4()
    psql(f"insert into auth.users (id, email) values ('{both}', 'both@example.test'), ('{gone}', 'gone@example.test')")
    psql(f"insert into app.user_roles (user_id, role, expires_at) values ('{both}', 'salon_viewer', null), ('{both}', 'salon_editor', null), ('{gone}', 'salon_editor', now() - interval '1 day')")
    used = h.scalar("select model_key from salon.equipment_models m where exists (select 1 from salon.room_equipment e where e.model = m.model_key) order by sort limit 1")
    unused_total = h.scalar("select model_key from salon.equipment_models where total is null order by sort limit 1")
    mver = lambda k: int(h.scalar(f"select version from salon.equipment_models where model_key = '{k}'"))
    mupd = lambda k, v, ch: f"select public.salon_update_model('{k}', {v}, '{json.dumps(ch)}'::jsonb)"
    madd = lambda vals: f"select public.salon_add_model('{json.dumps(vals).replace(chr(39), chr(39) * 2)}'::jsonb)"
    mrem = lambda k, v: f"select public.salon_remove_model('{k}', {v})"
    base_models = h.dataset()['MODELS']
    h.check(unused_total is not None and used is not None, f'models: the sample has a model with beds ({used}) and one without a total ({unused_total})')

    for label, uid in [('viewer', viewer), ('signed in, no role', norole), ('expired editor', gone)]:
        h.case(f'model update: {label} refused', uid, mupd(used, 1, {'name': 'x'}), expect_err='Not authorized')
        h.case(f'model add: {label} refused', uid, madd({'name': 'x', 'short': 'x', 'maker': 'x', 'level': 'l1'}), expect_err='Not authorized')
        h.case(f'model remove: {label} refused', uid, mrem(unused_total, 1), expect_err='Not authorized')
    for fn in (mupd(used, 1, {'name': 'x'}), madd({'name': 'x', 'short': 'x', 'maker': 'x', 'level': 'l1'}), mrem(unused_total, 1)):
        h.case('model: anonymous refused', None, fn, expect_err='permission denied', role='anon')
    h.case('model: an editor cannot write the table directly', editor, "update salon.equipment_models set name = 'x'", expect_err='permission denied')

    lamp = ['Top', 24, '200w', 'P-1', 'A lamp']
    for label, ch, msg in [
        ('name blank', {'name': ' '}, 'name cannot be blank'), ('name over 80', {'name': 'n' * 81}, 'name is too long (at most 80 characters)'),
        ('name newline', {'name': 'a\nb'}, 'name cannot contain line breaks'), ('short blank', {'short': ''}, 'short cannot be blank'), ('maker blank', {'maker': ''}, 'maker cannot be blank'),
        ('level not in the list', {'level': 'l9'}, 'level must be one of'), ('time over 20', {'time': 't' * 21}, 'time is too long'),
        ('total 0', {'total': 0}, 'total must be a whole number from 1 to 99'), ('total 100', {'total': 100}, 'total must be a whole number from 1 to 99'),
        ('total text', {'total': 'x'}, 'total must be a whole number'), ('total 1.5', {'total': 1.5}, 'total must be a whole number'),
        ('lamps not a list', {'lamps': 'x'}, 'lamps must be a list of lamp rows'), ('lamps 41 rows', {'lamps': [lamp] * 41}, 'lamps has too many rows (at most 40)'),
        ('lamp row of 4', {'lamps': [lamp[:4]]}, 'lamp row 1 must have 5 parts'), ('lamp row not a list', {'lamps': ['x']}, 'lamp row 1 must have 5 parts'),
        ('lamp count negative', {'lamps': [['Top', -1, 'w', 'p', 'd']]}, 'count must be a whole number from 0 to 999'), ('lamp count 1000', {'lamps': [['Top', 1000, 'w', 'p', 'd']]}, 'count must be a whole number'),
        ('lamp count text', {'lamps': [['Top', '5', 'w', 'p', 'd']]}, 'count must be a whole number'), ('lamp position blank', {'lamps': [[' ', 1, 'w', 'p', 'd']]}, 'position cannot be blank'),
        ('lamp text not text', {'lamps': [['Top', 1, 5, 'p', 'd']]}, 'must be text'), ('lamp description newline', {'lamps': [['Top', 1, 'w', 'p', 'a\nb']]}, 'cannot contain line breaks'),
        ('lamp description over 200', {'lamps': [['Top', 1, 'w', 'p', 'd' * 201]]}, 'description is at most 200'), ('lamp watts over 40', {'lamps': [['Top', 1, 'w' * 41, 'p', 'd']]}, 'at most 40 characters'),
        ('lamp note over 600', {'lamp_note': 'n' * 601}, 'lamp_note is too long'), ('model key is not editable', {'model_key': 'x'}, 'cannot be edited'), ('sort is not editable', {'sort': 1}, 'cannot be edited'),
        ('empty change', {}, 'No changes given')]:
        h.case(f'model validation: {label} refused', editor, mupd(used, mver(used), ch), expect_err=msg)
    h.case('model update: unknown key is SL404', editor, mupd('nosuchmodel', 1, {'name': 'x'}), expect_err='no longer exists')

    # update
    v0 = mver(used)
    orig = base_models[used]
    new_lamps = [['Top', 12, '160w', 'NEW-1', 'New top lamp'], ['Bottom', 12, '160w', 'NEW-2', ''], ['Starters', 24, '80–225w', '—', 'Starters']]
    r1 = h.j(editor, mupd(used, v0, {'name': '  Renamed Model ', 'short': 'Renamed', 'maker': 'New Maker', 'time': '11 min', 'total': 77, 'lamps': new_lamps, 'lamp_note': 'A note'}))
    row = json.loads(h.scalar(f"select json_build_object('name', name, 'short', short, 'v', version, 'origin', origin, 'by', updated_by, 'total', total, 'note', lamp_note, 'lamps', lamps) from salon.equipment_models where model_key = '{used}'"))
    h.check(set(r1) == {'key', 'version', 'updated_at'} and r1['key'] == used and row['name'] == 'Renamed Model' and row['v'] == v0 + 1 and row['origin'] == 'manual' and row['by'] == str(editor)
            and row['total'] == 77 and row['note'] == 'A note' and row['lamps'] == new_lamps, 'model update: trimmed, versioned, origin manual, lamps stored exactly; reply key/version/updated_at')
    ds = h.dataset()
    h.check(ds['MODELS'][used]['lamps'] == new_lamps and ds['MODELS'][used]['lampNote'] == 'A note' and ds['MODELS'][used]['total'] == 77 and list(ds['MODELS']).index(used) == list(base_models).index(used),
            'model update: the page data shows it in the same position, lamps exactly as sent')
    h.check(h.j(viewer, 'select public.salon_dataset()')['meta']['equipment_models'][used]['version'] == v0 + 1, 'model update: the row metadata follows')
    h.case('model update: stale version is a conflict', editor, mupd(used, v0, {'name': 'x'}), expect_err='Someone else changed this')
    hist = h.j(both, f"select public.salon_history('equipment_models', '{used}')")
    cols = {c['column'] for x in hist['entries'] for c in x['changes']}
    h.check({'name', 'short', 'maker', 'time', 'total', 'lamps', 'lamp_note'} <= cols and hist['source']['name'] == orig['name'], f'model history: the changed fields and the imported values ({sorted(cols)})')
    e1 = hist['entries'][0]['id']
    r2 = h.j(editor, f"select public.salon_restore_value('equipment_models', '{used}', {r1['version']}, 'name', {e1})")
    h.check(h.scalar(f"select name from salon.equipment_models where model_key = '{used}'") == orig['name'], 'model restore_value: the earlier name is back')
    r3 = h.j(editor, mupd(used, r2['version'], {'name': 'Again'}))
    rv = h.j(editor, f"select public.salon_revert_to_source('equipment_models', '{used}', {r3['version']}, 'name')")
    h.check(h.scalar(f"select name from salon.equipment_models where model_key = '{used}'") == orig['name'], 'model revert to imported value: the imported name is back')
    h.case('model revert: already the imported value is refused', editor, f"select public.salon_revert_to_source('equipment_models', '{used}', {rv['version']}, 'name')", expect_err='already in place')
    kinds = h.scalar(f"select string_agg(kind, ',' order by id) from app.audit_log where table_name = 'equipment_models' and row_id = '{used}'")
    h.check(kinds == 'edit,restore,edit,revert', f'model audit: kinds edit, restore, edit, revert ({kinds})')
    # exact empty values: lamp note and total
    ver = mver(used)
    h.j(editor, mupd(used, ver, {'lamp_note': '', 'total': None}))
    h.check(h.scalar(f"select lamp_note is null and total is null from salon.equipment_models where model_key = '{used}'") == 't', 'model update: a blank note and total are NULL (not on file)')
    ver = mver(used)
    h.j(editor, f"select public.salon_revert_to_source('equipment_models', '{used}', {ver}, 'lamp_note')") if orig.get('lampNote') is not None else None
    # a model without a total: edit, then revert -> still NULL, the key leaves the page data again
    st = base_models[unused_total]
    sv = mver(unused_total)
    s1 = h.j(editor, mupd(unused_total, sv, {'total': 5, 'lamp_note': 'x'}))
    h.check(h.dataset()['MODELS'][unused_total].get('total') == 5, 'model: a total can be added to a model that had none')
    s2 = h.j(editor, f"select public.salon_revert_to_source('equipment_models', '{unused_total}', {s1['version']}, 'total')")
    s3 = h.j(editor, f"select public.salon_revert_to_source('equipment_models', '{unused_total}', {s2['version']}, 'lamp_note')") if 'lampNote' in st or True else None
    back = h.dataset()['MODELS'][unused_total]
    h.check(('total' not in back) == ('total' not in st) and back.get('lampNote') == st.get('lampNote') and list(back) == list(st), 'model revert: NULL stays NULL and "" stays "" (the page data is exactly as imported again)')

    # add
    for label, vals, msg in [('without a name', {'short': 's', 'maker': 'm', 'level': 'l1'}, 'name is required'), ('without a level', {'name': 'n', 'short': 's', 'maker': 'm'}, 'level is required'),
                             ('with a key', {'name': 'n', 'short': 's', 'maker': 'm', 'level': 'l1', 'model_key': 'x'}, 'cannot be set on a new model'),
                             ('with a bad level', {'name': 'n', 'short': 's', 'maker': 'm', 'level': 'l9'}, 'level must be one of'), ('with bad lamps', {'name': 'n', 'short': 's', 'maker': 'm', 'level': 'l1', 'lamps': 'x'}, 'lamps must be a list')]:
        h.case(f'model add: {label} refused', editor, madd(vals), expect_err=msg)
    nm = {'name': "Fuzz & Co's Model 5!", 'short': 'Fuzz 5', 'maker': 'Fuzz Co', 'level': 'l2', 'time': '12 min', 'total': 40, 'lamps': [['Top', 20, '120w', 'F-1', '']]}
    max_sort = int(h.scalar('select max(sort) from salon.equipment_models'))
    a1 = h.j(editor, madd(nm))
    arow = json.loads(h.scalar(f"select json_build_object('sort', sort, 'origin', origin, 'v', version, 'snap', source_snapshot is null, 'by', updated_by) from salon.equipment_models where model_key = '{a1['key']}'"))
    h.check(a1['key'] == 'fuzzcosmodel5' and arow['sort'] == max_sort + 1 and arow['origin'] == 'manual' and arow['v'] == 1 and arow['snap'] and arow['by'] == str(editor), f"model add: key from the name ({a1['key']}), last position, origin manual, no imported original")
    a2 = h.j(editor, madd(nm))
    h.check(a2['key'] == 'fuzzcosmodel52', f"model add: the same name gets a different key ({a2['key']})")
    h.j(editor, mrem(a2['key'], a2['version']))
    a3 = h.j(editor, madd(nm))
    h.check(a3['key'] == 'fuzzcosmodel53' and int(h.scalar(f"select sort from salon.equipment_models where model_key = '{a3['key']}'")) > max_sort + 2, f"model add: a removed model's key and position are never reused ({a3['key']})")
    nb = h.dataset()['MODELS'][a1['key']]
    h.check(nb == {'name': "Fuzz & Co's Model 5!", 'short': 'Fuzz 5', 'maker': 'Fuzz Co', 'level': 'l2', 'time': '12 min', 'total': 40, 'lamps': [['Top', 20, '120w', 'F-1', '']]}, f'model add: the page data has the same shape as an imported model ({list(nb)})')
    # the bed dropdown source: a new model can be used by a bed
    room = h.scalar("select id from salon.rooms where level in ('l1','l2','l3','l4','vpro','spa') and room_id is not null order by salon_code, sort limit 1")
    b1 = h.j(editor, f"select public.salon_add_bed('{room}', jsonb_build_object('model', '{a1['key']}'))")
    h.check(h.scalar(f"select model from salon.room_equipment where id = '{b1['id']}'") == a1['key'], 'model: a bed can use the new model')
    n_beds = int(h.scalar(f"select count(*) from salon.room_equipment where model = '{used}'"))
    h.case('model remove: refused while beds use it', editor, mrem(used, mver(used)), expect_err=f'{n_beds} bed' + ('s use this model: remove or change them first' if n_beds != 1 else ' uses this model: remove or change it first'))
    h.case('model remove: refused while a bed uses a NEW model too', editor, mrem(a1['key'], a1['version']), expect_err='1 bed uses this model: remove or change it first')
    h.case('model remove: stale version is a conflict', editor, mrem(a3['key'], 99), expect_err='Someone else changed this')
    h.case('model remove: unknown key is SL404', editor, mrem('nosuchmodel', 1), expect_err='no longer exists')
    # remove the bed, then the model; both come back through History in the right order
    bed_v = int(h.scalar(f"select version from salon.room_equipment where id = '{b1['id']}'"))
    h.j(editor, f"select public.salon_remove_bed('{b1['id']}', {bed_v})")
    m1v = mver(a1['key'])
    h.j(editor, mrem(a1['key'], m1v))
    h.check(a1['key'] not in h.dataset()['MODELS'], 'model remove: gone from the page data')
    rem = h.j(both, "select public.salon_removed_records('equipment_models', '*')")
    ent = next(x for x in rem if x['row_id'] == a1['key'])
    h.check(ent['label'].startswith("Fuzz & Co's Model 5!"), f"model removed list: shows the removed model by name ({ent['label']})")
    bed_entry = h.scalar(f"select max(id) from app.audit_log where table_name = 'room_equipment' and action = 'delete' and row_id = '{b1['id']}'")
    h.case('bed restore: refused while its model is removed', editor, f"select public.salon_restore_row('room_equipment', {bed_entry})", expect_err='Bring the model back first')
    rr = h.j(editor, f"select public.salon_restore_row('equipment_models', {ent['audit_id']})")
    back = h.dataset()['MODELS'][a1['key']]
    h.check(rr['key'] == a1['key'] and back == nb, 'model restore: the removed model is back exactly as it was (same key)')
    h.case('model restore: already back is refused', editor, f"select public.salon_restore_row('equipment_models', {ent['audit_id']})", expect_err='already back')
    h.case('bed restore: works again once the model is back', editor, f"select public.salon_restore_row('room_equipment', {bed_entry})")
    h.case('model restore: a viewer cannot', viewer, f"select public.salon_restore_row('equipment_models', {ent['audit_id']})", expect_err='Not authorized')
    h.case('model removed list: a viewer cannot read it', viewer, "select public.salon_removed_records('equipment_models', '*')", expect_err='Not authorized')

    # the same time: remove a model while a bed is being added to it, and the reverse
    cm = h.j(editor, madd({'name': 'Race Model', 'short': 'Race', 'maker': 'R', 'level': 'l1'}))
    rm_ = h.scalar("select id from salon.rooms where level in ('l1','l2','l3','l4') and room_id is not null order by salon_code desc, sort limit 1")

    def overlap(first_uid, first_sql, second_uid, second_sql, hold=3):
        a_sql = as_role('authenticated', first_uid, f"{first_sql}; select pg_sleep({hold})")
        pa = _sp.Popen([pg_bin('psql'), '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-h', SOCK, '-U', 'postgres', '-d', DB, '-c', a_sql], text=True, stdout=_sp.PIPE, stderr=_sp.PIPE)
        _time.sleep(1)
        t0 = _time.time()
        pb = h.run(second_uid, second_sql)
        w = _time.time() - t0
        _, ea = pa.communicate()
        return pa.returncode, ea, pb.returncode, pb.stderr, w

    arc, aerr, brc, berr, w = overlap(editor, f"select public.salon_add_bed('{rm_}', jsonb_build_object('model', '{cm['key']}'))", editor, mrem(cm['key'], cm['version']))
    h.check(arc == 0 and brc != 0 and 'bed uses this model' in berr and w > 1.5, f'model lock: removing a model waits for a bed being added to it, then is refused (waited {w:.1f}s)')
    cm2 = h.j(editor, madd({'name': 'Race Model Two', 'short': 'Race2', 'maker': 'R', 'level': 'l1'}))
    arc, aerr, brc, berr, w = overlap(editor, mrem(cm2['key'], cm2['version']), editor, f"select public.salon_add_bed('{rm_}', jsonb_build_object('model', '{cm2['key']}'))")
    h.check(arc == 0 and brc != 0 and 'not a known bed model' in berr and h.scalar(f"select count(*) from salon.room_equipment where model = '{cm2['key']}'") == '0' and w > 1.5,
            f'model lock: adding a bed waits for the model being removed, then is refused (waited {w:.1f}s)')

    # the import: edited models are fields like any other
    r_same = h.preview(source_copy())
    h.check(r_same['items'] == [], 'models + import: a candidate equal to the baseline still shows no differences after model edits, additions and removals')
    cand = source_copy()
    cand['MODELS'][unused_total]['name'] = 'Source Name'
    cand['MODELS'][unused_total]['short'] = 'Source Short'
    h.j(editor, mupd(unused_total, mver(unused_total), {'name': 'Hub Name'}))
    ri = h.preview(cand)
    mi = next(i for i in ri['items'] if i['table'] == 'equipment_models')
    st_ = {c['col']: c['st'] for c in mi['cols']}
    h.check(len(ri['items']) == 1 and st_ == {'short': 'take', 'name': 'conflict'}, f'models + import: a field the Hub edited is a conflict, another is a plain change ({st_})')
    import_dataset(force=True)
    return h.failures


def import_tests(ids):
    """Upload-to-rebuild: review, apply as one batch, undo (4b, 4c)."""
    h = Harness(ids)
    print('- Import tests (review, apply, undo):')
    admin, editor, viewer = ids['admin'], ids['editor'], ids['viewer']

    # People who may not import
    cand0 = source_copy()
    for label, uid in [('viewer', viewer), ('editor', editor), ('signed in, no role', ids['norole'])]:
        tag = 'c' + secrets.token_hex(4)
        h.case(f'import: {label} cannot review', uid, f"select public.salon_import_preview(${tag}${{\"SALONS\":{{}}}}${tag}$::json)", expect_err='Only a Leadership Hub administrator')
        h.case(f'import: {label} cannot apply', uid, f"select public.salon_import_apply('{uuid.uuid4()}', '{{}}'::jsonb, 'x')", expect_err='Only a Leadership Hub administrator')
        h.case(f'import: {label} cannot undo', uid, f"select public.salon_undo_import('{uuid.uuid4()}')", expect_err='Only a Leadership Hub administrator')
        h.case(f'import: {label} cannot list imports', uid, 'select public.salon_import_batches()', expect_err='Only a Leadership Hub administrator')
    h.case('import: anonymous refused', None, "select public.salon_import_preview('{}'::json)", expect_err='permission denied', role='anon')
    h.case('import: tables are closed to everyone', admin, 'select count(*) from salon.import_reviews', expect_err='permission denied')
    h.case('import: not a dataset is refused', admin, "select public.salon_import_preview('{\"x\":1}'::json)", expect_err='not a Salon Details dataset')

    # The upload equals what was imported: no differences at all
    r0 = h.preview(cand0)
    h.check(r0['items'] == [] and r0['summary']['conflicts'] == 0 and r0['summary']['blocked'] == 0, f'import: a candidate equal to the baseline shows no differences ({len(r0["items"])} items)')

    # Map coordinates within 0.15 are the same (the sources differ from the published page by 0.1 here and there)
    cn = source_copy()
    sc = cn['SALONS'][next(iter(cn['SALONS']))]
    sc['rooms'][0]['x'] = sc['rooms'][0]['x'] + 0.1
    sc['rooms'][0]['w'] = sc['rooms'][0]['w'] - 0.15
    sc['fixtures'][0]['y'] = sc['fixtures'][0]['y'] - 0.1
    sc['doors'][0]['x'] = sc['doors'][0]['x'] + 0.15
    h.check(h.preview(cn)['items'] == [], 'import: coordinates within 0.15 of the imported ones are not changes')
    sc['rooms'][0]['y'] = sc['rooms'][0]['y'] + 0.2
    sc['doors'][0]['w'] = sc['doors'][0]['w'] + 1
    far = h.preview(cn)['items']
    h.check(sorted((i['table'], [c['col'] for c in i['cols']][0]) for i in far) == [('doors', 'w'), ('rooms', 'y')], f'import: ...but a larger move is: {[(i["table"], [c["col"] for c in i["cols"]]) for i in far]}')

    # ---- A new source: everything changes at once, no Hub edits in the way -------------------------------------
    S = next(iter(_SRC['SALONS']))
    def mutated():
        c = source_copy()
        sal = c['SALONS'][S]
        bi = next(i for i, r in enumerate(sal['rooms']) if r.get('equip'))
        model = sal['rooms'][bi]['equip'][0]['model']
        sal['rooms'][bi]['dims'] = "9'9 \u00d7 9'9"
        sal['rooms'][bi]['equip'][0]['sn'] = 'IMP-SN-1'
        sal['rooms'][bi]['equip'][0]['notes'] = ['changed note']
        sal['rooms'].append({'id': 'IMP1', 'x': 1, 'y': 1, 'w': 50, 'h': 50, 'level': 'l2', 'equip': [{'model': model, 'sn': 'IMP-SN-2', 'time': '12 min', 'variant': '', 'notes': []}], 'dims': "8' \u00d7 8'"})
        sal['hvac'][0]['make'] = 'NewMake'
        sal['hvac'].append({**sal['hvac'][0], 'tag': sal['code'] + '-IMP', 'sn': 'HV-IMP', 'make': 'Imp Air'})
        gone = sal['fixtures'].pop()
        sal['fixCounts'] = {}
        for f in sal['fixtures']:
            sal['fixCounts'][f['key']] = sal['fixCounts'].get(f['key'], 0) + 1
        sal['doors'][0]['w'] = sal['doors'][0]['w'] + 5
        sal['legend'].append('New legend item')
        sal['gaps'].append('New finding from the sheet.')
        sal['tv']['counter'] = '65"'
        sal['phone'] = '(913) 555-0199'
        L = c['LEASES'][S]
        L['cam']['cap'] = 'Cap 4%'
        L['hvacLease']['gaps'] = L['hvacLease']['gaps'] + ['A new lease gap']
        L['documents'] = L['documents'] + ['New Doc.pdf']
        c['ACTIONS'][0]['status'] = 'Done'
        c['ACTIONS'].append({**c['ACTIONS'][0], 'n': max(a['n'] for a in c['ACTIONS']) + 1, 'action': 'A new action', 'status': 'Open'})
        c['BILLBACKS'][0]['status'] = 'Paid'
        c['BILLBACKS'].append({**c['BILLBACKS'][0], 'what': 'A new billback'})
        c['MODELS']['impmodel'] = {**next(iter(c['MODELS'].values())), 'name': 'Import Model', 'short': 'Import'}
        first = next(iter(c['MODELS']))
        c['MODELS'][first]['time'] = '99 min'
        new = json.loads(json.dumps(sal))
        new['code'] = 'ZZ-NEW'
        new['name'] = 'Brand New'
        for r in new['rooms']:
            r.pop('baseline', None)
            for e in r.get('equip', []):
                e['sn'] = 'NEW-' + e['sn']
        for u in new['hvac']:
            u['tag'] = 'ZZ-NEW-' + u['tag'][-3:]
            u['sn'] = 'NEW-' + u['sn']
        new.pop('baselineGaps', None)
        c['SALONS']['ZZ-NEW'] = new
        return c, gone, bi

    before_c = h.dataset()
    cand_c, gone_fixture, bi_c = mutated()
    rc = h.preview(cand_c)
    ops = rc['summary']['ops']
    h.check(ops.get('conflict', 0) == 0 and ops.get('add', 0) > 10 and ops.get('update', 0) >= 8 and ops.get('remove', 0) == 1 and rc['summary']['blocked'] == 0, f'import: the dry run shows adds, updates and one removal, no conflicts: {ops}')
    h.check(rc['summary']['byTable'].get('fixtures', {}).get('remove') == 1 and 'ZZ-NEW' in rc['summary']['bySalon'], 'import: the summary is by table and by salon')
    before_stamp = h.scalar("select stamp from salon.import_reviews order by created_at desc limit 1")
    h.case('import: apply needs a note', admin, f"select public.salon_import_apply('{rc['review']}', '{{}}'::jsonb, '  ')", expect_err='note cannot be blank')
    ap = h.apply(rc['review'], note='Fall source update')
    print('    applied:', json.dumps(ap['changes'])[:300])
    after_c = h.dataset()
    diffs = strict_diff(cand_c, after_c)
    h.check(not diffs, f'import: after applying, the dataset equals the uploaded one exactly (values, types, key order, list order): {diffs[:6]}')
    h.case('import: a review can be applied once', admin, f"select public.salon_import_apply('{rc['review']}', '{{}}'::jsonb, 'again')", expect_err='already applied')

    # The batch is audited as one import under one id
    batch = ap['batch']
    kinds = h.scalar(f"select string_agg(distinct kind || ':' || coalesce(user_id::text, 'system'), ',') from app.audit_log where batch_id = '{batch}'")
    n_rows = int(h.scalar(f"select count(*) from app.audit_log where batch_id = '{batch}'"))
    h.check(kinds == f'import:{admin}' and n_rows > 100, f'import: every change of the batch is audited as kind import by the person who applied it ({n_rows} rows, {kinds})')
    h.check(int(h.scalar(f"select count(*) from salon.import_batches where id = '{batch}' and note = 'Fall source update' and created_by = '{admin}'")) == 1, 'import: the batch is recorded with its note')
    lst = h.j(admin, 'select public.salon_import_batches()')
    h.check(len(lst) == 1 and lst[0]['id'] == batch and lst[0]['undoneAt'] is None and lst[0]['summary']['changes']['rooms']['add'] == 34, 'import: the list of imports shows it')
    rid = h.scalar(f"select id from salon.rooms where salon_code = '{S}' and sort = {bi_c + 1}")
    room = json.loads(h.scalar(f"select json_build_object('origin', origin, 'version', version, 'snap', source_snapshot ->> 'dims', 'dims', dims) from salon.rooms where id = '{rid}'"))
    h.check(room['origin'] == 'import' and room['version'] == 2 and room['snap'] == room['dims'], 'import: a record that took the source is origin import, version +1, and its imported original is the new source value')
    hist = h.j(ids['editor'] if False else admin, f"select public.salon_history('rooms', '{rid}')")
    h.check(hist['entries'][0]['source'] == 'import' and hist['entries'][0]['kind'] == 'import', 'import: History labels the change as an import')
    h.check(hist['source']['dims'] == room['dims'], 'import: "revert to imported value" now means the new source value')

    # Undo puts everything back in one action
    ud = h.j(admin, f"select public.salon_undo_import('{batch}')")
    h.check(ud['undone'] > 100 and ud['skipped'] == 0, f"import: undo reverts every row of the batch in one action ({ud})")
    back = h.dataset()
    h.check(not strict_diff(before_c, back), f'import: after the undo the dataset is identical to before the import: {strict_diff(before_c, back)[:6]}')
    h.case('import: an import can be undone once', admin, f"select public.salon_undo_import('{batch}')", expect_err='already undone')
    h.check(h.scalar(f"select (undone_at is not null)::text from salon.import_batches where id = '{batch}'") == 'true', 'import: the batch shows as undone')
    h.check(h.scalar(f"select string_agg(distinct kind, ',') from app.audit_log where kind <> 'import' and restored_from is not null and id > (select min(id) from app.audit_log where batch_id = '{batch}')") == 'revert', 'import: the undo rows are audited as reverts')
    again = h.preview(cand_c)
    h.check(again['summary']['ops'] == ops, f"import: after the undo the same upload shows the same changes again (the imported originals are back): {again['summary']['ops']}")

    # ---- Hub edits and source changes meet ----------------------------------------------------------------------
    def rowv(table, where):
        i, v = h.scalar(f"select id || '|' || version from salon.{table} where {where} order by sort limit 1").split('|')
        return i, int(v)

    rm_id, rm_v = rowv('rooms', f"salon_code = '{S}' and sort = {bi_c + 1}")
    bed_id, bed_v = rowv('room_equipment', f"salon_code = '{S}' and room_sort = {bi_c + 1}")
    d0_id, d0_v = rowv('doors', f"salon_code = '{S}' and sort = 1")
    d1_id, d1_v = rowv('doors', f"salon_code = '{S}' and sort = 2")
    hv1_id, hv1_v = rowv('hvac_units', f"salon_code = '{S}' and sort = 2")
    S_phone_v = int(h.scalar(f"select version from salon.salons where code = '{S}'"))
    lease_v = int(h.scalar(f"select version from salon.leases where salon_code = '{S}'"))
    d0_w = float(h.scalar(f"select w from salon.doors where id = '{d0_id}'"))
    h.j(editor, f"select public.salon_update_room('{rm_id}', {rm_v}, '{{\"dims\":\"6 x 6\"}}'::jsonb)")
    h.j(editor, f"select public.salon_update_bed('{bed_id}', {bed_v}, '{{\"sn\":\"HUB-SN-1\"}}'::jsonb)")
    h.j(editor, f"select public.salon_update_salon('{S}', {S_phone_v}, '{{\"phone\":\"(913) 555-0100\"}}'::jsonb)")
    h.j(editor, f"select public.salon_update_lease('{S}', {lease_v}, '{{\"cam_risk\":\"Hub risk\"}}'::jsonb)")
    h.j(editor, f"select public.salon_update_hvac_unit('{hv1_id}', {hv1_v}, '{{\"make\":\"Hub Make\"}}'::jsonb)")
    h.j(editor, f"select public.salon_update_door('{d0_id}', {d0_v}, '{{\"w\":{d0_w + 1}}}'::jsonb)")
    h.j(editor, f"select public.salon_remove_door('{d1_id}', {d1_v})")
    base_f = h.dataset()
    cand_f, _, _ = mutated()
    rf = h.preview(cand_f)
    conf = {(i['table']): i for i in rf['items'] if i['op'] == 'conflict'}
    h.check(set(conf) == {'rooms', 'room_equipment', 'salons', 'doors'}, f"import: only the fields both sides changed are conflicts ({sorted(conf)})")
    h.check([c['col'] for c in conf['rooms']['cols'] if c['st'] == 'conflict'] == ['dims'] and conf['rooms']['cols'][0]['cur'] == '6 x 6', 'import: a conflict shows base, Hub and upload values')
    lease_item = next(i for i in rf['items'] if i['table'] == 'leases')
    h.check([c['col'] for c in lease_item['cols']] == ['cam.cap', 'hvac_lease.gaps'] and all(c['st'] == 'take' for c in lease_item['cols']), 'import: a Hub edit of one key of an object does not collide with a source change to another key')
    h.check(any(i['op'] == 'kept_removed' and i['table'] == 'doors' for i in rf['items']), 'import: a record someone removed on purpose stays removed while the source still has it')
    h.case('import: conflicts must be decided first', admin, f"select public.salon_import_apply('{rf['review']}', '{{}}'::jsonb, 'x')", expect_err='Decide every conflict first')
    choices = {conf['rooms']['item']: {'dims': 'hub'}, conf['room_equipment']['item']: 'source', conf['salons']['item']: {'phone': 'source'}, conf['doors']['item']: {'w': 'hub'}}
    apf = h.apply(rf['review'], choices, note='With Hub edits')
    rm_now = json.loads(h.scalar(f"select json_build_object('dims', dims, 'origin', origin, 'snap', source_snapshot ->> 'dims') from salon.rooms where id = '{rm_id}'"))
    h.check(rm_now['dims'] == '6 x 6' and rm_now['origin'] == 'manual' and rm_now['snap'] == cand_f['SALONS'][S]['rooms'][bi_c]['dims'], 'import: "keep Hub" keeps the Hub value, the record stays Hub-edited, the imported original moves to the new source value')
    h.check(h.scalar(f"select sn from salon.room_equipment where id = '{bed_id}'") == 'IMP-SN-1' and h.scalar(f"select phone from salon.salons where code = '{S}'") == '(913) 555-0199', 'import: "take source" replaces the Hub value')
    h.check(float(h.scalar(f"select w from salon.doors where id = '{d0_id}'")) == d0_w + 1, 'import: a door the Hub edited keeps the Hub width')
    cam = json.loads(h.scalar(f"select cam::text from salon.leases where salon_code = '{S}'"))
    h.check(cam['cap'] == 'Cap 4%' and cam['risk'] == 'Hub risk', 'import: the source key was taken and the Hub-edited key kept')
    h.check(h.scalar(f"select make from salon.hvac_units where id = '{hv1_id}'") == 'Hub Make' and h.scalar(f"select count(*) from salon.doors where id = '{d1_id}'") == '0', 'import: Hub edits and Hub removals outside the changes stay')
    h.j(admin, f"select public.salon_undo_import('{apf['batch']}')")
    h.check(not strict_diff(base_f, h.dataset()), f'import: undo after a mixed import restores the dataset exactly: {strict_diff(base_f, h.dataset())[:5]}')

    # A source that drops a record the Hub edited is a conflict too
    cand_k = source_copy()
    cand_k['SALONS'][S]['doors'].pop(0)
    rk = h.preview(cand_k)
    ck = next(i for i in rk['items'] if i['op'] == 'conflict_remove')
    h.check(ck['table'] == 'doors', 'import: a record the source dropped but the Hub edited needs a decision')
    h.case('import: ...and is not removed until decided', admin, f"select public.salon_import_apply('{rk['review']}', '{{}}'::jsonb, 'x')", expect_err='Decide every conflict first')
    h.apply(rk['review'], {ck['item']: 'hub'})
    h.check(h.scalar(f"select count(*) from salon.doors where id = '{d0_id}'") == '1', 'import: keeping the edited record keeps it')
    rk2 = h.preview(cand_k)
    ap2 = h.apply(rk2['review'], {next(i for i in rk2['items'] if i['op'] == 'conflict_remove')['item']: 'source'})
    h.check(h.scalar(f"select count(*) from salon.doors where id = '{d0_id}'") == '0', 'import: choosing the source removes it')
    h.j(admin, f"select public.salon_undo_import('{ap2['batch']}')")
    h.check(h.scalar(f"select w from salon.doors where id = '{d0_id}'") == str(d0_w + 1).rstrip('0').rstrip('.') or float(h.scalar(f"select w from salon.doors where id = '{d0_id}'")) == d0_w + 1, 'import: undoing a removal brings the record back with its Hub edit')

    # Values must pass the edit rules
    cand_i = source_copy()
    cand_i['SALONS'][S]['rooms'].append({'id': 'BAD1', 'x': 1, 'y': 1, 'w': 5, 'h': 5, 'level': 'l9', 'equip': []})
    S2 = list(_SRC['SALONS'])[1]
    cand_i['SALONS'][S2]['phone'] = '(913) 555-0123'
    ri = h.preview(cand_i)
    bad = next(i for i in ri['items'] if i['problems'])
    h.check(ri['summary']['blocked'] == 1 and 'level must be one of' in bad['problems'][0]['message'], f"import: a value that fails the edit rules is blocked and says why ({bad['problems']})")
    h.case('import: ...and is not applied unless skipped', admin, f"select public.salon_import_apply('{ri['review']}', '{{}}'::jsonb, 'x')", expect_err='do not pass the edit rules')
    api = h.apply(ri['review'], {bad['item']: 'skip'})
    h.check(h.scalar(f"select count(*) from salon.rooms where room_id = 'BAD1'") == '0' and h.scalar(f"select phone from salon.salons where code = '{S2}'") == '(913) 555-0123', 'import: skipping the blocked record applies the rest')

    # An undo is refused when a record changed after the import, unless only the untouched ones are undone
    sv = int(h.scalar(f"select version from salon.salons where code = '{S2}'"))
    h.j(editor, f"select public.salon_update_salon('{S2}', {sv}, '{{\"address\":\"1 Changed Way\"}}'::jsonb)")
    h.case('import: undo is refused while a record of the batch changed after it', admin, f"select public.salon_undo_import('{api['batch']}')", expect_err='records changed after this import')
    part = h.j(admin, f"select public.salon_undo_import('{api['batch']}', true)")
    h.check(part['skipped'] == 1 and h.scalar(f"select address from salon.salons where code = '{S2}'") == '1 Changed Way', f"import: 'undo only the untouched ones' skips the changed record ({part})")

    # ---- Two things at once -----------------------------------------------------------------------------------------
    import random, subprocess as _sp, time as _time
    S2 = list(_SRC['SALONS'])[1]
    cand_h = source_copy()
    cand_h['SALONS'][S2]['rooms'][0]['dims'] = "5' × 5'"
    cand_h2 = source_copy()
    cand_h2['SALONS'][S2]['rooms'][1]['dims'] = "6' × 6'"
    rh, rh2 = h.preview(cand_h), h.preview(cand_h2)
    r2_id, r2_v = rowv('rooms', f"salon_code = '{S2}' and sort = 1")
    sql_a = as_role('authenticated', admin, f"select public.salon_import_apply('{rh['review']}', '{{}}'::jsonb, 'slow'); select pg_sleep(3)")
    path_a = write_private('slow_apply.sql', sql_a)
    pa = _sp.Popen([pg_bin('psql'), '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-h', SOCK, '-U', 'postgres', '-d', DB, '-f', path_a], text=True, stdout=_sp.PIPE, stderr=_sp.PIPE)
    _time.sleep(1)
    t0 = _time.time()
    pb = h.run(editor, f"select public.salon_update_room('{r2_id}', {r2_v}, '{{\"dims\":\"4 x 4\"}}'::jsonb)")
    waited = _time.time() - t0
    pc = h.run(admin, f"select public.salon_import_apply('{rh2['review']}', '{{}}'::jsonb, 'second')")
    oa, ea = pa.communicate()
    os.remove(path_a)
    h.check(pa.returncode == 0 and pb.returncode != 0 and 'Someone else changed this' in pb.stderr and waited > 1.5,
            f'import: a Hub edit of a record the import is changing waits for it, then is told someone else changed it (waited {waited:.1f}s)')
    h.check(pc.returncode != 0 and 'The data changed since this review' in pc.stderr, 'import: a second review made before the first import is refused once it has run')
    h.check(h.scalar(f"select dims from salon.rooms where id = '{r2_id}'") == "5' × 5'", 'import: the first import is the one that stands')

    # ---- Fuzz: random Hub edits, a random new source, random decisions, apply, undo -> the dataset is as before -------------
    owner_edits = [
        ('rooms', 'dims', lambda r: f"'{r.randint(5, 12)} x {r.randint(5, 12)}'"),
        ('room_equipment', 'sn', lambda r: f"'HUB-{r.randint(100, 999)}'"),
        ('hvac_units', 'make', lambda r: f"'HubMake{r.randint(1, 9)}'"),
        ('doors', 'w', lambda r: str(r.randint(20, 90))),
        ('leases', 'owner', lambda r: f"'Hub Owner {r.randint(1, 9)}'"),
        ('salons', 'phone', lambda r: f"'(913) 555-{r.randint(1000, 9999)}'"),
        ('lease_actions', 'status', lambda r: f"'HubStatus{r.randint(1, 9)}'"),
        ('billbacks', 'notes', lambda r: f"'hub note {r.randint(1, 99)}'"),
    ]
    pk = {'salons': 'code', 'leases': 'salon_code'}

    def fuzz_candidate(r):
        c = source_copy()
        codes = list(c['SALONS'])
        for _ in range(r.randint(4, 9)):
            kind = r.choice(['dims', 'sn', 'make', 'door', 'phone', 'owner', 'action', 'bill', 'room', 'hvac', 'fixture', 'gap', 'legend'])
            sal = c['SALONS'][r.choice(codes)]
            if kind == 'dims':
                rooms = [x for x in sal['rooms'] if 'dims' in x]
                if rooms: r.choice(rooms)['dims'] = f"{r.randint(5, 12)}' × {r.randint(5, 12)}'"
            elif kind == 'sn':
                rooms = [x for x in sal['rooms'] if x.get('equip')]
                if rooms: r.choice(rooms)['equip'][0]['sn'] = f'FZ-{r.randint(100, 999)}'
            elif kind == 'make' and sal['hvac']:
                r.choice(sal['hvac'])['make'] = f'FuzzAir{r.randint(1, 9)}'
            elif kind == 'door' and sal['doors']:
                r.choice(sal['doors'])['w'] = r.randint(20, 90)
            elif kind == 'phone':
                sal['phone'] = f'(913) 555-{r.randint(1000, 9999)}'
            elif kind == 'owner':
                c['LEASES'][r.choice(list(c['LEASES']))]['owner'] = f'Fuzz Owner {r.randint(1, 9)}'
            elif kind == 'action':
                c['ACTIONS'][r.randrange(len(c['ACTIONS']))]['status'] = f'FuzzStatus{r.randint(1, 9)}'
            elif kind == 'bill' and c['BILLBACKS']:
                c['BILLBACKS'][r.randrange(len(c['BILLBACKS']))]['notes'] = f'fuzz note {r.randint(1, 99)}'
            elif kind == 'room':
                sal['rooms'].append({'id': f'F{r.randint(10, 99)}', 'x': 1, 'y': 1, 'w': 40, 'h': 40, 'level': 'empty', 'label': 'Empty', 'dims': ''})
            elif kind == 'hvac' and len(sal['hvac']) > 1:
                sal['hvac'].pop(r.randrange(len(sal['hvac'])))
            elif kind == 'fixture' and sal['fixtures']:
                sal['fixtures'].pop(r.randrange(len(sal['fixtures'])))
                sal['fixCounts'] = {}
                for f in sal['fixtures']:
                    sal['fixCounts'][f['key']] = sal['fixCounts'].get(f['key'], 0) + 1
            elif kind == 'gap':
                sal['gaps'] = sal['gaps'] + [f'Fuzz finding {r.randint(1, 99)}']
            elif kind == 'legend':
                sal['legend'] = sal['legend'] + [f'Fuzz legend {r.randint(1, 99)}']
        return c

    fuzz_bad = []
    fuzz_ops = {}
    for seed in range(6):
        r = random.Random(20261029 + seed)
        # Hub edits straight in the tables (as people's edits leave them: version +1, origin manual)
        for _ in range(r.randint(5, 10)):
            tbl, col, val = r.choice(owner_edits)
            n = int(h.scalar(f"select count(*) from salon.{tbl}"))
            key = pk.get(tbl, 'id')
            rid_ = h.scalar(f"select {key} from salon.{tbl} order by {key} limit 1 offset {r.randrange(n)}")
            psql(f"update salon.{tbl} set {col} = {val(r)}, version = version + 1, origin = 'manual' where {key} = '{rid_}'")
        if r.random() < 0.7:
            n = int(h.scalar("select count(*) from salon.hvac_units"))
            psql(f"delete from salon.hvac_units where id = (select id from salon.hvac_units order by id limit 1 offset {r.randrange(n)})")
        before = h.dataset()
        cand = fuzz_candidate(r)
        rv = h.preview(cand)
        for k_, v_ in rv['summary']['ops'].items():
            fuzz_ops[k_] = fuzz_ops.get(k_, 0) + v_
        choices = {}
        for it in rv['items']:
            if it['problems']:
                choices[it['item']] = 'skip'
            elif it['op'] == 'conflict_remove':
                choices[it['item']] = r.choice(['hub', 'source'])
            elif it['op'] == 'conflict':
                choices[it['item']] = {c['col']: r.choice(['hub', 'source']) for c in it['cols'] if c['st'] == 'conflict'}
        res = h.apply(rv['review'], choices, note=f'fuzz {seed}', check=False)
        if isinstance(res, subprocess.CompletedProcess) if False else hasattr(res, 'returncode'):
            fuzz_bad.append((seed, 'apply failed', res.stderr.strip()[:200]))
            continue
        un = h.j(admin, f"select public.salon_undo_import('{res['batch']}')")
        d = strict_diff(before, h.dataset())
        if d:
            fuzz_bad.append((seed, d[:3]))
    h.check(not fuzz_bad, f'import: fuzz (6 rounds of random Hub edits, a random new source, random decisions, apply, undo) leaves the dataset exactly as before {fuzz_bad[:3]} (changes seen: {fuzz_ops})')

    # ---- The bucket for the source files of a rebuild: administrators only, never changed afterwards ----------------
    bk = json.loads(h.scalar("select json_build_object('public', public, 'limit', file_size_limit, 'n', array_length(allowed_mime_types, 1)) from storage.buckets where id = 'salon-sources'"))
    h.check(bk['public'] is False and bk['limit'] == 26214400 and bk['n'] == 4, 'sources bucket: private, 25 MB, spreadsheet / csv / json types')
    sins = lambda path, uid_: f"insert into storage.objects (bucket_id, name, owner, metadata) values ('salon-sources', '{path}', '{uid_}', '{{\"size\": 10}}'::jsonb)"
    sp = f'{uuid.uuid4()}/SALON DETAILS (August 31, 2026).xlsx'
    for label, uid_ in [('viewer', viewer), ('editor', editor), ('signed in, no role', ids['norole'])]:
        h.case(f'sources bucket: {label} cannot upload', uid_, sins(sp, uid_), expect_err='row-level security')
    h.case('sources bucket: anonymous cannot upload', None, sins(sp, admin), expect_err='row-level security', role='anon')
    h.case('sources bucket: an administrator cannot use a path outside <uuid>/<file>', admin, sins('SALON DETAILS.xlsx', admin), expect_err='row-level security')
    h.case('sources bucket: ...nor another file type', admin, sins(f'{uuid.uuid4()}/run.exe', admin), expect_err='row-level security')
    h.case('sources bucket: an administrator can upload a source file', admin, sins(sp, admin))
    h.case('sources bucket: an administrator can read the object list', admin, f"select count(*) from storage.objects where name = '{sp}'", expect_ok='1')
    h.case('sources bucket: a viewer sees nothing in it', viewer, f"select count(*) from storage.objects where name = '{sp}'", expect_ok='0')
    h.case('sources bucket: nobody deletes through the API', admin, f"with d as (delete from storage.objects where name = '{sp}' returning 1) select count(*) from d", expect_ok='0')
    h.case('sources bucket: nobody renames or overwrites through the API', admin, f"with d as (update storage.objects set name = '{uuid.uuid4()}/x.xlsx' where name = '{sp}' returning 1) select count(*) from d", expect_ok='0')

    # A review goes stale when anything it covers changes
    h.j(ids['editor'], f"select public.salon_update_room('{rid}', {room['version'] - 1}, '{{\"dims\":\"7 x 7\"}}'::jsonb)") if False else None
    rid_now = h.scalar(f"select id from salon.rooms where salon_code = '{S}' order by sort limit 1")
    rv_now = h.scalar(f"select version from salon.rooms where id = '{rid_now}'")
    h.j(editor, f"select public.salon_update_room('{rid_now}', {rv_now}, '{{\"dims\":\"6 x 6\"}}'::jsonb)")
    h.case('import: a review is refused once the data changed after it', admin, f"select public.salon_import_apply('{again['review']}', '{{}}'::jsonb, 'stale')", expect_err='The data changed since this review')
    # (restore the edit so the next scenario starts from the baseline)
    import_dataset(force=True)
    return h.failures


def _unused():
    h = None
    admin = None
    if True:
        pass
    return h.failures


def check():
    up()
    reset()
    import_dataset()
    viewer, failures, ids = access_tests()
    problems = verify(viewer)
    failures += editing_tests(ids)
    failures += model_tests(ids)
    failures += import_tests(ids)
    problems += verify(viewer)  # the forced reload must round-trip again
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
