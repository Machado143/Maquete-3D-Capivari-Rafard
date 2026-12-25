import sys
import unittest
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
if str(RAIZ) not in sys.path:
    sys.path.insert(0, str(RAIZ))

from scripts.baixar_limites import (  # noqa: E402
    MUNICIPIOS,
    QUALIDADES,
    geometria_da_malha,
    montar_colecao,
    url_malha,
)

POLIGONO = {
    "type": "Polygon",
    "coordinates": [[[0, 0], [1, 0], [1, 1], [0, 0]]],
}


class TestBaixarLimites(unittest.TestCase):
    def test_url_aponta_para_a_malha_do_ibge(self):
        url = url_malha("3510401", "maxima")
        self.assertIn("/municipios/3510401", url)
        self.assertIn("qualidade=maxima", url)
        self.assertIn("formato=application/vnd.geo+json", url)
        self.assertTrue(url.startswith("https://servicodados.ibge.gov.br/api/v3/malhas/"))

    def test_qualidade_maxima_vem_antes_da_intermediaria(self):
        self.assertEqual(QUALIDADES, ("maxima", "intermediaria"))
        self.assertEqual([codigo for codigo, _nome in MUNICIPIOS], ["3510401", "3542107"])

    def test_geometria_de_feature_collection_feature_e_poligono(self):
        colecao = {"type": "FeatureCollection", "features": [
            {"type": "Feature", "properties": {"codarea": "3510401"}, "geometry": POLIGONO}
        ]}
        self.assertEqual(geometria_da_malha(colecao), POLIGONO)
        self.assertEqual(
            geometria_da_malha({"type": "Feature", "geometry": POLIGONO}),
            POLIGONO,
        )
        self.assertEqual(geometria_da_malha(POLIGONO), POLIGONO)

    def test_une_varias_features_em_multipolygon(self):
        outro = {
            "type": "Polygon",
            "coordinates": [[[2, 2], [3, 2], [3, 3], [2, 2]]],
        }
        dados = {"type": "FeatureCollection", "features": [
            {"type": "Feature", "geometry": POLIGONO},
            {"type": "Feature", "geometry": outro},
        ]}
        geom = geometria_da_malha(dados)
        self.assertEqual(geom["type"], "MultiPolygon")
        self.assertEqual(len(geom["coordinates"]), 2)

    def test_rejeita_malha_vazia_ou_sem_geometria(self):
        with self.assertRaises(ValueError):
            geometria_da_malha({"type": "FeatureCollection", "features": []})
        with self.assertRaises(ValueError):
            geometria_da_malha({"type": "Feature", "geometry": None})
        with self.assertRaises(ValueError):
            geometria_da_malha({"type": "GeometryCollection", "geometries": []})

    def test_colecao_guarda_codigo_nome_e_fonte(self):
        colecao = montar_colecao([
            ("3510401", "Capivari", POLIGONO, "maxima"),
            ("3542107", "Rafard", POLIGONO, "intermediaria"),
        ])
        self.assertEqual(colecao["type"], "FeatureCollection")
        self.assertEqual(
            [(f["properties"]["codigo"], f["properties"]["nome"], f["properties"]["qualidade"])
             for f in colecao["features"]],
            [("3510401", "Capivari", "maxima"), ("3542107", "Rafard", "intermediaria")],
        )
        self.assertTrue(all(f["properties"]["fonte"] == "IBGE" for f in colecao["features"]))

    def test_app_le_o_arquivo_local_e_mantem_predios_manuais(self):
        app = (RAIZ / "js" / "app.js").read_text(encoding="utf-8")
        self.assertNotIn("servicodados.ibge.gov.br", app)
        self.assertNotIn("method: 'HEAD'", app)
        self.assertNotIn("areas_verdes.geojson", app)
        self.assertNotIn("rios_area.geojson", app)
        self.assertIn("dados/mapa/limites.geojson", app)
        self.assertIn("Limites: IBGE", app)
        self.assertIn("dados/mapa/predios_manuais.geojson", app)
        self.assertIn("fetch('dados/mapa/predios_manuais.geojson')", app)
