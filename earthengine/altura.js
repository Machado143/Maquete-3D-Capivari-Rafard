// Exporta o raster de altura (Open Buildings 2.5D Temporal, ano 2023) para o Drive.
var area = ee.Geometry.Rectangle([-47.6828, -23.1480, -47.3622, -22.8254]);
var col = ee.ImageCollection('GOOGLE/Research/open-buildings-temporal/v1');
var recorte = col.filterBounds(area).filterDate('2023-01-01', '2024-01-01');
print('Imagens encontradas:', recorte.size());

var altura = recorte.select('building_height').mosaic();
Map.centerObject(area, 12);
Map.addLayer(altura.clip(area), {min: 0, max: 30}, 'altura (m)');

Export.image.toDrive({
  image: altura.unmask(0).clip(area).round().toByte(),
  description: 'altura_capivari_rafard',
  folder: 'maquete3d',
  region: area,
  scale: 5,
  crs: 'EPSG:32723',
  maxPixels: 1e9,
  fileFormat: 'GeoTIFF'
});
