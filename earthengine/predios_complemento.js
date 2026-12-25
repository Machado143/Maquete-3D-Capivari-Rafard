// Complemento de contornos: prédios detectados pela Microsoft (via base combinada VIDA Google-Microsoft).
// Serve para achar prédios que o Open Buildings do Google não detectou. Não testado no Earth Engine pelo autor:
// confira os contadores no Console antes de exportar.
var REGIAO = ee.Geometry.Rectangle([-47.6828, -23.1480, -47.3622, -22.8254]); // troque por uma área menor, se quiser
var ORIGEM = 'Microsoft'; // confira o valor exato no histograma impresso no Console (pode ser 'microsoft')

var vida = ee.FeatureCollection('projects/sat-io/open-datasets/VIDA_COMBINED/BRA').filterBounds(REGIAO);
print('VIDA: prédios na região', vida.size());
print('VIDA: por origem (bf_source)', vida.aggregate_histogram('bf_source'));

var ms = vida.filter(ee.Filter.eq('bf_source', ORIGEM));
print('Selecionados (' + ORIGEM + ')', ms.size());

// Comparação visual: Google (azul, confiança >= 0.5) x complemento (vermelho). Dê zoom no bairro.
var google = ee.FeatureCollection('GOOGLE/Research/open-buildings/v3/polygons')
  .filterBounds(REGIAO).filter(ee.Filter.gte('confidence', 0.5));
Map.setOptions('SATELLITE');
Map.centerObject(REGIAO, 13);
Map.addLayer(google.style({color: '3498db', fillColor: '3498db33', width: 1}), {}, 'Google >= 0.5');
Map.addLayer(ms.style({color: 'e74c3c', fillColor: 'e74c3c33', width: 1}), {}, ORIGEM);

Export.table.toDrive({
  collection: ms.select(['bf_source', 'area_in_meters']),
  description: 'complemento_microsoft',
  folder: 'maquete3d',
  fileFormat: 'GeoJSON'
});
// Depois: salve em dados/fontes/ e rode scripts/processar_alturas.py com --complemento dados/fontes/complemento_microsoft.geojson
