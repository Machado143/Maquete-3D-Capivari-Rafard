(() => {
  const URL_VIAS = 'dados/mapa/vias_ocorrencias.geojson';
  const TOTAL_LISTA = 84;
  const AVISO_POPUP = 'Rua citada em lista de pontos de alagamento ou interdição. Relato não confirmado; trecho não informado.';

  function temLinhaNoMapa(feature) {
    const props = (feature && feature.properties) || {};
    const ocorrencias = Array.isArray(props.ocorrencias) ? props.ocorrencias : [];
    return ocorrencias.some(occ => occ && occ.extensao !== 'ponto_de_referencia');
  }

  function linhasDaGeometria(geom) {
    if (!geom || !Array.isArray(geom.coordinates)) return [];
    if (geom.type === 'LineString') return [geom.coordinates];
    if (geom.type === 'MultiLineString') return geom.coordinates;
    return [];
  }

  function boundsVia(feature) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    linhasDaGeometria(feature.geometry).forEach(linha => {
      linha.forEach(ponto => {
        if (!Array.isArray(ponto) || ponto.length < 2) return;
        const x = ponto[0], y = ponto[1];
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      });
    });
    if (!Number.isFinite(minX)) return null;
    return [[minX, minY], [maxX, maxY]];
  }

  function pontoMedioVia(feature) {
    const linhas = linhasDaGeometria(feature.geometry).filter(l => l.length > 0);
    if (!linhas.length) return null;
    const principal = linhas.reduce((a, b) => (b.length > a.length ? b : a));
    const meio = principal[Math.floor(principal.length / 2)];
    if (!Array.isArray(meio) || meio.length < 2) return null;
    return [meio[0], meio[1]];
  }

  function urlSegura(valor) {
    if (typeof valor !== 'string') return null;
    try {
      const parsed = new URL(valor);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.href;
    } catch (_) {
      return null;
    }
    return null;
  }

  function paddingVia() {
    if (window.matchMedia('(max-width: 600px)').matches) {
      return { top: 110, bottom: 50, left: 24, right: 24 };
    }
    return { top: 48, bottom: 48, left: 340, right: 48 };
  }

  function textoInfoVia(props) {
    const ocorrencias = Array.isArray(props.ocorrencias) ? props.ocorrencias : [];
    const rotulo = props.nome_osm || (ocorrencias[0] && ocorrencias[0].local) || 'Rua citada';
    return 'Rua citada (08/12/2026): ' + rotulo + ' — relato não confirmado; trecho não informado.';
  }

  function montarConteudoPopup(props) {
    const div = document.createElement('div');
    div.className = 'popup-via-conteudo';

    const titulo = document.createElement('strong');
    titulo.textContent = props.nome_osm || 'Rua citada';
    div.appendChild(titulo);

    const ocorrencias = Array.isArray(props.ocorrencias) ? props.ocorrencias : [];
    const lista = document.createElement('ul');
    lista.className = 'popup-via-ocorrencias';
    ocorrencias.forEach(occ => {
      const li = document.createElement('li');
      const local = occ.local || 'Sem descrição';
      const bairro = (occ.bairro || '').trim();
      li.textContent = bairro ? local + ' — ' + bairro : local;
      lista.appendChild(li);
    });
    div.appendChild(lista);

    const fonteHref = urlSegura(props.url);
    const fonteTexto = props.fonte || 'Fonte';
    const fonteEl = document.createElement('div');
    fonteEl.className = 'popup-via-fonte';
    fonteEl.appendChild(document.createTextNode('Fonte: '));
    if (fonteHref) {
      const link = document.createElement('a');
      link.href = fonteHref;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = fonteTexto;
      fonteEl.appendChild(link);
    } else {
      fonteEl.appendChild(document.createTextNode(fonteTexto));
    }
    div.appendChild(fonteEl);

    const aviso = document.createElement('div');
    aviso.className = 'popup-via-aviso';
    aviso.textContent = AVISO_POPUP;
    div.appendChild(aviso);

    return div;
  }

  function atualizarAviso(elAviso, qtdOcorrenciasLinha, qtdOcorrenciasSoLista) {
    elAviso.textContent = '';
    const linha1 = document.createElement('div');
    linha1.textContent = qtdOcorrenciasLinha + ' de ' + TOTAL_LISTA +
      ' itens da lista localizados no mapa. Rua sem linha não significa que não alagou.';
    elAviso.appendChild(linha1);

    const linha2 = document.createElement('div');
    linha2.textContent = qtdOcorrenciasSoLista === 1
      ? '1 item aparece só na lista (local exato não mapeado).'
      : qtdOcorrenciasSoLista + ' itens aparecem só na lista (local exato não mapeado).';
    elAviso.appendChild(linha2);
  }

  function resumoBairros(ocorrencias) {
    const unicos = [];
    ocorrencias.forEach(occ => {
      const b = (occ.bairro || '').trim();
      if (b && !unicos.includes(b)) unicos.push(b);
    });
    return unicos.join(', ');
  }

  async function inicializarVias(detail) {
    const {
      map,
      fecharPopupsOutros,
      registrarFechadorPopup,
      obterModoEditar,
      pararGiro,
      recolherPainelMobile
    } = detail;

    const elAviso = document.getElementById('vias-aviso');
    const elErro = document.getElementById('vias-erro');
    const elLista = document.getElementById('lista-vias');
    const elConta = document.getElementById('conta-vias');
    const chkVias = document.getElementById('chk-vias');
    if (!elAviso || !elErro || !elLista || !elConta || !chkVias) return;

    let dados;
    try {
      const resposta = await fetch(URL_VIAS);
      if (!resposta.ok) throw new Error('HTTP ' + resposta.status);
      dados = await resposta.json();
    } catch (err) {
      console.error('Falha ao carregar ' + URL_VIAS + ':', err);
      elAviso.textContent = '0 de ' + TOTAL_LISTA +
        ' itens da lista localizados no mapa. Rua sem linha não significa que não alagou.';
      elErro.textContent = 'Não foi possível carregar ' + URL_VIAS + '.';
      elConta.textContent = '—';
      return;
    }

    const features = Array.isArray(dados && dados.features) ? dados.features : [];
    const comLinha = [];
    const soLista = [];
    const mapaPorNome = new Map();
    let qtdOcorrenciasLinha = 0;
    let qtdOcorrenciasSoLista = 0;

    features.forEach(feature => {
      const props = feature.properties || {};
      const ocorrencias = Array.isArray(props.ocorrencias) ? props.ocorrencias : [];
      if (temLinhaNoMapa(feature)) {
        comLinha.push(feature);
        qtdOcorrenciasLinha += ocorrencias.length;
        if (props.nome_osm) mapaPorNome.set(props.nome_osm, feature);
      } else {
        soLista.push(feature);
        qtdOcorrenciasSoLista += ocorrencias.length;
      }
    });

    elConta.textContent = String(comLinha.length);
    atualizarAviso(elAviso, qtdOcorrenciasLinha, qtdOcorrenciasSoLista);

    map.addSource('vias-ocorrencias', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: comLinha }
    });
    const antesVias = map.getLayer('predios-altura')
      ? 'predios-altura'
      : (map.getStyle().layers.find(l => l.type === 'symbol') || {}).id;
    map.addLayer({
      id: 'vias-ocorrencias-line',
      type: 'line',
      source: 'vias-ocorrencias',
      layout: {
        visibility: chkVias.checked ? 'visible' : 'none',
        'line-cap': 'round',
        'line-join': 'round'
      },
      paint: {
        'line-color': '#6d28d9',
        'line-width': 3,
        'line-opacity': 0.9,
        'line-dasharray': [2, 2]
      }
    }, antesVias);

    const popupVias = new maplibregl.Popup({ offset: 12, maxWidth: '340px', closeOnClick: false });
    registrarFechadorPopup(() => popupVias.remove());

    function abrirPopupVia(props, lngLat) {
      if (fecharPopupsOutros) fecharPopupsOutros();
      popupVias.setLngLat(lngLat).setDOMContent(montarConteudoPopup(props)).addTo(map);
    }

    function irParaVia(feature) {
      if (!chkVias.checked) {
        chkVias.checked = true;
        if (map.getLayer('vias-ocorrencias-line')) {
          map.setLayoutProperty('vias-ocorrencias-line', 'visibility', 'visible');
        }
      }
      if (pararGiro) pararGiro();
      if (recolherPainelMobile) recolherPainelMobile();
      const bounds = boundsVia(feature);
      if (bounds) {
        map.fitBounds(bounds, {
          padding: paddingVia(),
          maxZoom: 17.5,
          pitch: 35,
          bearing: -20,
          duration: 1200
        });
      }
      const centro = pontoMedioVia(feature);
      if (centro) abrirPopupVia(feature.properties || {}, centro);
      const info = document.getElementById('info');
      if (info) info.textContent = textoInfoVia(feature.properties || {});
    }

    chkVias.addEventListener('change', (e) => {
      const visivel = e.target.checked ? 'visible' : 'none';
      if (map.getLayer('vias-ocorrencias-line')) {
        map.setLayoutProperty('vias-ocorrencias-line', 'visibility', visivel);
      }
      if (!e.target.checked) popupVias.remove();
    });

    map.on('click', 'vias-ocorrencias-line', (e) => {
      if (obterModoEditar && obterModoEditar()) return;
      const camadasPrioridade = map.getStyle().layers
        .filter(l => l.type === 'fill-extrusion' || l.id === 'lugares-ponto' || l.id === 'lugares-rotulo')
        .map(l => l.id);
      const sobreOutro = map.queryRenderedFeatures(e.point, { layers: camadasPrioridade }).length > 0;
      const clicada = e.features && e.features[0];
      if (!clicada) return;
      const nomeOsm = clicada.properties && clicada.properties.nome_osm;
      const original = mapaPorNome.get(nomeOsm);
      let props = original ? (original.properties || {}) : (clicada.properties || {});
      if (typeof props.ocorrencias === 'string') {
        try {
          props = Object.assign({}, props, { ocorrencias: JSON.parse(props.ocorrencias) });
        } catch (_) {
          props = Object.assign({}, props, { ocorrencias: [] });
        }
      }
      if (!sobreOutro) {
        const info = document.getElementById('info');
        if (info) info.textContent = textoInfoVia(props);
      }
      abrirPopupVia(props, e.lngLat);
    });
    map.on('mouseenter', 'vias-ocorrencias-line', () => { map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', 'vias-ocorrencias-line', () => { map.getCanvas().style.cursor = ''; });
    map.on('click', (e) => {
      if (!map.queryRenderedFeatures(e.point, { layers: ['vias-ocorrencias-line'] }).length) popupVias.remove();
    });

    elLista.textContent = '';
    comLinha.forEach(feature => {
      const props = feature.properties || {};
      const ocorrencias = Array.isArray(props.ocorrencias) ? props.ocorrencias : [];
      const li = document.createElement('li');
      const botao = document.createElement('button');
      botao.type = 'button';
      botao.textContent = props.nome_osm || 'Rua citada';
      const detalhe = document.createElement('span');
      detalhe.className = 'cat';
      const partes = [];
      const bairros = resumoBairros(ocorrencias);
      if (bairros) partes.push(bairros);
      if (ocorrencias.length > 1) partes.push(ocorrencias.length + ' itens');
      detalhe.textContent = partes.join(' · ');
      if (detalhe.textContent) botao.appendChild(detalhe);
      botao.addEventListener('click', () => irParaVia(feature));
      li.appendChild(botao);
      elLista.appendChild(li);
    });

    if (soLista.length) {
      const cab = document.createElement('li');
      cab.className = 'vias-so-lista-titulo';
      cab.textContent = 'Só na lista (local exato não mapeado)';
      elLista.appendChild(cab);

      soLista.forEach(feature => {
        const props = feature.properties || {};
        const ocorrencias = Array.isArray(props.ocorrencias) ? props.ocorrencias : [];
        const li = document.createElement('li');
        const box = document.createElement('div');
        box.className = 'via-so-lista';
        const titulo = document.createElement('div');
        titulo.textContent = props.nome_osm || (ocorrencias[0] && ocorrencias[0].local) || 'Rua citada';
        const detalhe = document.createElement('span');
        detalhe.className = 'cat';
        const partes = [];
        const bairros = resumoBairros(ocorrencias);
        if (bairros) partes.push(bairros);
        partes.push('local exato não mapeado');
        detalhe.textContent = partes.join(' · ');
        box.append(titulo, detalhe);
        li.appendChild(box);
        elLista.appendChild(li);
      });
    }

    elLista.hidden = !comLinha.length && !soLista.length;
  }

  window.addEventListener('maquete:camadas-prontas', (evento) => {
    if (evento && evento.detail && evento.detail.map) {
      inicializarVias(evento.detail);
    }
  });
})();
