# Maquete 3D Capivari-Rafard

Mapa 3D no navegador dos municípios de Capivari e Rafard (SP), com prédios extrudados por altura estimada, relevo opcional e dois temas (claro e escuro).

As alturas são **estimativas**, não medições. Veja [Limitações](#limitações).

## Ver o mapa

Publicado em GitHub Pages (ative em *Settings > Pages*): `https://SEU-USUARIO.github.io/maquete-3d-capivari-rafard/`

Localmente, na pasta do projeto:

```
python -m http.server 8000
```

Abra `http://localhost:8000`. Abrir o `index.html` com duplo clique não funciona, porque a página carrega o GeoJSON por `fetch`.

## Como funciona

- **Mapa base:** MapLibre GL JS com o estilo Liberty do OpenFreeMap, recolorido em tons neutros.
- **Limites:** malhas municipais do IBGE (Capivari 3510401, Rafard 3542107), buscadas ao carregar a página.
- **Prédios:** `predios.pmtiles` (vetorial, gerado de `predios_altura.geojson`), com contornos do Google Open Buildings, Microsoft (complemento) e OSM. O navegador carrega só os tiles da área visível. Os rótulos vêm de `predios_nomes.geojson`, só com os prédios nomeados.
- **Altura:** prioridade para `height` do OSM, depois `building:levels` × 3 m, depois a mediana do raster Open Buildings 2.5D Temporal dentro do contorno, depois 3 m. Limitada a 40 m.
- **Ruas:** a parte dos contornos que cai sobre a rua (largura assumida por tipo de via) é recortada ou descartada.
- **Relevo:** Terrain Tiles da AWS (base SRTM), exagero vertical de 1,5×. Botão desligado por padrão.

## Nomes de lugares

- Pontos e rótulos coloridos por categoria aparecem a partir do zoom 14. Fontes: `lugares.json` (lista curada, editável) e os prédios com nome em `predios_altura.geojson`. Lugar curado a menos de 60 m de um prédio com nome substitui o nome do prédio.
- Campos de `lugares.json`: `nome`, `lat`, `lon`, `zoom`, `categoria` (`publico`, `religioso`, `transporte`, `esporte`, `educacao`, `saude`, `comercio`, `combustivel`, `cidade`) e `rotulo` (opcional, texto curto exibido no mapa). Categoria `cidade` só entra no menu, não no mapa.
- Os rótulos de comércio, escolas e praças do estilo base (OpenStreetMap) passam a aparecer a partir do zoom 15. Só aparece o que está cadastrado no OSM.

## Mapear prédios que faltam

- **Editor no site:** botão "Editar". Clique nos cantos do prédio, "Concluir prédio" e informe a altura (`6` = 6 m; `2a` = 2 andares; `6;Nome` para dar nome). "Baixar GeoJSON" gera `predios_manuais.geojson`. Coloque o arquivo na raiz do projeto e faça commit; o site o carrega ao abrir. O arquivo baixado inclui os prédios que já estavam no arquivo.
- **Earth Engine (complemento Microsoft):** rode `earthengine/predios_complemento.js` no [Earth Engine](https://code.earthengine.google.com). Ele compara no satélite os contornos do Google (azul) com os da Microsoft (vermelho) e exporta os da Microsoft para o Drive. Use o arquivo com `--complemento`, como abaixo.
- **Overture Maps (fonte complementar):** junta várias fontes de contornos (OSM e detecções por satélite). Instale `pip install overturemaps` e rode:
  ```
  overturemaps download --bbox=-47.6828,-23.1480,-47.3622,-22.8254 -f geojson --type=building -o dados/brutos/overture_predios.geojson
  ```
  Depois acrescente `--complemento dados/brutos/overture_predios.geojson` ao comando do `processar_alturas.py`. Só entra o que não sobrepõe prédios já aceitos (mais de 30% da área ou centroide dentro).
- **OpenStreetMap:** cadastrar no OSM beneficia outros projetos, mas só chega ao site depois de reexportar e reprocessar os dados.

## Reproduzir os dados

1. Rode `earthengine/altura.js` e `earthengine/predios.js` no [Earth Engine](https://code.earthengine.google.com) (conta não comercial). Baixe o raster e os GeoJSON do Drive.
   Coloque `predios_capivari.geojson` e `predios_rafard.geojson` em `dados/brutos/`. Para os contornos de confiança 0,5 a 0,7, veja o comentário em `predios.js`.
2. No [Overpass Turbo](https://overpass-turbo.eu), exporte os prédios e as ruas do OSM:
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
   Se der timeout, divida a caixa em duas (Capivari: longitude -47.6828 a -47.50; Rafard: -47.50 a -47.3622).
3. Processe:
   ```
   pip install numpy shapely pyproj tifffile imagecodecs
   python processar_alturas.py --tif dados/altura_capivari_rafard.tif \
     --out predios_altura.geojson --osm dados/brutos/export.geojson \
     --ruas dados/brutos/ruas.geojson \
     --ob dados/brutos/predios_capivari.geojson dados/brutos/predios_rafard.geojson \
     --complemento dados/complemento_microsoft.geojson
   ```
   - `--ob`: contornos do Google. Duplicatas entre os arquivos (ex.: prédios que cruzam a linha -47,50) são removidas automaticamente.
   - `--complemento`: contornos da Microsoft (via VIDA). Só entra o que não sobrepõe mais de 30% da área de um prédio já aceito.
   - `--correcoes correcoes_altura.csv`: opcional; aplica as alturas corrigidas à mão.
   - `--max-altura` (padrão 40) e `--min-restante` (padrão 0,4).
4. Gere os arquivos que o site usa:
   ```
   python gerar_nomes.py
   tippecanoe -o predios.pmtiles -l predios -Z13 -z16 -y altura -y fonte -y nome -y tipo --drop-densest-as-needed --force predios_altura.geojson
   ```
   `tippecanoe` roda no Linux ou no WSL (Windows). Sem `predios.pmtiles`, o site não mostra os prédios.

Os arquivos brutos ficam em `dados/brutos/`, ignorada pelo Git.

## Limitações

- A altura vem de um raster de resolução efetiva de 4 m. Validação contra 17 prédios com altura no OSM: erro absoluto médio de 2,4 m. Amostra pequena e enviesada (8 dos 17 são currais).
- Os contornos vêm de detecção por satélite. Prédios colados podem virar um só, alguns podem faltar e há falsos positivos, principalmente na faixa de confiança 0,5 a 0,7.
- A largura das ruas no recorte é uma premissa, não medida.
- A altura máxima de 40 m é um limite arbitrário.
- O relevo depende de tiles externos e pode falhar.

## Atribuição

- Dados de prédios, ruas e estilo base: © colaboradores do [OpenStreetMap](https://www.openstreetmap.org/copyright) (ODbL).
- Contornos e alturas estimadas: Google Open Buildings (contornos v3 e 2.5D Temporal).
- Contornos complementares (quando usados): Microsoft Global ML Building Footprints (ODbL), combinados pela VIDA (Google-Microsoft Open Buildings).
- Estilo e tiles vetoriais: [OpenFreeMap](https://openfreemap.org). Relevo: Terrain Tiles (AWS), base SRTM.
- Limites municipais: IBGE.
- Biblioteca de mapa: [MapLibre GL JS](https://maplibre.org).

## Licenças

- Código: MIT (`LICENSE`).
- Dados derivados: ODbL 1.0 (`LICENSE-DADOS.md`).
