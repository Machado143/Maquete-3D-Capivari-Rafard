#!/usr/bin/env python3
"""Valida ocorrências de inundação em um arquivo GeoJSON."""

import argparse
import json
import math
import re
import sys
from datetime import date
from pathlib import Path

CAMINHO_PADRAO = "dados/mapa/inundacoes.geojson"

PROPRIEDADES_OBRIGATORIAS = (
    "id",
    "data_evento",
    "data_registro",
    "fonte_tipo",
    "fonte",
    "status",
)
FONTE_TIPOS_PERMITIDOS = ("oficial", "vistoria", "comunidade", "imagem")
STATUS_PERMITIDOS = ("pendente", "verificado")
DATA_ISO = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _e_numero(valor):
    return isinstance(valor, (int, float)) and not isinstance(valor, bool)


def _e_numero_finito(valor):
    if not _e_numero(valor):
        return False
    try:
        return math.isfinite(valor)
    except OverflowError:
        return False


def _validar_data(valor):
    if not isinstance(valor, str) or not DATA_ISO.fullmatch(valor):
        return False
    try:
        date.fromisoformat(valor)
    except ValueError:
        return False
    return True


def _validar_posicao(posicao, caminho, erros):
    if not isinstance(posicao, list):
        erros.append(f"{caminho}: posição deve ser uma lista de números")
        return
    if len(posicao) < 2:
        erros.append(f"{caminho}: posição deve ter pelo menos longitude e latitude")
        return

    numeros_ok = True
    for indice, valor in enumerate(posicao):
        if not _e_numero_finito(valor):
            erros.append(
                f"{caminho}[{indice}]: coordenada deve ser número finito"
            )
            numeros_ok = False
    if not numeros_ok:
        return

    longitude, latitude = posicao[0], posicao[1]
    if not -180 <= longitude <= 180:
        erros.append(
            f"{caminho}: longitude {longitude!r} fora do intervalo [-180, 180]"
        )
    if not -90 <= latitude <= 90:
        erros.append(
            f"{caminho}: latitude {latitude!r} fora do intervalo [-90, 90]"
        )


def _validar_anel(anel, caminho, erros):
    if not isinstance(anel, list):
        erros.append(f"{caminho}: anel deve ser uma lista de posições")
        return
    if not anel:
        erros.append(f"{caminho}: anel vazio")
        return

    for indice, posicao in enumerate(anel):
        _validar_posicao(posicao, f"{caminho}[{indice}]", erros)

    if len(anel) < 4:
        erros.append(
            f"{caminho}: anel deve ter pelo menos 4 posições "
            "(incluindo o fechamento)"
        )
    if anel[0] != anel[-1]:
        erros.append(
            f"{caminho}: anel não está fechado "
            "(primeira e última posição devem ser iguais)"
        )


def _validar_poligono(poligono, caminho, erros):
    if not isinstance(poligono, list):
        erros.append(f"{caminho}: polígono deve ser uma lista de anéis")
        return
    if not poligono:
        erros.append(f"{caminho}: polígono sem anéis")
        return
    for indice, anel in enumerate(poligono):
        _validar_anel(anel, f"{caminho}[{indice}]", erros)


def _validar_geometria(geometria, erros):
    if not isinstance(geometria, dict):
        erros.append("geometria deve ser um objeto")
        return

    tipo = geometria.get("type")
    if tipo not in ("Polygon", "MultiPolygon"):
        erros.append(
            f"tipo de geometria {tipo!r} não permitido "
            "(use Polygon ou MultiPolygon)"
        )
        return

    if "coordinates" not in geometria:
        erros.append("geometria sem 'coordinates'")
        return
    coordenadas = geometria["coordinates"]

    if tipo == "Polygon":
        _validar_poligono(coordenadas, "geometria.coordinates", erros)
    else:
        if not isinstance(coordenadas, list):
            erros.append(
                "geometria.coordinates: MultiPolygon deve ser uma lista de polígonos"
            )
            return
        if not coordenadas:
            erros.append("geometria.coordinates: MultiPolygon sem polígonos")
            return
        for indice, poligono in enumerate(coordenadas):
            _validar_poligono(
                poligono, f"geometria.coordinates[{indice}]", erros
            )


def _validar_feature(feature, numero, ids_vistos):
    problemas = []

    if not isinstance(feature, dict):
        return [f"ocorrência {numero}: feature deve ser um objeto"]

    if feature.get("type") != "Feature":
        problemas.append("type deve ser 'Feature'")

    propriedades = feature.get("properties")
    if not isinstance(propriedades, dict):
        problemas.append("properties deve ser um objeto")
        propriedades = {}

    identificador = propriedades.get("id")
    rotulo = f"ocorrência {numero}"
    if isinstance(identificador, str) and identificador.strip():
        rotulo += f" (id={identificador!r})"

    for campo in PROPRIEDADES_OBRIGATORIAS:
        if campo not in propriedades:
            problemas.append(f"propriedade obrigatória ausente: {campo}")

    if "id" in propriedades:
        if not isinstance(identificador, str) or not identificador.strip():
            problemas.append("id deve ser texto não vazio")
        elif identificador in ids_vistos:
            problemas.append(f"id duplicado: {identificador!r}")
        else:
            ids_vistos.add(identificador)

    for campo in ("data_evento", "data_registro"):
        if campo in propriedades and not _validar_data(propriedades[campo]):
            problemas.append(
                f"{campo} inválida: {propriedades[campo]!r} "
                "(use o formato YYYY-MM-DD)"
            )

    if "fonte_tipo" in propriedades:
        valor = propriedades["fonte_tipo"]
        if not isinstance(valor, str) or valor not in FONTE_TIPOS_PERMITIDOS:
            problemas.append(
                f"fonte_tipo inválido: {valor!r} "
                "(use oficial, vistoria, comunidade ou imagem)"
            )

    if "fonte" in propriedades:
        valor = propriedades["fonte"]
        if not isinstance(valor, str) or not valor.strip():
            problemas.append("fonte deve ser texto não vazio")

    if "status" in propriedades:
        valor = propriedades["status"]
        if not isinstance(valor, str) or valor not in STATUS_PERMITIDOS:
            problemas.append(
                f"status inválido: {valor!r} (use pendente ou verificado)"
            )

    if "descricao" in propriedades:
        if not isinstance(propriedades["descricao"], str):
            problemas.append("descricao deve ser texto quando presente")

    if "precisao_m" in propriedades:
        valor = propriedades["precisao_m"]
        if not _e_numero_finito(valor) or valor <= 0:
            problemas.append(
                f"precisao_m inválida: {valor!r} "
                "(deve ser número finito maior que zero)"
            )

    if "geometry" not in feature or feature["geometry"] is None:
        problemas.append("geometria ausente")
    else:
        _validar_geometria(feature["geometry"], problemas)

    return [f"{rotulo}: {problema}" for problema in problemas]


def validar_dados(dados):
    """Valida uma FeatureCollection já carregada e retorna uma lista de erros."""
    erros = []

    if not isinstance(dados, dict):
        return ["GeoJSON deve ser um objeto FeatureCollection"]

    if dados.get("type") != "FeatureCollection":
        erros.append("GeoJSON: type deve ser 'FeatureCollection'")

    features = dados.get("features")
    if not isinstance(features, list):
        erros.append("GeoJSON: 'features' deve ser uma lista")
        return erros

    ids_vistos = set()
    for numero, feature in enumerate(features, start=1):
        erros.extend(_validar_feature(feature, numero, ids_vistos))

    return erros


def validar_arquivo(caminho):
    """Lê e valida um arquivo GeoJSON; retorna uma lista de erros."""
    caminho = Path(caminho)
    try:
        texto = caminho.read_text(encoding="utf-8")
    except (OSError, UnicodeError) as erro:
        return [f"erro ao ler '{caminho}': {erro}"]
    try:
        dados = json.loads(texto)
    except json.JSONDecodeError as erro:
        return [
            f"JSON inválido em '{caminho}' "
            f"(linha {erro.lineno}, coluna {erro.colno}): {erro.msg}"
        ]
    return validar_dados(dados)


def main(argv=None):
    for fluxo in (sys.stdout, sys.stderr):
        if hasattr(fluxo, "reconfigure"):
            fluxo.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(
        description="Valida ocorrências em um GeoJSON de inundações."
    )
    parser.add_argument(
        "arquivo",
        nargs="?",
        default=CAMINHO_PADRAO,
        help=f"arquivo GeoJSON a validar (padrão: {CAMINHO_PADRAO})",
    )
    args = parser.parse_args(argv)

    erros = validar_arquivo(args.arquivo)
    if erros:
        for erro in erros:
            print(erro, file=sys.stderr)
        print(
            f"Falha: {len(erros)} erro(s) encontrado(s) em '{args.arquivo}'.",
            file=sys.stderr,
        )
        return 1

    print(f"OK: '{args.arquivo}' é um GeoJSON de inundações válido.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
