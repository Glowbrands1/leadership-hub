import openpyxl, re, json, datetime
from openpyxl.utils import get_column_letter, column_index_from_string as ci

wb = openpyxl.load_workbook('salon.xlsx', data_only=True)

SHEETS = {
 'KS - LAW':('KS-LAW','Kansas','Lawrence'), 'KS - MAN':('KS-MAN','Kansas','Manhattan'),
 'KS - OP':('KS-OP','Kansas','Overland Park'), 'KS - OLA':('KS-OLA','Kansas','Olathe'),
 'KS - SHA':('KS-SHA','Kansas','Shawnee'),
 'MO - LIB':('MO-LIB','Missouri','Liberty'), 'MO - StJoe':('MO-STJ','Missouri','St. Joseph'),
 'MO-Wornall':('MO-WOR','Missouri','Wornall'),
 'NE - GI':('NE-GI','Nebraska','Grand Island'), 'NE - KEARNEY':('NE-KEA','Nebraska','Kearney'),
 'NE - L27':('NE-L27','Nebraska','Lincoln · 27th'), 'NE - L-O':('NE-LO','Nebraska','Lincoln · O St'),
 'NE - L-PL':('NE-LPL','Nebraska','Lincoln · Pine Lake'), 'NE - O-C':('NE-OC','Nebraska','Omaha · Center'),
 'NE - O-M':('NE-OM','Nebraska','Omaha · Maple'), 'NE - O-P':('NE-OP','Nebraska','Omaha · Pacific'),
 'Crunch':('NE-CRU','Nebraska','Crunch (Omaha)'),
}

MAPCOL_OVERRIDE={'MO-Wornall':7,'MO - StJoe':12,'NE - O-M':8,'NE - L-O':8}
FILL_LEVEL = {'FFFF0000':'l4','FFFFFF00':'l3','FF99CC00':'l2','FF93C47D':'l2','FF00FF00':'l2','FF00CCFF':'l1','FF00FFFF':'l1','FFFF9900':'spa'}
FIX_CODES = {'X':'EX','EX':'EX','F':'F','FE':'F','T':'T','E':'E','S':'S','SF':'SF','SW':'SW','TS':'TS','TV':'TV','M':'M','R':'R','OD':'OD','AP':'AP','SWIT':'SWIT','SWT':'SWIT','MW':'mw','P':'P','D/F':'d/f','T/S':'T','S/P':'S','L':'L','TTT':'T3','EF':'EF','ET':'ET','OK':None}
FIX_WHAT = {'EX':'Exit sign','F':'Fire extinguisher','T':'Thermostat','E':'Emergency light','S':'Security keypad','SF':'Sophos firewall','SW':'Switch','TS':'Thermostat','TV':'TV','M':'Modem','R':'Router','OD':'Omada device','AP':'Access point','SWIT':'20-port switch','mw':'Main water shut-off','P':'Police button','d/f':'Drinking fountain','L':'Lock box'}
UTIL_WORDS = ['office','storage','laundry','restroom','bathroom','br ','br-','br 1','br 2','rr','women','men','break','lotion','foyer','counter','utl','closet','maintenance','electrical','product room','unavailable','floor sink','conference','server','privacy']

def s(v): return '' if v is None else str(v).replace('\n',' ').strip()

def norm_sn(v):
    v=s(v); v=re.sub(r'^SN\s*:?\s*','',v,flags=re.I).strip().rstrip(')').replace(' ','')
    return v

def parse_sheet(ws, code, state, name):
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
    map_max_col = MAPCOL_OVERRIDE.get(ws.title, map_max_col)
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
                    if tok in FIX_CODES and FIX_CODES[tok]: fixtures.append({'key':FIX_CODES[tok],'col':c1,'row':r1})
                continue
            # tokens
            toks=v.split()
            up=[t.upper() for t in toks]
            allfix=all(t in FIX_CODES for t in up)
            if allfix:
                for t in up:
                    k=FIX_CODES[t]
                    if k=='EF': fixtures+= [{'key':'E','col':c1,'row':r1},{'key':'F','col':c1,'row':r1}]
                    elif k=='ET': fixtures+= [{'key':'E','col':c1,'row':r1},{'key':'T','col':c1,'row':r1}]
                    elif k=='T3': fixtures+= [{'key':'T','col':c1,'row':r1}]*3
                    elif k: fixtures.append({'key':k,'col':c1,'row':r1})
                continue
            # strip trailing fixture tokens from labels
            label_toks=[];
            for t in toks:
                if t.upper() in FIX_CODES and FIX_CODES[t.upper()] and len(label_toks)>0 and t.upper() not in ('L',):
                    k=FIX_CODES[t.upper()]
                    if k=='T3': fixtures+=[{'key':'T','col':c1,'row':r1,'inside':True}]*3
                    else: fixtures.append({'key':k,'col':c1,'row':r1,'inside':True})
                elif t.upper() in ('M','R','OD','S','F','T','TV','AP','SWT','MW','EX','X','E','SF','TS','SWIT') and label_toks==[] and len(toks)>1 and not re.match(r'rm',v,re.I):
                    fixtures.append({'key':FIX_CODES[t.upper()],'col':c1,'row':r1,'inside':True})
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

out={}
for title,(code,state,name) in SHEETS.items():
    out[code]=parse_sheet(wb[title],code,state,name)
json.dump(out,open('parsed.json','w'),indent=1,default=str)
for code,d in out.items():
    print(f"\n### {code} {d.get('brandCode')} | {d.get('phone')} | {d.get('address')} | asOf {d.get('asOf')} | sqft {d['sqft']} | legend_row {d['legend_row']} mapcols {d['map_max_col']}")
    print("  dims:",len(d['dims']), list(d['dims'].items())[:3],'...')
    print("  rooms:",[(r.get('id'),r.get('desc') or r.get('label'),r['fill']) for r in d['rooms']])
    print("  fixtures:",[(f['key'],f['col'],f['row']) for f in d['fixtures']])
    print("  doors:",[(x['label'],x['col'],x['row']) for x in d['doors']])
    print("  beds:")
    for b in d['beds']: print("    ",b['rm'],'|',b['level'],'|',b['model'],'|',b['sn'],'|',b['time'],'|',b['extras'])
    print("  removed:",d['removed'])
