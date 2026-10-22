# One-shot rebuild. Run from the build/ folder:  python run_build.py
# Needs Python 3 and openpyxl (pip install openpyxl).
import os, shutil, subprocess, sys
here = os.path.dirname(os.path.abspath(__file__)); os.chdir(here)
os.makedirs('hvac', exist_ok=True); os.makedirs('leases', exist_ok=True)
shutil.copy('../sources/SALON DETAILS (August 31, 2026).xlsx', 'salon.xlsx')
shutil.copy('../sources/Assets Export 20261006.csv', 'hvac/assets.csv')
shutil.copy('lease_docs.json', 'leases/docs.json')
for step in [['python3', 'parse.py'], ['python3', 'dump_leases.py', '../sources'], ['python3', 'build_lease.py'], ['python3', 'build.py']]:
    print('>>', ' '.join(step)); subprocess.run(step, check=True)
page = open('template.html', encoding='utf-8').read().replace('/*__DATA__*/{}', open('salons.json', encoding='utf-8').read())
os.makedirs('../output', exist_ok=True)
open('../output/salon-details.html', 'w', encoding='utf-8').write(page)
shutil.copy('salons.json', '../output/salons.json')
print('built ../output/salon-details.html')
