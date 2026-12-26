---
name: validar-mapa
description: Valida os testes e o funcionamento visual do mapa em desktop e celular.
---

1. Na raiz, execute `python -m unittest discover -s tests` e `python scripts/validar_inundacoes.py`. Registre a saída e eventuais falhas.
2. Inicie `npx http-server -p 8000 -c-1`. Use o servidor existente apenas se for o deste projeto.
3. Com Playwright, abra o site em tamanhos de celular e desktop. Confira erros no console, prédios no zoom 15, setores de risco e busca de lugares.
4. Relate falhas e verificações não realizadas. Encerre o servidor que iniciou. Não faça commit.
