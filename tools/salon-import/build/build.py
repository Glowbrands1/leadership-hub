import json, re
from openpyxl.utils import get_column_letter as GL
P = json.load(open('parsed.json'))

# ---------- Model library ----------
ST=['Starters',None,'80–225w','—','LSI mechanical starter, all choke-ballast 80–225W']
def st(n): x=list(ST); x[1]=n; return x
MODELS = {
 'kbl7900':{'name':'KBL 7900 Alpha ExtraSun+','short':'KBL 7900','maker':'KBL','level':'l4','time':'10 min','total':56,
   'lamps':[['Bench',24,'200w','3230075160','KBL PureSunLight 1990R FR71 200w VHOR BiPIN'],['Side',4,'200w','3230075170','KBL PureSunLight 1870R FR71 200w VHOR BiPIN'],['Side',2,'200w','3230076181','KBL ExtraSunLight 1815R FR71 200w VHOR BiPIN (Yellow)'],['Canopy',16,'200w','3230075170','KBL PureSunLight 1870R FR71 200w VHOR BiPIN'],['Canopy',4,'200w','3230076181','KBL ExtraSunLight 1815R FR71 200w VHOR BiPIN (Yellow)'],['Facial',4,'800w','4230320000','MegaLine HP 800'],['Shoulder',2,'250w','3200224000','MS250 Bronzer HP 250W, round base plug-in']],
   'lampNote':'Order lamps directly from KBL. No starters, no power cards. Lamp position numbers are on the photo kept on the phone.'},
 'opensun1050':{'name':'Open Sun 1050','short':'Open Sun 1050','maker':'Ergoline · Model OS 1050','level':'l4','time':'12 min','total':30,
   'lamps':[['Top',12,'600–800w HP','10030','Brilliance Advanced HP 600-800W, single-end keyed plug-in'],['Back',6,'600–800w HP','10030','Brilliance Advanced HP 600-800W, single-end keyed plug-in'],['Bottom',12,'600–800w HP','10030','Brilliance Advanced HP 600-800W, single-end keyed plug-in']],
   'lampNote':'All high-pressure; no starters. Power cards: Ergoline Prestige 1600 (Genesis Hybrid Type U & Type R), 2 per bed.'},
 'prestige1600':{'name':'Prestige 1600','short':'Prestige 1600','maker':'Ergoline · Type 105030524403414035','level':'l4','time':'10 min','lamps':[],'lampNote':'Lamp spec not on the Beds sheet for this model.'},
 'hybrid1600':{'name':'Ergoline 1600 Hybrid Performance LED','short':'1600 Hybrid LED','maker':'Ergoline','level':'l4','time':'10 min','total':52,
   'lamps':[['Base',14,'Type U 200w','3188','Genesis Hybrid Type U 200W'],['Base',6,'Type R 200w','3187','Genesis Hybrid Type R 200W'],['Shoulder (base)',2,'250w HP','10070','Brilliance Advanced Bronzer HP 250W plug-in'],['Back',6,'Type U 200w','3188','Genesis Hybrid Type U 200W'],['Back',2,'Type R 200w','3187','Genesis Hybrid Type R 200W'],['Canopy',18,'Type U 200w','3188','Genesis Hybrid Type U 200W'],['Canopy',6,'Type R 200w','3187','Genesis Hybrid Type R 200W'],['Facial (canopy)',4,'240–520w HP','10000','Brilliance Advanced Bronzer HP 240-520W plug-in'],['Type R T5 facial',3,'8w','3186','']],
   'lampNote':'38 Type U + 14 Type R lamps. Power cards: Genesis Hybrid Type U & Type R, 2 per bed.'},
 'versapro':{'name':'Versa Pro','short':'Versa Pro','maker':'Sunless Inc.','level':'vpro','time':'','lamps':[],'lampNote':'Spray booth, no lamps.'},
 'affinity800':{'name':'Affinity 800','short':'Affinity 800','maker':'Ergoline · Type 115033316303180035','level':'l3','time':'12 min','total':58,
   'lamps':[['Facial',4,'520w HP','10000','Brilliance Advanced HP 300-520W plug-in, gold'],['Shoulder',7,'F25','1341','LSI Aurora F25W T5'],['Body',51,'160–200w','1977','LSI Brilliance Advanced EuroPower FR71 2.6 160W VHOR reflector'],['Display (base)',1,'58w','—','TML-Décor 58W blue, 60 in'],st(58)]},
 'affinity700':{'name':'Affinity 700 AP','short':'Affinity 700','maker':'Ergoline · Type 155023316200372035','level':'l3','time':'12 min','total':53,
   'lamps':[['Body',46,'160–200w','1977','Brilliance Advanced EuroPower Bronzer FR71 160-200W'],['Facial',3,'240–520w HP','10000','Brilliance Advanced Bronzer HP 240-520W plug-in'],['Facial T5',2,'8–15w','3098','Brilliance Advanced Energy F15 T5 UVB face enhancer'],['Shoulder',7,'F25','1341','Aurora Series Ultra Premium F25W T5'],st(53)]},
 'affinity600':{'name':'Affinity 600','short':'Affinity 600','maker':'Ergoline · Type 115023316200180035','level':'l3','time':'12 min','total':53,
   'lamps':[['Facial',3,'520w HP','10000','Brilliance Advanced HP 300-520W plug-in, gold'],['Shoulder',7,'F25','1341','LSI Aurora F25W T5'],['Top',21,'160–200w','1977','LSI Brilliance Advanced EuroPower FR71 2.6 160W VHOR reflector'],['Back',8,'160–200w','1977','LSI Brilliance Advanced EuroPower FR71 2.6 160W VHOR reflector'],['Bottom',17,'160–200w','1977','LSI Brilliance Advanced EuroPower FR71 2.6 160W VHOR reflector'],st(53)]},
 'prestige1100':{'name':'Prestige 1100','short':'Prestige 1100','maker':'Ergoline · Type 105030524403414035','level':'l3','time':'10 min','total':54,
   'lamps':[['Facial',4,'HP','10000','Brilliance Advanced HP 300-520W plug-in, gold'],['Shoulder',2,'250w HP','10070','Brilliance Advanced HP 250W plug-in'],['Top',24,'200w','2138','Sun Ergoline Prestige FR71 160-200W-E'],['Back',8,'200w','2138','Sun Ergoline Prestige FR71 160-200W-E'],['Bottom',20,'200w','2138','Sun Ergoline Prestige FR71 160-200W-E'],['Lamp card',1,'—','—','Ergoline Prestige 1100 smart card']]},
 'excellence800':{'name':'Excellence 800','short':'Excellence 800','maker':'Ergoline','level':'l3','time':'10 min','total':51,
   'lamps':[['Facial',4,'300–500w HP','10000','Brilliance Advanced HP 300-520W plug-in, gold'],['Shoulder',7,'F25','1341','LSI Aurora F25W T5'],['Top',24,'160–200w','1977','LSI Brilliance Advanced EuroPower FR71 2.6 160W VHOR reflector'],['Back',8,'160–200w','1977','LSI Brilliance Advanced EuroPower FR71 2.6 160W VHOR reflector'],['Bottom',19,'160–200w','1977','LSI Brilliance Advanced EuroPower FR71 2.6 160W VHOR reflector']]},
 'excellence850':{'name':'Excellence 850','short':'Excellence 850','maker':'Ergoline · Type 58273125 · Electronics II','level':'l3','time':'12 min','total':65,
   'lamps':[['Facial / canopy',4,'520w HP','10000','Brilliance Advanced HP 300-520W plug-in, gold'],['Shoulder',13,'F25','1341','LSI Aurora F25W T5'],['Top / back canopy',16,'520w HP','10000','Brilliance Advanced HP 300-520W plug-in, gold'],['Bottom / bench',19,'160–200w','1977','LSI Brilliance Advanced EuroPower FR71 2.6 160W VHOR reflector'],st(32)]},
 'esprit770':{'name':'Esprit 770','short':'Esprit 770','maker':'Ergoline · Type 105013134300374035','level':'l3','time':'10 min','total':48,
   'lamps':[['Facial',4,'HP','10000','Brilliance Advanced HP 300-520W plug-in, gold'],['Shoulder',2,'250w HP','10070','Brilliance Advanced HP 250W plug-in (change every lamp change)'],['Top',22,'200w','2138','Sun Ergoline Prestige FR71 160-200W-E'],['Back / bottom',26,'200w','2138','Sun Ergoline Prestige FR71 160-200W-E'],['Display (canopy)',1,'38w','—','Sylvania Aquastar F38W/174 10000K, 42 in'],['Smart card',1,'—','—','1 per lamp change']]},
 'passion403':{'name':'Passion 40/3 Turbo','short':'Passion 40/3','maker':'Ergoline · Model EP403','level':'l2','time':'15 min','total':40,
   'lamps':[['Facial',3,'520w HP','10000','Brilliance Advanced HP 300-520W plug-in, gold'],['Top',24,'160w','1481','LSI Brilliance EuroPower FR71 2.6 160W VHOR reflector'],['Bottom',16,'100w','1480','LSI Brilliance EuroPower FR71 2.6 100W reflector'],st(40)]},
 'hotpepper':{'name':'Hot Pepper','short':'Hot Pepper','maker':'Soltron · Type 60243035','level':'l2','time':'15 min','total':40,
   'lamps':[['Facial',3,'400w HP','10060','Brilliance Advanced Bronzer HP 400W'],['Top',26,'160–170w','1481','LSI Brilliance EuroPower FR71 2.6 160W VHOR reflector'],['Bottom',14,'160–170w','1481','LSI Brilliance EuroPower FR71 2.6 160W VHOR reflector'],st(40)]},
 'sundash252':{'name':'Sun Dash · Stand Up','short':'Sun Dash','maker':'Ergoline · Model Radius 252','level':'l2','time':'12 min','total':52,
   'lamps':[['Body',52,'180–230w','2248','LSI Brilliance Active Bronzer FR79 3.5 reflector'],st(52)]},
 'sunrise480':{'name':'Sunrise 480 · Stand Up','short':'Sunrise 480','maker':'Heartland Tanning · Model SR480','level':'l2','time':'9 min','total':48,
   'lamps':[['Door',16,'180–230w','2248','LSI Brilliance Active Bronzer FR79 3.5 reflector'],['L & R panels',32,'180–230w','2248','LSI Brilliance Active Bronzer FR79 3.5 reflector'],st(48)]},
 'inspiration450':{'name':'Inspiration 450','short':'Inspiration 450','maker':'Ergoline','level':'l2','time':'15 min','total':42,
   'lamps':[['Facial',4,'400w HP','10060','Brilliance Advanced Bronzer HP 400W'],['Top',26,'160–200w','1977','LSI Brilliance Advanced EuroPower FR71 2.6 160W VHOR reflector'],['Bottom',16,'180–250w','2247','LSI Brilliance Advanced EuroPower FR79 180-250W 2M'],st(42)]},
 'advantage400':{'name':'Advantage 400','short':'Advantage 400','maker':'Ergoline · Model ADV400T','level':'l2','time':'15 min','total':40,
   'lamps':[['Facial',3,'400w HP','10060','Brilliance Advanced Bronzer HP 400W'],['Top',26,'160–200w','1481','LSI Brilliance EuroPower 2.6 160W VHOR reflector'],['Bottom',14,'160–200w','1481','LSI Brilliance EuroPower 2.6 160W VHOR reflector'],['Display (base)',1,'30w','—','TML-Décor 30W blue, 36 in'],st(40)]},
 'delrey4200':{'name':'Del Rey 4200','short':'Del Rey 4200','maker':'Heartland Tanning · VIP 4200 VHOF3','level':'l2','time':'15 min','total':42,
   'lamps':[['Facial',3,'400w HP','10060','Brilliance Advanced Bronzer HP 400W'],['Top',21,'160–200w','2957','Brilliance Active Bronzer FR71T12 3.5 RDC 160-200W'],['Bottom',21,'160–200w','2957','Brilliance Active Bronzer FR71T12 3.5 RDC 160-200W']],'lampNote':'No starters (RDC caps). Acrylic .220".'},
 'kiss':{'name':'Kiss','short':'Kiss','maker':'Soltron · Model XS2/35T, non-facial','level':'l1','time':'20 min','total':32,
   'lamps':[['Top',16,'120w','1480','LSI Brilliance EuroPower FR71 2.6 100W reflector'],['Bottom',16,'120w','1480','LSI Brilliance EuroPower FR71 2.6 100W reflector'],st(32)]},
 'santabarbara':{'name':'Santa Barbara','short':'Santa Barbara','maker':'Heartland Tanning · no facials','level':'l1','time':'20 min','total':32,
   'lamps':[['Top',16,'100w','1965','LSI Brilliance Advanced Bronzer F73 5.0 100-120W RDC'],['Bottom',16,'100w','1965','LSI Brilliance Advanced Bronzer F73 5.0 100-120W RDC']],'lampNote':'No starters (FR73 RDC caps).'},
 'ambition250':{'name':'Ambition 250','short':'Ambition 250','maker':'Ergoline · Model AMB250','level':'l1','time':'15 min','total':32,
   'lamps':[['Facial',3,'400w HP','10060','Brilliance Advanced Bronzer HP 400W'],['Body',32,'100w','1480','LSI Brilliance EuroPower FR71 2.6 100W reflector'],st(32)]},
 'sundash32':{'name':'Sundash 32','short':'Sundash 32','maker':'Ergoline · 2009 version','level':'l1','time':'20 min','total':32,
   'lamps':[['Top',18,'120w','2958','Brilliance Advanced EuroPower Bronzer FR79 3.0 120W 2M'],['Bottom',14,'100w','1975','Brilliance Advanced EuroPower Bronzer FR71 3.0 100W (alt 2907: FR71 100-120W)'],st(32)]},
 'montego':{'name':'Montego Bay Cobra EX','short':'Montego Bay','maker':'PC Tan · Model MB-COBRAEX','level':'l1','time':'20 min','total':32,
   'lamps':[['Top',16,'120w','1964','LSI Brilliance Active Bronzer F71 5.0 100-120W'],['Bottom',16,'120w','1964','LSI Brilliance Active Bronzer F71 5.0 100-120W'],st(32)]},
 'hydro':{'name':'HydroMassage Bed','short':'HydroMassage','maker':'HydroMassage','level':'spa','time':'15 min','lamps':[],'lampNote':'Water: 14 gallons distilled.'},
 'polyrejuv':{'name':'Poly Red Light Therapy','short':'Red Light','maker':'Poly · Model Poly Rejuv','level':'spa','time':'15 min','lamps':[]},
 'ovation':{'name':'Ovation SST Red Light','short':'Ovation RL','maker':'Ovation SST','level':'spa','time':'15 min','lamps':[]},
 'beautyshaper':{'name':'KBL Beauty Shaper Red Light','short':'Beauty Shaper','maker':'KBL','level':'spa','time':'12 min','lamps':[]},
 'sparejuve':{'name':'Spa Rejuve Red Light','short':'Rejuve RL','maker':'Spa Rejuve','level':'spa','time':'12 min','lamps':[]},
 'fujimi':{'name':'Fujimi Massage Chair','short':'Massage Chair','maker':'Fujimi · EP9000 series','level':'spa','time':'15 min','lamps':[]},
}
MODEL_RX = [
 (r'kbl\s*7900','kbl7900'),(r'open\s*sun|^1050','opensun1050'),(r'prestige 1600','prestige1600'),(r'1600 hybrid','hybrid1600'),(r'versa','versapro'),
 (r'affinity 800|aff\. 800','affinity800'),(r'affinity 700','affinity700'),(r'affinity 600','affinity600'),(r'prestige 1100','prestige1100'),
 (r'excellence 800','excellence800'),(r'excellence 850','excellence850'),(r'esprit','esprit770'),(r'passion','passion403'),(r'hot pepper','hotpepper'),
 (r'sun ?dash.*252|sun dash \(','sundash252'),(r'sunrise','sunrise480'),(r'inspiration','inspiration450'),(r'advantage|adv\. 400','advantage400'),(r'del rey','delrey4200'),
 (r'kiss','kiss'),(r'santa barbara','santabarbara'),(r'ambition','ambition250'),(r'sundash 32','sundash32'),(r'montego','montego'),
 (r'hydro','hydro'),(r'ovation','ovation'),(r'beauty shaper','beautyshaper'),(r'spa rejuve|rejuve red','sparejuve'),(r'poly|red light','polyrejuv'),(r'massage chair|fujimi','fujimi'),
]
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

FILL_LEVEL={'FFFF0000':'l4','FFFFFF00':'l3','FF99CC00':'l2','FF93C47D':'l2','FF00FF00':'l2','FF00CCFF':'l1','FF00FFFF':'l1','FFFF9900':'spa','THEME':'spa'}
LEVEL_TXT={'Lvl 4':'l4','Lvl4':'l4','VPRO':'vpro','Lvl 3':'l3','Lvl 2':'l2','Lvl 1':'l1','Spa':'spa','Lvl (SPA)':'spa'}

SKIP={'NE-CRU','KS-OLA'}
NOTES = {
 'MO-WOR':{'removedNote':'Beds not moved to the new Wornall location (from the sheet).'},
 'MO-STJ':{'extraGaps':['KBL 7900 in Rm 29 has no serial on the sheet; a separate note says SN 1056049 was moved to storage.','Rm 41 Open Sun came from Overland Park and Rm 42 from the closed Olathe salon (per sheet notes).']},
}

def px_cols(colw, c1, c2):
    x=sum(colw[GL(c)]*7.2 for c in range(2,c1))  # start at column B
    w=sum(colw[GL(c)]*7.2 for c in range(c1,c2+1))
    return x,w
def px_rows(rowh, r1, r2, r0):
    y=sum(rowh.get(str(r),12.75)*1.7 for r in range(r0,r1))
    h=sum(rowh.get(str(r),12.75)*1.7 for r in range(r1,r2+1))
    return y,h

FIX_WHAT={'EX':'Exit sign','F':'Fire extinguisher','T':'Thermostat','E':'Emergency light','S':'Security keypad','SF':'Sophos firewall','SW':'Switch','TS':'Thermostat','TV':'TV','M':'Modem','R':'Router','OD':'Omada device','AP':'Access point','SWIT':'20-port switch','mw':'Main water shut-off','P':'Police button','d/f':'Drinking fountain','L':'Lock box'}

TV={'NE-L27':('32"','',''),'NE-LO':('','36"',''),'NE-LPL':('55"','',''),'NE-OC':('55"','',''),'NE-OM':('50"','',''),
    'NE-OP':('42"','','Limited by lotion display'),'NE-GI':('32"','','Going to be replaced with 52" from office'),'NE-KEA':('55"','',''),
    'KS-MAN':('42"','42"',''),'KS-LAW':('55"','48"',''),'KS-SHA':('45"','',''),'KS-OP':('55"','',''),'MO-WOR':('55"','',''),'MO-LIB':('42"','55"',''),'MO-STJ':('55"','55"','')}
import csv, datetime
LOC={'NE Grand Island':'NE-GI','KC Wornall':'MO-WOR','MO St. Joseph':'MO-STJ','NE Omaha Center':'NE-OC','NE Lincoln 27th St':'NE-L27','KC Liberty':'MO-LIB','KS Lawrence':'KS-LAW','NE Omaha Pacific':'NE-OP','NE Kearney':'NE-KEA','KS Shawnee':'KS-SHA','NE Omaha Maple':'NE-OM','NE Lincoln Pine Lake':'NE-LPL','KS Overland Park':'KS-OP','KS Manhattan':'KS-MAN','NE Lincoln O Street':'NE-LO'}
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
with open('hvac/assets.csv',newline='',encoding='utf-8-sig') as f:
    for r in csv.DictReader(f):
        code=LOC.get(r['Location'])
        if not code: print('UNMAPPED LOCATION',r['Location']); continue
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
        if not k: print('UNMAPPED MODEL',code,b['model']); continue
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
MINTONS={'NE-L27':{'tons':22.4,'note':'a minimum of 1 ton per 125 sq ft (22.4 tons on 2,800 sq ft, Exhibit B D.1)'},'KS-LAW':{'tons':22.5,'note':'22.5 tons installed by the landlord as Owner\'s Work (Exhibit B para.7)'},'NE-OP':{'tons':9.6,'note':'a ~9.6-ton white-box allowance at 1 ton per 350 sq ft (Exhibit B)'}}
for c,m in MINTONS.items():
    if c in out: out[c]['leaseMinTons']=m
LZ=json.load(open('leases/leases.json'))
json.dump({'MODELS':MODELS,'SALONS':out,'LEASES':LZ['leases'],'ACTIONS':LZ['actions'],'BILLBACKS':LZ['billbacks'],'LEASE_META':LZ['meta']},open('salons.json','w'),indent=None)
for code,s_ in out.items():
    print(f"\n{code}: rooms {len(s_['rooms'])}, numbered {sum(1 for r in s_['rooms'] if r.get('id'))}, fixtures {len(s_['fixtures'])}, doors {len(s_['doors'])}, removed {len(s_['removed'])}")
    for g in s_['gaps']: print('   -',g)
