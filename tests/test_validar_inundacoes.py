import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
if str(RAIZ) not in sys.path:
    sys.path.insert(0, str(RAIZ))

from scripts.validar_inundacoes import validar_arquivo, validar_dados


def feature_valida():
    return {
        "type": "Feature",
        "geometry": {
            "type": "Polygon",
            "coordinates": [
                [
                    [-47.5, -23.0],
                    [-47.49, -23.0],
                    [-47.49, -22.99],
                    [-47.5, -22.99],
                    [-47.5, -23.0],
                ]
            ],
        },
        "properties": {
            "id": "capivari-2026-12-001",
            "data_evento": "2026-12-15",
            "data_registro": "2026-12-20",
            "fonte_tipo": "vistoria",
            "fonte": "Vistoria em campo",
            "status": "pendente",
            "descricao": "Área observada durante vistoria",
            "precisao_m": 10,
        },
    }


def colecao(*features):
    return {"type": "FeatureCollection", "features": list(features)}


class TestValidarInundacoes(unittest.TestCase):
    def test_arquivo_vazio_valido(self):
        self.assertEqual(validar_dados(colecao()), [])

    def test_ocorrencia_valida(self):
        self.assertEqual(validar_dados(colecao(feature_valida())), [])

    def test_multipolygon_valido(self):
        feature = feature_valida()
        anel_oeste = [
            [-47.50, -23.00],
            [-47.49, -23.00],
            [-47.49, -22.99],
            [-47.50, -22.99],
            [-47.50, -23.00],
        ]
        anel_leste = [
            [-47.45, -22.95],
            [-47.44, -22.95],
            [-47.44, -22.94],
            [-47.45, -22.94],
            [-47.45, -22.95],
        ]
        feature["geometry"] = {
            "type": "MultiPolygon",
            "coordinates": [[anel_oeste], [anel_leste]],
        }
        self.assertEqual(validar_dados(colecao(feature)), [])

    def test_propriedades_opcionais_ausentes(self):
        feature = feature_valida()
        del feature["properties"]["descricao"]
        del feature["properties"]["precisao_m"]
        self.assertEqual(validar_dados(colecao(feature)), [])

    def test_identificador_duplicado(self):
        primeira = feature_valida()
        segunda = feature_valida()
        erros = validar_dados(colecao(primeira, segunda))
        self.assertTrue(any("id duplicado" in e for e in erros), erros)
        self.assertTrue(any(e.startswith("ocorrência 2") for e in erros), erros)

    def test_data_invalida(self):
        for campo in ("data_evento", "data_registro"):
            for valor in ("2026-02-30", "15/12/2026", "2026-13-01", "2026-1-1"):
                with self.subTest(campo=campo, valor=valor):
                    feature = feature_valida()
                    feature["properties"][campo] = valor
                    erros = validar_dados(colecao(feature))
                    self.assertTrue(any(campo in e for e in erros), erros)

    def test_propriedade_obrigatoria_ausente(self):
        for campo in (
            "id",
            "data_evento",
            "data_registro",
            "fonte_tipo",
            "fonte",
            "status",
        ):
            with self.subTest(campo=campo):
                feature = feature_valida()
                del feature["properties"][campo]
                erros = validar_dados(colecao(feature))
                self.assertTrue(
                    any("propriedade obrigatória ausente" in e and campo in e for e in erros),
                    erros,
                )

    def test_tipo_de_geometria_invalido(self):
        feature = feature_valida()
        feature["geometry"] = {"type": "Point", "coordinates": [-47.5, -23.0]}
        erros = validar_dados(colecao(feature))
        self.assertTrue(any("tipo de geometria" in e for e in erros), erros)

    def test_coordenadas_invalidas(self):
        with self.subTest(caso="longitude fora do limite"):
            feature = feature_valida()
            feature["geometry"]["coordinates"][0][0][0] = 200
            erros = validar_dados(colecao(feature))
            self.assertTrue(any("longitude" in e for e in erros), erros)

        with self.subTest(caso="latitude fora do limite"):
            feature = feature_valida()
            feature["geometry"]["coordinates"][0][0][1] = -95
            erros = validar_dados(colecao(feature))
            self.assertTrue(any("latitude" in e for e in erros), erros)

        with self.subTest(caso="coordenada não numérica"):
            feature = feature_valida()
            feature["geometry"]["coordinates"][0][1][0] = "oeste"
            erros = validar_dados(colecao(feature))
            self.assertTrue(any("número finito" in e for e in erros), erros)

        with self.subTest(caso="coordenada não finita"):
            feature = feature_valida()
            feature["geometry"]["coordinates"][0][1][0] = float("nan")
            erros = validar_dados(colecao(feature))
            self.assertTrue(any("número finito" in e for e in erros), erros)

    def test_inteiro_excessivamente_grande_na_coordenada(self):
        for valor in (10 ** 400, -(10 ** 400)):
            with self.subTest(valor="positivo" if valor > 0 else "negativo"):
                feature = feature_valida()
                feature["geometry"]["coordinates"][0][1][0] = valor
                erros = validar_dados(colecao(feature))
                self.assertTrue(any("número finito" in e for e in erros), erros)

    def test_poligono_com_anel_nao_fechado(self):
        feature = feature_valida()
        feature["geometry"]["coordinates"][0][-1] = [-47.5, -22.98]
        erros = validar_dados(colecao(feature))
        self.assertTrue(
            any("anel não está fechado" in e for e in erros), erros
        )

    def test_status_nao_permitido(self):
        feature = feature_valida()
        feature["properties"]["status"] = "confirmado"
        erros = validar_dados(colecao(feature))
        self.assertTrue(any("status inválido" in e for e in erros), erros)

    def test_fonte_tipo_nao_permitido(self):
        feature = feature_valida()
        feature["properties"]["fonte_tipo"] = "boato"
        erros = validar_dados(colecao(feature))
        self.assertTrue(any("fonte_tipo inválido" in e for e in erros), erros)

    def test_geometria_vazia_ou_malformada(self):
        casos = (
            ("poligono sem aneis", {"type": "Polygon", "coordinates": []}, "sem anéis"),
            (
                "anel vazio",
                {"type": "Polygon", "coordinates": [[]]},
                "anel vazio",
            ),
            (
                "anel com menos de 4 posicoes",
                {
                    "type": "Polygon",
                    "coordinates": [[[0, 0], [1, 0], [0, 0]]],
                },
                "pelo menos 4",
            ),
            (
                "multipolygon sem poligonos",
                {"type": "MultiPolygon", "coordinates": []},
                "sem polígonos",
            ),
            (
                "poligono invalido dentro de multipolygon",
                {"type": "MultiPolygon", "coordinates": [[]]},
                "sem anéis",
            ),
        )
        for nome, geometria, trecho in casos:
            with self.subTest(caso=nome):
                feature = feature_valida()
                feature["geometry"] = geometria
                erros = validar_dados(colecao(feature))
                self.assertTrue(any(trecho in e for e in erros), erros)

    def test_geometria_ausente(self):
        feature = feature_valida()
        del feature["geometry"]
        erros = validar_dados(colecao(feature))
        self.assertTrue(any("geometria ausente" in e for e in erros), erros)

    def test_propriedades_opcionais_invalidas(self):
        with self.subTest(caso="descricao não textual"):
            feature = feature_valida()
            feature["properties"]["descricao"] = 123
            erros = validar_dados(colecao(feature))
            self.assertTrue(any("descricao" in e for e in erros), erros)

        for valor in (0, -5, "10", True):
            with self.subTest(caso="precisao_m invalida", valor=valor):
                feature = feature_valida()
                feature["properties"]["precisao_m"] = valor
                erros = validar_dados(colecao(feature))
                self.assertTrue(any("precisao_m" in e for e in erros), erros)

    def test_inteiro_excessivamente_grande_em_precisao_m(self):
        for valor in (10 ** 400, -(10 ** 400)):
            with self.subTest(valor="positivo" if valor > 0 else "negativo"):
                feature = feature_valida()
                feature["properties"]["precisao_m"] = valor
                erros = validar_dados(colecao(feature))
                self.assertTrue(
                    any(
                        "precisao_m" in e and "número finito" in e
                        for e in erros
                    ),
                    erros,
                )

    def test_estrutura_geojson_invalida(self):
        with self.subTest(caso="tipo incorreto"):
            erros = validar_dados({"type": "Feature", "features": []})
            self.assertTrue(any("FeatureCollection" in e for e in erros), erros)
        with self.subTest(caso="features ausente"):
            erros = validar_dados({"type": "FeatureCollection"})
            self.assertTrue(any("features" in e for e in erros), erros)

    def test_arquivo_inexistente_ou_json_invalido(self):
        with tempfile.TemporaryDirectory() as diretorio:
            caminho = Path(diretorio) / "nao_existe.geojson"
            erros = validar_arquivo(caminho)
            self.assertTrue(any("erro ao ler" in e for e in erros), erros)

            invalido = Path(diretorio) / "invalido.geojson"
            invalido.write_text("{", encoding="utf-8")
            erros = validar_arquivo(invalido)
            self.assertTrue(any("JSON inválido" in e for e in erros), erros)

    def test_cli_aceita_caminho_e_usa_padrao(self):
        script = RAIZ / "scripts" / "validar_inundacoes.py"
        ambiente = {**os.environ, "PYTHONIOENCODING": "utf-8"}
        with tempfile.TemporaryDirectory() as diretorio:
            arquivo = Path(diretorio) / "dados" / "mapa" / "inundacoes.geojson"
            arquivo.parent.mkdir(parents=True, exist_ok=True)
            arquivo.write_text(
                json.dumps(colecao(feature_valida()), ensure_ascii=False),
                encoding="utf-8",
            )

            padrao = subprocess.run(
                [sys.executable, str(script)],
                cwd=diretorio,
                capture_output=True,
                text=True,
                encoding="utf-8",
                env=ambiente,
            )
            self.assertEqual(padrao.returncode, 0, padrao.stderr)
            self.assertIn("OK", padrao.stdout)

            feature = feature_valida()
            feature["properties"]["status"] = "confirmado"
            arquivo.write_text(
                json.dumps(colecao(feature), ensure_ascii=False),
                encoding="utf-8",
            )
            invalido = subprocess.run(
                [sys.executable, str(script), str(arquivo)],
                cwd=diretorio,
                capture_output=True,
                text=True,
                encoding="utf-8",
                env=ambiente,
            )
            self.assertEqual(invalido.returncode, 1)
            self.assertIn("status inválido", invalido.stderr)
            self.assertIn("ocorrência 1", invalido.stderr)


if __name__ == "__main__":
    unittest.main()
