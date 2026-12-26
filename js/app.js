  const modoEditar = new URLSearchParams(location.search).get('editar') === '1';

  function ligarRisco() {
    const chk = document.getElementById('chk-risco');
    if (chk.checked) return;
    chk.checked = true;
    chk.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function ligarInundacao(status) {
    const id = status === 'verificado' ? 'chk-inund-verificadas'
      : status === 'pendente' ? 'chk-inund-pendentes' : null;
    if (!id) return;
    const chk = document.getElementById(id);
    if (!chk || chk.checked) return;
    chk.checked = true;
    chk.dispatchEvent(new Event('change', { bubbles: true }));
  }

  // Centro aproximado de Capivari-SP: [longitude, latitude]
  const CENTRO = [-47.5069, -22.9953];

  // Municípios incluídos (códigos IBGE): Capivari e Rafard
  const MUNICIPIOS = [
    { nome: 'Capivari', codigo: '3510401' },
    { nome: 'Rafard',   codigo: '3542107' }
  ];

  // Retângulo de segurança caso os limites do IBGE não carreguem (aproximado)
  const MARGEM_FALLBACK = 0.14; // graus (~15 km)
  const FALLBACK_BOUNDS = [
    [CENTRO[0] - MARGEM_FALLBACK, CENTRO[1] - MARGEM_FALLBACK],
    [CENTRO[0] + MARGEM_FALLBACK, CENTRO[1] + MARGEM_FALLBACK]
  ];

  const protocoloPmtiles = new pmtiles.Protocol();
  maplibregl.addProtocol('pmtiles', protocoloPmtiles.tile);

  // O mesmo endereço serve para a fonte em memória e para o fallback por Range.
  const ARQUIVO_PREDIOS = 'dados/mapa/predios.pmtiles';
  const telaCarga = document.createElement('div');
  telaCarga.id = 'carregamento-mapa';
  telaCarga.setAttribute('role', 'status');
  telaCarga.setAttribute('aria-live', 'polite');
  telaCarga.style.cssText = 'position:fixed;inset:0;z-index:10000;display:grid;place-items:center;background:var(--papel,#f2f1ed);color:var(--tinta,#1d2326);padding:20px;box-sizing:border-box';
  const caixaCarga = document.createElement('div');
  caixaCarga.style.cssText = 'width:min(320px,100%);text-align:center;font:16px system-ui,sans-serif';
  const textoCarga = document.createElement('p');
  textoCarga.textContent = 'Carregando o mapa…';
  const progressoCarga = document.createElement('progress');
  progressoCarga.max = 100;
  progressoCarga.setAttribute('aria-label', 'Carregamento do mapa');
  progressoCarga.style.cssText = 'width:100%;accent-color:#17555a';
  caixaCarga.append(textoCarga, progressoCarga);
  telaCarga.appendChild(caixaCarga);
  document.body.appendChild(telaCarga);
  function esconderCarga() {
    clearTimeout(limiteTelaCarga);
    telaCarga.remove();
  }
  // Se o mapa base não terminar de carregar, a tela nunca bloqueia a página.
  const limiteTelaCarga = setTimeout(esconderCarga, 30000);

  class FontePrediosMemoria {
    constructor(dados) { this.dados = dados; }
    getKey() { return ARQUIVO_PREDIOS; }
    async getBytes(offset, length) {
      return { data: this.dados.slice(offset, offset + length) };
    }
  }

  async function baixarPrediosEmMemoria() {
    const controle = new AbortController();
    const limite = setTimeout(() => {
      controle.abort();
      esconderCarga();
    }, 15000);
    try {
      const resposta = await fetch(ARQUIVO_PREDIOS, { signal: controle.signal });
      if (!resposta.ok || resposta.status !== 200) throw new Error('HTTP ' + resposta.status);
      const total = Number(resposta.headers.get('Content-Length')) || 0;
      const partes = [];
      let recebido = 0;
      if (resposta.body && resposta.body.getReader) {
        const leitor = resposta.body.getReader();
        while (true) {
          const { done, value } = await leitor.read();
          if (done) break;
          partes.push(value);
          recebido += value.byteLength;
          if (total > 0) {
            const percentual = Math.min(100, Math.floor(recebido * 100 / total));
            progressoCarga.value = percentual;
            textoCarga.textContent = 'Carregando prédios… ' + percentual + '%';
          }
        }
      } else {
        const parte = new Uint8Array(await resposta.arrayBuffer());
        partes.push(parte);
        recebido = parte.byteLength;
      }
      const dados = new Uint8Array(recebido);
      let posicao = 0;
      for (const parte of partes) {
        dados.set(parte, posicao);
        posicao += parte.byteLength;
      }
      const arquivo = new pmtiles.PMTiles(new FontePrediosMemoria(dados.buffer));
      await arquivo.getHeader();
      if (controle.signal.aborted) throw new Error('Tempo esgotado');
      protocoloPmtiles.add(arquivo);
      progressoCarga.value = 100;
      textoCarga.textContent = 'Preparando o mapa…';
      progressoCarga.removeAttribute('value');
    } catch (erro) {
      console.warn('Download dos prédios indisponível. Usando HTTP Range:', erro);
      esconderCarga();
    } finally {
      clearTimeout(limite);
    }
  }
  const prediosPreparados = baixarPrediosEmMemoria();

  const map = new maplibregl.Map({
    container: 'map',
    style: 'https://tiles.openfreemap.org/styles/liberty',
    center: CENTRO,
    zoom: 15.5,
    pitch: 60,
    bearing: -20,
    maxPitch: 85,
    minZoom: 11,
    pixelRatio: 1,
    fadeDuration: 0,
    attributionControl: false,
    hash: true
  });

  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
  // Atribuição antes da escala, para a escala ficar acima dela
  map.addControl(new maplibregl.AttributionControl({
    customAttribution: ['Prédios: Google Open Buildings, Microsoft, OpenStreetMap', 'Limites: IBGE']
  }), 'bottom-right');
  map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right');
  // O MapLibre empilha a legenda acima da escala e da atribuição.
  const legendaAltura = document.getElementById('legenda-altura');
  map.addControl({
    onAdd() {
      legendaAltura.hidden = false;
      return legendaAltura;
    },
    onRemove() { legendaAltura.remove(); }
  }, 'bottom-right');

  // --- Painel recolhível (lembra a escolha; em tela estreita começa recolhido) ---
  (() => {
    const painel = document.querySelector('.painel');
    const btn = document.getElementById('btn-recolher');
    const CHAVE = 'maquete-painel-recolhido';
    function aplicar(recolhido) {
      painel.classList.toggle('recolhido', recolhido);
      btn.textContent = recolhido ? 'Abrir' : 'Recolher';
      btn.setAttribute('aria-expanded', String(!recolhido));
      btn.setAttribute('aria-label', recolhido ? 'Abrir painel de controles' : 'Recolher painel de controles');
    }
    let inicial = window.matchMedia('(max-width: 600px)').matches;
    try {
      const salvo = localStorage.getItem(CHAVE);
      if (salvo !== null) inicial = salvo === '1';
    } catch (err) { console.warn('Preferência do painel não lida:', err); }
    aplicar(inicial);
    btn.addEventListener('click', () => {
      const recolher = !painel.classList.contains('recolhido');
      aplicar(recolher);
      try { localStorage.setItem(CHAVE, recolher ? '1' : '0'); }
      catch (err) { console.warn('Preferência do painel não salva:', err); }
    });
  })();

  // --- Grupos do painel recolhíveis (a legenda de altura fica sempre aberta) ---
  (() => {
    const CHAVE = 'maquete-grupos-abertos';
    // true = aberto por padrão
    const PADRAO = { 'g-risco': true, 'g-inundacoes': true, 'g-vias': true, 'g-camera': false, 'g-camadas': false, 'g-mostrar': false, 'g-lugares': true, 'g-editar': modoEditar };
    document.getElementById('g-editar').closest('.grupo').hidden = !modoEditar;
    const estado = Object.assign({}, PADRAO);
    try { Object.assign(estado, JSON.parse(localStorage.getItem(CHAVE) || '{}')); }
    catch (err) { console.warn('Preferência dos grupos não lida:', err); }

    Object.keys(PADRAO).forEach(idTitulo => {
      const titulo = document.getElementById(idTitulo);
      if (!titulo) return;
      const grupo = titulo.closest('.grupo');
      const corpo = document.createElement('div');
      corpo.className = 'grupo-corpo';
      corpo.id = 'corpo-' + idTitulo.slice(2);
      while (titulo.nextSibling) corpo.appendChild(titulo.nextSibling); // listeners e IDs seguem junto
      grupo.appendChild(corpo);

      const botao = document.createElement('button');
      botao.type = 'button';
      botao.className = 'grupo-toggle';
      botao.setAttribute('aria-controls', corpo.id);
      const texto = document.createElement('span');
      texto.textContent = titulo.textContent;
      const seta = document.createElement('span');
      seta.className = 'seta';
      seta.setAttribute('aria-hidden', 'true');
      botao.append(texto, seta);
      titulo.textContent = '';
      titulo.appendChild(botao);

      function aplicar(aberto) {
        grupo.classList.toggle('fechado', !aberto);
        botao.setAttribute('aria-expanded', String(aberto));
      }
      aplicar(estado[idTitulo] !== false);
      botao.addEventListener('click', () => {
        const aberto = grupo.classList.contains('fechado');
        aplicar(aberto);
        estado[idTitulo] = aberto;
        try { localStorage.setItem(CHAVE, JSON.stringify(estado)); }
        catch (err) { console.warn('Preferência dos grupos não salva:', err); }
      });
    });
  })();

  let limiteBounds = FALLBACK_BOUNDS;

  // Caixa usada para exportar os dados (Earth Engine/Overpass): [oeste, sul, leste, norte]
  const CAIXA_DADOS = [-47.6828, -23.1480, -47.3622, -22.8254];
  function avisoCobertura() {
    const [[w, s], [e, n]] = limiteBounds;
    const f = [];
    if (w < CAIXA_DADOS[0]) f.push('oeste');
    if (s < CAIXA_DADOS[1]) f.push('sul');
    if (e > CAIXA_DADOS[2]) f.push('leste');
    if (n > CAIXA_DADOS[3]) f.push('norte');
    const txt = ' Limite (O, S, L, N): ' + [w, s, e, n].map(v => v.toFixed(4)).join(', ') + '.';
    return f.length ? ' ATENÇÃO: o município passa da área dos dados no lado ' + f.join(', ') + '.' + txt : txt;
  }

  // --- Utilidades do limite ---
  function anelExterno(geom) {
    if (geom.type === 'Polygon') return [geom.coordinates[0]];
    if (geom.type === 'MultiPolygon') return geom.coordinates.map(p => p[0]);
    return [];
  }

  function aneisDoGeojson(geojson) {
    const feat = geojson.type === 'FeatureCollection' ? geojson.features[0] : geojson;
    const geom = feat.geometry || feat;
    return anelExterno(geom);
  }

  // dados/mapa/limites.geojson: uma feature por município (codigo 3510401 e 3542107)
  function municipiosDoLimite(geojson) {
    const features = geojson && geojson.type === 'FeatureCollection' ? geojson.features : [geojson];
    const carregados = [];
    (features || []).forEach(feat => {
      if (!feat) return;
      const props = feat.properties || {};
      const codigo = String(props.codigo || props.codarea || '');
      const conhecido = MUNICIPIOS.find(m => m.codigo === codigo);
      const aneis = aneisDoGeojson(feat).filter(anel => Array.isArray(anel) && anel.length);
      if (!aneis.length) return;
      carregados.push({
        nome: conhecido ? conhecido.nome : (props.nome || codigo || 'município'),
        codigo: codigo,
        aneis: aneis
      });
    });
    return carregados;
  }

  function calcularBounds(aneis) {
    let w = 180, s = 90, e = -180, n = -90;
    aneis.flat().forEach(([x, y]) => {
      if (x < w) w = x; if (x > e) e = x;
      if (y < s) s = y; if (y > n) n = y;
    });
    return [[w, s], [e, n]];
  }

  function aplicarLimites(aneis) {
    limiteBounds = calcularBounds(aneis);
    const PAD = 0.02;
    map.setMaxBounds([
      [limiteBounds[0][0] - PAD, limiteBounds[0][1] - PAD],
      [limiteBounds[1][0] + PAD, limiteBounds[1][1] + PAD]
    ]);

    // Máscara: mundo inteiro com "buracos" no formato dos municípios
    const mundo = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]];
    map.addSource('limite-mascara', {
      type: 'geojson',
      data: { type: 'Feature', properties: {},
              geometry: { type: 'Polygon', coordinates: [mundo, ...aneis] } }
    });
    map.addSource('limite-linha', {
      type: 'geojson',
      data: { type: 'Feature', properties: {},
              geometry: { type: 'MultiLineString', coordinates: aneis } }
    });

    // Camadas antes dos rótulos, para os nomes continuarem legíveis
    const primeiroRotulo = map.getStyle().layers.find(l => l.type === 'symbol');
    const antes = primeiroRotulo ? primeiroRotulo.id : undefined;
    map.addLayer({
      id: 'limite-mascara', type: 'fill', source: 'limite-mascara',
      paint: { 'fill-color': '#1b2733', 'fill-opacity': 0.55 }
    }, antes);
    map.addLayer({
      id: 'limite-linha', type: 'line', source: 'limite-linha',
      paint: { 'line-color': '#17555a', 'line-width': 2 }
    }, antes);
  }

  // --- Prédios com uso identificado: cor própria, sobre a escala de altura ---
  // Regras pelo tipo do OSM (propriedade "tipo") e por palavras no nome do prédio.
  // Não há hospital identificado nos dados atuais: "saude" pega UBS, clínica e farmácia.
  const CATEGORIAS_PREDIO = [
    { id: 'religioso', rotulo: 'Igreja, capela e congregação', claro: '#7e57c2', escuro: '#b39ddb',
      tipos: ['church', 'chapel'], nomes: ['igreja', 'capela', 'paróquia', 'paroquia', 'santuário', 'congregação', 'templo', 'catedral'] },
    { id: 'mercado', rotulo: 'Mercado e supermercado', claro: '#c2185b', escuro: '#f48fb1',
      tipos: ['supermarket'], nomes: ['mercado', 'supermercado', 'atacad', 'assaí', 'assai', 'carrefour', 'hortifruti', 'sacolão'] },
    { id: 'esporte', rotulo: 'Estádio, ginásio e quadra', claro: '#7cb342', escuro: '#c5e1a5',
      tipos: ['stadium', 'sports_hall'], nomes: ['estádio', 'estadio', 'ginásio', 'ginasio', 'quadra', 'arena'] },
    { id: 'publico', rotulo: 'Lugares importantes', claro: '#1a73e8', escuro: '#90caf9',
      tipos: ['public', 'civic'], nomes: ['prefeitura', 'câmara', 'camara', 'delegacia', 'fórum', 'forum', 'praça', 'parque', 'casarão', 'centro cultural', 'museu', 'letreiro'] },
    { id: 'saude', rotulo: 'Saúde (UBS, clínica, farmácia)', claro: '#d93025', escuro: '#ef9a9a',
      tipos: [], nomes: ['hospital', 'ubs', 'clínica', 'clinica', 'farmácia', 'farmacia'] },
    { id: 'educacao', rotulo: 'Escola e creche', claro: '#188038', escuro: '#81c784',
      tipos: ['school'], nomes: ['escola', 'colégio', 'colegio', 'creche'] },
    { id: 'transporte', rotulo: 'Estação', claro: '#00897b', escuro: '#80cbc4',
      tipos: ['train_station'], nomes: ['estação', 'estacao'] },
    { id: 'combustivel', rotulo: 'Posto de combustível', claro: '#e8710a', escuro: '#ffb74d',
      tipos: [], nomes: ['posto'] }
  ];

  // Condição de filtro de uma categoria (tipo do OSM ou palavra no nome)
  function condicaoCategoria(c) {
    const condicoes = [];
    if (c.tipos.length) condicoes.push(['in', ['get', 'tipo'], ['literal', c.tipos]]);
    c.nomes.forEach(palavra => condicoes.push(
      ['>=', ['index-of', palavra, ['downcase', ['to-string', ['coalesce', ['get', 'nome'], '']]]], 0]));
    return condicoes.length > 1 ? ['any', ...condicoes] : condicoes[0];
  }
  // Cor por categoria, sem fallback de altura (usada só nos prédios em realce)
  function corCategorias(ehClaro) {
    const casos = [];
    CATEGORIAS_PREDIO.forEach(c => casos.push(condicaoCategoria(c), ehClaro ? c.claro : c.escuro));
    return ['case', ...casos, '#000000'];
  }

  // Expressão de cor: categoria primeiro; prédios sem categoria usam a escala de altura (T.predios)
  function corPredios(T, ehClaro) {
    const casos = [];
    CATEGORIAS_PREDIO.forEach(c => {
      const condicoes = [];
      if (c.tipos.length) condicoes.push(['in', ['get', 'tipo'], ['literal', c.tipos]]);
      c.nomes.forEach(palavra => condicoes.push(
        ['>=', ['index-of', palavra, ['downcase', ['to-string', ['coalesce', ['get', 'nome'], '']]]], 0]));
      casos.push(condicoes.length > 1 ? ['any', ...condicoes] : condicoes[0], ehClaro ? c.claro : c.escuro);
    });
    return ['case', ...casos, T.predios];
  }

  // --- Lugares (rótulos estilo Google Maps) ---
  const COR_CATEGORIA = ['match', ['get', 'categoria'],
    'publico',      '#1a73e8',
    'mercado',      '#c2185b',
    'religioso',    '#7e57c2',
    'transporte',   '#00897b',
    'combustivel',  '#e8710a',
    'comercio',     '#e8710a',
    'saude',        '#d93025',
    'educacao',     '#188038',
    'esporte',      '#7cb342',
    '#5f6368'];

  // Cor dos lugares por tema. Escuro: reaproveita as cores `escuro` de CATEGORIAS_PREDIO.
  function corLugares(ehClaro) {
    if (ehClaro) return COR_CATEGORIA;
    const pares = [];
    CATEGORIAS_PREDIO.forEach(c => pares.push(c.id, c.escuro));
    pares.push('comercio', '#ffb74d');
    return ['match', ['get', 'categoria'], ...pares, '#bdc1c6'];
  }

  function distM(a, b) { // aproximação plana, suficiente para distâncias curtas
    const kx = 111320 * Math.cos(a[1] * Math.PI / 180), ky = 110574;
    return Math.hypot((a[0] - b[0]) * kx, (a[1] - b[1]) * ky);
  }
  function centroDoPoligono(geom) {
    const anel = geom.type === 'Polygon' ? geom.coordinates[0] : geom.coordinates[0][0];
    let w = 180, s = 90, e = -180, n = -90;
    anel.forEach(([x, y]) => { if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y; });
    return [(w + e) / 2, (s + n) / 2];
  }
  function categoriaDoPredio(nome, tipo) {
    if (tipo === 'church' || tipo === 'chapel') return 'religioso';
    if (tipo === 'public') return 'publico';
    if (tipo === 'school') return 'educacao';
    if (tipo === 'train_station') return 'transporte';
    if (tipo === 'stadium') return 'esporte';
    const n = nome.toLowerCase();
    if (/igreja|capela|congrega|paróquia|paroquia/.test(n)) return 'religioso';
    if (/prefeitura|câmara|camara|camâra|delegacia|palácio|palacio|ubs|núcleo|nucleo/.test(n)) return 'publico';
    if (/estação|estacao|pedágio|pedagio/.test(n)) return 'transporte';
    if (/posto|shell/.test(n)) return 'combustivel';
    if (/escola|colégio|colegio|creche/.test(n)) return 'educacao';
    if (/clínica|clinica|hospital|farmácia|farmacia/.test(n)) return 'saude';
    return 'comercio';
  }

  // Une dados/mapa/lugares.json (curados) com os nomes dos prédios do GeoJSON e desenha pontos + rótulos
  function montarLugares(curados, predios) {
    const feats = [];
    const fixos = [];
    const busca = curados.slice();
    curados.filter(l => l.categoria !== 'cidade').forEach(l => {
      feats.push({ type: 'Feature',
        properties: { nome: l.rotulo || l.nome, categoria: l.categoria || 'outro', prioridade: 0 },
        geometry: { type: 'Point', coordinates: [l.lon, l.lat] } });
      fixos.push({ c: [l.lon, l.lat], nome: null });
    });
    if (predios) {
      predios.features.forEach(f => {
        const p = f.properties;
        if (!p.nome || p.nome === 'null') return;
        const c = centroDoPoligono(f.geometry);
        const categoria = categoriaDoPredio(p.nome, p.tipo);
        const nomeBusca = semAcento(p.nome);
        if (!busca.some(x => semAcento(x.nome) === nomeBusca && distM([x.lon, x.lat], c) < 60)) {
          busca.push({ nome: p.nome, lat: c[1], lon: c[0], categoria });
        }
        // evita duplicar o lugar curado ou o mesmo nome em polígonos vizinhos
        if (fixos.some(x => distM(x.c, c) < 60 && (x.nome === null || x.nome === p.nome))) return;
        fixos.push({ c, nome: p.nome });
        feats.push({ type: 'Feature',
          properties: { nome: p.nome, categoria, prioridade: 1 },
          geometry: { type: 'Point', coordinates: c } });
      });
    }
    if (!feats.length) return busca;

    map.addSource('lugares', { type: 'geojson', data: { type: 'FeatureCollection', features: feats } });
    const primeiroSimbolo = map.getStyle().layers.find(l => l.type === 'symbol');
    map.addLayer({
      id: 'lugares-ponto', type: 'circle', source: 'lugares', minzoom: 14,
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 14, 3, 18, 6],
        'circle-color': COR_CATEGORIA,
        'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.5,
        'circle-opacity': ['step', ['zoom'], ['case', ['==', ['get', 'prioridade'], 0], 1, 0], 16, 1],
        'circle-stroke-opacity': ['step', ['zoom'], ['case', ['==', ['get', 'prioridade'], 0], 1, 0], 16, 1]
      }
    }, primeiroSimbolo ? primeiroSimbolo.id : undefined);
    // Rótulos no topo: têm prioridade de colisão sobre os rótulos do estilo base
    map.addLayer({
      id: 'lugares-rotulo', type: 'symbol', source: 'lugares', minzoom: 14,
      layout: {
        'text-field': ['get', 'nome'],
        'text-font': ['Noto Sans Bold'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 14, 11, 18, 14],
        'text-anchor': 'left', 'text-offset': [0.9, 0], 'text-max-width': 12,
        'text-padding': 4,
        'text-optional': true,
        // menor = colocado primeiro: curado antes de prédio; dentro disso, saúde e público antes
        'symbol-sort-key': ['+', ['*', ['get', 'prioridade'], 10],
          ['match', ['get', 'categoria'], 'saude', 0, 'publico', 1, 'religioso', 2, 'educacao', 3,
            'transporte', 4, 'mercado', 5, 'combustivel', 6, 'esporte', 7, 'comercio', 8, 9]]
      },
      paint: { 'text-color': COR_CATEGORIA, 'text-halo-color': '#ffffff', 'text-halo-width': 1.8 }
    });
    ['lugares-ponto', 'lugares-rotulo'].forEach(id => {
      map.on('mouseenter', id, () => map.getCanvas().style.cursor = 'pointer');
      map.on('mouseleave', id, () => map.getCanvas().style.cursor = '');
      map.on('click', id, (e) => {
        document.getElementById('info').textContent = e.features[0].properties.nome;
      });
    });
    return busca;
  }

  // --- Editor de prédios faltantes ---
  // Prédios desenhados aqui vão para dados/mapa/predios_manuais.geojson (carregado ao abrir a página).
  let editando = false;
  let rascunho = [];                 // vértices do prédio em desenho
  let manuais = [];                  // features já concluídas (arquivo + novas)
  let novosNaoSalvos = 0;

  const vazio = () => ({ type: 'FeatureCollection', features: [] });
  function desenharRascunho() {
    const src = map.getSource('rascunho');
    if (!src) return;
    const f = [];
    if (rascunho.length >= 2) f.push({ type: 'Feature', properties: {},
      geometry: { type: 'LineString', coordinates: rascunho.concat(rascunho.length >= 3 ? [rascunho[0]] : []) } });
    rascunho.forEach(c => f.push({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: c } }));
    src.setData({ type: 'FeatureCollection', features: f });
  }
  function atualizarManuais() {
    const src = map.getSource('manuais');
    if (src) src.setData({ type: 'FeatureCollection', features: manuais });
    document.getElementById('ed-status').textContent =
      manuais.length + ' prédio(s) manual(is)' + (novosNaoSalvos ? ' | ' + novosNaoSalvos + ' novo(s) ainda não baixado(s)' : '');
  }
  function lerAltura(txt) {
    // "8" = 8 metros; "2a" = 2 andares (x 3 m)
    const m = String(txt).trim().toLowerCase().replace(',', '.').match(/^(\d+(?:\.\d+)?)\s*(a|andares?)?$/);
    if (!m) return null;
    const v = parseFloat(m[1]) * (m[2] ? 3 : 1);
    return v > 0 && v <= 200 ? Math.round(v * 10) / 10 : null;
  }
  // Formulário de altura e nome (substitui alert/prompt)
  let formAberto = false;
  function mostrarAviso(txt) {
    document.getElementById('ed-aviso').textContent = txt || '';
  }
  function setFormAberto(aberto) {
    formAberto = aberto;
    document.getElementById('ed-instrucao').style.display = aberto ? 'none' : '';
    document.getElementById('ed-acoes').style.display = aberto ? 'none' : '';
    document.getElementById('ed-form').style.display = aberto ? 'block' : 'none';
    mostrarAviso('');
  }
  function abrirFormPredio() {
    if (rascunho.length < 3) { mostrarAviso('Marque pelo menos 3 cantos.'); return; }
    setFormAberto(true);
    const alt = document.getElementById('ed-altura');
    alt.value = '5';
    document.getElementById('ed-nome').value = '';
    alt.focus();
    alt.select();
  }
  function fecharFormPredio() {
    setFormAberto(false);
  }
  function salvarPredio(ev) {
    ev.preventDefault();
    const alt = document.getElementById('ed-altura');
    const altura = lerAltura(alt.value);
    if (altura === null) {
      mostrarAviso('Altura inválida. Use um número (ex.: 6) ou número seguido de "a" para andares (ex.: 2a).');
      alt.focus();
      return;
    }
    const nome = document.getElementById('ed-nome').value.trim();
    const props = { altura, fonte: 'manual' };
    if (nome) props.nome = nome;
    manuais.push({ type: 'Feature', properties: props,
      geometry: { type: 'Polygon', coordinates: [rascunho.concat([rascunho[0]])] } });
    novosNaoSalvos++;
    rascunho = [];
    desenharRascunho();
    atualizarManuais();
    setFormAberto(false);
  }
  function baixarManuais() {
    const blob = new Blob([JSON.stringify({ type: 'FeatureCollection', features: manuais })],
      { type: 'application/geo+json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'predios_manuais.geojson';
    a.click();
    URL.revokeObjectURL(a.href);
    novosNaoSalvos = 0;
    atualizarManuais();
  }
  window.addEventListener('beforeunload', (e) => {
    if (novosNaoSalvos) { e.preventDefault(); e.returnValue = ''; }
  });

  // --- Carregamento ---
  let lugaresCurados = [];

  const ROTULO_CATEGORIA = {
    publico: 'Público', mercado: 'Mercado', religioso: 'Religioso', transporte: 'Transporte',
    combustivel: 'Combustível', comercio: 'Comércio', saude: 'Saúde', educacao: 'Educação',
    esporte: 'Esporte', cidade: 'Cidade'
  };
  const semAcento = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

  // Busca por nome: filtra dados/mapa/lugares.json enquanto digita; Enter vai ao primeiro resultado
  function iniciarBuscaLugares(lugares) {
    const campo = document.getElementById('busca-lugar');
    const lista = document.getElementById('lista-lugares');
    const vazio = document.getElementById('busca-vazia');
    campo.disabled = false;

    function irPara(l) {
      girando = false;
      map.flyTo({ center: [l.lon, l.lat], zoom: l.zoom || 17.5, pitch: 60, bearing: -20, duration: 1800 });
      campo.value = '';
      atualizar();
      campo.blur();
    }
    function atualizar() {
      const q = semAcento(campo.value);
      lista.textContent = '';
      vazio.hidden = true;
      if (!q) { lista.hidden = true; return; }
      const achados = lugares.filter(l => semAcento(l.nome).includes(q)).slice(0, 8);
      if (!achados.length) { lista.hidden = true; vazio.hidden = false; return; }
      achados.forEach(l => {
        const li = document.createElement('li');
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = l.nome;
        const cat = document.createElement('span');
        cat.className = 'cat';
        cat.textContent = ROTULO_CATEGORIA[l.categoria] || 'Outro';
        b.appendChild(cat);
        b.addEventListener('click', () => irPara(l));
        li.appendChild(b);
        lista.appendChild(li);
      });
      lista.hidden = false;
      lista.scrollIntoView({ block: 'nearest' });
    }
    campo.addEventListener('input', atualizar);
    campo.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const primeiro = lista.querySelector('button');
        if (primeiro) primeiro.click();
      } else if (e.key === 'Escape') {
        campo.value = '';
        atualizar();
      }
    });
  }
  map.on('load', async () => {
    const status = document.getElementById('status');
    // Os arquivos locais começam juntos; as camadas entram na mesma ordem de antes.
    const pedidos = {
      lugares: fetch('dados/mapa/lugares.json'),
      limites: fetch('dados/mapa/limites.geojson'),
      rios: fetch('dados/mapa/rios.geojson'),
      agua: fetch('dados/mapa/agua_osm.geojson'),
      risco: fetch('dados/mapa/risco_sgb.geojson'),
      nomes: fetch('dados/mapa/predios_nomes.geojson'),
      manuais: fetch('dados/mapa/predios_manuais.geojson'),
      inundacoes: fetch('dados/mapa/inundacoes.geojson')
    };
    // Uma requisição pode falhar antes de chegar ao seu bloco de tratamento.
    Object.values(pedidos).forEach(pedido => pedido.catch(() => {}));

    // Lugares: lista editável em dados/mapa/lugares.json
    try {
      const rl = await pedidos.lugares;
      if (!rl.ok) throw new Error('HTTP ' + rl.status);
      const lugares = await rl.json();
      lugaresCurados = lugares;
    } catch (err) {
      console.error('Falha ao carregar dados/mapa/lugares.json:', err);
    }

    // POIs do estilo base (comércio, escolas, praças etc.): mostrar a partir de zoom 15
    map.getStyle().layers.filter(l => l['source-layer'] === 'poi').forEach(l => {
      map.setLayerZoomRange(l.id, Math.min(l.minzoom ?? 0, 15), l.maxzoom ?? 24);
      // parada de ônibus e estacionamento: ícones grandes, sem função aqui (a Rodoviária vem de dados/mapa/lugares.json)
      try {
        const semRuido = v => ['case',
          ['any', ['==', ['get', 'subclass'], 'bus_stop'], ['==', ['get', 'class'], 'parking']], 0, v];
        map.setPaintProperty(l.id, 'icon-opacity', semRuido(1));
        map.setPaintProperty(l.id, 'text-opacity', semRuido(1));
      } catch (err) { console.error('Falha ao ocultar ponto de ônibus e estacionamento em', l.id, err); }
    });

    // Nomes de rua e escudos de rodovia (BR-478): menos ruído na vista inclinada
    map.getStyle().layers
      .filter(l => l.type === 'symbol' && l['source-layer'] === 'transportation_name')
      .forEach(l => {
        try {
          if (/shield/i.test(l.id) || (l.layout || {})['icon-image']) {
            map.setLayoutProperty(l.id, 'symbol-spacing', 600);
          } else {
            map.setLayerZoomRange(l.id, Math.max(l.minzoom ?? 0, 16), l.maxzoom ?? 24);
          }
        } catch (err) { console.error('Falha ao ajustar rótulo de via', l.id, err); }
      });

    // Relevo (Terrarium, AWS Terrain Tiles) + sombreado + luz
    const EXAGERO = 1; // escala real
    map.addSource('dem', {
      type: 'raster-dem', encoding: 'terrarium', tileSize: 256, maxzoom: 13,
      tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
      attribution: 'Terrain Tiles (AWS), base SRTM'
    });
    const rot = map.getStyle().layers.find(l => l.type === 'symbol');
    map.addLayer({ id: 'sombreado', type: 'hillshade', source: 'dem',
      layout: { visibility: 'none' },
      paint: { 'hillshade-exaggeration': 0.4 } }, rot ? rot.id : undefined);
    const chkRelevo = document.getElementById('chk-relevo');
    // Só esta chave registra uma escolha explícita. O padrão antigo não conta.
    const CHAVE_RELEVO = 'maquete-relevo-escolha';
    let relevo = true;
    try { relevo = localStorage.getItem(CHAVE_RELEVO) !== 'desligado'; }
    catch (erro) { console.warn('Preferência de relevo não lida:', erro); }
    function aplicarRelevo() {
      map.setTerrain(relevo ? { source: 'dem', exaggeration: EXAGERO } : null);
      chkRelevo.checked = relevo;
    }
    aplicarRelevo();
    map.on('error', evento => {
      if (evento.sourceId !== 'dem' || !relevo) return;
      console.warn('Relevo indisponível. Abrindo o mapa sem relevo:', evento.error);
      relevo = false;
      aplicarRelevo();
      esconderCarga();
    });
    chkRelevo.addEventListener('change', () => {
      relevo = chkRelevo.checked;
      aplicarRelevo();
      try { localStorage.setItem(CHAVE_RELEVO, relevo ? 'ligado' : 'desligado'); }
      catch (erro) { console.warn('Preferência de relevo não salva:', erro); }
    });

    let ok = [];
    try {
      const respLimites = await pedidos.limites;
      if (!respLimites.ok) throw new Error('HTTP ' + respLimites.status);
      const porCodigo = new Map(municipiosDoLimite(await respLimites.json()).map(m => [m.codigo, m]));
      ok = MUNICIPIOS.map(m => porCodigo.get(m.codigo)).filter(Boolean);
      MUNICIPIOS.filter(m => !porCodigo.has(m.codigo)).forEach(m => {
        console.error('Falha ao carregar limite:', m.nome + ' (' + m.codigo + ') ausente em dados/mapa/limites.geojson');
      });
    } catch (err) {
      console.error('Falha ao carregar limite:', err);
    }

    if (ok.length) {
      aplicarLimites(ok.flatMap(m => m.aneis));
      const nomes = ok.map(m => m.nome).join(' e ');
      status.textContent = ok.length === MUNICIPIOS.length
        ? 'Limites do IBGE aplicados: ' + nomes + '.' + avisoCobertura()
        : 'Atenção: só carregou o limite de ' + nomes + '. Veja o console (F12).' + avisoCobertura();
    } else {
      map.setMaxBounds(FALLBACK_BOUNDS);
      status.textContent = 'Limites do IBGE indisponíveis. Usando retângulo aproximado.';
    }

    // Rios: córregos como linha (largura mínima de 2 px); rios e canais como área com largura real em metros
    // MapLibre usa tiles de 512 px: px por metro = 2^z / (78271.5 * cos(lat))
    const RESOLUCAO_Z0 = 78271.5 * Math.cos(-23.0 * Math.PI / 180);
    function larguraReal(metros, minimo) {
      const stops = [];
      [9, 11, 13, 14, 15, 16, 17, 18].forEach(z => {
        stops.push(z, Math.max(minimo, metros * Math.pow(2, z) / RESOLUCAO_Z0));
      });
      return ['interpolate', ['linear'], ['zoom'], ...stops];
    }
    // Suaviza o traçado dos córregos (Chaikin), sem mudar os pontos extremos
    function suavizar(coords, rodadas) {
      let c = coords;
      for (let r = 0; r < rodadas; r++) {
        const out = [c[0]];
        for (let i = 0; i < c.length - 1; i++) {
          const [x0, y0] = c[i], [x1, y1] = c[i + 1];
          out.push([0.75 * x0 + 0.25 * x1, 0.75 * y0 + 0.25 * y1],
                   [0.25 * x0 + 0.75 * x1, 0.25 * y0 + 0.75 * y1]);
        }
        out.push(c[c.length - 1]);
        c = out;
      }
      return c;
    }
    try {
      const rr = await pedidos.rios;
      if (rr.ok) {
        const dados = await rr.json();
        dados.features.forEach(f => {
          if (f.geometry && f.geometry.type === 'LineString') {
            f.geometry.coordinates = suavizar(f.geometry.coordinates, 2);
          }
        });
        map.addSource('rios', { type: 'geojson', data: dados });
        const rioBase = map.getStyle().layers.find(l => l.type === 'symbol');
        map.addLayer({
          id: 'rios-corrego', type: 'line', source: 'rios', minzoom: 9,
          filter: ['in', ['get', 'waterway'], ['literal', ['stream', 'ditch', 'drain']]],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#6fa3c9', 'line-width': larguraReal(3, 3) }
        }, rioBase ? rioBase.id : undefined);
      }
    } catch (err) {
      console.error('Falha ao carregar dados/mapa/rios.geojson:', err);
    }
    // Rios largos (polígonos) em dados/mapa/rios_area.pmtiles
    try {
      map.addSource('rios-area', { type: 'vector', url: 'pmtiles://dados/mapa/rios_area.pmtiles' });
      const rioBase = map.getStyle().layers.find(l => l.type === 'symbol');
      map.addLayer({
        id: 'rios-area', type: 'fill', source: 'rios-area', 'source-layer': 'rios_area', minzoom: 9,
        paint: { 'fill-color': '#6fa3c9', 'fill-opacity': 0.95 }
      }, rioBase ? rioBase.id : undefined);
    } catch (err) {
      console.error('Falha ao carregar rios_area:', err);
    }

    // Lagos, açudes e represas (OSM, natural=water): contorno real da água
    try {
      const ro = await pedidos.agua;
      if (ro.ok) {
        map.addSource('agua-osm', { type: 'geojson', data: await ro.json() });
        const rioBase = map.getStyle().layers.find(l => l.type === 'symbol');
        map.addLayer({
          id: 'agua-osm', type: 'fill', source: 'agua-osm', minzoom: 9,
          paint: { 'fill-color': '#6fa3c9', 'fill-opacity': 0.95 }
        }, rioBase ? rioBase.id : undefined);
      }
    } catch (err) {
      console.error('Falha ao carregar dados/mapa/agua_osm.geojson:', err);
    }

    // Áreas verdes (OSM: parques, bosques, campos) em dados/mapa/areas_verdes.pmtiles
    try {
      map.addSource('areas-verdes', { type: 'vector', url: 'pmtiles://dados/mapa/areas_verdes.pmtiles' });
      // Abaixo dos rios: insere antes da primeira camada de água já criada
      const antesAgua = ['rios-corrego', 'rios-area', 'agua-osm'].find(id => map.getLayer(id));
      const antesSimbolo = antesAgua || (map.getStyle().layers.find(l => l.type === 'symbol') || {}).id;
      map.addLayer({
        id: 'areas-verdes', type: 'fill', source: 'areas-verdes', 'source-layer': 'areas_verdes',
        paint: { 'fill-color': '#cfdcc4', 'fill-opacity': 0.9 }
      }, antesSimbolo);
    } catch (err) {
      console.warn('Áreas verdes não carregadas:', err);
    }

    // Setores de risco de inundação (SGB/CPRM, 2018), abaixo dos prédios 3D
    let popupRisco = null;
    let popupInundacao = null;
    let popupInundacaoStatus = null;
    let fecharPopupVias = null;
    function aneisRisco(geom) {
      if (!geom) return [];
      if (geom.type === 'Polygon') return geom.coordinates;
      if (geom.type === 'MultiPolygon') return geom.coordinates.flat();
      return [];
    }
    function boundsRisco(feature) {
      let oeste = Infinity, sul = Infinity, leste = -Infinity, norte = -Infinity;
      aneisRisco(feature.geometry).forEach(anel => anel.forEach(([x, y]) => {
        if (x < oeste) oeste = x;
        if (x > leste) leste = x;
        if (y < sul) sul = y;
        if (y > norte) norte = y;
      }));
      return isFinite(oeste) ? [[oeste, sul], [leste, norte]] : null;
    }
    function boundsVariosRisco(features) {
      let resultado = null;
      features.forEach(feature => {
        const b = boundsRisco(feature);
        if (!b) return;
        if (!resultado) resultado = [[b[0][0], b[0][1]], [b[1][0], b[1][1]]];
        else {
          resultado[0][0] = Math.min(resultado[0][0], b[0][0]);
          resultado[0][1] = Math.min(resultado[0][1], b[0][1]);
          resultado[1][0] = Math.max(resultado[1][0], b[1][0]);
          resultado[1][1] = Math.max(resultado[1][1], b[1][1]);
        }
      });
      return resultado;
    }
    function centroideRisco(feature) {
      const aneis = aneisRisco(feature.geometry);
      if (!aneis.length || !aneis[0].length) return null;
      const anel = aneis[0];
      let dobroArea = 0, cx = 0, cy = 0;
      for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
        const [x0, y0] = anel[j], [x1, y1] = anel[i];
        const cross = x0 * y1 - x1 * y0;
        dobroArea += cross;
        cx += (x0 + x1) * cross;
        cy += (y0 + y1) * cross;
      }
      if (Math.abs(dobroArea) > 1e-14) return [cx / (3 * dobroArea), cy / (3 * dobroArea)];
      let sx = 0, sy = 0;
      anel.forEach(([x, y]) => { sx += x; sy += y; });
      return [sx / anel.length, sy / anel.length];
    }
    function textoInfoRisco(p) {
      return 'Risco de inundação (estimativa de 2018): ' + p.local +
        ' | Edificações: ' + p.edificacoes + ' | Pessoas: ' + p.pessoas;
    }
    function abrirPopupRisco(props, lngLat) {
      if (!popupRisco) return;
      if (popupInundacao) {
        popupInundacao.remove();
        popupInundacaoStatus = null;
      }
      if (fecharPopupVias) fecharPopupVias();
      const div = document.createElement('div');
      div.className = 'popup-risco-conteudo';
      const titulo = document.createElement('strong');
      titulo.textContent = props.local || 'Setor de risco';
      div.appendChild(titulo);
      const edificacoes = document.createElement('div');
      edificacoes.textContent = 'Edificações: ' + props.edificacoes + ' (estimativa de 2018)';
      div.appendChild(edificacoes);
      const pessoas = document.createElement('div');
      pessoas.textContent = 'Pessoas: ' + props.pessoas + ' (estimativa de 2018)';
      div.appendChild(pessoas);
      const fonte = document.createElement('div');
      fonte.textContent = 'Fonte: SGB, 2018. Não indica enchente atual.';
      div.appendChild(fonte);
      popupRisco.setLngLat(lngLat).setDOMContent(div).addTo(map);
    }
    function paddingRisco() {
      if (window.matchMedia('(max-width: 600px)').matches) {
        return { top: 110, bottom: 50, left: 24, right: 24 };
      }
      return { top: 48, bottom: 48, left: 340, right: 48 };
    }
    function irParaSetor(feature) {
      ligarRisco();
      girando = false;
      if (window.matchMedia('(max-width: 600px)').matches) {
        const painel = document.querySelector('.painel');
        if (!painel.classList.contains('recolhido')) document.getElementById('btn-recolher').click();
      }
      const bounds = boundsRisco(feature);
      if (bounds) {
        map.fitBounds(bounds, {
          padding: paddingRisco(), maxZoom: 17.5,
          pitch: 35, bearing: -20, duration: 1200
        });
      }
      const props = feature.properties || {};
      const centro = centroideRisco(feature);
      if (centro) abrirPopupRisco(props, centro);
      document.getElementById('info').textContent = textoInfoRisco(props);
    }
    function montarListaRisco(features) {
      const lista = document.getElementById('lista-risco');
      lista.textContent = '';
      features.forEach(feature => {
        const props = feature.properties || {};
        const li = document.createElement('li');
        const botao = document.createElement('button');
        botao.type = 'button';
        botao.textContent = props.local || props.setor || 'Setor de risco';
        botao.addEventListener('click', () => irParaSetor(feature));
        li.appendChild(botao);
        lista.appendChild(li);
      });
      lista.hidden = features.length === 0;
    }
    try {
      const rrisco = await pedidos.risco;
      if (rrisco.ok) {
        const dadosRisco = await rrisco.json();
        map.addSource('risco-sgb', { type: 'geojson', data: dadosRisco });
        const rotuloRisco = map.getStyle().layers.find(l => l.type === 'symbol');
        const antesRisco = rotuloRisco ? rotuloRisco.id : undefined;
        map.addLayer({
          id: 'risco-fill', type: 'fill', source: 'risco-sgb',
          paint: { 'fill-color': '#ff5722', 'fill-opacity': 0.4 }
        }, antesRisco);
        map.addLayer({
          id: 'risco-line', type: 'line', source: 'risco-sgb',
          paint: { 'line-color': '#c92a2a', 'line-width': 2.25, 'line-opacity': 1,
            'line-dasharray': [3, 2] }
        }, antesRisco);
        popupRisco = new maplibregl.Popup({ offset: 16, maxWidth: '300px', closeOnClick: false });
        document.getElementById('chk-risco').addEventListener('change', (e) => {
          if (!e.target.checked && popupRisco) popupRisco.remove();
        });
        const featuresRisco = dadosRisco.features || [];
        montarListaRisco(featuresRisco);
        document.getElementById('btn-risco-todas').addEventListener('click', () => {
          ligarRisco();
          const bounds = boundsVariosRisco(featuresRisco);
          if (!bounds) return;
          girando = false;
          if (popupRisco) popupRisco.remove();
          if (fecharPopupVias) fecharPopupVias();
          if (popupInundacao) {
            popupInundacao.remove();
            popupInundacaoStatus = null;
          }
          map.fitBounds(bounds, {
            padding: paddingRisco(), maxZoom: 17,
            pitch: 0, bearing: 0, duration: 1200
          });
        });
      }
    } catch (err) {
      console.error('Falha ao carregar dados/mapa/risco_sgb.geojson:', err);
    }

    // Camada própria: prédios com altura (OSM + estimativa do raster)
    let camadaPropria = false;
    let prediosNomes = null;
    try {
      await prediosPreparados;
      map.addSource('predios-altura', { type: 'vector', url: 'pmtiles://dados/mapa/predios.pmtiles' });
      const rotuloBase = map.getStyle().layers.find(l => l.type === 'symbol');
      map.addLayer({
        id: 'predios-altura', type: 'fill-extrusion', source: 'predios-altura', 'source-layer': 'predios',
        minzoom: 14.5,
        layout: { visibility: 'none' },
        paint: {
          'fill-extrusion-height': ['get', 'altura'],
          'fill-extrusion-base': 0,
          'fill-extrusion-opacity': 1,
          'fill-extrusion-color': '#eeece6'
        }
      }, rotuloBase ? rotuloBase.id : undefined);
      try {
        const rn = await pedidos.nomes;
        if (rn.ok) prediosNomes = await rn.json();
      } catch (err) {
        console.error('Falha ao carregar dados/mapa/predios_nomes.geojson:', err);
      }
      const btn = document.getElementById('chk-est');
      btn.disabled = false;
      btn.addEventListener('change', () => {
        camadaPropria = btn.checked;
        map.setLayoutProperty('predios-altura', 'visibility', camadaPropria ? 'visible' : 'none');
        if (map.getLayer('predios-realce')) map.setLayoutProperty('predios-realce', 'visibility', camadaPropria ? 'visible' : 'none');
        map.getStyle().layers.filter(l => l.type === 'fill-extrusion' && l.id !== 'predios-altura' && l.id !== 'predios-realce' && l.id !== 'manuais')
          .forEach(l => map.setLayoutProperty(l.id, 'visibility', camadaPropria ? 'none' : 'visible'));
      });
      btn.checked = true; // ligado por padrão
      btn.dispatchEvent(new Event('change'));
      map.on('click', 'predios-altura', (e) => {
        if (editando) return;
        const p = e.features[0].properties;
        document.getElementById('info').textContent =
          'Altura: ' + p.altura + ' m (fonte: ' + p.fonte + ')' + (p.tipo ? ' | ' + p.tipo : '') +
          (p.nome && p.nome !== 'null' ? ' | ' + p.nome : '') +
          ' | Coord.: ' + e.lngLat.lat.toFixed(6) + ', ' + e.lngLat.lng.toFixed(6);
      });

      // Dica ao passar o mouse: nome (quando existe) e altura
      const dica = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 8 });
      let conteudoDica = null;
      map.on('mousemove', 'predios-altura', (e) => {
        if (map.isMoving()) {
          if (dica.isOpen()) dica.setLngLat(e.lngLat);
          return;
        }
        map.getCanvas().style.cursor = 'pointer';
        const p = e.features[0].properties;
        if (!conteudoDica || conteudoDica.nome !== p.nome || conteudoDica.altura !== p.altura) {
          const div = document.createElement('div');
          if (p.nome && p.nome !== 'null') {
            const b = document.createElement('strong');
            b.textContent = p.nome;
            div.appendChild(b);
            div.appendChild(document.createElement('br'));
          }
          div.appendChild(document.createTextNode('Altura: ' + p.altura + ' m'));
          dica.setDOMContent(div);
          conteudoDica = { nome: p.nome, altura: p.altura };
        }
        dica.setLngLat(e.lngLat);
        if (!dica.isOpen()) dica.addTo(map);
      });
      map.on('mouseleave', 'predios-altura', () => {
        map.getCanvas().style.cursor = '';
        dica.remove();
      });
    } catch (err) {
      console.error('Falha ao carregar dados/fontes/predios_altura.geojson:', err);
    }

    // Prédios manuais (arquivo opcional) e camada de rascunho
    try {
      const rm = await pedidos.manuais;
      if (rm.ok) manuais = (await rm.json()).features || [];
    } catch (err) { console.warn('dados/mapa/predios_manuais.geojson não carregado:', err); }
    const antesRot = (map.getStyle().layers.find(l => l.type === 'symbol') || {}).id;
    // Realce: prédios com uso identificado, 1 m mais altos que o volume, para se destacarem da massa
    map.addLayer({
      id: 'predios-realce', type: 'fill-extrusion', source: 'predios-altura', 'source-layer': 'predios',
      minzoom: 14.5,
      filter: ['any', ...CATEGORIAS_PREDIO.map(condicaoCategoria)],
      layout: { visibility: camadaPropria ? 'visible' : 'none' },
      paint: {
        'fill-extrusion-height': ['+', ['get', 'altura'], 1],
        'fill-extrusion-color': corCategorias(true),
        'fill-extrusion-opacity': 1
      }
    });

    map.addSource('manuais', { type: 'geojson', data: { type: 'FeatureCollection', features: manuais } });
    map.addLayer({
      id: 'manuais', type: 'fill-extrusion', source: 'manuais',
      paint: { 'fill-extrusion-height': ['get', 'altura'], 'fill-extrusion-base': 0,
               'fill-extrusion-opacity': 0.9, 'fill-extrusion-color': '#eeece6' }
    }, antesRot);
    map.addSource('rascunho', { type: 'geojson', data: vazio() });
    map.addLayer({ id: 'rascunho-linha', type: 'line', source: 'rascunho',
      filter: ['==', '$type', 'LineString'], paint: { 'line-color': '#d6336c', 'line-width': 2.5 } });
    map.addLayer({ id: 'rascunho-ponto', type: 'circle', source: 'rascunho',
      filter: ['==', '$type', 'Point'],
      paint: { 'circle-radius': 5, 'circle-color': '#d6336c', 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5 } });
    atualizarManuais();

    const btnEd = document.getElementById('btn-editar');
    btnEd.addEventListener('click', () => {
      editando = !editando;
      rascunho = []; desenharRascunho();
      setFormAberto(false);
      btnEd.textContent = 'Editar: ' + (editando ? 'ligado' : 'desligado');
      document.getElementById('editor').style.display = editando ? 'block' : 'none';
      map.getCanvas().style.cursor = editando ? 'crosshair' : '';
      if (editando) { map.doubleClickZoom.disable(); girando = false; } else map.doubleClickZoom.enable();
    });
    document.getElementById('ed-concluir').addEventListener('click', abrirFormPredio);
    document.getElementById('ed-form').addEventListener('submit', salvarPredio);
    document.getElementById('ed-voltar').addEventListener('click', fecharFormPredio);
    document.getElementById('ed-form').addEventListener('keydown', (e) => {
      if (e.key === 'Escape') fecharFormPredio();
    });
    document.getElementById('ed-desfazer').addEventListener('click', () => { rascunho.pop(); desenharRascunho(); });
    document.getElementById('ed-baixar').addEventListener('click', baixarManuais);
    map.on('click', (e) => {
      if (!editando) {
        document.getElementById('coord').textContent =
          'Ponto: ' + e.lngLat.lat.toFixed(6) + ', ' + e.lngLat.lng.toFixed(6);
        return;
      }
      if (formAberto) return; // enquanto o formulário está aberto, o clique não mexe no rascunho
      rascunho.push([e.lngLat.lng, e.lngLat.lat]);
      desenharRascunho();
    });

    const buscaLugares = montarLugares(lugaresCurados, prediosNomes);
    iniciarBuscaLugares(buscaLugares);

    // Camadas 3D (para clicar nos prédios)
    const camadas = map.getStyle().layers
      .filter(l => l.type === 'fill-extrusion' && l.id !== 'predios-altura')
      .map(l => l.id);

    map.on('click', (e) => {
      if (editando || camadaPropria) return;
      const f = map.queryRenderedFeatures(e.point, { layers: camadas })[0];
      const info = document.getElementById('info');
      if (!f) { info.textContent = 'Nenhum prédio neste ponto.'; return; }
      const p = f.properties;
      info.textContent = 'Altura: ' + (p.render_height ?? 'não informada') +
        ' m | Base: ' + (p.render_min_height ?? 0) + ' m';
    });
    camadas.forEach(id => {
      map.on('mouseenter', id, () => map.getCanvas().style.cursor = 'pointer');
      map.on('mouseleave', id, () => map.getCanvas().style.cursor = '');
    });

    map.on('click', 'risco-fill', (e) => {
      if (editando) return;
      const camadasClique = map.getStyle().layers
        .filter(l => l.type === 'fill-extrusion' || l.id === 'lugares-ponto' || l.id === 'lugares-rotulo')
        .map(l => l.id);
      const sobreOutro = map.queryRenderedFeatures(e.point, { layers: camadasClique }).length > 0;
      const p = e.features[0].properties;
      if (!sobreOutro) document.getElementById('info').textContent = textoInfoRisco(p);
      abrirPopupRisco(p, e.lngLat);
    });
    map.on('mouseenter', 'risco-fill', () => map.getCanvas().style.cursor = 'pointer');
    map.on('mouseleave', 'risco-fill', () => map.getCanvas().style.cursor = '');
    map.on('click', (e) => {
      if (editando || !popupRisco || !map.getLayer('risco-fill')) return;
      if (!map.queryRenderedFeatures(e.point, { layers: ['risco-fill'] }).length) popupRisco.remove();
    });

    // Inundações observadas (dados/mapa/inundacoes.geojson), acima do risco e abaixo dos prédios 3D
    const IDS_INUNDACOES = [
      'inundacoes-verificadas-fill', 'inundacoes-verificadas-line',
      'inundacoes-pendentes-fill', 'inundacoes-pendentes-line'
    ];
    const LISTAS_INUNDACOES = {
      verificado: {
        lista: 'lista-inund-verificadas', vazio: 'inund-verificadas-vazio',
        conta: 'conta-inund-verificadas', checkbox: 'chk-inund-verificadas'
      },
      pendente: {
        lista: 'lista-inund-pendentes', vazio: 'inund-pendentes-vazio',
        conta: 'conta-inund-pendentes', checkbox: 'chk-inund-pendentes'
      }
    };
    function posicaoInundacaoValida(posicao) {
      return Array.isArray(posicao) && posicao.length >= 2 &&
        posicao.every(v => typeof v === 'number' && Number.isFinite(v)) &&
        posicao[0] >= -180 && posicao[0] <= 180 &&
        posicao[1] >= -90 && posicao[1] <= 90;
    }
    function anelInundacaoValido(anel) {
      if (!Array.isArray(anel) || anel.length < 4) return false;
      if (!anel.every(posicaoInundacaoValida)) return false;
      const primeira = anel[0], ultima = anel[anel.length - 1];
      return primeira[0] === ultima[0] && primeira[1] === ultima[1];
    }
    function poligonoInundacaoValido(poligono) {
      return Array.isArray(poligono) && poligono.length > 0 && poligono.every(anelInundacaoValido);
    }
    function geometriaInundacaoValida(geometria) {
      if (!geometria || typeof geometria !== 'object') return false;
      const coords = geometria.coordinates;
      if (geometria.type === 'Polygon') return poligonoInundacaoValido(coords);
      if (geometria.type === 'MultiPolygon') {
        return Array.isArray(coords) && coords.length > 0 && coords.every(poligonoInundacaoValido);
      }
      return false;
    }
    function motivoInundacaoInvalida(feature) {
      if (!feature || typeof feature !== 'object' || feature.type !== 'Feature') return 'não é uma Feature';
      const p = feature.properties;
      if (!p || typeof p !== 'object' || Array.isArray(p)) return 'properties inválidas';
      if (p.status !== 'verificado' && p.status !== 'pendente') {
        return 'status desconhecido: ' + String(p.status);
      }
      if (!geometriaInundacaoValida(feature.geometry)) return 'geometria inválida';
      return null;
    }
    function esconderCategoriasInundacoes() {
      Object.values(LISTAS_INUNDACOES).forEach(cfg => {
        const lista = document.getElementById(cfg.lista);
        const vazioCat = document.getElementById(cfg.vazio);
        lista.textContent = '';
        lista.hidden = true;
        vazioCat.hidden = true;
      });
    }
    function mostrarErroInundacoes(mensagem) {
      document.getElementById('inundacoes-erro').textContent = mensagem;
      document.getElementById('inundacoes-vazio').hidden = true;
      esconderCategoriasInundacoes();
      Object.values(LISTAS_INUNDACOES).forEach(cfg => {
        document.getElementById(cfg.conta).textContent = '—';
      });
    }
    function mostrarVazioGlobalInundacoes() {
      esconderCategoriasInundacoes();
      Object.values(LISTAS_INUNDACOES).forEach(cfg => {
        document.getElementById(cfg.conta).textContent = '0';
      });
      document.getElementById('inundacoes-vazio').hidden = false;
    }
    function nomeFonteTipo(tipo) {
      return ({ oficial: 'Oficial', vistoria: 'Vistoria', comunidade: 'Comunidade', imagem: 'Imagem' })[tipo] ||
        tipo || 'não informado';
    }
    function textoInfoInundacao(p) {
      const situacao = p.status === 'verificado' ? 'verificada' : 'pendente (não confirmada)';
      return 'Inundação observada (' + situacao + '): ' + (p.id || 'sem identificador') +
        ' | Evento: ' + (p.data_evento || 'não informado') +
        ' | Fonte: ' + (p.fonte || 'não informada');
    }
    function abrirPopupInundacao(props, lngLat) {
      if (!popupInundacao) return;
      if (popupRisco) popupRisco.remove();
      if (fecharPopupVias) fecharPopupVias();
      const p = props || {};
      const div = document.createElement('div');
      div.className = 'popup-inundacao-conteudo';
      const titulo = document.createElement('strong');
      titulo.textContent = p.id || 'Ocorrência de inundação';
      div.appendChild(titulo);
      const linhas = [
        ['Situação: ', p.status === 'verificado' ? 'Verificada' : 'Pendente (não confirmado)'],
        ['Data do evento: ', p.data_evento || 'não informada'],
        ['Data do registro: ', p.data_registro || 'não informada'],
        ['Tipo de fonte: ', nomeFonteTipo(p.fonte_tipo)],
        ['Fonte: ', p.fonte || 'não informada']
      ];
      if (p.precisao_m !== undefined && p.precisao_m !== null && p.precisao_m !== '') {
        linhas.push(['Precisão: ', String(p.precisao_m) + ' m']);
      }
      if (p.descricao !== undefined && p.descricao !== null && String(p.descricao).trim() !== '') {
        linhas.push(['Descrição: ', String(p.descricao)]);
      }
      linhas.forEach(([rotulo, valor]) => {
        const linha = document.createElement('div');
        linha.textContent = rotulo + valor;
        div.appendChild(linha);
      });
      const aviso = document.createElement('div');
      aviso.className = 'popup-inundacao-aviso' + (p.status === 'pendente' ? ' pendente' : '');
      aviso.textContent = p.status === 'verificado'
        ? 'Informação verificada pela equipe do projeto.'
        : 'Este relato ainda não foi verificado e não representa uma área confirmada de inundação.';
      div.appendChild(aviso);
      popupInundacaoStatus = p.status === 'verificado' ? 'verificado' : 'pendente';
      popupInundacao.setLngLat(lngLat).setDOMContent(div).addTo(map);
    }
    function irParaInundacao(feature) {
      const props = feature.properties || {};
      ligarInundacao(props.status);
      girando = false;
      if (window.matchMedia('(max-width: 600px)').matches) {
        const painel = document.querySelector('.painel');
        if (!painel.classList.contains('recolhido')) document.getElementById('btn-recolher').click();
      }
      const bounds = boundsRisco(feature);
      if (bounds) {
        map.fitBounds(bounds, {
          padding: paddingRisco(), maxZoom: 17.5,
          pitch: 35, bearing: -20, duration: 1200
        });
      }
      const centro = centroideRisco(feature);
      if (centro) abrirPopupInundacao(props, centro);
      document.getElementById('info').textContent = textoInfoInundacao(props);
    }
    function montarListaInundacao(features, status) {
      const cfg = LISTAS_INUNDACOES[status];
      const lista = document.getElementById(cfg.lista);
      const vazioCat = document.getElementById(cfg.vazio);
      const conta = document.getElementById(cfg.conta);
      lista.textContent = '';
      conta.textContent = String(features.length);
      if (!features.length) {
        lista.hidden = true;
        vazioCat.hidden = false;
        return;
      }
      features.forEach(feature => {
        const props = feature.properties || {};
        const li = document.createElement('li');
        const botao = document.createElement('button');
        botao.type = 'button';
        botao.textContent = props.id || 'Ocorrência de inundação';
        const detalhe = document.createElement('span');
        detalhe.className = 'cat';
        const partes = [];
        if (props.data_evento) partes.push('Evento: ' + props.data_evento);
        if (props.fonte) partes.push(props.fonte);
        detalhe.textContent = partes.join(' · ');
        if (detalhe.textContent) botao.appendChild(detalhe);
        botao.addEventListener('click', () => irParaInundacao(feature));
        li.appendChild(botao);
        lista.appendChild(li);
      });
      vazioCat.hidden = true;
      lista.hidden = false;
    }
    function atualizarListasInundacoes(features) {
      const verificadas = features.filter(f => f.properties.status === 'verificado');
      const pendentes = features.filter(f => f.properties.status === 'pendente');
      montarListaInundacao(verificadas, 'verificado');
      montarListaInundacao(pendentes, 'pendente');
    }
    async function carregarInundacoes() {
      let resposta;
      try {
        resposta = await pedidos.inundacoes;
      } catch (err) {
        console.error('Falha ao carregar dados/mapa/inundacoes.geojson:', err);
        mostrarErroInundacoes('Não foi possível carregar dados/mapa/inundacoes.geojson.');
        return;
      }
      if (!resposta.ok) {
        console.error('Falha ao carregar dados/mapa/inundacoes.geojson: HTTP ' + resposta.status);
        mostrarErroInundacoes('Não foi possível carregar dados/mapa/inundacoes.geojson (HTTP ' + resposta.status + ').');
        return;
      }
      let dados;
      try {
        dados = await resposta.json();
      } catch (err) {
        console.error('JSON inválido em dados/mapa/inundacoes.geojson:', err);
        mostrarErroInundacoes('dados/mapa/inundacoes.geojson contém JSON inválido.');
        return;
      }
      if (!dados || typeof dados !== 'object' || Array.isArray(dados) ||
          dados.type !== 'FeatureCollection' || !Array.isArray(dados.features)) {
        console.error('Estrutura inválida em dados/mapa/inundacoes.geojson: esperada FeatureCollection com features.');
        mostrarErroInundacoes('dados/mapa/inundacoes.geojson não contém uma FeatureCollection válida.');
        return;
      }

      const features = [];
      dados.features.forEach((feature, indice) => {
        const motivo = motivoInundacaoInvalida(feature);
        if (motivo) {
          console.warn('Inundação ignorada (feature ' + (indice + 1) + '): ' + motivo + '.', feature);
          return;
        }
        features.push(feature);
      });
      document.getElementById('inundacoes-erro').textContent = '';
      if (dados.features.length === 0) {
        mostrarVazioGlobalInundacoes();
      } else if (features.length === 0) {
        esconderCategoriasInundacoes();
        Object.values(LISTAS_INUNDACOES).forEach(cfg => {
          document.getElementById(cfg.conta).textContent = '0';
        });
        document.getElementById('inundacoes-erro').textContent =
          'Nenhuma ocorrência de inundação válida encontrada em dados/mapa/inundacoes.geojson.';
      } else {
        document.getElementById('inundacoes-vazio').hidden = true;
        atualizarListasInundacoes(features);
      }

      map.addSource('inundacoes', { type: 'geojson', data: { type: 'FeatureCollection', features } });
      const antesInundacoes = map.getLayer('predios-altura') ? 'predios-altura'
        : (map.getStyle().layers.find(l => l.type === 'symbol') || {}).id;
      const mostrarVerificadas = document.getElementById('chk-inund-verificadas').checked;
      const mostrarPendentes = document.getElementById('chk-inund-pendentes').checked;
      map.addLayer({
        id: 'inundacoes-verificadas-fill', type: 'fill', source: 'inundacoes',
        filter: ['==', ['get', 'status'], 'verificado'],
        layout: { visibility: mostrarVerificadas ? 'visible' : 'none' },
        paint: { 'fill-color': '#2563eb', 'fill-opacity': 0.28 }
      }, antesInundacoes);
      map.addLayer({
        id: 'inundacoes-pendentes-fill', type: 'fill', source: 'inundacoes',
        filter: ['==', ['get', 'status'], 'pendente'],
        layout: { visibility: mostrarPendentes ? 'visible' : 'none' },
        paint: { 'fill-color': '#f97316', 'fill-opacity': 0.2 }
      }, antesInundacoes);
      map.addLayer({
        id: 'inundacoes-verificadas-line', type: 'line', source: 'inundacoes',
        filter: ['==', ['get', 'status'], 'verificado'],
        layout: { visibility: mostrarVerificadas ? 'visible' : 'none' },
        paint: { 'line-color': '#1e40af', 'line-width': 2 }
      }, antesInundacoes);
      map.addLayer({
        id: 'inundacoes-pendentes-line', type: 'line', source: 'inundacoes',
        filter: ['==', ['get', 'status'], 'pendente'],
        layout: { visibility: mostrarPendentes ? 'visible' : 'none' },
        paint: { 'line-color': '#ea580c', 'line-width': 2, 'line-dasharray': [2, 2] }
      }, antesInundacoes);

      if (!popupInundacao) {
        popupInundacao = new maplibregl.Popup({ offset: 16, maxWidth: '340px', closeOnClick: false });
        popupInundacao.on('close', () => { popupInundacaoStatus = null; });
      }
      Object.entries(LISTAS_INUNDACOES).forEach(([status, cfg]) => {
        document.getElementById(cfg.checkbox).addEventListener('change', (e) => {
          if (!e.target.checked && popupInundacao && popupInundacaoStatus === status) popupInundacao.remove();
        });
      });
      function aoClicarInundacao(e) {
        if (editando) return;
        const camadasClique = map.getStyle().layers
          .filter(l => l.type === 'fill-extrusion' || l.id === 'lugares-ponto' || l.id === 'lugares-rotulo')
          .map(l => l.id);
        const sobreOutro = map.queryRenderedFeatures(e.point, { layers: camadasClique }).length > 0;
        const ocorrenciasNoClique = map.queryRenderedFeatures(e.point, {
          layers: ['inundacoes-verificadas-fill', 'inundacoes-pendentes-fill']
        });
        const feature = ocorrenciasNoClique.find(f => f.properties.status === 'verificado') ||
          ocorrenciasNoClique.find(f => f.properties.status === 'pendente') ||
          e.features[0];
        const p = feature.properties;
        if (!sobreOutro) document.getElementById('info').textContent = textoInfoInundacao(p);
        abrirPopupInundacao(p, e.lngLat);
      }
      ['inundacoes-verificadas-fill', 'inundacoes-pendentes-fill'].forEach(id => {
        map.on('click', id, aoClicarInundacao);
        map.on('mouseenter', id, () => { map.getCanvas().style.cursor = 'pointer'; });
        map.on('mouseleave', id, () => { map.getCanvas().style.cursor = ''; });
      });
      map.on('click', (e) => {
        if (editando || !popupInundacao) return;
        const camadas = IDS_INUNDACOES.filter(id => map.getLayer(id));
        if (!camadas.length) return;
        if (!map.queryRenderedFeatures(e.point, { layers: camadas }).length) popupInundacao.remove();
      });
    }
    await carregarInundacoes();
    if (map.getLayer('predios-altura')) {
      map.once('idle', esconderCarga);
      map.triggerRepaint();
    } else {
      esconderCarga();
    }

    // --- Temas: base do mapa em tons neutros (maquete) ---
    const TEMAS = {
      claro: {
        fundo: '#e6e4de', terra: '#f0efea', agua: '#b7cdd8', rio: '#86aec4', via: '#f8f7f3', borda: '#cdcac1',
        texto: '#5b5b57', halo: '#ffffff', mascara: '#f7f7f5', mascaraOp: 0.75,
        sombra: '#7d7b74', luz: { intensity: 0.55, position: [1.15, 215, 50] },
        predios: ['interpolate', ['linear'], ['get', 'altura'],
          3, '#40968f', 3.75, '#2b837e', 4.5, '#227270', 5, '#1e6766', 5.5, '#1b5c5d', 6, '#185254', 6.5, '#15484a',
          8, '#134345', 10, '#123d3f', 13, '#10383b', 16, '#0f3436']
      },
      escuro: {
        fundo: '#0e1316', terra: '#151b1f', agua: '#0a1a22', rio: '#3a7396', via: '#27313a', borda: '#0b0f12',
        texto: '#9aa7b6', halo: '#12161b', mascara: '#000000', mascaraOp: 0.65,
        sombra: '#000000', luz: { intensity: 0.3, position: [1.15, 210, 40] },
        predios: ['interpolate', ['linear'], ['get', 'altura'],
          3, '#347a76', 4.5, '#4b918a', 5.5, '#69a89f', 6.5, '#88bdb4', 10, '#a9d0c7', 16, '#c6ded6']
      }
    };
    const camadasEstilo = map.getStyle().layers;
    const indiceRisco = camadasEstilo.findIndex(l => l.id === 'risco-line');
    const depoisLinhaRisco = indiceRisco >= 0 ? (camadasEstilo[indiceRisco + 1] || {}).id : undefined;
    const iconesOriginais = new Map();
    function reduzirIcone(valor, fator) {
      if (typeof valor === 'number') return valor * fator;
      if (valor && !Array.isArray(valor) && Array.isArray(valor.stops)) {
        return { ...valor, stops: valor.stops.map(([z, v]) => [z, v * fator]) };
      }
      if (Array.isArray(valor) && valor[0] === 'interpolate') {
        return valor.map((v, i) => i >= 4 && i % 2 === 0 ? reduzirIcone(v, fator) : v);
      }
      if (Array.isArray(valor) && valor[0] === 'step') {
        return valor.map((v, i) => i >= 2 && i % 2 === 0 ? reduzirIcone(v, fator) : v);
      }
      return ['*', valor, fator];
    }
    const NOSSAS = ['predios-realce', 'areas-verdes', 'risco-fill', 'risco-line', 'inundacoes-verificadas-fill', 'inundacoes-verificadas-line', 'inundacoes-pendentes-fill', 'inundacoes-pendentes-line', 'limite-mascara', 'limite-linha', 'sombreado', 'rios-corrego', 'rios-area', 'agua-osm', 'predios-altura', 'manuais', 'rascunho-linha', 'rascunho-ponto', 'lugares-ponto', 'lugares-rotulo'];
    // --- Ruas: hierarquia por classe (OpenMapTiles: motorway, trunk, primary, ...) ---
    // Larguras em px nos zooms 11, 14, 16 e 18
    const ZOOMS_VIA = [11, 14, 16, 18];
    const LARGURA_VIA = {
      motorway:  [1.4, 3.8, 6.8, 13],
      trunk:     [1.2, 3.4, 6.0, 11.5],
      primary:   [1.1, 3.0, 5.4, 10.5],
      secondary: [0.9, 2.5, 4.6, 9],
      tertiary:  [0.8, 2.0, 3.8, 7.5],
      minor:     [0.6, 1.7, 3.0, 6],
      service:   [0.4, 1.2, 2.0, 4],
      path:      [0.3, 0.8, 1.2, 2.2],
      track:     [0.3, 0.8, 1.2, 2.2],
      _padrao:   [0.5, 1.5, 2.5, 5]
    };
    function larguraVia(extra) {
      const paradas = [];
      ZOOMS_VIA.forEach((z, i) => {
        const casos = [];
        Object.keys(LARGURA_VIA).filter(k => k !== '_padrao').forEach(k =>
          casos.push(k, LARGURA_VIA[k][i] + extra));
        paradas.push(z, ['match', ['get', 'class'], ...casos, LARGURA_VIA._padrao[i] + extra]);
      });
      return ['interpolate', ['linear'], ['zoom'], ...paradas];
    }
    // Cor de preenchimento por classe; a via principal é um pouco mais marcada que a local
    const COR_VIA = {
      claro: { motorway: '#e8c98f', trunk: '#eedaae', primary: '#f5ecd6', secondary: '#fbf8f1', tertiary: '#fdfcf8', minor: '#ffffff', service: '#ffffff', path: '#cfcabe', track: '#cfcabe', _padrao: '#ffffff' },
      escuro: { motorway: '#6b5a3c', trunk: '#5b4f3a', primary: '#4a5563', secondary: '#404b59', tertiary: '#363f4c', minor: '#2b3440', service: '#262e39', path: '#3a4450', track: '#3a4450', _padrao: '#2b3440' }
    };
    function corVia(nome) {
      const c = COR_VIA[nome];
      const casos = [];
      Object.keys(c).filter(k => k !== '_padrao').forEach(k => casos.push(k, c[k]));
      return ['match', ['get', 'class'], ...casos, c._padrao];
    }

    const CHAVE_TEMA = 'maquete-tema-escolha';
    let temaAtual = document.documentElement.dataset.tema === 'claro' ? 'claro' : 'escuro';
    function aplicarTema(nome) {
      temaAtual = nome;
      const T = TEMAS[nome];
      const set = (id, tipo, prop, val) => { try { map.setPaintProperty(id, prop, val); } catch (e) {} };
      map.getStyle().layers.filter(l => l.id === 'risco-line').forEach(l => {
        set(l.id, l.type, 'line-color', nome === 'escuro' ? '#ff6666' : '#c92a2a');
        set(l.id, l.type, 'line-width', nome === 'escuro' ? 3.5 : 2.25);
        if (nome === 'escuro') map.moveLayer(l.id);
        else map.moveLayer(l.id, depoisLinhaRisco);
      });
      const ocultadas = [];
      map.getStyle().layers.forEach(l => {
        if (NOSSAS.includes(l.id)) return;
        if (l.type === 'symbol' && l['source-layer'] === 'poi' && (l.layout || {})['icon-image']) {
          if (!iconesOriginais.has(l.id)) {
            iconesOriginais.set(l.id, {
              tamanho: map.getLayoutProperty(l.id, 'icon-size'),
              opacidade: map.getPaintProperty(l.id, 'icon-opacity')
            });
          }
          const original = iconesOriginais.get(l.id);
          try {
            map.setLayoutProperty(l.id, 'icon-size', nome === 'escuro'
              ? reduzirIcone(original.tamanho ?? 1, 0.75) : (original.tamanho ?? null));
            set(l.id, l.type, 'icon-opacity', nome === 'escuro'
              ? reduzirIcone(original.opacidade ?? 1, 0.55) : (original.opacidade ?? null));
          } catch (erro) { console.warn('Falha ao ajustar ícone de lugar:', l.id, erro); }
        }
        const id = l.id.toLowerCase();
        const agua = id.includes('water');
        if (l.type === 'background') set(l.id, l.type, 'background-color', T.fundo);
        else if (l.type === 'fill') set(l.id, l.type, 'fill-color', agua ? T.agua : T.terra);
        else if (l.type === 'line') {
          const ehRioBase = l['source-layer'] === 'waterway' || id.includes('waterway') ||
            id.includes('river') || id.includes('stream') || id.includes('canal');
          if (ehRioBase) {
            set(l.id, l.type, 'line-color', T.rio);
            // a partir do zoom 9, as linhas do mapa base somem: os rios são desenhados pela camada própria
            set(l.id, l.type, 'line-opacity', ['step', ['zoom'], 1, 9, 0]);
            ocultadas.push(l.id);
            return;
          }
          // Ruas do estilo base (transportation), exceto ferrovias: cor e largura por classe; contorno mais grosso
          if (l['source-layer'] === 'transportation' && !id.includes('rail') && !id.includes('aeroway')) {
            if (id.includes('casing')) {
              set(l.id, l.type, 'line-color', T.borda);
              set(l.id, l.type, 'line-width', larguraVia(1.5));
            } else {
              set(l.id, l.type, 'line-color', corVia(nome));
              set(l.id, l.type, 'line-width', larguraVia(0));
            }
            return;
          }
          if (id.includes('boundary') || id.includes('aeroway')) return;
          set(l.id, l.type, 'line-color', agua ? T.agua : (id.includes('casing') ? T.borda : T.via));
        } else if (l.type === 'symbol') {
          set(l.id, l.type, 'text-color', T.texto);
          set(l.id, l.type, 'text-halo-color', T.halo);
        } else if (l.type === 'fill-extrusion') {
          set(l.id, l.type, 'fill-extrusion-color', nome === 'claro' ? '#e4e2dc' : '#1d2a31');
        }
      });
      console.log('linhas de rio do mapa base (somem a partir do zoom 9):', ocultadas);
      if (map.getLayer('rios-corrego')) set('rios-corrego', 'line', 'line-color', T.rio);
      if (map.getLayer('rios-area')) set('rios-area', 'fill', 'fill-color', T.rio);
      if (map.getLayer('agua-osm')) set('agua-osm', 'fill', 'fill-color', T.rio);
      if (map.getLayer('predios-altura')) set('predios-altura', 'fill-extrusion', 'fill-extrusion-color', corPredios(T, nome === 'claro'));
      if (map.getLayer('manuais')) set('manuais', 'fill-extrusion', 'fill-extrusion-color', corPredios(T, nome === 'claro'));
      if (map.getLayer('predios-realce')) set('predios-realce', 'fill-extrusion', 'fill-extrusion-color', corCategorias(nome === 'claro'));
      if (map.getLayer('limite-mascara')) {
        set('limite-mascara', 'fill', 'fill-color', T.mascara);
        set('limite-mascara', 'fill', 'fill-opacity', T.mascaraOp);
      }
      if (map.getLayer('sombreado')) set('sombreado', 'hillshade', 'hillshade-shadow-color', T.sombra);
      if (map.getLayer('areas-verdes')) set('areas-verdes', 'fill', 'fill-color', nome === 'claro' ? '#cfdcc4' : '#1d3a2d');
      if (map.getLayer('limite-linha')) set('limite-linha', 'line', 'line-color', nome === 'claro' ? '#17555a' : '#8fd0c9');
      if (map.getLayer('lugares-rotulo')) set('lugares-rotulo', 'symbol', 'text-halo-color', nome === 'claro' ? '#ffffff' : '#12161b');
      if (map.getLayer('lugares-rotulo')) set('lugares-rotulo', 'symbol', 'text-color', corLugares(nome === 'claro'));
      if (map.getLayer('lugares-ponto')) set('lugares-ponto', 'circle', 'circle-stroke-color', nome === 'claro' ? '#ffffff' : '#12161b');
      if (map.getLayer('lugares-ponto')) set('lugares-ponto', 'circle', 'circle-color', corLugares(nome === 'claro'));
      map.setLight({ anchor: 'viewport', color: '#ffffff', intensity: T.luz.intensity, position: T.luz.position });
      const p = T.predios.slice(3), parar = [];
      const VMIN = 3, VMAX = p[p.length - 2];
      for (let i = 0; i < p.length; i += 2) parar.push(p[i + 1] + ' ' + ((p[i] - VMIN) / (VMAX - VMIN) * 100).toFixed(1) + '%');
      // Rótulos posicionados pelo valor, não por espaçamento igual
      const caixaEscala = document.getElementById('legenda-escala');
      caixaEscala.innerHTML = '';
      [[3, '3 m', 'inicio'], [6, '6 m', 'meio'], [10, '10 m', 'meio'], [16, '16 m+', 'fim']].forEach(([v, txt, pos]) => {
        const r = document.createElement('span');
        r.textContent = txt;
        r.style.left = ((v - VMIN) / (VMAX - VMIN) * 100).toFixed(1) + '%';
        r.className = 'rotulo-escala ' + pos;
        caixaEscala.appendChild(r);
      });
      document.getElementById('legenda-barra').style.background = 'linear-gradient(to right, ' + parar.join(', ') + ')';
      const caixaEsp = document.getElementById('legenda-especiais');
      caixaEsp.innerHTML = '';
      CATEGORIAS_PREDIO.forEach(c => {
        const linha = document.createElement('div');
        linha.className = 'especial';
        const cor = document.createElement('span');
        cor.className = 'swatch';
        cor.style.background = nome === 'claro' ? c.claro : c.escuro;
        const texto = document.createElement('span');
        texto.textContent = c.rotulo;
        linha.append(cor, texto);
        caixaEsp.appendChild(linha);
      });
      document.getElementById('chk-tema').checked = nome === 'escuro';
      document.documentElement.dataset.tema = nome;
      document.body.classList.toggle('escuro', nome === 'escuro');
    }
    document.getElementById('chk-tema').addEventListener('change', (evento) => {
      aplicarTema(evento.target.checked ? 'escuro' : 'claro');
      try { localStorage.setItem(CHAVE_TEMA, temaAtual); }
      catch (erro) { console.warn('Preferência de tema não salva:', erro); }
    });
    aplicarTema(temaAtual);
    window.dispatchEvent(new CustomEvent('maquete:camadas-prontas', {
      detail: {
        map,
        fecharPopupsOutros: () => {
          if (popupRisco) popupRisco.remove();
          if (popupInundacao) {
            popupInundacao.remove();
            popupInundacaoStatus = null;
          }
        },
        registrarFechadorPopup: (fn) => { fecharPopupVias = fn; },
        obterModoEditar: () => editando,
        pararGiro: () => { girando = false; },
        recolherPainelMobile: () => {
          if (window.matchMedia('(max-width: 600px)').matches) {
            const painel = document.querySelector('.painel');
            if (painel && !painel.classList.contains('recolhido')) document.getElementById('btn-recolher').click();
          }
        }
      }
    }));
  });

  // --- Caixas de seleção de camadas ---
  // Cada caixa controla um grupo de layers já criadas no load. Se a layer ainda não existir, nada acontece.
  const GRUPOS_CAMADAS = {
    'chk-agua':    () => ['rios-corrego', 'rios-area', 'agua-osm'],
    'chk-limites': () => ['limite-mascara', 'limite-linha'],
    'chk-lugares': () => ['lugares-ponto', 'lugares-rotulo'],
    'chk-base':    () => map.getStyle().layers
                           .filter(l => l.type === 'symbol' && !l.id.startsWith('lugares-'))
                           .map(l => l.id),
    'chk-verde':   () => ['areas-verdes'],
    'chk-risco':   () => ['risco-fill', 'risco-line'],
    'chk-inund-verificadas': () => ['inundacoes-verificadas-fill', 'inundacoes-verificadas-line'],
    'chk-inund-pendentes':   () => ['inundacoes-pendentes-fill', 'inundacoes-pendentes-line'],
    'chk-sombra':  () => ['sombreado']
  };
  Object.entries(GRUPOS_CAMADAS).forEach(([idCaixa, obterIds]) => {
    document.getElementById(idCaixa).addEventListener('change', (e) => {
      const visivel = e.target.checked ? 'visible' : 'none';
      obterIds().forEach(id => {
        if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', visivel);
      });
    });
  });

  // --- Botões ---
  let girando = false;
  function girar() {
    if (!girando) return;
    map.setBearing(map.getBearing() + 0.15);
    requestAnimationFrame(girar);
  }
  document.getElementById('btn-girar').addEventListener('click', () => {
    girando = !girando;
    if (girando) girar();
  });
  document.getElementById('btn-topo').addEventListener('click', () => {
    girando = false;
    map.easeTo({ pitch: 0, bearing: 0, duration: 800 });
  });
  document.getElementById('btn-3d').addEventListener('click', () => {
    map.easeTo({ pitch: 60, bearing: -20, duration: 800 });
  });
  document.getElementById('btn-cidade').addEventListener('click', () => {
    girando = false;
    map.fitBounds(limiteBounds, { padding: 40, pitch: 0, bearing: 0, duration: 1000 });
  });
