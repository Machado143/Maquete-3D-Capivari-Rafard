"""Executa validações após patches do Codex."""
import json
import os
from pathlib import Path
import re
import subprocess
import sys

RAIZ = Path(__file__).resolve().parents[2]


def main():
    try:
        evento = json.load(sys.stdin)
        patch = evento.get("tool_input", {}).get("command", "")
        if not isinstance(patch, str):
            raise ValueError("tool_input.command deve ser texto")
    except (ValueError, AttributeError) as erro:
        print(erro, file=sys.stderr)
        return 2

    caminhos = re.findall(
        r"^\*\*\* (?:Add File|Update File|Delete File|Move to):\s*(.+?)\s*$",
        patch, re.MULTILINE,
    )
    comandos = []
    if any(Path(caminho).suffix.lower() == ".py" for caminho in caminhos):
        comandos.append([sys.executable, "-m", "unittest", "discover", "-s", "tests"])
    if any(caminho.replace("\\", "/").split("/")[-1] == "inundacoes.geojson"
           for caminho in caminhos):
        comandos.append([sys.executable, "scripts/validar_inundacoes.py"])

    ambiente = dict(os.environ, PYTHONDONTWRITEBYTECODE="1")
    for comando in comandos:
        resultado = subprocess.run(comando, cwd=RAIZ, env=ambiente,
                                   capture_output=True, text=True)
        if resultado.returncode:
            print(resultado.stdout, end="", file=sys.stderr)
            print(resultado.stderr, end="", file=sys.stderr)
            return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
