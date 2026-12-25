import sys
import tempfile
import unittest
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
if str(RAIZ) not in sys.path:
    sys.path.insert(0, str(RAIZ))

from scripts.gerar_vias import (
    classificar_extensao,
    eh_cruzamento,
    ler_apelidos_csv,
    normalizar_nome_via,
    processar_ocorrencias,
    remover_acentos,
)


def _way(way_id, nome, coords, highway="residential"):
    return {
        "type": "way",
        "id": way_id,
        "tags": {"highway": highway, "name": nome},
        "geometry": [{"lon": lon, "lat": lat} for lon, lat in coords],
    }


def _linha_csv(
    item,
    local,
    bairro="Centro",
    data="2026-12-08",
    status="pendente",
    fonte="Band",
    url="https://exemplo.test",
):
    return {
        "item": str(item),
        "local": local,
        "bairro": bairro,
        "data": data,
        "status": status,
        "fonte": fonte,
        "url": url,
    }


class TestNormalizacaoVias(unittest.TestCase):
    def test_remove_acentos_e_ordinais(self):
        self.assertEqual(remover_acentos("Av. Cândido Motta"), "Av. Candido Motta")
        self.assertEqual(remover_acentos("Praça São João"), "Praca Sao Joao")
        self.assertEqual(remover_acentos("Profª."), "Profa.")

    def test_expande_abreviacoes_av_dr_profa(self):
        self.assertEqual(
            normalizar_nome_via("Av. Cândido Motta"),
            "avenida candido motta",
        )
        self.assertEqual(
            normalizar_nome_via("Rua Dr. João Adolfo Stein"),
            "rua doutor joao adolfo stein",
        )
        self.assertEqual(
            normalizar_nome_via("Rua Profª. Luiza da Costa Ferreira Sampaio"),
            "rua professora luiza da costa ferreira sampaio",
        )
        self.assertEqual(
            normalizar_nome_via("Rua Profª Luiza da Costa Ferreira Sampaio"),
            normalizar_nome_via("Rua Professora Luiza da Costa Ferreira Sampaio"),
        )
        self.assertEqual(
            normalizar_nome_via("R. João Vaz"),
            "rua joao vaz",
        )
        self.assertEqual(
            normalizar_nome_via("Pça. Maranhão"),
            "praca maranhao",
        )

    def test_nao_expande_inicial_no_meio_do_nome(self):
        self.assertEqual(
            normalizar_nome_via("Rua Stelio M. Loureiro"),
            "rua stelio m loureiro",
        )
        self.assertEqual(
            normalizar_nome_via("Rua José R. Silva"),
            "rua jose r silva",
        )

    def test_remove_trecho_da_e_altura_de_apenas_na_busca(self):
        self.assertEqual(
            normalizar_nome_via("Trecho da Av. Belmiro Guitti", remover_qualificadores=True),
            "avenida belmiro guitti",
        )
        self.assertEqual(
            normalizar_nome_via("Trecho da Rua Coronel Delfino", remover_qualificadores=True),
            "rua coronel delfino",
        )
        self.assertEqual(
            normalizar_nome_via(
                "Rua Franklina de Almeida Barros, altura do CFC",
                remover_qualificadores=True,
            ),
            "rua franklina de almeida barros",
        )
        self.assertEqual(
            normalizar_nome_via(
                "Av. Josefina Giovana Rossi, altura da ponte",
                remover_qualificadores=True,
            ),
            "avenida josefina giovana rossi",
        )
        self.assertEqual(
            normalizar_nome_via(
                "Rua Tiradentes, altura de referência",
                remover_qualificadores=True,
            ),
            "rua tiradentes",
        )
        self.assertEqual(
            normalizar_nome_via(
                "Trecho da Rua Tiradentes, altura do Cortume",
                remover_qualificadores=True,
            ),
            "rua tiradentes",
        )
        # Sem remover_qualificadores, mantém o texto (ex.: nomes vindos do OSM).
        self.assertEqual(
            normalizar_nome_via("Trecho da Rua Tiradentes", remover_qualificadores=False),
            "trecho da rua tiradentes",
        )

    def test_remove_parenteses_apenas_na_busca(self):
        self.assertEqual(
            normalizar_nome_via(
                "Rua Bento Dias (Ponte do Posto Petronas)",
                remover_qualificadores=True,
            ),
            "rua bento dias",
        )
        self.assertEqual(
            normalizar_nome_via(
                "Rua Bento Dias (Ponte do Posto Petronas)",
                remover_qualificadores=False,
            ),
            "rua bento dias ponte do posto petronas",
        )
        # Não remove texto fora dos parênteses além de Trecho/altura.
        self.assertEqual(
            normalizar_nome_via(
                "Rodovia Jornalista Francisco Aguirre Proença (SP-101), operando com uma faixa",
                remover_qualificadores=True,
            ),
            "rodovia jornalista francisco aguirre proenca operando com uma faixa",
        )

        elementos = [
            _way(1, "Rua Bento Dias", [(-47.500, -23.000), (-47.501, -23.000)])
        ]
        linhas = [_linha_csv(1, "Rua Bento Dias (Ponte do Posto Petronas)", "")]
        colecao, nao_resolvidas = processar_ocorrencias(linhas, elementos)
        self.assertEqual(nao_resolvidas, [])
        self.assertEqual(len(colecao["features"]), 1)
        occ = colecao["features"][0]["properties"]["ocorrencias"][0]
        self.assertEqual(occ["local"], "Rua Bento Dias (Ponte do Posto Petronas)")
        self.assertEqual(colecao["features"][0]["properties"]["nome_osm"], "Rua Bento Dias")

    def test_classificar_extensao(self):
        self.assertEqual(
            classificar_extensao("Rua Tiradentes, altura do Cortume"),
            "ponto_de_referencia",
        )
        self.assertEqual(
            classificar_extensao("Trecho da Rua Tiradentes"),
            "trecho_nao_delimitado",
        )
        self.assertEqual(
            classificar_extensao("Trecho da Rua X, altura da ponte"),
            "ponto_de_referencia",
        )
        self.assertEqual(
            classificar_extensao("Rua Miguel Assad"),
            "nao_informada",
        )
        self.assertEqual(
            classificar_extensao("Rua Bento Dias (Ponte do Posto Petronas)"),
            "ponto_de_referencia",
        )
        self.assertEqual(
            classificar_extensao("Rua X (SP-101)"),
            "nao_informada",
        )
        self.assertEqual(
            classificar_extensao("Rua da Ponte"),
            "nao_informada",
        )

    def test_ler_e_aplicar_apelidos_csv(self):
        with tempfile.TemporaryDirectory() as diretorio:
            caminho = Path(diretorio) / "apelidos.csv"
            caminho.write_text(
                "item;nome_osm;justificativa\n"
                "2;Avenida Belmiro Guitti ---- Chiquinho Quadros;Sufixo no OSM\n"
                "78;Avenida Cândido Mota;Grafia Mota vs Motta\n",
                encoding="utf-8-sig",
            )
            apelidos = ler_apelidos_csv(caminho)

        self.assertEqual(
            apelidos,
            {
                "2": "Avenida Belmiro Guitti ---- Chiquinho Quadros",
                "78": "Avenida Cândido Mota",
            },
        )

        elementos = [
            _way(
                10,
                "Avenida Belmiro Guitti ---- Chiquinho Quadros",
                [(-47.500, -23.000), (-47.502, -23.000)],
            ),
            _way(
                20,
                "Avenida Cândido Mota",
                [(-47.503, -23.003), (-47.504, -23.003)],
            ),
        ]
        linhas = [
            _linha_csv(2, "Trecho da Av. Belmiro Guitti", "Pipeiro"),
            _linha_csv(78, "Av. Cândido Motta", "Estação"),
            _linha_csv(99, "Rua Inexistente", "Centro"),
        ]
        colecao, nao_resolvidas = processar_ocorrencias(
            linhas, elementos, apelidos={**apelidos, "99": "Rua Ausente no OSM"}
        )
        self.assertEqual(len(colecao["features"]), 2)
        nomes_osm = [f["properties"]["nome_osm"] for f in colecao["features"]]
        self.assertEqual(
            nomes_osm,
            [
                "Avenida Belmiro Guitti ---- Chiquinho Quadros",
                "Avenida Cândido Mota",
            ],
        )
        self.assertEqual(
            colecao["features"][0]["properties"]["ocorrencias"][0]["local"],
            "Trecho da Av. Belmiro Guitti",
        )
        self.assertEqual(
            colecao["features"][0]["properties"]["ocorrencias"][0]["extensao"],
            "trecho_nao_delimitado",
        )
        self.assertEqual(len(nao_resolvidas), 1)
        self.assertEqual(nao_resolvidas[0]["item"], "99")

    def test_arquivo_apelidos_projeto_tem_exatamente_itens_esperados(self):
        apelidos = ler_apelidos_csv(RAIZ / "dados" / "fontes" / "apelidos_vias.csv")
        self.assertEqual(
            set(apelidos.keys()),
            {"2", "20", "52", "53", "65", "78"},
        )

    def test_detecta_cruzamentos(self):
        self.assertTrue(eh_cruzamento("Ruas João Vaz com Antônio Pires"))
        self.assertTrue(
            eh_cruzamento("Trecho das ruas Sete de Setembro com a Antônio Pires")
        )
        self.assertTrue(eh_cruzamento("Rua A com Rua B"))
        self.assertTrue(eh_cruzamento("Av. A x Rua B"))
        self.assertTrue(eh_cruzamento("Cruzamento da Rua A com a Av. B"))
        self.assertTrue(eh_cruzamento("Rua A / Rua B"))
        self.assertFalse(eh_cruzamento("Rua Tiradentes"))
        self.assertFalse(eh_cruzamento("Rua Tiradentes, altura do Cortume"))
        self.assertFalse(eh_cruzamento("Avenida Brigadeiro Faria Lima, altura do Lavapés"))
        self.assertFalse(eh_cruzamento("Rua do Comércio"))

    def test_agrupa_ocorrencias_da_mesma_via_com_metadados_iguais(self):
        elementos = [
            _way(
                1,
                "Rua Tiradentes",
                [(-47.500, -23.000), (-47.501, -23.000)],
            ),
            _way(
                2,
                "Rua Tiradentes",
                [(-47.501, -23.000), (-47.502, -23.001)],
            ),
        ]
        linhas = [
            _linha_csv(12, "Trecho da Rua Tiradentes", "Centro"),
            _linha_csv(19, "Rua Tiradentes, altura do Cortume", "Centro"),
            _linha_csv(62, "Rua Tiradentes, altura do São Chiquito", "Centro"),
        ]
        colecao, nao_resolvidas = processar_ocorrencias(linhas, elementos)
        self.assertEqual(nao_resolvidas, [])
        self.assertEqual(len(colecao["features"]), 1)
        feat = colecao["features"][0]
        self.assertEqual(feat["geometry"]["type"], "LineString")
        self.assertEqual(
            feat["properties"],
            {
                "nome_osm": "Rua Tiradentes",
                "data": "2026-12-08",
                "status": "pendente",
                "fonte": "Band",
                "url": "https://exemplo.test",
                "ocorrencias": [
                    {
                        "item": 12,
                        "local": "Trecho da Rua Tiradentes",
                        "bairro": "Centro",
                        "extensao": "trecho_nao_delimitado",
                    },
                    {
                        "item": 19,
                        "local": "Rua Tiradentes, altura do Cortume",
                        "bairro": "Centro",
                        "extensao": "ponto_de_referencia",
                    },
                    {
                        "item": 62,
                        "local": "Rua Tiradentes, altura do São Chiquito",
                        "bairro": "Centro",
                        "extensao": "ponto_de_referencia",
                    },
                ],
            },
        )

    def test_campos_divergentes_nao_ficam_no_topo_da_feature(self):
        elementos = [
            _way(1, "Rua Tiradentes", [(-47.500, -23.000), (-47.501, -23.000)])
        ]
        linhas = [
            _linha_csv(12, "Trecho da Rua Tiradentes", "Centro", data="2026-12-08", status="pendente"),
            _linha_csv(19, "Rua Tiradentes, altura do Cortume", "Centro", data="2026-12-09", status="verificado"),
        ]
        colecao, nao_resolvidas = processar_ocorrencias(linhas, elementos)
        self.assertEqual(nao_resolvidas, [])
        props = colecao["features"][0]["properties"]
        self.assertEqual(props["nome_osm"], "Rua Tiradentes")
        self.assertEqual(props["fonte"], "Band")
        self.assertEqual(props["url"], "https://exemplo.test")
        self.assertNotIn("data", props)
        self.assertNotIn("status", props)
        self.assertEqual(props["ocorrencias"][0]["data"], "2026-12-08")
        self.assertEqual(props["ocorrencias"][0]["status"], "pendente")
        self.assertEqual(props["ocorrencias"][1]["data"], "2026-12-09")
        self.assertEqual(props["ocorrencias"][1]["status"], "verificado")

    def test_processar_mantem_texto_original_e_separa_nao_resolvidas(self):
        elementos = [
            _way(
                1,
                "Rua Doutor João Adolfo Stein",
                [(-47.500, -23.000), (-47.501, -23.000)],
            ),
            _way(
                3,
                "Rua Duplicada",
                [(-47.500, -23.000), (-47.501, -23.000)],
            ),
            _way(
                4,
                "Rua Duplicada",
                [(-47.530, -23.030), (-47.531, -23.030)],
            ),
            _way(
                5,
                "Avenida Duque de Caxias",
                [(-47.502, -23.002), (-47.503, -23.002)],
            ),
        ]
        linhas = [
            _linha_csv(69, "Trecho da Rua Dr. João Adolfo Stein, altura da ponte", "Cortume"),
            _linha_csv(9, "Ruas João Vaz com Antônio Pires", "Centro"),
            _linha_csv(10, "Rua Duplicada", "Centro"),
            _linha_csv(11, "Rua Duque de Caxias", "Cancian"),
        ]

        colecao, nao_resolvidas = processar_ocorrencias(linhas, elementos)
        self.assertEqual(len(colecao["features"]), 1)
        feat = colecao["features"][0]
        self.assertEqual(feat["properties"]["nome_osm"], "Rua Doutor João Adolfo Stein")
        self.assertEqual(
            feat["properties"]["ocorrencias"],
            [
                {
                    "item": 69,
                    "local": "Trecho da Rua Dr. João Adolfo Stein, altura da ponte",
                    "bairro": "Cortume",
                    "extensao": "ponto_de_referencia",
                }
            ],
        )

        self.assertEqual(len(nao_resolvidas), 3)
        motivos = {r["item"]: r["motivo"] for r in nao_resolvidas}
        self.assertIn("cruzamento", motivos["9"])
        self.assertIn("ambíguo", motivos["10"])
        self.assertIn("sem correspondência exata", motivos["11"])

    def test_multilinestring_para_trechos_proximos_desconectados(self):
        elementos = [
            _way(1, "Rua Guarani", [(-47.4939, -22.9956), (-47.4941, -22.9946)]),
            _way(2, "Rua Guarani", [(-47.4935, -22.9955), (-47.4933, -22.9965)]),
        ]
        linhas = [_linha_csv(63, "Trecho da Rua Guarani", "Vila Balan")]
        colecao, nao_resolvidas = processar_ocorrencias(linhas, elementos)
        self.assertEqual(nao_resolvidas, [])
        self.assertEqual(len(colecao["features"]), 1)
        self.assertEqual(colecao["features"][0]["geometry"]["type"], "MultiLineString")
        self.assertEqual(len(colecao["features"][0]["geometry"]["coordinates"]), 2)


if __name__ == "__main__":
    unittest.main()
