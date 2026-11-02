import json, re
d=json.load(open('leases/dump.json'))
M=d['master']; H=d['hvacref']

LOC2CODE={'Grand Island':'NE-GI','Kearney':'NE-KEA','Lawrence':'KS-LAW','Liberty':'MO-LIB','Lincoln 27th':'NE-L27','Lincoln 6900':'NE-LO','Meridian Park':'NE-LO',
 'Lincoln Pine Lake':'NE-LPL','Pine Lake':'NE-LPL','Manhattan':'KS-MAN','Omaha Center':'NE-OC','Harvey Oaks':'NE-OC','Omaha Maple':'NE-OM','Eagle Run':'NE-OM',
 'Omaha Pacific':'NE-OP','Pacific':'NE-OP','Aksarben':'NE-OP','Overland Park':'KS-OP','Shawnee':'KS-SHA','St. Joe':'MO-STJ','St. Joseph':'MO-STJ','Wornall':'MO-WOR'}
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
    if not c: print('?? CD',r[0]); continue
    L[c]={'location':r[0],'landlord':r[1],'expires':dt(r[2]),'options':r[4],'noticeDeadline':dt(r[5]),'status':r[7],'requiredAction':r[8],'owner':r[9]}
# HVAC tracker
for r in M['HVAC Tracker'][3:]:
    c=code_for(r[0])
    if not c: print('?? HT',r[0]); continue
    lines=r[0].split('\n')
    L[c].update({'center':' / '.join(x.strip() for x in lines[1:] if x.strip()),'landlordFull':r[1].replace('\n',' '),
      'hvacLease':{'maintains':r[2],'repairs':r[3],'replaces':r[4],'costPaidBy':r[5],'cap':r[6],'frequency':r[7],'governing':r[8],'gaps':gaps_split(r[9])},
      'share':r[10],'termNote':r[11],'optionsNote':r[12]})
# CAM
for r in M['CAM & Cost Controls'][3:]:
    c=code_for(r[0])
    if not c: print('?? CAM',r[0]); continue
    L[c]['cam']={'structure':r[1],'share':r[2],'cap':r[3],'adminFee':r[4],'roofInCam':r[5],'exclusions':r[6],'audit':r[7],'objection':r[8],'risk':r[9]}
# Directory
for r in M['Landlord Directory'][3:]:
    c=code_for(r[0])
    if not c: print('?? DIR',r[0]); continue
    L[c]['directory']={'landlordOfRecord':r[1],'chain':r[2],'manager':r[3],'issues':r[4],'priority':r[5]}
# Service frequency
for r in M['Service Frequency Matrix'][3:]:
    c=code_for(r[0])
    if not c: print('?? SF',r[0]); continue
    L[c]['service']={'contract':r[1],'cadence':r[2],'reporting':r[3],'risk':r[4]}
# Quick reference
for r in H['HVAC Quick Reference'][4:]:
    if not r[0] or r[0] in ('Key',) or r[0].startswith(('Green','Amber','No fill','Questions')): continue
    c=code_for(r[0])
    if not c: print('?? QR',r[0]); continue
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
DOCS=json.load(open('leases/docs.json'))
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

json.dump({'leases':L,'actions':actions,'billbacks':bill,'unassignedDocs':unassigned,
           'meta':{'source':'Lease_Portfolio_Master.xlsx (last updated Sep 11, 2026) and HVAC Quick Reference - Sun Tan City.xlsx','folder':'Desktop\\Claude\\Leases'}},
          open('leases/leases.json','w'))
print(len(L),'salons;',len(actions),'actions;',len(bill),'billbacks; unassigned docs:',unassigned)
for c,v in L.items(): print(c, v['expires'], v['status'], len(v['hvacLease']['gaps']),'gaps', len(v['documents']),'docs')
