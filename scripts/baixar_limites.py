#!/usr/bin/env python3
"""Baixa os limites de Capivari (3510401) e Rafard (3542107) na API de malhas do IBGE.

Uso: python scripts/baixar_limites.py
Grava dados/mapa/limites.geojson. Só usa a biblioteca padrão.
A qualidade máxima é a primeira tentativa; se ela falhar, usa a intermediária.
"""

import json
import sys
import urllib.error
import urllib.request
from pathlib import Path

MUNICIPIOS = (
    ("3510401", "Capivari"),
    ("3542107", "Rafard"),
)
QUALIDADES = ("maxima", "intermediaria")
USER_AGENT = "capivari-rafard-maquete-3d/1.0"
URL_MALHA = (
    "https://servicodados.ibge.gov.br/api/v3/malhas/municipios/{codigo}"
    "?formato=application/vnd.geo+json&qualidade={qualidade}"
)
RAIZ = Path(__file__).resolve().parents[1]
DESTINO = RAIZ / "dados" / "mapa" / "limites.geojson"


def url_malha(codigo, qualidade):
    return URL_MALHA.format(codigo=codigo, qualidade=qualidade)


def geometria_da_malha(dados):
    """Devolve Polygon ou MultiPolygon a partir da resposta GeoJSON do IBGE."""
    if not isinstance(dados, dict):
        raise ValueError("resposta não é um objeto JSON")
    tipo = dados.get("type")
    if tipo == "FeatureCollection":
        features = dados.get("features")
        if not isinstance(features, list) or not features:
            raise ValueError("FeatureCollection vazia")
        brutas = []
        for feat in features:
            if not isinstance(feat, dict):
                raise ValueError("feature inválida")
            brutas.append(feat.get("geometry"))
    elif tipo == "Feature":
        brutas = [dados.get("geometry")]
    elif tipo in ("Polygon", "MultiPolygon"):
        brutas = [dados]
    else:
        raise ValueError("tipo GeoJSON não suportado: " + str(tipo))

    partes = []
    for geom in brutas:
        if not isinstance(geom, dict) or geom.get("type") not in ("Polygon", "MultiPolygon"):
            raise ValueError("geometria ausente ou inválida")
        coords = geom.get("coordinates")
        if not isinstance(coords, list) or not coords:
            raise ValueError("geometria sem coordenadas")
        if geom["type"] == "Polygon":
            partes.append(coords)
        else:
            partes.extend(coords)
    if len(brutas) == 1 and brutas[0]["type"] == "Polygon":
        return {"type": "Polygon", "coordinates": brutas[0]["coordinates"]}
    if len(brutas) == 1 and brutas[0]["type"] == "MultiPolygon":
        return {"type": "MultiPolygon", "coordinates": brutas[0]["coordinates"]}
    return {"type": "MultiPolygon", "coordinates": partes}


def baixar_json(url):
    pedido = urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "application/geo+json, application/json",
        },
    )
    try:
        with urllib.request.urlopen(pedido, timeout=180) as resp:
            bruto = resp.read()
    except urllib.error.HTTPError as err:
        raise RuntimeError("HTTP " + str(err.code)) from err
    except urllib.error.URLError as err:
        raise RuntimeError(str(err.reason)) from err
    try:
        return json.loads(bruto.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as err:
        raise RuntimeError("JSON inválido") from err


def baixar_malha(codigo):
    ultimo = None
    for qualidade in QUALIDADES:
        url = url_malha(codigo, qualidade)
        try:
            geometria = geometria_da_malha(baixar_json(url))
            return geometria, qualidade
        except (RuntimeError, ValueError) as err:
            ultimo = err
            print("Limite " + codigo + " (" + qualidade + "): " + str(err), file=sys.stderr)
    raise RuntimeError("Limite indisponível: " + codigo + " (" + str(ultimo) + ")")


def montar_colecao(itens):
    features = []
    for codigo, nome, geometria, qualidade in itens:
        features.append({
            "type": "Feature",
            "properties": {
                "codigo": codigo,
                "nome": nome,
                "qualidade": qualidade,
                "fonte": "IBGE",
            },
            "geometry": geometria,
        })
    return {"type": "FeatureCollection", "features": features}


def main():
    itens = []
    for codigo, nome in MUNICIPIOS:
        geometria, qualidade = baixar_malha(codigo)
        itens.append((codigo, nome, geometria, qualidade))
        print(nome + " (" + codigo + "): qualidade " + qualidade)
    colecao = montar_colecao(itens)
    DESTINO.parent.mkdir(parents=True, exist_ok=True)
    DESTINO.write_text(
        json.dumps(colecao, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    print("gravado:", DESTINO.relative_to(RAIZ), "features:", len(colecao["features"]))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except RuntimeError as err:
        print(err, file=sys.stderr)
        sys.exit(1)
