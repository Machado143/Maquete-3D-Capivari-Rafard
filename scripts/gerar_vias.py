#!/usr/bin/env python3
"""Gera geometrias das vias de ocorrência consultando a Overpass API (Capivari-SP).

Lê um CSV separado por ';' em UTF-8 com BOM, consulta as vias (highway) com nome
dentro do limite administrativo de Capivari-SP via Overpass API e realiza
correspondência exata após normalização apenas para busca.

Saídas:
- dados/mapa/vias_ocorrencias.geojson (LineString ou MultiLineString, mantendo propriedades originais)
- dados/fontes/vias_nao_resolvidas.csv (itens sem correspondência exata, ambíguos ou cruzamentos)
"""

import argparse
import csv
import json
import math
import re
import sys
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from pathlib import Path

CSV_ENTRADA_PADRAO = "dados/fontes/vias_84_pontos_20261208.csv"
APELIDOS_PADRAO = "dados/fontes/apelidos_vias.csv"
GEOJSON_SAIDA_PADRAO = "dados/mapa/vias_ocorrencias.geojson"
CSV_NAO_RESOLVIDAS_PADRAO = "dados/fontes/vias_nao_resolvidas.csv"
OVERPASS_URL_PADRAO = "https://overpass-api.de/api/interpreter"
OVERPASS_ENDPOINTS_FALLBACK = (
    "https://overpass.kumi.systems/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
)
USER_AGENT = "capivari-rafard-maquete-3d/1.0"
DISTANCIA_AMBIGUIDADE_M = 500.0

COLUNAS_CSV = ("item", "local", "bairro", "data", "status", "fonte", "url")
COLUNAS_APELIDOS = ("item", "nome_osm", "justificativa")
CAMPOS_COMUNS_FEATURE = ("data", "status", "fonte", "url")

ABREVIACOES_TIPO = {
    "r": "rua",
    "av": "avenida",
    "al": "alameda",
    "pca": "praca",
    "pr": "praca",
    "rod": "rodovia",
    "trav": "travessa",
    "tv": "travessa",
    "estr": "estrada",
}

ABREVIACOES_TITULO = {
    "dr": "doutor",
    "dra": "doutora",
    "prof": "professor",
    "profa": "professora",
    "ten": "tenente",
    "cel": "coronel",
    "maj": "major",
    "brig": "brigadeiro",
    "pe": "padre",
    "eng": "engenheiro",
    "enga": "engenheira",
    "sr": "senhor",
    "sra": "senhora",
    "sto": "santo",
    "sta": "santa",
}

_PADRAO_PARENTESES = re.compile(r"\([^)]*\)")
_PADRAO_TRECHO = re.compile(r"^\s*trecho\s+(?:d[aoe]s?\s+)?")
_PADRAO_ALTURA = re.compile(r"(?:[,;\-–—]\s*|\s+)altura\s+d[aoe]s?\b.*$")
_PADRAO_NAO_ALFANUM = re.compile(r"[^a-z0-9]+")
_PADRAO_PALAVRA_ALTURA = re.compile(r"\baltura\b")
_PADRAO_PALAVRA_PONTE = re.compile(r"\bponte\b")
_PADRAO_PALAVRA_TRECHO = re.compile(r"\btrecho\b")

_TIPOS_VIA_REGEX = r"(?:rua|avenida|av|alameda|travessa|praca|pca|rodovia|estrada)"
_PADROES_CRUZAMENTO = (
    re.compile(r"\b(?:cruzamento|esquina|intersecao)\b"),
    re.compile(r"\b(?:ruas|avenidas|alamedas|travessas|vias)\b"),
    re.compile(rf"\s+com\s+(?:[ao]\s+)?{_TIPOS_VIA_REGEX}\b"),
    re.compile(rf"\s+e\s+(?:[ao]\s+)?{_TIPOS_VIA_REGEX}\b"),
    re.compile(r"\s+x\s+"),
    re.compile(r"\s*/\s*"),
)


def construir_consulta_overpass(timeout=120):
    """Retorna a consulta Overpass QL para vias (highway) com nome em Capivari-SP."""
    return (
        f"[out:json][timeout:{int(timeout)}];\n"
        'rel["boundary"="administrative"]["admin_level"="4"]["name"="São Paulo"]->.rel_sp;\n'
        ".rel_sp map_to_area->.sp;\n"
        'rel["boundary"="administrative"]["admin_level"="8"]["name"="Capivari"](area.sp)->.rel_cap;\n'
        ".rel_cap map_to_area->.capivari;\n"
        'way["highway"]["name"](area.capivari);\n'
        "out geom;\n"
    )


def remover_acentos(texto):
    """Remove diacríticos e decompõe indicadores ordinais (ex.: 'ª' -> 'a', 'º' -> 'o')."""
    decomposicao = unicodedata.normalize("NFKD", texto)
    return "".join(ch for ch in decomposicao if unicodedata.category(ch) != "Mn")


def remover_qualificadores_busca(texto):
    """Remove parênteses, 'Trecho da/do/das/dos...' e 'altura de/da/do/das/dos...' na busca."""
    resultado = _PADRAO_PARENTESES.sub(" ", texto)
    resultado = _PADRAO_TRECHO.sub("", resultado)
    resultado = _PADRAO_ALTURA.sub("", resultado)
    return re.sub(r"\s+", " ", resultado).strip()


def classificar_extensao(texto):
    """Classifica a extensão descrita em 'local'."""
    if not texto:
        return "nao_informada"
    limpo = remover_acentos(texto).lower()
    if _PADRAO_PALAVRA_ALTURA.search(limpo):
        return "ponto_de_referencia"
    if any(
        _PADRAO_PALAVRA_PONTE.search(trecho)
        for trecho in _PADRAO_PARENTESES.findall(limpo)
    ):
        return "ponto_de_referencia"
    if _PADRAO_PALAVRA_TRECHO.search(limpo):
        return "trecho_nao_delimitado"
    return "nao_informada"


def expandir_abreviacoes(tokens):
    """Expande abreviações de tipo de logradouro (na primeira posição) e títulos."""
    expandidos = []
    for indice, token in enumerate(tokens):
        if indice == 0 and token in ABREVIACOES_TIPO:
            expandidos.append(ABREVIACOES_TIPO[token])
        elif token in ABREVIACOES_TITULO:
            expandidos.append(ABREVIACOES_TITULO[token])
        else:
            expandidos.append(token)
    return expandidos


def normalizar_nome_via(texto, *, remover_qualificadores=False):
    """Normaliza um nome de via para correspondência exata na busca.

    Quando remover_qualificadores=True, remove prefixos como 'Trecho da' e
    sufixos como 'altura de/do/da...'. Não altera o texto original nas propriedades.
    """
    if not texto:
        return ""
    limpo = remover_acentos(texto).lower()
    if remover_qualificadores:
        limpo = remover_qualificadores_busca(limpo)
    limpo = _PADRAO_NAO_ALFANUM.sub(" ", limpo).strip()
    if not limpo:
        return ""
    return " ".join(expandir_abreviacoes(limpo.split()))


def eh_cruzamento(texto):
    """Identifica descrições que representam cruzamento de duas ou mais vias."""
    if not texto:
        return False
    limpo = remover_acentos(texto).lower()
    limpo = re.sub(r"[.]", "", limpo)
    limpo = re.sub(r"\s+", " ", limpo).strip()
    return any(padrao.search(limpo) for padrao in _PADROES_CRUZAMENTO)


def _haversine_m(p1, p2):
    """Distância aproximada em metros entre dois pontos [lon, lat]."""
    lon1, lat1 = p1
    lon2, lat2 = p2
    raio_terra_m = 6371000.0
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlam = math.radians(lon2 - lon1)
    a = (
        math.sin(dphi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(dlam / 2.0) ** 2
    )
    return 2.0 * raio_terra_m * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def _distancia_minima_segmentos_m(seg_a, seg_b):
    """Menor distância vértice-a-vértice em metros entre dois segmentos."""
    return min(_haversine_m(pa, pb) for pa in seg_a for pb in seg_b)


def _extrair_segmentos_validos(ways):
    """Converte elementos way da Overpass API em segmentos [[lon, lat], ...] ordenados."""
    ordenados = sorted(ways, key=lambda w: w.get("id", 0))
    segmentos = []
    for way in ordenados:
        geometria = way.get("geometry") or []
        coords = []
        for ponto in geometria:
            lon = ponto.get("lon")
            lat = ponto.get("lat")
            if isinstance(lon, (int, float)) and isinstance(lat, (int, float)):
                coords.append((float(lon), float(lat)))
        if len(coords) >= 2:
            segmentos.append(coords)
    return segmentos


def verificar_ambiguidade(segmentos, distancia_max_m=DISTANCIA_AMBIGUIDADE_M):
    """Detecta se segmentos com mesmo nome normalizado formam vias distantes entre si.

    Retorna (eh_ambiguo, num_componentes, menor_distancia_entre_componentes_m).
    """
    n = len(segmentos)
    if n <= 1:
        return False, n, 0.0

    pai = list(range(n))

    def encontrar(i):
        while pai[i] != i:
            pai[i] = pai[pai[i]]
            i = pai[i]
        return i

    def unir(i, j):
        ri, rj = encontrar(i), encontrar(j)
        if ri != rj:
            pai[ri] = rj

    # Conecta primeiro por vértice exatamente compartilhado (rápido e exato).
    por_vertice = defaultdict(list)
    for i, seg in enumerate(segmentos):
        for v in seg:
            por_vertice[v].append(i)
    for indices in por_vertice.values():
        primeiro = indices[0]
        for outro in indices[1:]:
            unir(primeiro, outro)

    # Calcula distância mínima entre componentes já agrupados.
    def componentes():
        grupos = defaultdict(list)
        for i in range(n):
            grupos[encontrar(i)].append(i)
        return list(grupos.values())

    # Une componentes separados por até distancia_max_m (ex.: rotatória ou ponte).
    mudou = True
    while mudou:
        mudou = False
        grupos = componentes()
        if len(grupos) <= 1:
            return False, 1, 0.0
        for a in range(len(grupos)):
            for b in range(a + 1, len(grupos)):
                dist_ab = min(
                    _distancia_minima_segmentos_m(segmentos[i], segmentos[j])
                    for i in grupos[a]
                    for j in grupos[b]
                )
                if dist_ab <= distancia_max_m:
                    unir(grupos[a][0], grupos[b][0])
                    mudou = True
                    break
            if mudou:
                break

    grupos = componentes()
    if len(grupos) <= 1:
        return False, 1, 0.0

    menor_gap = min(
        _distancia_minima_segmentos_m(segmentos[i], segmentos[j])
        for a in range(len(grupos))
        for b in range(a + 1, len(grupos))
        for i in grupos[a]
        for j in grupos[b]
    )
    return True, len(grupos), menor_gap


def montar_geometria(segmentos):
    """Encadeia segmentos contíguos e retorna geometria GeoJSON LineString/MultiLineString."""
    if not segmentos:
        raise ValueError("Lista de segmentos vazia.")

    restantes = [list(seg) for seg in segmentos]
    cadeias = []

    while restantes:
        cadeia = restantes.pop(0)
        estendeu = True
        while estendeu:
            estendeu = False
            for idx, seg in enumerate(restantes):
                if cadeia[-1] == seg[0]:
                    cadeia.extend(seg[1:])
                elif cadeia[-1] == seg[-1]:
                    cadeia.extend(reversed(seg[:-1]))
                elif cadeia[0] == seg[-1]:
                    cadeia = seg[:-1] + cadeia
                elif cadeia[0] == seg[0]:
                    cadeia = list(reversed(seg[1:])) + cadeia
                else:
                    continue
                restantes.pop(idx)
                estendeu = True
                break
        cadeias.append([[lon, lat] for lon, lat in cadeia])

    if len(cadeias) == 1:
        return {"type": "LineString", "coordinates": cadeias[0]}
    return {"type": "MultiLineString", "coordinates": cadeias}


def indexar_vias_osm(elementos):
    """Agrupa ways da Overpass API pela chave normalizada de tags['name']."""
    indice = defaultdict(list)
    for elemento in elementos:
        if elemento.get("type") != "way":
            continue
        tags = elemento.get("tags") or {}
        if "highway" not in tags:
            continue
        nome = tags.get("name")
        if not isinstance(nome, str) or not nome.strip():
            continue
        chave = normalizar_nome_via(nome, remover_qualificadores=False)
        if chave:
            indice[chave].append(elemento)
    return dict(indice)


def consultar_overpass(url=OVERPASS_URL_PADRAO, timeout=120):
    """Consulta a Overpass API (com fallback de espelhos) e retorna o JSON decodificado."""
    consulta = construir_consulta_overpass(timeout=timeout)
    dados = urllib.parse.urlencode({"data": consulta}).encode("utf-8")

    endpoints = [url]
    for espelho in OVERPASS_ENDPOINTS_FALLBACK:
        if espelho not in endpoints:
            endpoints.append(espelho)

    erros = []
    for endpoint in endpoints:
        requisicao = urllib.request.Request(
            endpoint,
            data=dados,
            headers={"User-Agent": USER_AGENT},
        )
        try:
            with urllib.request.urlopen(requisicao, timeout=timeout + 15) as resposta:
                return json.loads(resposta.read().decode("utf-8"))
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as erro:
            erros.append(f"{endpoint}: {erro}")

    raise RuntimeError(
        "Falha ao consultar a Overpass API em todos os endpoints:\n"
        + "\n".join(erros)
    )


def ler_csv_ocorrencias(caminho):
    """Lê o CSV de ocorrências (separador ';', UTF-8 com BOM)."""
    with open(caminho, encoding="utf-8-sig", newline="") as arquivo:
        leitor = csv.DictReader(arquivo, delimiter=";")
        faltando = [c for c in COLUNAS_CSV if c not in (leitor.fieldnames or [])]
        if faltando:
            raise ValueError(
                f"Colunas obrigatórias ausentes em '{caminho}': {', '.join(faltando)}"
            )
        return list(leitor)


def ler_apelidos_csv(caminho):
    """Lê o CSV de apelidos (item;nome_osm;justificativa) e retorna {item_str: nome_osm}."""
    with open(caminho, encoding="utf-8-sig", newline="") as arquivo:
        leitor = csv.DictReader(arquivo, delimiter=";")
        faltando = [c for c in COLUNAS_APELIDOS if c not in (leitor.fieldnames or [])]
        if faltando:
            raise ValueError(
                f"Colunas obrigatórias ausentes em '{caminho}': {', '.join(faltando)}"
            )
        apelidos = {}
        for linha in leitor:
            item_chave = (linha.get("item") or "").strip()
            nome_osm = (linha.get("nome_osm") or "").strip()
            if not item_chave or not nome_osm:
                continue
            apelidos[item_chave] = nome_osm
        return apelidos


def _valor_item(texto):
    limpo = (texto or "").strip()
    if limpo.isascii() and limpo.isdigit():
        return int(limpo)
    return limpo


def _escolher_nome_osm(ways, nome_apelido=None):
    """Retorna o nome exato do OSM para a via agrupada."""
    if nome_apelido:
        return nome_apelido
    nomes = sorted(
        {
            w.get("tags", {}).get("name")
            for w in ways
            if isinstance(w.get("tags", {}).get("name"), str)
            and w.get("tags", {}).get("name").strip()
        }
    )
    return nomes[0] if nomes else ""


def processar_ocorrencias(
    linhas,
    elementos_osm,
    distancia_ambiguidade_m=DISTANCIA_AMBIGUIDADE_M,
    apelidos=None,
):
    """Casa as linhas do CSV com vias OSM, agrupa por via e separa não resolvidas."""
    indice = indexar_vias_osm(elementos_osm)
    mapa_apelidos = {str(k).strip(): v for k, v in (apelidos or {}).items()}
    grupos = {}
    nao_resolvidas = []

    for linha in linhas:
        item_str = (linha.get("item") or "").strip()
        local_original = linha.get("local") or ""
        if not local_original.strip():
            nao_resolvidas.append({**linha, "motivo": "local vazio"})
            continue

        nome_apelido = mapa_apelidos.get(item_str)
        if nome_apelido:
            chave = normalizar_nome_via(nome_apelido, remover_qualificadores=False)
        else:
            if eh_cruzamento(local_original):
                nao_resolvidas.append({**linha, "motivo": "cruzamento de duas ruas"})
                continue
            chave = normalizar_nome_via(local_original, remover_qualificadores=True)

        ways = indice.get(chave)
        if not ways:
            nao_resolvidas.append(
                {
                    **linha,
                    "motivo": (
                        f"sem correspondência exata após normalização "
                        f"(busca: '{chave}')"
                    ),
                }
            )
            continue

        segmentos = _extrair_segmentos_validos(ways)
        if not segmentos:
            nao_resolvidas.append(
                {
                    **linha,
                    "motivo": (
                        f"via encontrada no OSM sem geometria válida "
                        f"(busca: '{chave}')"
                    ),
                }
            )
            continue

        ambiguo, num_comp, gap_m = verificar_ambiguidade(
            segmentos, distancia_max_m=distancia_ambiguidade_m
        )
        if ambiguo:
            nao_resolvidas.append(
                {
                    **linha,
                    "motivo": (
                        f"nome ambíguo no OSM ({num_comp} trechos desconectados "
                        f"a {gap_m:.0f} m entre si; busca: '{chave}')"
                    ),
                }
            )
            continue

        grupo = grupos.get(chave)
        if grupo is None:
            grupo = {
                "geometria": montar_geometria(segmentos),
                "nome_osm": _escolher_nome_osm(ways, nome_apelido=nome_apelido),
                "linhas": [],
            }
            grupos[chave] = grupo
        elif nome_apelido:
            grupo["nome_osm"] = nome_apelido
        grupo["linhas"].append(linha)

    features = []
    for grupo in grupos.values():
        linhas_grupo = grupo["linhas"]
        propriedades = {"nome_osm": grupo["nome_osm"]}
        campos_divergentes = []

        for campo in CAMPOS_COMUNS_FEATURE:
            valores = [linha.get(campo) or "" for linha in linhas_grupo]
            if len(set(valores)) == 1:
                propriedades[campo] = valores[0]
            else:
                campos_divergentes.append(campo)

        ocorrencias = []
        for linha in linhas_grupo:
            local_original = linha.get("local") or ""
            ocorrencia = {
                "item": _valor_item(linha.get("item")),
                "local": local_original,
                "bairro": linha.get("bairro") or "",
                "extensao": classificar_extensao(local_original),
            }
            for campo in campos_divergentes:
                ocorrencia[campo] = linha.get(campo) or ""
            ocorrencias.append(ocorrencia)

        propriedades["ocorrencias"] = ocorrencias
        features.append(
            {
                "type": "Feature",
                "geometry": grupo["geometria"],
                "properties": propriedades,
            }
        )

    colecao = {"type": "FeatureCollection", "features": features}
    return colecao, nao_resolvidas


def gravar_geojson(colecao, caminho):
    """Grava a FeatureCollection em UTF-8."""
    caminho = Path(caminho)
    caminho.parent.mkdir(parents=True, exist_ok=True)
    with open(caminho, "w", encoding="utf-8") as arquivo:
        json.dump(colecao, arquivo, ensure_ascii=False, indent=2)
        arquivo.write("\n")


def gravar_csv_nao_resolvidas(linhas, caminho):
    """Grava o CSV de vias não resolvidas (separador ';', UTF-8 com BOM)."""
    caminho = Path(caminho)
    caminho.parent.mkdir(parents=True, exist_ok=True)
    colunas = (*COLUNAS_CSV, "motivo")
    with open(caminho, "w", encoding="utf-8-sig", newline="") as arquivo:
        escritor = csv.DictWriter(
            arquivo,
            fieldnames=colunas,
            delimiter=";",
            extrasaction="ignore",
        )
        escritor.writeheader()
        escritor.writerows(linhas)


def main(argv=None):
    for fluxo in (sys.stdout, sys.stderr):
        if hasattr(fluxo, "reconfigure"):
            fluxo.reconfigure(encoding="utf-8")

    parser = argparse.ArgumentParser(
        description=(
            "Consulta a Overpass API pelas vias de Capivari-SP e gera "
            "dados/mapa/vias_ocorrencias.geojson e dados/fontes/vias_nao_resolvidas.csv."
        )
    )
    parser.add_argument(
        "--entrada",
        default=CSV_ENTRADA_PADRAO,
        help=f"CSV de entrada (padrão: {CSV_ENTRADA_PADRAO})",
    )
    parser.add_argument(
        "--apelidos",
        default=APELIDOS_PADRAO,
        help=f"CSV de apelidos de vias (padrão: {APELIDOS_PADRAO})",
    )
    parser.add_argument(
        "--saida",
        default=GEOJSON_SAIDA_PADRAO,
        help=f"GeoJSON de saída (padrão: {GEOJSON_SAIDA_PADRAO})",
    )
    parser.add_argument(
        "--nao-resolvidas",
        default=CSV_NAO_RESOLVIDAS_PADRAO,
        help=f"CSV de não resolvidas (padrão: {CSV_NAO_RESOLVIDAS_PADRAO})",
    )
    parser.add_argument(
        "--overpass-url",
        default=OVERPASS_URL_PADRAO,
        help=f"Endpoint da Overpass API (padrão: {OVERPASS_URL_PADRAO})",
    )
    parser.add_argument(
        "--timeout",
        type=int,
        default=120,
        help="Timeout da consulta Overpass em segundos (padrão: 120)",
    )
    args = parser.parse_args(argv)

    linhas = ler_csv_ocorrencias(args.entrada)
    apelidos = ler_apelidos_csv(args.apelidos)
    resposta = consultar_overpass(url=args.overpass_url, timeout=args.timeout)
    elementos = resposta.get("elements") or []

    colecao, nao_resolvidas = processar_ocorrencias(
        linhas, elementos, apelidos=apelidos
    )
    gravar_geojson(colecao, args.saida)
    gravar_csv_nao_resolvidas(nao_resolvidas, args.nao_resolvidas)

    total_ocorrencias = sum(
        len(feature["properties"]["ocorrencias"])
        for feature in colecao["features"]
    )
    print(
        f"Concluído: {len(colecao['features'])} feature(s) ({total_ocorrencias} "
        f"ocorrência(s) resolvida(s)) em '{args.saida}', {len(nao_resolvidas)} "
        f"não resolvida(s) em '{args.nao_resolvidas}' "
        f"(total de {len(linhas)} linha(s), {len(apelidos)} apelido(s), "
        f"{len(elementos)} elemento(s) OSM)."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
