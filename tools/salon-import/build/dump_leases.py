# Reads the two lease workbooks into leases/dump.json for build_lease.py
import openpyxl, json, sys
src = sys.argv[1] if len(sys.argv) > 1 else '../sources'
out = {}
for name, fn in [('master', 'Lease_Portfolio_Master.xlsx'), ('hvacref', 'HVAC Quick Reference - Sun Tan City.xlsx')]:
    wb = openpyxl.load_workbook(f'{src}/{fn}', data_only=True)
    out[name] = {}
    for ws in wb.worksheets:
        rows = []
        for row in ws.iter_rows(values_only=True):
            vals = [str(v) if v is not None else '' for v in row]
            if any(vals): rows.append(vals)
        out[name][ws.title] = rows
json.dump(out, open('leases/dump.json', 'w'), indent=1)
print('wrote leases/dump.json')
