"""Gera predios_nomes.geojson: só os prédios com nome, usados nos rótulos do mapa.
Uso: python gerar_nomes.py   (lê predios_altura.geojson, escreve predios_nomes.geojson na mesma pasta)
"""
import json

with open('predios_altura.geojson', encoding='utf-8') as fh:
    feats = json.load(fh)['features']
nomeados = [f for f in feats if f['properties'].get('nome') not in (None, '', 'null')]
with open('predios_nomes.geojson', 'w', encoding='utf-8') as fh:
    json.dump({'type': 'FeatureCollection', 'features': nomeados}, fh, ensure_ascii=False, separators=(',', ':'))
print('prédios com nome:', len(nomeados), 'de', len(feats))
