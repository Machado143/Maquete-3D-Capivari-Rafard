# Enchentes em Capivari

Maquete 3D de Capivari e Rafard para consulta de riscos históricos e inundações observadas. O mapa usa MapLibre.
- `js/`, `css/` e `index.html` contêm a aplicação.
- `dados/mapa/` contém os dados publicados, `dados/fontes/` as entradas de processamento.
- `scripts/`, `tests/` e `earthengine/` contêm geração, validação e processamento.

## Regras
- Não inventar ocorrências, coordenadas ou áreas inundadas. Risco do SGB de 2018 é histórico.
- Não publicar nomes de pessoas nem números de casa.
- Não editar à mão arquivos gerados. Regenerar conforme o README, incluindo `limites.geojson`, `predios_altura.geojson`, `predios_nomes.geojson`, `vias_ocorrencias.geojson`, `vias_nao_resolvidas.csv` e os arquivos `.pmtiles`.
- Servir com `npx http-server -p 8000 -c-1`, nunca com `python -m http.server`.
- Testar com `python -m unittest discover -s tests`.
- Antes de concluir mudanças em `dados/`, usar o subagent `revisor_dados`.
