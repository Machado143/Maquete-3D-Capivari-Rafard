"""Contornos (Open Buildings + OSM) x raster de altura -> GeoJSON com altura.

Uso:
  python scripts/processar_alturas.py --tif altura.tif --out dados/fontes/predios_altura.geojson \\
      --osm osm.geojson --ruas ruas.geojson \\
      --ob predios_capivari.geojson predios_rafard.geojson \\
      [--complemento dados/fontes/complemento_microsoft.geojson] [--correcoes dados/fontes/correcoes_altura.csv] \\
      [--max-altura 40] [--min-restante 0.4]

Requer: pip install numpy shapely pyproj tifffile imagecodecs

Altura: OSM height > OSM building:levels*3 > mediana do raster > padrão 3 m. Limitada a --max-altura.

--ob: contornos duplicados entre os arquivos (IoU > 0,5) são removidos antes do processamento.
      Ex.: contornos que cruzam a linha de divisão entre duas exportações.
Open Buildings: descarta se o centroide cai em prédio do OSM; recorta a parte sobre rua;
      descarta se sobra < min-restante da área, < 15 m² ou lado < 2,5 m.
--complemento: mesmo tratamento, e também descarta se mais de 30% da área sobrepõe um prédio já
      aceito (OSM ou --ob) ou se o centroide cai dentro dele.
"""
import argparse, csv, json, numpy as np, tifffile, shapely
from shapely.geometry import shape, mapping
from shapely import contains_xy
from shapely.ops import unary_union
from shapely.strtree import STRtree
from pyproj import Transformer

M_POR_PAV, PADRAO = 3.0, 3.0
# meia-largura estimada da via (m): premissa, não medida
MEIA = {'motorway': 9, 'trunk': 9, 'primary': 8, 'secondary': 6.5, 'tertiary': 6,
        'residential': 4.5, 'unclassified': 4.5, 'living_street': 4, 'pedestrian': 4,
        'service': 3, 'motorway_link': 5, 'trunk_link': 5, 'primary_link': 5,
        'secondary_link': 5, 'tertiary_link': 5}
LARGURA_MIN = 2.5    # m: lado menor do retângulo mínimo; abaixo disso é fragmento
AREA_MIN = 15.0      # m²
IOU_DUPLICADO = 0.5  # --ob: acima disso, o contorno é duplicata
SOBREPOSICAO_MAX = 0.3  # --complemento: fração da área que pode sobrepor prédio já aceito

def num(v):
    try: return float(str(v).replace(',', '.').split()[0])
    except Exception: return None

def carregar(arquivos):
    feats = []
    for arq in arquivos:
        with open(arq, encoding='utf-8') as fh:
            feats.extend(json.load(fh)['features'])
    return feats

def main(a_):
    page = tifffile.TiffFile(a_.tif).pages[0]
    a = page.asarray()
    S = page.tags['ModelPixelScaleTag'].value[0]
    X0, Y0 = page.tags['ModelTiepointTag'].value[3:5]
    t = Transformer.from_crs(4326, 32723, always_xy=True)
    t_inv = Transformer.from_crs(32723, 4326, always_xy=True)
    proj = lambda g: shapely.transform(g, lambda c: np.column_stack(t.transform(c[:, 0], c[:, 1])))

    def estimar(p):
        minx, miny, maxx, maxy = p.bounds
        c0, c1 = max(int(np.floor((minx - X0) / S)), 0), int(np.ceil((maxx - X0) / S))
        r0, r1 = max(int(np.floor((Y0 - maxy) / S)), 0), int(np.ceil((Y0 - miny) / S))
        sub = a[r0:r1 + 1, c0:c1 + 1]
        if not sub.size: return None
        cc, rr = np.meshgrid(np.arange(c0, c0 + sub.shape[1]), np.arange(r0, r0 + sub.shape[0]))
        v = sub[contains_xy(p, X0 + (cc + .5) * S, Y0 - (rr + .5) * S)]
        if v.size == 0:
            ci, ri = int((p.centroid.x - X0) // S), int((Y0 - p.centroid.y) // S)
            if 0 <= ri < a.shape[0] and 0 <= ci < a.shape[1]: v = np.array([a[ri, ci]])
        nz = v[v > 0]
        return float(np.median(nz)) if len(nz) else None

    osm_f = json.load(open(a_.osm, encoding='utf-8'))['features']
    osm_g = [shape(f['geometry']) for f in osm_f]
    osm_tree = STRtree(osm_g)

    vias = []
    if a_.ruas:
        for f in json.load(open(a_.ruas, encoding='utf-8'))['features']:
            w = MEIA.get(f['properties'].get('highway'))
            if w and f['geometry']['type'] == 'LineString':
                vias.append(proj(shape(f['geometry'])).buffer(w))
    via_tree = STRtree(vias) if vias else None

    def recorte_rua(g):
        """Devolve (geometria, 'cortado' | None) ou (None, 'rua') se o contorno deve sair."""
        if via_tree is None: return g, None
        p = proj(g)
        idx = via_tree.query(p)
        if not len(idx): return g, None
        u = unary_union([vias[i] for i in idx])
        r = p.difference(u)
        if r.is_empty: return None, 'rua'
        if r.geom_type != 'Polygon':
            r = max(r.geoms, key=lambda x: x.area)
        if r.area / p.area < a_.min_restante or r.area < AREA_MIN: return None, 'rua'
        if r.area < p.area - 0.5:
            mrr = r.minimum_rotated_rectangle.exterior.coords
            lados = sorted(np.hypot(mrr[i+1][0]-mrr[i][0], mrr[i+1][1]-mrr[i][1]) for i in range(2))
            if lados[0] < LARGURA_MIN: return None, 'rua'
            return shapely.transform(r, lambda c: np.column_stack(t_inv.transform(c[:, 0], c[:, 1]))), 'cortado'
        return g, None

    def remover_duplicados(feats):
        geoms = [proj(shape(f['geometry'])) for f in feats]
        tree = STRtree(geoms)
        drop = set()
        for i, p in enumerate(geoms):
            if i in drop: continue
            for j in tree.query(p):
                if j <= i or j in drop: continue
                inter = p.intersection(geoms[j]).area
                uni = p.union(geoms[j]).area
                if uni > 0 and inter / uni > IOU_DUPLICADO: drop.add(j)
        return [f for k, f in enumerate(feats) if k not in drop], len(drop)

    ob_feats, dup_ob = remover_duplicados(carregar(a_.ob))

    itens = list(zip(osm_f, osm_g))
    st_ob = {'osm': 0, 'rua': 0, 'cortado': 0}
    for f in ob_feats:
        g = shape(f['geometry'])
        if len(osm_tree.query(g.centroid, predicate='within')):
            st_ob['osm'] += 1; continue
        g2, motivo = recorte_rua(g)
        if g2 is None:
            st_ob['rua'] += 1; continue
        if motivo: st_ob[motivo] += 1
        itens.append((f, g2))

    comp_feats = []
    if a_.complemento:
        comp_feats, dup_comp = remover_duplicados(carregar([a_.complemento]))
        acc_utm = [proj(g) for _, g in itens]
        acc_tree = STRtree(acc_utm)
        st_c = {'osm': 0, 'rua': 0, 'cortado': 0, 'sobreposto': 0, 'aceitos': 0}
        for f in comp_feats:
            g = shape(f['geometry'])
            if len(osm_tree.query(g.centroid, predicate='within')):
                st_c['osm'] += 1; continue
            g2, motivo = recorte_rua(g)
            if g2 is None:
                st_c['rua'] += 1; continue
            p = proj(g2)
            dentro = len(acc_tree.query(p.centroid, predicate='within')) > 0
            sobre = any(p.intersection(acc_utm[j]).area > SOBREPOSICAO_MAX * p.area
                        for j in acc_tree.query(p))
            if dentro or sobre:
                st_c['sobreposto'] += 1; continue
            if motivo: st_c[motivo] += 1
            st_c['aceitos'] += 1
            itens.append((f, g2))

    out, erros, geoms_out = [], [], []
    cont = {'osm_height': 0, 'osm_levels': 0, 'raster': 0, 'padrao': 0}
    limitados = 0
    for f, g in itens:
        est = estimar(proj(g))
        pr = f['properties']
        h, lv = num(pr.get('height')), num(pr.get('building:levels'))
        if h: alt, fonte = h, 'osm_height'
        elif lv: alt, fonte = lv * M_POR_PAV, 'osm_levels'
        elif est: alt, fonte = est, 'raster'
        else: alt, fonte = PADRAO, 'padrao'
        cont[fonte] += 1
        if est is not None and (h or lv): erros.append(est - (h or lv * M_POR_PAV))
        if alt > a_.max_altura: alt = a_.max_altura; limitados += 1
        props = {'altura': round(alt, 1), 'fonte': fonte}
        if pr.get('name'): props['nome'] = pr['name']
        if pr.get('building') not in (None, 'yes'): props['tipo'] = pr['building']
        out.append({'type': 'Feature', 'properties': props,
                    'geometry': mapping(shapely.set_precision(g, 1e-6))})
        geoms_out.append(g)

    if a_.correcoes:
        arvore = STRtree(geoms_out)
        aplicadas, nao_achadas = 0, []
        with open(a_.correcoes, encoding='utf-8') as fh:
            linhas = [l for l in fh if l.strip() and not l.lstrip().startswith('#')]
        for r in csv.DictReader(linhas, skipinitialspace=True):
            try:
                lat, lon = float(r['lat']), float(r['lon'])
                alt = num(r.get('altura')) or ((num(r.get('andares')) or 0) * M_POR_PAV)
                if not alt: raise ValueError('sem altura nem andares')
            except Exception as e:
                nao_achadas.append((r, 'linha inválida: %s' % e)); continue
            ponto = shapely.geometry.Point(lon, lat)
            idx = list(arvore.query(ponto, predicate='within'))
            if idx:
                i = min(idx, key=lambda k: geoms_out[k].area)
            else:
                i = int(arvore.nearest(ponto))
                px, py = t.transform(lon, lat)
                near = shapely.ops.nearest_points(proj(geoms_out[i]), shapely.geometry.Point(px, py))
                if near[0].distance(near[1]) > 15:
                    nao_achadas.append((r, 'nenhum prédio a menos de 15 m')); continue
            out[i]['properties']['altura'] = round(alt, 1)
            out[i]['properties']['fonte'] = 'correcao'
            if r.get('nome'): out[i]['properties']['nome'] = r['nome'].strip()
            aplicadas += 1
        print('correções aplicadas: %d | não aplicadas: %d' % (aplicadas, len(nao_achadas)))
        for r, motivo in nao_achadas: print('  não aplicada (%s): %s' % (motivo, dict(r)))

    with open(a_.out, 'w', encoding='utf-8') as fh:
        json.dump({'type': 'FeatureCollection', 'features': out}, fh,
                  ensure_ascii=False, separators=(',', ':'))
    print('--ob: %d contornos, %d duplicados removidos | descartados: %d pelo OSM, %d pela rua, %d recortados'
          % (len(ob_feats), dup_ob, st_ob['osm'], st_ob['rua'], st_ob['cortado']))
    if a_.complemento:
        print('complemento: %d aceitos | %d sobrepostos a prédios já aceitos | %d pelo OSM | %d pela rua | %d recortados | %d duplicados removidos'
              % (st_c['aceitos'], st_c['sobreposto'], st_c['osm'], st_c['rua'], st_c['cortado'], dup_comp))
    print('prédios:', len(out), cont)
    print('alturas limitadas a %g m: %d' % (a_.max_altura, limitados))
    if erros:
        e = np.array(erros)
        print('validação (n=%d): erro médio %+.1f m, absoluto médio %.1f m' % (len(e), e.mean(), np.abs(e).mean()))

if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('--tif', required=True); p.add_argument('--out', required=True)
    p.add_argument('--osm', required=True); p.add_argument('--ruas')
    p.add_argument('--ob', nargs='+', required=True)
    p.add_argument('--complemento', help='GeoJSON de contornos complementares (ex.: Microsoft via VIDA)')
    p.add_argument('--correcoes', help='CSV de correções de altura (lat,lon,altura,andares,nome)')
    p.add_argument('--max-altura', type=float, default=40)
    p.add_argument('--min-restante', type=float, default=0.4)
    main(p.parse_args())
