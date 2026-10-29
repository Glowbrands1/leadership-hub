"""Rebuild the Salon Details dataset from Marissa's source files (spec Phase 4a).

A faithful, importable port of her pipeline (build/parse.py, dump_leases.py,
build_lease.py, build.py). Her scripts stay in build/ unchanged and are the
reference: tests/test_parse_sources.py runs both on the same synthetic sources and
requires byte-identical output. Her hard-coded tables (bed models and lamps, TV
sizes, per-salon notes, lease tonnage minimums, sheet and location maps) are read
from build/*.py at run time, so there is one copy of them; --config JSON overrides
any of them.

    # rebuild: writes the dataset (MODELS, SALONS, LEASES, ACTIONS, BILLBACKS, LEASE_META)
    python3 -I tools/salon-import/parse_sources.py --sources <dir> --out dataset.json
    # compare with an existing dataset (e.g. the published one) by natural keys
    python3 -I tools/salon-import/parse_sources.py --sources <dir> --diff-against old.json --report diff.json

<dir> holds the source files under any names: they are recognised by their
structure (sheets, CSV header), not by file name. Real source files are private:
keep them outside the repository. No network access; output is deterministic.
"""
import argparse, ast, csv, json, os, re, sys

import openpyxl
from openpyxl.utils import get_column_letter, get_column_letter as GL, column_index_from_string as ci  # noqa: F401  (her imports)

HERE = os.path.dirname(os.path.abspath(__file__))
BUILD = os.path.join(HERE, 'build')

# Sheets in the salon workbook that are not salons and are skipped on purpose.
# (Crunch and KS - OLA are in her sheet map and dropped later by her SKIP list.)
IGNORED_SHEETS = ['UV Beds', 'Beds', 'O-Q St (Closed)', 'OLD WORNALL!']


class Config(dict):
    """Her constants by name; attribute access too, as the ported parse_sheet uses."""
    __getattr__ = dict.__getitem__


def _exec_names(path, names, ns):
    tree = ast.parse(open(path, encoding='utf-8').read(), path)
    keep = []
    for node in tree.body:
        if isinstance(node, ast.FunctionDef) and node.name in names:
            keep.append(node)
        elif isinstance(node, ast.Assign) and any(isinstance(t, ast.Name) and t.id in names for t in node.targets):
            keep.append(node)
    exec(compile(ast.Module(body=keep, type_ignores=[]), path, 'exec'), ns)
    return tree


def her_constants(build_dir=BUILD):
    """Marissa's hard-coded tables, taken from her scripts' own source."""
    ns = {'re': re}
    _exec_names(os.path.join(build_dir, 'parse.py'), {'SHEETS', 'MAPCOL_OVERRIDE', 'FIX_CODES', 'UTIL_WORDS'}, ns)
    _exec_names(os.path.join(build_dir, 'build.py'), {'ST', 'st', 'MODELS', 'MODEL_RX', 'FILL_LEVEL', 'LEVEL_TXT', 'SKIP',
                                                      'NOTES', 'FIX_WHAT', 'TV', 'LOC', 'MINTONS'}, ns)
    lease_tree = _exec_names(os.path.join(build_dir, 'build_lease.py'), {'LOC2CODE'}, ns)
    meta = None
    for node in ast.walk(lease_tree):
        if isinstance(node, ast.Dict):
            for k, v in zip(node.keys, node.values):
                if isinstance(k, ast.Constant) and k.value == 'meta':
                    meta = ast.literal_eval(v)
    C = Config({k: ns[k] for k in ('SHEETS', 'MAPCOL_OVERRIDE', 'FIX_CODES', 'UTIL_WORDS', 'MODELS', 'MODEL_RX', 'FILL_LEVEL',
                                   'LEVEL_TXT', 'SKIP', 'NOTES', 'FIX_WHAT', 'TV', 'LOC', 'MINTONS', 'LOC2CODE')})
    C['LEASE_META'] = meta
    C['IGNORED_SHEETS'] = list(IGNORED_SHEETS)
    return C


def load_config(path=None):
    C = her_constants()
    if path:
        over = json.load(open(path, encoding='utf-8'))
        unknown = sorted(set(over) - set(C))
        if unknown:
            raise SystemExit(f'config: unknown keys {unknown}; known: {sorted(C)}')
        if 'SHEETS' in over:
            over['SHEETS'] = {k: tuple(v) for k, v in over['SHEETS'].items()}
        if 'TV' in over:
            over['TV'] = {k: tuple(v) for k, v in over['TV'].items()}
        if 'SKIP' in over:
            over['SKIP'] = set(over['SKIP'])
        if 'MODEL_RX' in over:
            over['MODEL_RX'] = [tuple(x) for x in over['MODEL_RX']]
        C.update(over)
    return C


# ---- parse.py (sheet reader), verbatim except constants come from C ----
def s(v): return '' if v is None else str(v).replace('\n',' ').strip()

def norm_sn(v):
    v=s(v); v=re.sub(r'^SN\s*:?\s*','',v,flags=re.I).strip().rstrip(')').replace(' ','')
    return v

def parse_sheet(ws, code, state, name, C):
    merged = {}
    for r in ws.merged_cells.ranges:
        for row in ws.iter_rows(min_row=r.min_row,max_row=r.max_row,min_col=r.min_col,max_col=r.max_col):
            for c in row: merged[c.coordinate]=r
    def extent(cell):
        r=merged.get(cell.coordinate)
        if r: return r.min_col,r.max_col,r.min_row,r.max_row
        return cell.column,cell.column,cell.row,cell.row
    def fill(cell):
        try:
            f=cell.fill
            if f and f.fill_type:
                rgb=f.fgColor.rgb
                if isinstance(rgb,str): return rgb
                return 'THEME'
        except Exception: return 'THEME'
        return None

    # header
    hdr={}
    for c in ws[1]:
        v=s(c.value)
        if not v: continue
        if 'as of' in v.lower(): hdr['asOf']=v.split(':',1)[1].strip()
        elif re.search(r'\d{3}.*\d{4}',v) and 'STC' not in v and 'Crunch' not in v: hdr['phone']=v
        elif 'STC' in v or 'Crunch' in v: hdr['brandCode']=v.strip()
    for c in ws[2]:
        v=s(c.value)
        if v and re.search(r'\d',v): hdr['address']=v
    # legend row
    legend_row=None
    for row in ws.iter_rows(min_row=1,max_row=60):
        for c in row:
            v=s(c.value)
            if re.match(r'X\s*=\s*Exit',v,re.I) or v.startswith('T/S ='):
                legend_row=c.row; break
        if legend_row: break
    # dims table
    dims={}; dim_col=None
    for row in ws.iter_rows(min_row=1,max_row=40):
        for c in row:
            v=s(c.value).lower()
            if v in ('dimensions','l x w'):
                dim_col=c.column; r=c.row+1
                while r<ws.max_row:
                    rm=s(ws.cell(r,dim_col-1).value); d=s(ws.cell(r,dim_col).value)
                    if not rm and not d:
                        # allow one blank
                        if not s(ws.cell(r+1,dim_col-1).value): break
                    elif rm and d and not rm.lower().startswith('rm') and not rm.lower().startswith('sn'):
                        dims[rm]=d.replace(' x ',' × ').replace('x',' × ').replace('  ',' ')
                    elif rm and not d:
                        dims[rm]=''
                    r+=1
                break
        if dim_col: break
    # map region
    map_max_col = (dim_col-3) if dim_col else 12
    map_max_col = C.MAPCOL_OVERRIDE.get(ws.title, map_max_col)
    rooms=[]; fixtures=[]; doors=[]; sqft=None; notes=[]
    for row in ws.iter_rows(min_row=1,max_row=40):
        for c in row:
            v=s(c.value); m=re.search(r'(\d[\d,]*)\s*(sq|square)',v,re.I)
            if m and 'ft' in v.lower(): sqft=m.group(1)
    map_rows=(3, legend_row-1)
    seen=set()
    for row in ws.iter_rows(min_row=3,max_row=legend_row-1,min_col=1,max_col=map_max_col):
        for c in row:
            v=s(c.value)
            if not v or c.coordinate in seen: continue
            c1,c2,r1,r2=extent(c)
            for rr in range(r1,r2+1):
                for cc in range(c1,c2+1): seen.add(f"{get_column_letter(cc)}{rr}")
            m=re.search(r'(\d[\d,]*)\s*(sq|square)',v,re.I)
            if m and 'ft' in v.lower(): sqft=m.group(1); continue
            if 'door' in v.lower():
                rest=v.lower().replace('front door','').replace('back door','').replace('side door','').strip()
                doors.append({'label':re.search(r'(front|back|side) door',v,re.I).group(0).title(),'col':[c1,c2],'row':[r1,r2]})
                for tok in rest.upper().split():
                    if tok in C.FIX_CODES and C.FIX_CODES[tok]: fixtures.append({'key':C.FIX_CODES[tok],'col':c1,'row':r1})
                continue
            # tokens
            toks=v.split()
            up=[t.upper() for t in toks]
            allfix=all(t in C.FIX_CODES for t in up)
            if allfix:
                for t in up:
                    k=C.FIX_CODES[t]
                    if k=='EF': fixtures+= [{'key':'E','col':c1,'row':r1},{'key':'F','col':c1,'row':r1}]
                    elif k=='ET': fixtures+= [{'key':'E','col':c1,'row':r1},{'key':'T','col':c1,'row':r1}]
                    elif k=='T3': fixtures+= [{'key':'T','col':c1,'row':r1}]*3
                    elif k: fixtures.append({'key':k,'col':c1,'row':r1})
                continue
            # strip trailing fixture tokens from labels
            label_toks=[];
            for t in toks:
                if t.upper() in C.FIX_CODES and C.FIX_CODES[t.upper()] and len(label_toks)>0 and t.upper() not in ('L',):
                    k=C.FIX_CODES[t.upper()]
                    if k=='T3': fixtures+=[{'key':'T','col':c1,'row':r1,'inside':True}]*3
                    else: fixtures.append({'key':k,'col':c1,'row':r1,'inside':True})
                elif t.upper() in ('M','R','OD','S','F','T','TV','AP','SWT','MW','EX','X','E','SF','TS','SWIT') and label_toks==[] and len(toks)>1 and not re.match(r'rm',v,re.I):
                    fixtures.append({'key':C.FIX_CODES[t.upper()],'col':c1,'row':r1,'inside':True})
                else: label_toks.append(t)
            label=' '.join(label_toks).strip(' -')
            fl=fill(c)
            rm=re.match(r'^\s*rm\s*(\d+)\s*[-–]?\s*(.*)$',label,re.I)
            item={'col':[c1,c2],'row':[r1,r2],'fill':fl,'raw':v}
            if rm:
                item['id']=rm.group(1); item['desc']=rm.group(2).strip()
            elif re.match(r'^\s*rm\s*[-–]\s*',label,re.I):
                item['id']=None; item['desc']=re.sub(r'^\s*rm\s*[-–]\s*','',label,flags=re.I); item['label']=item['desc'].title()
            else:
                item['id']=None; item['desc']=''; item['label']=label
                if label.lower().startswith('kbl 7900'):  # Shawnee rm15 unlabeled
                    item['id']='15'; item['desc']=label
            rooms.append(item)
    # bed list
    beds=[]; removed=[]; level=None; model=None; count=None; model_time=''; pending_count=None; pending_model_count=None; counts={}
    start=legend_row
    for r in range(3, ws.max_row+1):
        in_list = r>=start
        rowcells=[ws.cell(r,cc) for cc in range(1, min(ws.max_column,26)+1)]
        vals=[s(c.value) for c in rowcells]
        if not any(vals): continue
        # side column removed blocks (col >= 11)
        for c in rowcells:
            v=s(c.value)
            if c.column>=map_max_col and re.match(r'^rm\s*\d+',v,re.I):
                sn=''; note=''; expect_sn=False
                for c2 in rowcells:
                    if c2.column>c.column:
                        v2=s(c2.value)
                        if v2.upper().startswith('SN'): sn=norm_sn(v2); expect_sn=(sn=='')
                        elif v2 and expect_sn: sn=norm_sn(v2); expect_sn=False
                        elif v2: note+=(' ' if note else '')+v2
                # look for block note above
                removed.append({'rm':re.search(r'\d+',v).group(0),'sn':sn,'note':note.strip(),'fill':fill(c),'row':r})
        if not in_list: continue
        # level in col B (or A/B)
        for c in rowcells[:2]:
            v=s(c.value)
            if re.match(r'^(Lvl|VPRO|Spa|Hydro beds|INSTANT)',v,re.I) and c.column<=2:
                level=v
            if re.match(r'^\d+\s*ea',v,re.I): pending_count=int(re.match(r'^(\d+)',v).group(1))
        # model in col C (bold, not rm)
        for c in rowcells[1:4]:
            v=s(c.value)
            if c.column==3 and v and re.search(r'[A-Za-z]{3}',v) and not re.match(r'^rm\s*\d',v,re.I) and not v.upper().startswith('SN') and not re.match(r'^(Lvl|VPRO|Spa)',v,re.I) and not re.match(r'^\d+\s*ea',v,re.I) and len(v)>4 and not re.match(r'^(Mnf|Install|Article|Art|mist|no mist)',v,re.I):
                # collect model name across adjacent cells (e.g. 'Hydro Massage ' + '440X')
                extra=[s(x.value) for x in rowcells[c.column:c.column+3] if s(x.value) and x.font.bold and not re.match(r'^rm',s(x.value),re.I) and not s(x.value).upper().startswith('SN') and not s(x.value).endswith('min')]
                model=' '.join([v]+[e for e in extra if e!=v]).strip()
                pending_model_count=pending_count; pending_count=None
                mtime=[s(x.value) for x in rowcells if re.match(r'^\d+\s*min',s(x.value),re.I)]
                model_time=mtime[0] if mtime else ''
                break
        # bed rows: rm N in col B/C
        for c in rowcells[1:3]:
            v=s(c.value)
            if re.match(r'^rm\s*\d+\s*$',v,re.I) and c.column<=3:
                rid=re.search(r'\d+',v).group(0)
                sn=''; extras=[]
                cells_after=[x for x in rowcells if x.column>c.column and x.column<10]
                for i,x in enumerate(cells_after):
                    xv=s(x.value)
                    if not xv: continue
                    if xv.upper().startswith('SN'):
                        sn=norm_sn(xv)
                        if not sn and i+1<len(cells_after): sn=norm_sn(cells_after[i+1].value)
                    elif re.match(r'^\d+\s*min',xv,re.I):
                        pass
                    elif sn and xv==sn: pass
                    else: extras.append(xv)
                mt=[s(x.value) for x in rowcells if re.match(r'^\d+\s*min',s(x.value),re.I)]
                if pending_count is not None and pending_model_count is None: pending_model_count=pending_count; pending_count=None
                if pending_model_count is not None and model: counts[model]=pending_model_count; pending_model_count=None
                joined=' '.join(extras).lower()
                if re.search(r'brought back|thrown away|removed',joined):
                    removed.append({'rm':rid,'sn':sn,'note':' '.join(extras),'fill':fill(c),'row':r}); break
                prev=[b for b in beds if b['model']==model and b['time']]
                t=(mt[0] if mt else (prev[-1]['time'] if prev else model_time))
                beds.append({'rm':rid,'level':level,'model':model,'sn':sn,'extras':extras,'time':t,'fill':fill(c),'row':r})
                break
    # column widths / row heights
    colw={};
    for cc in range(1,map_max_col+1):
        L=get_column_letter(cc); d=ws.column_dimensions.get(L)
        colw[L]= (d.width if d and d.width else 8.43)
    rowh={}
    for rr in range(3,legend_row):
        d=ws.row_dimensions.get(rr); rowh[rr]=(d.height if d and d.height else 12.75)
    legend=[]
    for row in ws.iter_rows(min_row=legend_row,max_row=legend_row+6):
        for c in row:
            v=s(c.value)
            if '=' in v: legend.append(v)
    return {'code':code,'state':state,'name':name,'sheet':ws.title,**hdr,'sqft':sqft,'dims':dims,'rooms':rooms,'fixtures':fixtures,'doors':doors,
            'beds':beds,'removed':removed,'counts':counts,'legend':legend,'colw':colw,'rowh':rowh,'legend_row':legend_row,'map_max_col':map_max_col}


# ---- build.py (salon assembly), verbatim except inputs and constants are passed in ----
def build_salons(P, assets_path, C, warn):
    MODELS, MODEL_RX, FILL_LEVEL, LEVEL_TXT, SKIP, NOTES, FIX_WHAT, TV, LOC, MINTONS = (
        C['MODELS'], C['MODEL_RX'], C['FILL_LEVEL'], C['LEVEL_TXT'], C['SKIP'], C['NOTES'], C['FIX_WHAT'], C['TV'], C['LOC'], C['MINTONS'])
    def model_key(name):
        n=(name or '').lower()
        for rx,k in MODEL_RX:
            if re.search(rx,n): return k
        return None
    def variant(bed):
        txt=' '.join([bed.get('model') or '']+bed.get('extras',[]))
        m=re.search(r'440\s*(G3|X)',txt,re.I)
        if m: return '440'+m.group(1).upper()
        m=re.search(r'EP\s*9000\s*(MAX|X)?',txt,re.I)
        if m: return 'EP9000'+(m.group(1) or '').upper()
        return ''
    def px_cols(colw, c1, c2):
        x=sum(colw[GL(c)]*7.2 for c in range(2,c1))  # start at column B
        w=sum(colw[GL(c)]*7.2 for c in range(c1,c2+1))
        return x,w
    def px_rows(rowh, r1, r2, r0):
        y=sum(rowh.get(str(r),12.75)*1.7 for r in range(r0,r1))
        h=sum(rowh.get(str(r),12.75)*1.7 for r in range(r1,r2+1))
        return y,h

    HVAC={}
    def dshort(v):
        v=(v or '').split(' ')[0]
        if not v: return ''
        m,d,y=v.split('/'); return f"{['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][int(m)-1]} {y}"
    def posname(tag):
        p=tag.split('-',1)[1] if '-' in tag else tag
        p=re.sub(r'RTU$','',p); p=re.sub(r'([a-z])([A-Z])',r'\1 \2',p)
        if re.match(r'^\d+$',p): return 'Unit '+p
        if re.match(r'^\d+-R$',p): return 'Unit '+p[:-2]+' (retired)'
        return p.strip() or 'Unit'
    with open(assets_path,newline='',encoding='utf-8-sig') as f:
        for r in csv.DictReader(f):
            code=LOC.get(r['Location'])
            if not code: warn('UNMAPPED LOCATION',r['Location']); continue
            tons=r['HVAC Size'] and float(r['HVAC Size'])
            mfg=dshort(r['HVAC Manufactured Date'])
            y=int(mfg[-4:]) if mfg else None
            u={'tag':r['Tag Number'],'pos':posname(r['Tag Number']),'make':r['Manufacturer'],'model':r['Model'],'tons':tons,'style':r['Style'],
               'sn':r['Serial #'],'type':r['HVAC Type'],'duct':r['HVAC Sub Type'],'fuel':r['HVAC Heat Fuel type'],'where':r['HVAC Physical Location'],
               'mfg':mfg,'age':(2026-y) if y else None,'installed':dshort(r['Install Date']) if r['Install Date'] and not r['Install Date'].startswith('4/1/2026') and not r['Install Date'].startswith('4/2/2026') else '',
               'retired':r['Retired']=='Yes','retiredDate':dshort(r['Retired Date'])}
            HVAC.setdefault(code,[]).append(u)
    out={}
    for code,d in P.items():
        if code in SKIP: continue
        colw={k:float(v) for k,v in d['colw'].items()}; rowh=d['rowh']
        r0=3
        # beds by room
        beds_by_rm={}
        for b in d['beds']:
            k=model_key(b['model'])
            if not k: warn('UNMAPPED MODEL',code,b['model']); continue
            entry={'model':k,'sn':b['sn'],'time':b['time'] or MODELS[k]['time'],'variant':variant(b),'notes':[]}
            for e in b['extras']:
                e=e.strip()
                if re.match(r'^(Mnf Date|Install|Installed)',e,re.I):
                    val=re.sub(r'^(Mnf Date|Install Date|Installed|Install)\s*:?\s*','',e,flags=re.I).strip()
                    if val and val.upper()!='N/A': entry['installed' if 'nstall' in e else 'mfg']=val
                elif re.match(r'^(Article|Art|Artc)',e,re.I): entry['article']=re.sub(r'^\D*','',e)
                elif e.lower() in ('mist','no mist'): entry['notes'].append(e.capitalize())
                elif e.lower() in ('440x','440g3','poly rejuv','fujimi','kbl','ep9000max','ep9000') : pass
                elif e: entry['notes'].append(e)
            beds_by_rm.setdefault(b['rm'],[]).append(entry)
        # rooms
        rooms=[]; gaps=[]; seen_ids=set()
        for r in d['rooms']:
            raw=r['raw']; rid=r.get('id'); desc=(r.get('desc') or ''); label=r.get('label') or ''
            if label.lower() in ('salons','lawrence','manhattan','overland park','olathe','shawnee','liberty','grand island','kearney','27th st.','pine lake','center st.','pacific','privacy screen plan'): continue
            c1,c2=r['col']; r1,r2=r['row']
            x,w=px_cols(colw,c1,c2); y,h=px_rows(rowh,r1,r2,r0)
            item={'id':rid,'x':round(x,1),'y':round(y,1),'w':round(w,1),'h':round(h,1)}
            dl=desc.lower()
            if rid:
                key=rid
                if key in seen_ids: item['id']=rid;
                seen_ids.add(key)
                mods=beds_by_rm.get(rid,[])
                if mods:
                    lv=MODELS[mods[0]['model']]['level']
                    if len(mods)>1 and all(MODELS[m['model']]['level']=='spa' for m in mods): lv='spa'
                    item['level']=lv; item['equip']=mods
                elif re.search(r'empty|inactive',dl): item['level']='empty'; item['label']='Empty'
                elif re.search(r'office|storage|break|lotion|product room',dl): item['level']='util'; item['label']=desc.title().replace('Vpro','VPRO')
                else:
                    lv=FILL_LEVEL.get(r['fill'])
                    if 'vpro' in dl: lv='vpro'
                    m=re.search(r'lvl\s*(\d)',dl)
                    if m: lv='l'+m.group(1)
                    item['level']=lv or 'util'; item['equip']=[]
                    item['mapDesc']=desc
                    gaps.append(f"Rm {rid} is on the map as “{desc or raw}” but has no equipment or serial listed.")
                if mods and 'empty' in dl: gaps.append(f"Rm {rid} is marked Empty on the map but a {MODELS[mods[0]['model']]['name']} is still listed for it.")
                if 'inactive' in dl: item['inactive']=True; gaps.append(f"Rm {rid} is marked inactive on the map.")
                if 'stand up' in dl: item['standUp']=True
                item['dims']=d['dims'].get(rid,'')
                # mismatch between map desc and bed model
                if mods:
                    m=re.search(r'lvl\s*(\d)',dl)
                    if m and MODELS[mods[0]['model']]['level']!='l'+m.group(1):
                        gaps.append(f"Rm {rid} is colored/labeled Level {m.group(1)} on the map, but the bed listed is a {MODELS[mods[0]['model']]['name']} (Level {MODELS[mods[0]['model']]['level'][1]}).")
            else:
                item['level']='util'; item['label']=label.replace('rm','Rm').strip() or 'Room'
                lab=label.lower()
                for k,v in d['dims'].items():
                    if k.lower().startswith(lab.split()[0]) and not k.isdigit(): item['dims']=v
            rooms.append(item)
        # beds not on map
        for rm,mods in beds_by_rm.items():
            if rm not in seen_ids:
                gaps.append(f"Rm {rm} has equipment listed ({', '.join(MODELS[m['model']]['name'] for m in mods)}) but the room isn't drawn on the map.")
        # blank serials
        for rm,mods in beds_by_rm.items():
            for m in mods:
                if not m['sn']: gaps.append(f"Rm {rm} {MODELS[m['model']]['name']}: no serial number on the sheet.")
        # dims
        numbered=[r for r in rooms if r.get('id')]
        nodim=[r['id'] for r in numbered if not r.get('dims') and r['level']!='util']
        if d['dims']:
            if nodim: gaps.append(f"No dimensions on file for rm {', '.join(sorted(nodim,key=int))}.")
            extra=[k for k in d['dims'] if k.isdigit() and k not in seen_ids]
            if extra: gaps.append(f"Dimension table lists rm {', '.join(extra)} but those rooms aren't on the map.")
        else:
            gaps.append('No dimensions table on the sheet for any room.')
        empties=[r['id'] for r in numbered if r['level']=='empty']
        if empties: gaps.append(f"Empty rooms: {', '.join(sorted(empties,key=int))}.")
        # counts
        for mname,cnt in d['counts'].items():
            k=model_key(mname)
            if not k: continue
            actual=sum(1 for rm,mods in beds_by_rm.items() for m in mods if m['model']==k)
            if actual!=cnt: gaps.append(f"Sheet says {cnt} × {MODELS[k]['name']} but {actual} room{'s are' if actual!=1 else ' is'} listed.")
        if not d.get('sqft'): gaps.append('Square footage not on the sheet.')
        if not any(f['key']=='E' for f in d['fixtures']) and any('Emergency' in l for l in d['legend']): gaps.append('Emergency lights are in the legend but not placed on the map.')
        if d.get('asOf') and not d['asOf'].endswith('2026'): gaps.append(f"Sheet last updated {d['asOf']}.")
        gaps += NOTES.get(code,{}).get('extraGaps',[])
        hv=HVAC.get(code,[])
        if not hv: gaps.append('No HVAC units in the asset export for this salon.')
        for u in hv:
            if not u['retired'] and (not u['make'] or not u['sn']): gaps.append(f"HVAC {u['tag']}: make, model and serial not recorded in the asset export.")
        # fixtures
        fixtures=[]
        for f in d['fixtures']:
            x,w=px_cols(colw,f['col'],f['col']); y,h=px_rows(rowh,f['row'],f['row'],r0)
            fixtures.append({'key':f['key'],'what':FIX_WHAT.get(f['key'],f['key']),'x':round(x+w/2,1),'y':round(y+h/2,1),'inside':f.get('inside',False)})
        doors=[]
        for dd in d['doors']:
            x,w=px_cols(colw,dd['col'][0],dd['col'][1]); y,h=px_rows(rowh,dd['row'][0],dd['row'][1],r0)
            doors.append({'label':dd['label'],'x':round(x,1),'y':round(y,1),'w':round(w,1),'h':round(h,1)})
        removed=[]
        for rm in d['removed']:
            removed.append({'rm':rm['rm'],'sn':rm['sn'],'note':re.sub(r'<-+\s*','',rm['note']).strip(),'level':FILL_LEVEL.get(rm['fill'],'util')})
        # systems summary from legend + fixtures
        counts={}
        for f in fixtures: counts[f['key']]=counts.get(f['key'],0)+1
        legend=[l for l in d['legend']]
        out[code]={'code':code,'state':d['state'],'name':d['name'],'brandCode':d.get('brandCode',''),'phone':d.get('phone',''),'address':d.get('address',''),
                   'asOf':d.get('asOf',''),'sqft':d.get('sqft'),'sheet':d['sheet'],'rooms':rooms,'fixtures':fixtures,'doors':doors,'removed':removed,
                   'removedNote':NOTES.get(code,{}).get('removedNote',''),'hvac':HVAC.get(code,[]),'tv':{'counter':TV.get(code,('','',''))[0],'lobby':TV.get(code,('','',''))[1],'note':TV.get(code,('','',''))[2]},'legend':legend,'fixCounts':counts,'gaps':gaps}
    for c,m in MINTONS.items():
        if c in out: out[c]['leaseMinTons']=m
    return out


# ---- build_lease.py (lease master + HVAC quick reference), verbatim except inputs ----
def build_leases(d, docs, C, warn):
    M=d['master']; H=d['hvacref']
    LOC2CODE=C['LOC2CODE']
    def code_for(loc):
        for k,v in LOC2CODE.items():
            if loc.strip().startswith(k) or k in loc: return v
        return None
    def dt(v):
        m=re.match(r'(\d{4}-\d{2}-\d{2})',v or ''); return m.group(1) if m else ''
    def gaps_split(t):
        parts=re.split(r'\n\s*(?=\d{1,2}\)\s)',t.strip())
        out=[]
        for p in parts:
            p=p.strip()
            if not p: continue
            p=re.sub(r'^\d{1,2}\)\s*','',p)
            out.append(p)
        return out

    L={}
    # Critical dates
    hdr=M['Critical Dates'][2]
    for r in M['Critical Dates'][3:]:
        c=code_for(r[0]);
        if not c: warn('?? CD',r[0]); continue
        L[c]={'location':r[0],'landlord':r[1],'expires':dt(r[2]),'options':r[4],'noticeDeadline':dt(r[5]),'status':r[7],'requiredAction':r[8],'owner':r[9]}
    # HVAC tracker
    for r in M['HVAC Tracker'][3:]:
        c=code_for(r[0])
        if not c: warn('?? HT',r[0]); continue
        lines=r[0].split('\n')
        L[c].update({'center':' / '.join(x.strip() for x in lines[1:] if x.strip()),'landlordFull':r[1].replace('\n',' '),
          'hvacLease':{'maintains':r[2],'repairs':r[3],'replaces':r[4],'costPaidBy':r[5],'cap':r[6],'frequency':r[7],'governing':r[8],'gaps':gaps_split(r[9])},
          'share':r[10],'termNote':r[11],'optionsNote':r[12]})
    # CAM
    for r in M['CAM & Cost Controls'][3:]:
        c=code_for(r[0])
        if not c: warn('?? CAM',r[0]); continue
        L[c]['cam']={'structure':r[1],'share':r[2],'cap':r[3],'adminFee':r[4],'roofInCam':r[5],'exclusions':r[6],'audit':r[7],'objection':r[8],'risk':r[9]}
    # Directory
    for r in M['Landlord Directory'][3:]:
        c=code_for(r[0])
        if not c: warn('?? DIR',r[0]); continue
        L[c]['directory']={'landlordOfRecord':r[1],'chain':r[2],'manager':r[3],'issues':r[4],'priority':r[5]}
    # Service frequency
    for r in M['Service Frequency Matrix'][3:]:
        c=code_for(r[0])
        if not c: warn('?? SF',r[0]); continue
        L[c]['service']={'contract':r[1],'cadence':r[2],'reporting':r[3],'risk':r[4]}
    # Quick reference
    for r in H['HVAC Quick Reference'][4:]:
        if not r[0] or r[0] in ('Key',) or r[0].startswith(('Green','Amber','No fill','Questions')): continue
        c=code_for(r[0])
        if not c: warn('?? QR',r[0]); continue
        L[c]['quick']={'service':r[1],'replacement':r[2],'limit':r[3],'required':r[4],'callFirst':r[5],'ends':r[6]}
    # Action register
    actions=[]
    for r in M['Action Register'][3:]:
        if not r[0].isdigit(): continue
        locs=[x.strip() for x in r[2].split(',')]
        codes=[code_for(x) for x in locs]
        actions.append({'n':int(r[0]),'action':r[1],'location':r[2],'codes':[x for x in codes if x],'why':r[3],'owner':r[4],'due':dt(r[5]),'status':r[6]})
    # Billbacks
    bill=[]
    for r in H['Open Billbacks'][3:]:
        if not r[0] or r[0].startswith(('Total','Low and')): continue
        c=code_for(r[0])
        bill.append({'code':c,'store':r[0],'what':r[1],'low':float(r[2] or 0),'high':float(r[3] or 0),'who':r[4],'status':r[5],'notes':r[6]})

    # Documents on file (from the folder listing)
    DOCS=docs
    def doc_code(name):
        n=name
        for k,v in [('Grand Island','NE-GI'),('Kearney','NE-KEA'),('Lawrence','KS-LAW'),('Liberty','MO-LIB'),('Lincoln 27','NE-L27'),('27th St','NE-L27'),('Lincoln O','NE-LO'),('Lincoln Pine Lake','NE-LPL'),('Lincoln 4.3','NE-LPL'),
                    ('Manhattan','KS-MAN'),('Omaha Center','NE-OC'),('Center','NE-OC'),('HarveyOaks','NE-OC'),('Omaha Maple','NE-OM'),('Maple','NE-OM'),('Omaha Pacific','NE-OP'),('ShoppesatAk','NE-OP'),
                    ('Overland Park','KS-OP'),('Shawnee','KS-SHA'),('06_ShoppesatAk','NE-OP'),('07_HarveyOaks','NE-OC'),('St. Joe','MO-STJ'),('Wornall','MO-WOR'),('Sun Tan City Commercial 3rd Lease Extension','NE-L27')]:
            if n.startswith(k) or n.startswith('Updates/'+k): return v
        return None
    docs_by={}
    unassigned=[]
    for f in DOCS:
        c=doc_code(f)
        (docs_by.setdefault(c,[]) if c else unassigned).append(f)
    for c in L: L[c]['documents']=sorted(docs_by.get(c,[]))
    return {'leases':L,'actions':actions,'billbacks':bill,'unassignedDocs':unassigned,'meta':C['LEASE_META']}



# ---- comparison with an existing dataset (spec 7.2-7.4) -------------------------------
# Rows are matched by natural keys, never by position. Moves of up to the tolerance in
# x, y, w or h count as unchanged (her geometry is only reproducible to 0.1 px). Fields
# the Hub adds to a dataset (HUB, baseline, baselineGaps) are not compared.
GEOMETRY_TOLERANCE = 0.15
GEOMETRY = ('x', 'y', 'w', 'h')
HUB_ONLY = ('baseline', 'baselineGaps')


def _same(field, a, b, tol):
    if field in GEOMETRY and isinstance(a, (int, float)) and isinstance(b, (int, float)) and not isinstance(a, bool) and not isinstance(b, bool):
        return abs(a - b) <= tol + 1e-9
    return a == b


def _field_changes(old, new, tol, skip=()):
    out = {}
    for k in list(old) + [k for k in new if k not in old]:
        if k in skip or k in HUB_ONLY:
            continue
        a, b = old.get(k, None), new.get(k, None)
        if (k in old) != (k in new) or not _same(k, a, b, tol):
            out[k] = {'old': a if k in old else '(absent)', 'new': b if k in new else '(absent)'}
    return out


def _pair(olds, news, key, dist=None):
    """Match two lists by key; within a key, by nearest position (dist), else in order."""
    groups = {}
    for i, o in enumerate(olds):
        groups.setdefault(key(o), ([], []))[0].append(i)
    for j, n in enumerate(news):
        groups.setdefault(key(n), ([], []))[1].append(j)
    pairs, removed, added = [], [], []
    for _, (oi, nj) in groups.items():
        if dist:
            cand = sorted(((dist(olds[i], news[j]), i, j) for i in oi for j in nj))
            used_i, used_j = set(), set()
            for _, i, j in cand:
                if i not in used_i and j not in used_j:
                    used_i.add(i); used_j.add(j); pairs.append((i, j))
            removed += [i for i in oi if i not in used_i]
            added += [j for j in nj if j not in used_j]
        else:
            pairs += list(zip(oi, nj))
            removed += oi[len(nj):]
            added += nj[len(oi):]
    return sorted(pairs), sorted(removed), sorted(added)


def _pos(a, b):
    return abs(a.get('x', 0) - b.get('x', 0)) + abs(a.get('y', 0) - b.get('y', 0))


def _compare_list(changes, table, salon, olds, news, key, label, tol, dist=None, skip=()):
    pairs, removed, added = _pair(olds, news, key, dist)
    for i, j in pairs:
        f = _field_changes(olds[i], news[j], tol, skip)
        if f:
            changes.append({'table': table, 'salon': salon, 'key': label(news[j]), 'kind': 'change', 'fields': f})
    for i in removed:
        changes.append({'table': table, 'salon': salon, 'key': label(olds[i]), 'kind': 'remove', 'old': olds[i]})
    for j in added:
        changes.append({'table': table, 'salon': salon, 'key': label(news[j]), 'kind': 'add', 'new': news[j]})


def _beds(salon):
    out = []
    for r in salon.get('rooms', []):
        for e in r.get('equip', []) or []:
            out.append({'room': r.get('id') or r.get('label') or '', **e})
    return out


def _compare_keyed(changes, table, olds, news, tol, skip=(), salon_of=lambda k: None):
    for k in list(olds) + [k for k in news if k not in olds]:
        if k not in news:
            changes.append({'table': table, 'salon': salon_of(k), 'key': k, 'kind': 'remove', 'old': olds[k]})
        elif k not in olds:
            changes.append({'table': table, 'salon': salon_of(k), 'key': k, 'kind': 'add', 'new': news[k]})
        else:
            f = _field_changes(olds[k], news[k], tol, skip)
            if f:
                changes.append({'table': table, 'salon': salon_of(k), 'key': k, 'kind': 'change', 'fields': f})


def diff_datasets(old, new, tol=GEOMETRY_TOLERANCE):
    changes = []
    _compare_keyed(changes, 'models', old.get('MODELS', {}), new.get('MODELS', {}), tol)

    OS, NS = old.get('SALONS', {}), new.get('SALONS', {})
    lists = ('rooms', 'fixtures', 'doors', 'removed', 'hvac', 'legend', 'gaps')
    _compare_keyed(changes, 'salons', OS, NS, tol, skip=lists, salon_of=lambda k: k)
    for code in [c for c in OS if c in NS]:
        o, n = OS[code], NS[code]
        numbered = lambda r: r.get('id') is not None
        _compare_list(changes, 'rooms', code, [r for r in o['rooms'] if numbered(r)], [r for r in n['rooms'] if numbered(r)],
                      key=lambda r: r['id'], label=lambda r: f"Rm {r['id']}", tol=tol, skip=('equip',))
        _compare_list(changes, 'rooms', code, [r for r in o['rooms'] if not numbered(r)], [r for r in n['rooms'] if not numbered(r)],
                      key=lambda r: (r.get('label') or '').lower(), label=lambda r: r.get('label') or '(unlabelled)', tol=tol,
                      dist=_pos, skip=('equip',))
        ob, nb = _beds(o), _beds(n)
        _compare_list(changes, 'equipment', code, ob, nb, key=lambda b: ('sn', b['sn']) if b.get('sn') else ('room', b['room'], b['model']),
                      label=lambda b: f"Rm {b['room']} {b['model']}" + (f" SN {b['sn']}" if b.get('sn') else ''), tol=tol)
        _compare_list(changes, 'hvac', code, o['hvac'], n['hvac'], key=lambda u: u['tag'], label=lambda u: u['tag'], tol=tol)
        _compare_list(changes, 'removed', code, o['removed'], n['removed'], key=lambda b: ('sn', b['sn']) if b.get('sn') else ('rm', b['rm']),
                      label=lambda b: f"Rm {b['rm']}" + (f" SN {b['sn']}" if b.get('sn') else ''), tol=tol)
        _compare_list(changes, 'fixtures', code, o['fixtures'], n['fixtures'], key=lambda f: f['key'],
                      label=lambda f: f"{f['key']} at {f['x']},{f['y']}", tol=tol, dist=_pos)
        _compare_list(changes, 'doors', code, o['doors'], n['doors'], key=lambda d: d['label'],
                      label=lambda d: d['label'], tol=tol, dist=_pos)
        for table in ('legend', 'gaps'):
            ol, nl = list(o.get(table, [])), list(n.get(table, []))
            for item in [x for x in ol if x not in nl]:
                changes.append({'table': table, 'salon': code, 'key': item, 'kind': 'remove', 'old': item})
            for item in [x for x in nl if x not in ol]:
                changes.append({'table': table, 'salon': code, 'key': item, 'kind': 'add', 'new': item})

    _compare_keyed(changes, 'leases', old.get('LEASES', {}), new.get('LEASES', {}), tol, salon_of=lambda k: k)
    _compare_list(changes, 'actions', None, old.get('ACTIONS', []), new.get('ACTIONS', []), key=lambda a: a['n'],
                  label=lambda a: f"#{a['n']}", tol=tol)
    _compare_list(changes, 'billbacks', None, old.get('BILLBACKS', []), new.get('BILLBACKS', []), key=lambda b: (b['code'], b['what']),
                  label=lambda b: f"{b['code']}: {b['what']}", tol=tol)
    f = _field_changes(old.get('LEASE_META') or {}, new.get('LEASE_META') or {}, tol)
    if f:
        changes.append({'table': 'lease_meta', 'salon': None, 'key': 'LEASE_META', 'kind': 'change', 'fields': f})

    by_table, by_salon = {}, {}
    for c in changes:
        t = by_table.setdefault(c['table'], {'add': 0, 'change': 0, 'remove': 0})
        t[c['kind']] += 1
        if c['salon']:
            by_salon[c['salon']] = by_salon.get(c['salon'], 0) + 1
    moves = [{'table': c['table'], 'salon': c['salon'], 'key': c['key'], 'fields': {k: v for k, v in c['fields'].items() if k in GEOMETRY}}
             for c in changes if c['kind'] == 'change' and any(k in GEOMETRY for k in c['fields'])]
    return {'summary': {'changes': len(changes), 'byTable': by_table, 'bySalon': dict(sorted(by_salon.items())), 'tolerance': tol,
                        'geometryMoves': len(moves)},
            'geometryMoves': moves, 'changes': changes}


# ---- dump_leases.py: a workbook's non-empty rows as text --------------------------
def dump_workbook(path):
    wb = openpyxl.load_workbook(path, data_only=True)
    out = {}
    for ws in wb.worksheets:
        rows = []
        for row in ws.iter_rows(values_only=True):
            vals = [str(v) if v is not None else '' for v in row]
            if any(vals): rows.append(vals)
        out[ws.title] = rows
    return out


# ---- source detection: by structure, never by file name -----------------------------
KINDS = ('salon_workbook', 'assets', 'lease_master', 'hvac_quickref', 'lease_docs', 'tv_sizes')
REQUIRED = ('salon_workbook', 'assets', 'lease_master', 'hvac_quickref', 'lease_docs')


def source_kind(path, C):
    name = os.path.basename(path)
    low = name.lower()
    if low.endswith('.xlsx'):
        wb = openpyxl.load_workbook(path, read_only=True)
        try:
            sheets = set(wb.sheetnames)
            if {'Critical Dates', 'HVAC Tracker', 'Action Register'} <= sheets:
                return 'lease_master'
            if {'HVAC Quick Reference', 'Open Billbacks'} <= sheets:
                return 'hvac_quickref'
            if len(sheets & set(C.SHEETS)) >= len(C.SHEETS) // 2:
                return 'salon_workbook'
            first = wb.worksheets[0]
            for row in first.iter_rows(min_row=1, max_row=3, values_only=True):
                if any(isinstance(v, str) and re.search(r'\bTV\b', v) for v in row):
                    return 'tv_sizes'
        finally:
            wb.close()
        return None
    if low.endswith('.csv'):
        with open(path, newline='', encoding='utf-8-sig') as f:
            header = next(csv.reader(f), [])
        return 'assets' if {'Tag Number', 'Location', 'HVAC Size', 'Serial #'} <= set(header) else None
    if low.endswith('.json'):
        try:
            v = json.load(open(path, encoding='utf-8'))
        except ValueError:
            return None
        return 'lease_docs' if isinstance(v, list) and all(isinstance(x, str) for x in v) else None
    return None


def find_sources(folder, C):
    found, unknown = {}, []
    for name in sorted(os.listdir(folder)):
        path = os.path.join(folder, name)
        if name.startswith(('~$', '.')) or not os.path.isfile(path):
            continue
        try:
            kind = source_kind(path, C)
        except Exception:  # not a readable workbook/CSV/JSON: report it, never crash on it
            kind = None
            name = f'{name} (could not be opened)'
        if not kind:
            unknown.append(name)
        elif kind in found:
            raise SystemExit(f'two files look like the same source ({kind}): {os.path.basename(found[kind])} and {name}. Keep one.')
        else:
            found[kind] = path
    missing = [k for k in REQUIRED if k not in found]
    if missing:
        raise SystemExit(f'missing source files: {", ".join(missing)} (found: {sorted(found)}; not recognised: {unknown})')
    return found, unknown


def check_sheets(wb, C, warn):
    missing = [t for t in C.SHEETS if t not in wb.sheetnames]
    if missing:
        raise SystemExit(f'salon workbook is missing sheets {missing} (expected the sheet names in config SHEETS)')
    for t in wb.sheetnames:
        if t not in C.SHEETS and t not in C.IGNORED_SHEETS:
            warn('UNKNOWN SHEET', t)


def build_dataset(sources, C, warn):
    """The whole pipeline, in memory. JSON round trips stand where her scripts wrote and
    re-read files (parsed.json, leases/dump.json, leases/leases.json), so values come
    out exactly as hers do."""
    wb = openpyxl.load_workbook(sources['salon_workbook'], data_only=True)
    check_sheets(wb, C, warn)
    parsed = {}
    for title, (code, state, name) in C.SHEETS.items():
        parsed[code] = parse_sheet(wb[title], code, state, name, C)
    P = json.loads(json.dumps(parsed, default=str))
    salons = build_salons(P, sources['assets'], C, warn)
    dump = json.loads(json.dumps({'master': dump_workbook(sources['lease_master']), 'hvacref': dump_workbook(sources['hvac_quickref'])}))
    docs = json.load(open(sources['lease_docs'], encoding='utf-8'))
    LZ = json.loads(json.dumps(build_leases(dump, docs, C, warn)))
    if LZ['unassignedDocs']:
        warn('UNASSIGNED DOCUMENTS', len(LZ['unassignedDocs']))
    return json.loads(json.dumps({'MODELS': C.MODELS, 'SALONS': salons, 'LEASES': LZ['leases'], 'ACTIONS': LZ['actions'],
                                  'BILLBACKS': LZ['billbacks'], 'LEASE_META': LZ['meta']}))


def write_json(obj, path):
    # Same serialisation as her build.py (json.dump, default separators, ASCII escapes).
    with open(path, 'w') as f:
        json.dump(obj, f, indent=None)


def _size(v):
    """TV size as '42"': trailing spaces, quotes, inch marks and 42.0 normalised."""
    t = str(v if v is not None else '').strip().replace('\u201d', '"').replace("''", '"').rstrip('"').strip()
    t = re.sub(r'\s*(in|inch|inches)\.?$', '', t, flags=re.I)
    if re.fullmatch(r'\d+(\.0+)?', t):
        t = str(int(float(t)))
    return f'{t}"' if re.fullmatch(r'\d+', t) else t


def tv_differences(path, C):
    """Compare the TV sizes workbook with the typed TV table (4a reads it only to check)."""
    wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
    rows = list(wb.worksheets[0].iter_rows(values_only=True))
    wb.close()
    start = next((i + 1 for i, r in enumerate(rows) if any(isinstance(v, str) and re.search(r'\bTV\b', v) for v in r)), 0)
    names = {**{k.lower(): v for k, v in C.LOC.items()}, **{k.lower(): v for k, v in C.LOC2CODE.items()}}
    diffs, unmatched, seen = [], [], set()
    for r in rows[start:]:
        r = list(r) + [None] * 4
        store = str(r[0] or '').strip()
        if not store:
            continue
        key = store.lower()
        code = names.get(key) or next((c for n, c in names.items() if key.startswith(n) or n in key), None)
        if not code:
            unmatched.append(store)
            continue
        seen.add(code)
        typed = C.TV.get(code, ('', '', ''))
        for field, cfg, wbv in (('counter', typed[0], _size(r[1])), ('lobby', typed[1], _size(r[2])),
                                ('note', typed[2], str(r[3] or '').strip())):
            if (_size(cfg) if field != 'note' else cfg.strip()) != wbv:
                diffs.append({'salon': code, 'field': field, 'config': cfg, 'workbook': wbv})
    return diffs, unmatched


def run_report(data, sources, C, events, sheetnames, tv=None):
    """Machine-readable summary of a run: what was read, skipped, unmatched, and counted."""
    by = lambda kind: [e[1:] for e in events if e[0] == kind]
    counts = {}
    for code, s in data['SALONS'].items():
        counts[code] = {'rooms': len(s['rooms']), 'numberedRooms': sum(1 for r in s['rooms'] if r.get('id')),
                        'beds': sum(len(r.get('equip', [])) for r in s['rooms']), 'hvac': len(s['hvac']), 'fixtures': len(s['fixtures']),
                        'doors': len(s['doors']), 'removed': len(s['removed']), 'gaps': len(s['gaps'])}
    totals = {k: sum(c[k] for c in counts.values()) for k in next(iter(counts.values()), {})}
    totals.update({'salons': len(counts), 'models': len(data['MODELS']), 'leases': len(data['LEASES']),
                   'actions': len(data['ACTIONS']), 'billbacks': len(data['BILLBACKS'])})
    return {
        'sources': {k: os.path.basename(v) for k, v in sorted(sources.items())},
        'notSourceFiles': [x[0] for x in by('NOT A SOURCE FILE')],
        'ignoredSheets': [t for t in sheetnames if t in C.IGNORED_SHEETS],
        'skippedSalonSheets': [t for t, (code, _, _) in C.SHEETS.items() if code in C.SKIP and t in sheetnames],
        'unknownSheets': [x[0] for x in by('UNKNOWN SHEET')],
        'unmappedModels': [{'salon': x[0], 'model': x[1]} for x in by('UNMAPPED MODEL')],
        'unmappedAssetLocations': [x[0] for x in by('UNMAPPED LOCATION')],
        'unmappedLeaseRows': [{'sheet': e[0][3:], 'location': e[1]} for e in events if e[0].startswith('?? ')],
        'unassignedDocuments': next((int(x[0]) for x in by('UNASSIGNED DOCUMENTS')), 0),
        'tvDifferences': (tv or ([], []))[0],
        'tvUnmatchedStores': (tv or ([], []))[1],
        'counts': counts,
        'totals': totals,
    }


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--sources', required=True, help='folder holding the source files')
    ap.add_argument('--out', help='write the rebuilt dataset here')
    ap.add_argument('--config', help='JSON overriding her hard-coded tables (keys: MODELS, TV, NOTES, MINTONS, SHEETS, ...)')
    ap.add_argument('--diff-against', help='existing dataset JSON to compare with')
    ap.add_argument('--report', help='write the comparison (with --diff-against) and the run report here')
    ap.add_argument('--run-report', help='write the run report (sources, skipped and unmatched items, counts) here')
    ap.add_argument('--tolerance', type=float, default=GEOMETRY_TOLERANCE, help='geometry tolerance in px (default 0.15)')
    ap.add_argument('--strict', action='store_true', help='unknown sheets, models, locations or documents are errors')
    a = ap.parse_args(argv)
    if not a.out and not a.diff_against and not a.run_report:
        ap.error('give --out, --diff-against or --run-report')

    events = []
    def warn(*parts):
        events.append(tuple(str(p) for p in parts))
        print('warning:', *parts, file=sys.stderr)

    C = load_config(a.config)
    sources, unknown = find_sources(a.sources, C)
    for name in unknown:
        warn('NOT A SOURCE FILE', name)
    tv = None
    if 'tv_sizes' in sources:
        tv = tv_differences(sources['tv_sizes'], C)
        for d in tv[0]:
            print(f"note: TV {d['salon']} {d['field']}: typed table {d['config']!r}, workbook {d['workbook']!r} (the typed table is used, as in her build)", file=sys.stderr)
        for store in tv[1]:
            print(f'note: TV workbook store not matched to a salon: {store!r}', file=sys.stderr)
    data = build_dataset(sources, C, warn)
    wb = openpyxl.load_workbook(sources['salon_workbook'], read_only=True)
    sheetnames = list(wb.sheetnames)
    wb.close()
    run = run_report(data, sources, C, events, sheetnames, tv)
    if a.strict and events:
        raise SystemExit('strict: ' + '; '.join(' '.join(e) for e in events))
    if a.out:
        write_json(data, a.out)
        t = run['totals']
        print(f"wrote {a.out}: {t['salons']} salons, {t['rooms']} rooms, {t['hvac']} HVAC units, {t['leases']} leases")
    if a.run_report:
        with open(a.run_report, 'w', encoding='utf-8') as f:
            json.dump(run, f, indent=1, ensure_ascii=False)
    if a.diff_against:
        old = json.load(open(a.diff_against, encoding='utf-8'))
        report = diff_datasets(old, data, a.tolerance)
        report['run'] = run
        if a.report:
            with open(a.report, 'w', encoding='utf-8') as f:
                json.dump(report, f, indent=1, ensure_ascii=False)
        print(json.dumps(report['summary'], indent=1, ensure_ascii=False))
    return 0


if __name__ == '__main__':
    sys.exit(main())
