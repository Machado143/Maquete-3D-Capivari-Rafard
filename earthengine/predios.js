// Exporta contornos de prédios (Open Buildings v3). Confiança mínima 0.7.
// Para a faixa extra (0.5 a 0.7), troque o filtro por:
//   .filter(ee.Filter.gte('confidence', 0.5)).filter(ee.Filter.lt('confidence', 0.7))
// e o prefixo da descrição de 'predios_' para 'extras_'.
var partes = {
  capivari: ee.Geometry.Rectangle([-47.6828, -23.1480, -47.50, -22.8254]),
  rafard:   ee.Geometry.Rectangle([-47.50, -23.1480, -47.3622, -22.8254])
};
var col = ee.FeatureCollection('GOOGLE/Research/open-buildings/v3/polygons');

Object.keys(partes).forEach(function(nome) {
  var p = col.filterBounds(partes[nome]).filter(ee.Filter.gte('confidence', 0.7));
  print(nome + ' prédios:', p.size());
  Export.table.toDrive({
    collection: p.select(['confidence', 'area_in_meters']),
    description: 'predios_' + nome,
    folder: 'maquete3d',
    fileFormat: 'GeoJSON'
  });
});
