import json
from collections import Counter

d = json.load(open('dados/brutos/export.geojson', encoding='utf-8'))
f = d['features']

print('total:', len(f))
print('tipos de geometria:', Counter((x.get('geometry') or {}).get('type') for x in f))
print('com tag building:', sum(1 for x in f if 'building' in (x.get('properties') or {})))

xs, ys = [], []
def coletar(c):
    if isinstance(c[0], (int, float)):
        xs.append(c[0]); ys.append(c[1])
    else:
        for i in c: coletar(i)
for x in f:
    g = x.get('geometry')
    if g and g.get('coordinates'):
        coletar(g['coordinates'])

print('lon:', round(min(xs), 4), 'a', round(max(xs), 4))
print('lat:', round(min(ys), 4), 'a', round(max(ys), 4))
print('caixa pedida: lon -47.6828 a -47.3622 | lat -23.1480 a -22.8254')