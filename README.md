# Enchentes em Capivari

Projeto integrador com a sociedade do IFSP Capivari para representar e mostrar as áreas de Capivari afetadas por enchentes. O público principal são moradores, muitos acessando pelo celular.

A maquete 3D de Capivari e Rafard (SP) usa MapLibre GL JS 4.7.1 e mostra os prédios extrudados pela altura estimada (a partir do zoom 14,5), com relevo opcional, rios, áreas verdes e dois temas (claro e escuro).

As alturas são **estimativas**, não medições. Veja [Limitações](#limitações).

## Estado atual

O mapa mostra os setores de risco alto de inundação do SGB/CPRM de 2018 e exibe as ocorrências observadas cadastradas em `dados/mapa/inundacoes.geojson`, separadas entre áreas verificadas e relatos pendentes não confirmados.

O arquivo `dados/mapa/inundacoes.geojson` começa vazio: ainda não há ocorrências observadas revisadas cadastradas. Com o arquivo vazio, o mapa mostra apenas o risco histórico do SGB e a seção de inundações observadas informa que não há ocorrências cadastradas.

## Próximos passos

- Coletar dados sobre as áreas atingidas na enchente de dezembro de 2026 com a Defesa Civil e moradores.
- Publicar as áreas atingidas somente com autorização.
- Não publicar nomes nem números de casa.

## Ver o mapa

Publicado em GitHub Pages: `https://machado143.github.io/Maquete-3D-Capivari-Rafard/`

Localmente, na pasta do projeto:

```
npx http-server -p 8000 -c-1
```

O comando exige Node.js. Não use `python -m http.server`: ele não responde a requisições HTTP Range, necessárias para os PMTiles (prédios, áreas verdes e rios).

Abra `http://localhost:8000`. Abrir o `index.html` com duplo clique não funciona, porque a página carrega os dados por `fetch`. O link guarda a posição da câmera na URL: abrir um link compartilhado mostra o mapa no mesmo ponto, zoom e ângulo.

## Controles

| Grupo | Controle | Função |
|---|---|---|
| Áreas de risco | Ver todas, lista de setores, Risco de inundação (SGB 2018) | Enquadra os 10 setores, leva até um setor e liga/desliga a camada |
| Inundações observadas | Áreas verificadas, Relatos pendentes (não confirmados), listas de ocorrências | Liga/desliga cada camada, leva até a ocorrência e abre o popup |
| Ruas citadas (08/12/2026) | Caixa de seleção, contador, aviso e lista | Liga/desliga linhas tracejadas de ruas citadas (relato não confirmado; trecho não informado) |
| Câmera | Girar, Vista de cima, Vista inclinada, Área toda | Muda o ângulo e o enquadramento |
| Camadas | Tema | Alterna claro e escuro |
| Camadas | Relevo | Liga e desliga o relevo (desligado por padrão) |
| Camadas | Prédios estimados | Liga e desliga os prédios |
| Mostrar no mapa | Rios e água, Limites municipais, Lugares, Nomes do mapa base, Áreas verdes, Sombreado do relevo | Mostra ou oculta cada camada |
| Lugares | Buscar por nome | Localiza um lugar cadastrado (ver abaixo) |
| Prédios faltantes | Editar | Desenha prédios que não aparecem no mapa (ver abaixo; só aparece com `?editar=1`) |

Os grupos Câmera e Camadas começam fechados na primeira visita; o painel lembra a escolha. Os grupos Áreas de risco e Inundações observadas começam abertos.

Clicar em um prédio mostra seus dados na linha de informação. Clicar em um lugar mostra o nome dele na mesma linha. Clicar em um setor de risco, no mapa ou na lista, abre um popup com local, edificações e pessoas (estimativa de 2018) e atualiza a linha de informação. Clicar em uma ocorrência de inundação, no mapa ou na lista, abre o popup da ocorrência e atualiza a mesma linha.

## Áreas de risco

O grupo "Áreas de risco" reúne os setores de risco alto de inundação do SGB/CPRM de 2018. A lista usa o campo `local` de `dados/mapa/risco_sgb.geojson`; clicar em um item leva até o setor e abre o popup. O botão **Ver todas** enquadra os 10 setores, e a caixa **Risco de inundação (SGB 2018)** liga ou desliga a camada. No celular, escolher um setor na lista recolhe o painel.

## Inundações observadas (`dados/mapa/inundacoes.geojson`)

`dados/mapa/inundacoes.geojson` armazena as áreas efetivamente atingidas por enchentes em Capivari e Rafard, organizadas como ocorrências datadas. O arquivo começa com uma `FeatureCollection` vazia (`features: []`) e é carregado pelo mapa.

Não invente ocorrências, coordenadas ou áreas inundadas. As ocorrências devem vir de fontes identificáveis e ser registradas sem dados pessoais.

### Exibição no mapa

A seção **Inundações observadas** tem duas camadas independentes. Áreas verificadas começam ligadas e relatos pendentes começam desligados:

- **Áreas verificadas:** preenchimento azul (`#2563eb`) com contorno azul-escuro (`#1e40af`). Mostra somente ocorrências com `status` igual a `verificado`.
- **Relatos pendentes (não confirmados):** preenchimento laranja (`#f97316`) com opacidade de 20% e contorno laranja tracejado (`#ea580c`). Mostra ocorrências com `status` igual a `pendente`; são relatos não confirmados.

Cada categoria tem contador, lista própria e mensagem de lista vazia. Clicar em uma ocorrência no mapa ou na lista enquadra a área, abre um popup com identificador, datas, tipo de fonte, fonte, situação e dados opcionais, e atualiza a linha de informação. Clicar em uma ocorrência da lista liga sua camada se estiver desligada antes de enquadrar a área. No celular, escolher uma ocorrência na lista recolhe o painel. Quando áreas verificadas e relatos pendentes se sobrepõem com ambas as camadas visíveis, o clique prioriza a ocorrência verificada. O popup pendente exibe o aviso de que o relato ainda não foi verificado e não representa uma área confirmada.

O popup de inundação e o popup de risco não ficam abertos ao mesmo tempo. Ao clicar fora das áreas de inundação, o popup é fechado; desligar a camada correspondente também fecha o popup daquela categoria. As camadas de inundação ficam acima do risco do SGB e abaixo dos prédios 3D.

Se o arquivo estiver vazio, a seção mostra `Nenhuma ocorrência de inundação cadastrada.` Erros de carregamento ou de estrutura do arquivo aparecem em mensagem própria. Ocorrências com status desconhecido ou estrutura inválida são ignoradas com aviso no console e nunca entram na camada de verificadas.

### Risco histórico x inundação observada

- `dados/mapa/risco_sgb.geojson` contém os setores de risco alto de inundação do SGB/CPRM de **2018**. É risco histórico, não a mancha de um evento específico. Não copie setores de `dados/mapa/risco_sgb.geojson` para `dados/mapa/inundacoes.geojson` como se fossem áreas observadas.
- `dados/mapa/inundacoes.geojson` deve conter apenas áreas atingidas observadas em um evento, com data, fonte e status. Uma ocorrência `pendente` é um relato ainda não verificado e **não deve aparecer nem ser tratada como área confirmada**. Somente ocorrências com status `verificado`, após revisão, podem ser consideradas confirmadas.

### Propriedades

Cada item de `features` é uma `Feature` GeoJSON com geometria `Polygon` ou `MultiPolygon`. As coordenadas usam `[longitude, latitude]`, os anéis devem ser fechados (primeira e última posição iguais) e a geometria não pode estar vazia.

| Propriedade | Obrigatória | Regra |
|---|---|---|
| `id` | sim | Texto não vazio, único no arquivo |
| `data_evento` | sim | Data do evento, ISO `YYYY-MM-DD` |
| `data_registro` | sim | Data do registro, ISO `YYYY-MM-DD` |
| `fonte_tipo` | sim | `oficial`, `vistoria`, `comunidade` ou `imagem` |
| `fonte` | sim | Origem da informação, texto não vazio, sem dados pessoais |
| `status` | sim | `pendente` ou `verificado` |
| `descricao` | não | Texto quando presente |
| `precisao_m` | não | Número finito maior que zero, em metros |

O validador também rejeita JSON inválido, coordenadas não numéricas ou fora dos limites geográficos, anéis abertos ou com menos de 4 posições e geometrias vazias ou malformadas. Campos extras não são validados.

### Como validar

Na raiz do projeto:

```
python scripts/validar_inundacoes.py
python scripts/validar_inundacoes.py caminho/para/arquivo.geojson
```

Sem argumento, o validador usa `dados/mapa/inundacoes.geojson`. O programa só usa a biblioteca padrão do Python. Ele sai com código `0` quando o arquivo é válido e com código `1` quando encontra erros, mostrando a ocorrência e o problema encontrado.

Testes automatizados:

```
python -m unittest discover -s tests -v
```

### Como cadastrar uma ocorrência

1. Obtenha a geometria da área atingida com uma fonte identificável (órgão oficial, vistoria, registro comunitário ou imagem), sem dados pessoais.
2. Adicione uma `Feature` à lista `features` de `dados/mapa/inundacoes.geojson`, com geometria `Polygon` ou `MultiPolygon` e anéis fechados. Não há exemplo com coordenadas reais neste repositório porque ainda não há ocorrência cadastrada.
3. Preencha todas as propriedades obrigatórias da tabela. Use `"status": "pendente"` enquanto a informação não tiver sido revisada. Preencha `descricao` e `precisao_m` apenas se existirem.
4. Rode o validador e corrija os erros apontados.
5. Só depois de revisar e obter autorização, uma ocorrência `pendente` pode passar para `verificado`. O mapa lê `dados/mapa/inundacoes.geojson` ao carregar: ocorrências `pendente` aparecem como relatos não confirmados e somente `verificado` aparece como área verificada.

O validador confere a estrutura, os tipos, as datas, os limites e a duplicidade. Ele não comprova que a área foi realmente inundada, não detecta todos os problemas de topologia (como autointerseção) e não substitui revisão humana nem autorização.

## Busca de lugares

- Digite parte do nome no campo "Buscar por nome". A lista mostra até 8 resultados, com a categoria de cada um.
- Clique em um resultado, ou aperte Enter para ir ao primeiro.
- Esc limpa o campo.
- A busca ignora maiúsculas e acentos.
- A busca usa `dados/mapa/lugares.json` e os prédios com nome de `dados/mapa/predios_nomes.geojson`; os itens de `dados/mapa/lugares.json` aparecem primeiro.

## Editor de prédios faltantes

O grupo **Prédios faltantes** só aparece com `?editar=1` na URL, por exemplo `http://localhost:8000/?editar=1`. Sem esse parâmetro, o grupo não é exibido. O arquivo `dados/mapa/predios_manuais.geojson`, quando existir, é carregado em qualquer visita, com ou sem `?editar=1`.

1. Clique em **Editar**. Os cliques no mapa passam a marcar cantos do prédio.
2. Marque pelo menos 3 cantos. Use **Desfazer ponto** para remover o último.
3. Clique em **Concluir prédio**. Um formulário pede:
   - **Altura:** metros (`6`) ou andares (`2a` = 2 andares, 3 m cada). Valores entre 0 e 200 m.
   - **Nome:** opcional.
4. **Salvar prédio** adiciona o prédio à lista. **Voltar** (ou Esc, com o foco no formulário) fecha o formulário e mantém os cantos marcados.
5. **Baixar GeoJSON** gera `predios_manuais.geojson`. Coloque o arquivo em `dados/mapa/` e faça commit. O site carrega o arquivo ao abrir a página.

O arquivo baixado inclui os prédios que já estavam nele. Se houver prédios novos ainda não baixados, o navegador pede confirmação antes de fechar a página.

## Lugares (`dados/mapa/lugares.json`)

Lista curada, editável à mão. Cada item tem:

| Campo | Obrigatório | Descrição |
|---|---|---|
| `nome` | sim | Nome usado na busca |
| `lat`, `lon` | sim | Coordenadas em graus decimais |
| `zoom` | não | Zoom ao ir até o lugar (padrão 17,5) |
| `categoria` | sim | Uma das categorias abaixo |
| `rotulo` | não | Texto curto exibido no mapa, no lugar de `nome` |

| Categoria | Aparece no mapa | Aparece na busca |
|---|---|---|
| `publico` | sim | sim |
| `religioso` | sim | sim |
| `transporte` | sim | sim |
| `esporte` | sim | sim |
| `educacao` | sim | sim |
| `saude` | sim | sim |
| `comercio` | sim | sim |
| `combustivel` | sim | sim |
| `mercado` | sim | sim |
| `cidade` | não | sim |

Lugar curado a menos de 60 m de um prédio com nome substitui o nome do prédio no mapa.

Os rótulos de comércio, escolas e praças do estilo base (OpenStreetMap) aparecem a partir do zoom 15. Só aparece o que está cadastrado no OSM.

## Dados e geração

Os arquivos brutos ficam em `dados/brutos/`, que é ignorada pelo Git.

### 1. Prédios (Google Open Buildings e Earth Engine)

1. Rode `earthengine/altura.js` e `earthengine/predios.js` no [Earth Engine](https://code.earthengine.google.com) (conta não comercial). Baixe o raster e os GeoJSON do Drive.
2. Coloque `predios_capivari.geojson` e `predios_rafard.geojson` em `dados/brutos/`. Para os contornos de confiança 0,5 a 0,7, veja o comentário em `predios.js`.
3. Para o complemento Microsoft, rode `earthengine/predios_complemento.js`. Ele compara os contornos do Google (azul) com os da Microsoft (vermelho) e exporta os da Microsoft. Salve o resultado em `dados/fontes/complemento_microsoft.geojson`.

### 2. OpenStreetMap (Overpass Turbo)

No [Overpass Turbo](https://overpass-turbo.eu), exporte prédios e ruas:

```
[out:json][timeout:180];
(way["building"](-23.1480,-47.6828,-22.8254,-47.3622);
 relation["building"](-23.1480,-47.6828,-22.8254,-47.3622););
out body geom;
```

```
[out:json][timeout:180];
way["highway"](-23.1480,-47.6828,-22.8254,-47.3622);
out body geom;
```

Salve como `dados/brutos/export.geojson` (prédios) e `dados/brutos/ruas.geojson` (ruas). Não misture os dois. Se der timeout, divida a caixa em duas: Capivari (longitude -47.6828 a -47.50) e Rafard (-47.50 a -47.3622).

Áreas verdes (parques, bosques e campos):

```
[out:json][timeout:180];
(way["landuse"~"^(forest|grass|meadow|recreation_ground|village_green|greenfield)$"](-23.1480,-47.6828,-22.8254,-47.3622);
 way["leisure"~"^(park|garden|nature_reserve)$"](-23.1480,-47.6828,-22.8254,-47.3622);
 relation["landuse"~"^(forest|grass|meadow|recreation_ground|village_green|greenfield)$"](-23.1480,-47.6828,-22.8254,-47.3622);
 relation["leisure"~"^(park|garden|nature_reserve)$"](-23.1480,-47.6828,-22.8254,-47.3622););
out body geom;
```

Salve como `dados/mapa/areas_verdes.geojson` e gere o PMTiles (passo 4).

### 3. Processar as alturas

```
pip install numpy shapely pyproj tifffile imagecodecs
python scripts/processar_alturas.py --tif dados/fontes/altura_capivari_rafard.tif \
  --out dados/fontes/predios_altura.geojson --osm dados/brutos/export.geojson \
  --ruas dados/brutos/ruas.geojson \
  --ob dados/brutos/predios_capivari.geojson dados/brutos/predios_rafard.geojson \
  --complemento dados/fontes/complemento_microsoft.geojson
```

- `--ob`: contornos do Google. Duplicatas entre os arquivos (prédios que cruzam a linha -47,50) são removidas.
- `--complemento`: contornos da Microsoft. Só entra o que não sobrepõe mais de 30% da área de um prédio já aceito.
- `--correcoes dados/fontes/correcoes_altura.csv`: opcional; aplica alturas corrigidas à mão.
- `--max-altura` (padrão 40) e `--min-restante` (padrão 0,4).

Para acrescentar contornos do Overture Maps (`pip install overturemaps`), baixe com `overturemaps download --bbox=-47.6828,-23.1480,-47.3622,-22.8254 -f geojson --type=building -o dados/brutos/overture_predios.geojson` e passe o arquivo com `--complemento`, junto com o da Microsoft.

### 4. Gerar os arquivos que o site usa

```
python scripts/gerar_nomes.py
tippecanoe -o dados/mapa/predios.pmtiles -l predios -Z13 -z16 -y altura -y fonte -y nome -y tipo --drop-densest-as-needed --force dados/fontes/predios_altura.geojson
tippecanoe -o dados/mapa/areas_verdes.pmtiles -l areas_verdes -Z10 -z15 -y natural -y leisure -y landuse -y name --simplification=10 --drop-densest-as-needed --force dados/mapa/areas_verdes.geojson
tippecanoe -o dados/mapa/rios_area.pmtiles -l rios_area -Z9 -z15 -y largura_m --simplification=5 --force dados/mapa/rios_area.geojson
```

- `scripts/gerar_nomes.py` lê `dados/fontes/predios_altura.geojson` e escreve `dados/mapa/predios_nomes.geojson` (só prédios com nome).
- `tippecanoe` roda no Linux ou no WSL (Windows).
- Sem `dados/mapa/predios.pmtiles`, o site não mostra os prédios.
- O site lê `dados/mapa/areas_verdes.pmtiles` e `dados/mapa/rios_area.pmtiles`. Os GeoJSON correspondentes servem para gerar esses arquivos.

### 5. Limites municipais (IBGE)

```
python scripts/baixar_limites.py
```

O script usa só a biblioteca padrão. Ele baixa a malha de Capivari (3510401) e Rafard (3542107) na API de malhas do IBGE e grava `dados/mapa/limites.geojson`. A qualidade máxima é a primeira tentativa; se ela falhar, o script usa a intermediária. O site lê esse arquivo ao abrir a página e mantém a atribuição ao IBGE.

## Arquivos

| Arquivo | Uso no site | Origem |
|---|---|---|
| `index.html` | Estrutura da página e carregamento de estilos, scripts e bibliotecas | Este repositório |
| `css/estilo.css` | Estilos da interface | Extraído do `index.html` |
| `js/app.js` | Lógica do mapa, camadas, busca, popups e editor | Extraído do `index.html` |
| `js/vias.js` | Camada, lista, aviso e popup das ruas citadas (08/12/2026) | Este repositório |
| `dados/mapa/vias_ocorrencias.geojson` | Geometrias das ruas citadas em 08/12/2026 (OpenStreetMap, ODbL) | `scripts/gerar_vias.py` |
| `dados/mapa/predios.pmtiles` | Prédios com altura (obrigatório) | `tippecanoe` de `dados/fontes/predios_altura.geojson` |
| `dados/mapa/predios_nomes.geojson` | Rótulos dos prédios com nome | `scripts/gerar_nomes.py` |
| `dados/mapa/predios_manuais.geojson` | Prédios feitos no editor; carregado em qualquer visita quando o arquivo existe | Botão "Baixar GeoJSON" |
| `dados/mapa/limites.geojson` | Limites municipais de Capivari e Rafard | `scripts/baixar_limites.py` (malhas do IBGE) |
| `dados/mapa/areas_verdes.pmtiles` | Áreas verdes | `tippecanoe` de `dados/mapa/areas_verdes.geojson` |
| `dados/mapa/areas_verdes.geojson` | Entrada do `tippecanoe` para `areas_verdes.pmtiles` | Overpass |
| `dados/mapa/rios_area.pmtiles` | Rios largos (polígonos) | `tippecanoe` de `dados/mapa/rios_area.geojson` |
| `dados/mapa/rios_area.geojson` | Entrada do `tippecanoe` para `rios_area.pmtiles` | Origem não documentada no repositório |
| `dados/mapa/rios.geojson` | Linhas de rios | Origem não documentada no repositório |
| `dados/mapa/agua_osm.geojson` | Água do OpenStreetMap | Overpass |
| `dados/mapa/lugares.json` | Lugares curados (busca e mapa) | Edição manual |
| `dados/mapa/risco_sgb.geojson` | Setores de risco de inundação (SGB/CPRM, 2018) | SGB/CPRM, setorização de risco |
| `dados/mapa/inundacoes.geojson` | Ocorrências observadas: áreas verificadas e relatos pendentes (inicialmente vazio) | Cadastro validado por `scripts/validar_inundacoes.py` |
| `scripts/validar_inundacoes.py` | Valida `dados/mapa/inundacoes.geojson` | Este repositório |
| `tests/test_validar_inundacoes.py` | Testes do validador | Este repositório |
| `scripts/baixar_limites.py` | Baixa as malhas do IBGE e grava `dados/mapa/limites.geojson` | Este repositório |
| `tests/test_baixar_limites.py` | Testes da leitura da malha, sem rede | Este repositório |
| `dados/fontes/altura_capivari_rafard.tif` | Não usado pelo site; entrada de `scripts/processar_alturas.py` | Earth Engine (`earthengine/altura.js`) |
| `scripts/processar_alturas.py` | Gera `dados/fontes/predios_altura.geojson` | Este repositório |
| `scripts/diagnostico.py` | Resumo de `export.geojson` | Este repositório |
| `dados/fontes/correcoes_altura.csv` | Correções de altura à mão | Edição manual |
| `scripts/gerar_vias.py` | Gera `dados/mapa/vias_ocorrencias.geojson` e `dados/fontes/vias_nao_resolvidas.csv` via Overpass API | Este repositório |
| `dados/fontes/apelidos_vias.csv` | Apelidos de correspondência exata no OSM para `scripts/gerar_vias.py` | Edição manual |
| `dados/fontes/vias_nao_resolvidas.csv` | Itens da lista de 08/12/2026 não resolvidos | `scripts/gerar_vias.py` |
| `tests/test_gerar_vias.py` | Testes de normalização, apelidos e agrupamento de vias | Este repositório |

Os limites municipais vêm de `dados/mapa/limites.geojson`, gerado por `scripts/baixar_limites.py` a partir da API de malhas do IBGE. A atribuição no mapa continua sendo do IBGE.

## Limitações

- A altura vem de um raster de resolução efetiva de 4 m. Validação contra 17 prédios com altura no OSM: erro absoluto médio de 2,4 m. Amostra pequena e enviesada (8 dos 17 são currais).
- Os contornos vêm de detecção por satélite. Prédios colados podem virar um só, alguns podem faltar e há falsos positivos, principalmente na faixa de confiança 0,5 a 0,7.
- Os dados da Microsoft no Earth Engine são de 2022. Loteamentos mais recentes não aparecem nessa fonte.
- A largura das ruas no recorte é uma premissa, não medida.
- A altura máxima de 40 m é um limite arbitrário.
- O relevo e o sombreado começam desligados por padrão para priorizar fluidez (configuração do mapa com `pixelRatio: 1`, `fadeDuration: 0`, `maxPitch: 85` e prédios 3D a partir de `minzoom: 14.5`). Os tiles de terreno usam `maxzoom: 13`.
- O relevo depende de tiles externos e pode falhar.
- Os setores de risco de inundação são dados de 2018 do SGB/CPRM e não representam a enchente de dezembro de 2026. O mapa é informativo e não é sistema de alerta; em emergência, ligue 199.
- `dados/mapa/inundacoes.geojson` começa vazio e o validador verifica apenas a estrutura dos dados. Ainda não há ocorrências observadas revisadas cadastradas. O mapa só exibe o que estiver no arquivo; relatos `pendente` não são áreas confirmadas e o mapa continua informativo, não sendo sistema de alerta.

## Atribuição

- Dados de prédios, ruas, áreas verdes, rios e estilo base: © colaboradores do [OpenStreetMap](https://www.openstreetmap.org/copyright) (ODbL).
- Geometrias das ruas citadas (`dados/mapa/vias_ocorrencias.geojson`): © colaboradores do [OpenStreetMap](https://www.openstreetmap.org/copyright) (ODbL), obtidas via Overpass API. A lista de ocorrências de 08/12/2026 é relato não confirmado, com trecho não informado.
- Contornos e alturas estimadas: Google Open Buildings (contornos v3 e 2.5D Temporal).
- Contornos complementares (quando usados): Microsoft Global ML Building Footprints (ODbL), combinados pela VIDA (Google-Microsoft Open Buildings).
- Estilo e tiles vetoriais: [OpenFreeMap](https://openfreemap.org). Relevo: Terrain Tiles (AWS), base SRTM.
- Limites municipais: IBGE.
- Setores de risco de inundação: SGB/CPRM, setorização de risco, 2018.
- Biblioteca de mapa: [MapLibre GL JS](https://maplibre.org); leitura de PMTiles: [PMTiles](https://github.com/protomaps/PMTiles).

## Licenças

- Código: MIT (`LICENSE`).
- Dados derivados: ODbL 1.0 (`LICENSE-DADOS.md`).
