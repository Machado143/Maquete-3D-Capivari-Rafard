"""Gera dados/mapa/predios_nomes.geojson: só os prédios com nome, usados nos rótulos do mapa.
Uso: python scripts/gerar_nomes.py   (lê dados/fontes/predios_altura.geojson, escreve dados/mapa/predios_nomes.geojson)
"""
import json

with open('dados/fontes/predios_altura.geojson', encoding='utf-8') as fh:
    feats = json.load(fh)['features']
nomeados = [f for f in feats if f['properties'].get('nome') not in (None, '', 'null')]
with open('dados/mapa/predios_nomes.geojson', 'w', encoding='utf-8') as fh:
    json.dump({'type': 'FeatureCollection', 'features': nomeados}, fh, ensure_ascii=False, separators=(',', ':'))
print('prédios com nome:', len(nomeados), 'de', len(feats))
