"""Build accurate outlines for Beijing, Tianjin, Shanghai and Hong Kong from OpenStreetMap (one-off), for the screens
that draw a place on its own. The China map, the globe and the scoring keep the World Bank shapes. Macau has had its
own since 6 Dec 2026 (derive-macau-outline.py).

Their neighbours Hebei, Jiangsu and Zhejiang get outlines too: today's shape, with the edge it shares with those cities
redrawn to match, so that the two fit together when one is a clue beside the other (Silhouette).

In (from https://overpass-api.de/api/interpreter; fetched 16 Dec 2026), in one folder:
  beijing.json, tianjin.json, shanghai.json, hongkong.json    [out:json];relation(ID);out geom;  IDs in PLACES
  coast-*.json    [out:json];way["natural"="coastline"](BOX);out geom;                           boxes in PLACES
Out: scripts/data/china-outlines-osm.geojson ((c) OpenStreetMap contributors, ODbL 1.0)

  python3 -I scripts/build-china-outlines.py FOLDER
  node scripts/add-china-outlines.mjs

Needs numpy and shapely 2.1 or newer. Left out: land cut off from the rest of its city (Beijing's two farms inside
Tianjin, which show as holes there; Tianjin's steelworks inside Hebei) and islets too small to see.
"""
import json
import math
import sys
from pathlib import Path

import numpy as np
import shapely
from shapely.geometry import LineString, Point, mapping, shape
from shapely.ops import polygonize, unary_union

ROOT = Path(__file__).resolve().parent.parent
SOURCE = Path(sys.argv[1])
GRID = 1e-5  # the China registry's grid, in degrees
KM = 111.195
# The box an outline is drawn in (OutlinePreview.tsx). Simplified to less than shows on a phone, and its points put on
# a grid of about an eighth of a unit, which makes the file smaller.
BOX_W, BOX_H, TOLERANCE = 280 - 36, 220 - 36, 0.7
GRIDS = {'CN-BJ': 1e-3, 'CN-TJ': 1e-3, 'CN-SH': 5e-4, 'CN-HK': 2e-4}

PLACES = {  # OSM relation, coastline file and its box
    'CN-BJ': ('beijing', 912940, None, None),
    'CN-TJ': ('tianjin', 912999, 'coast-tianjin', (38.4, 117.3, 39.4, 118.4)),
    'CN-SH': ('shanghai', 913067, 'coast-shanghai', (30.5, 120.8, 32.1, 122.6)),
    'CN-HK': ('hongkong', 913110, 'coast-hk', (22.1, 113.4, 22.65, 114.55)),
}
NEIGHBOURS = {'CN-HE': ('CN-BJ', 'CN-TJ'), 'CN-JS': ('CN-SH',), 'CN-ZJ': ('CN-SH',)}


def parts(geometry):
    if geometry.geom_type == 'Polygon':
        return [] if geometry.is_empty else [geometry]
    return [p for g in getattr(geometry, 'geoms', []) for p in parts(g)]


def km2(geometry):
    return sum(p.area * KM * KM * math.cos(math.radians(p.centroid.y)) for p in parts(geometry))


def elements(name):
    return json.loads((SOURCE / f'{name}.json').read_text())['elements']


def line(points):
    return LineString([(p['lon'], p['lat']) for p in points])


def admin_area(name, relation):
    """The whole administrative area, its sea included."""
    found = elements(name)[0]
    assert found['id'] == relation, name
    lines = {'outer': [], 'inner': []}
    for m in found['members']:
        if m['type'] == 'way' and m['role'] in lines:
            lines[m['role']].append(line(m['geometry']))
    area = {role: unary_union(list(polygonize(unary_union(ways)))) for role, ways in lines.items() if ways}
    return area['outer'].difference(area['inner']) if 'inner' in area else area['outer']


def land_of(area, coast):
    """Cuts the area along the coastline and keeps the pieces on its left, which OpenStreetMap makes the land side."""
    ways = [line(w['geometry']) for w in elements(coast) if w['type'] == 'way']
    cut = unary_union([area.boundary, *(w for w in ways if w.intersects(area))])
    pieces = [p for p in polygonize(cut) if area.contains(p.representative_point())]
    tree = shapely.STRtree(pieces)
    side = np.zeros(len(pieces))
    for way in ways:
        c = np.array(way.coords)
        for a, b in zip(c, c[1:]):
            d = b - a
            length = math.hypot(*d)
            if length < 1e-7:
                continue
            left = np.array([-d[1], d[0]]) / length * 2e-6
            for sign in (1, -1):
                for i in tree.query(Point((a + b) / 2 + sign * left), 'intersects'):
                    side[i] += sign * length
    return unary_union([p for p, s in zip(pieces, side) if s > 0])


def km_per_unit(geometry):
    w, s, e, n = geometry.bounds
    return max((e - w) * math.cos(math.radians((s + n) / 2)) / BOX_W, (n - s) / BOX_H) * KM


def seen(geometry):
    """The main land and the islands near it, without what is cut off from it or too small to see."""
    pieces = sorted(parts(geometry), key=km2, reverse=True)
    w, s, e, n = pieces[0].bounds
    unit = km_per_unit(pieces[0])
    near = shapely.box(w, s, e, n).buffer(0.35 * max(e - w, n - s), join_style='mitre')
    return [p for p in pieces if km2(p) >= 1.5 * unit**2 and near.contains(p)], unit


areas = {i: admin_area(name, relation) for i, (name, relation, _, _) in PLACES.items()}
whole = {i: land_of(areas[i], coast) if coast else areas[i] for i, (_, _, coast, _) in PLACES.items()}
outlines = {}
for ids in (('CN-BJ', 'CN-TJ'), ('CN-SH',), ('CN-HK',)):  # Beijing and Tianjin together: they share a border
    found = {i: seen(whole[i]) for i in ids}
    if 'CN-BJ' in found:
        # The farms are inside Tianjin: not cut off by distance, but by not touching the rest.
        found['CN-BJ'] = (found['CN-BJ'][0][:1], found['CN-BJ'][1])
    pieces = [shapely.set_precision(p, 1e-7) for i in ids for p in found[i][0]]
    tolerance = min(unit for _, unit in found.values()) * TOLERANCE / KM
    simple = list(shapely.coverage_simplify(pieces, tolerance))
    for i in ids:
        mine, simple = simple[:len(found[i][0])], simple[len(found[i][0]):]
        outlines[i] = shapely.set_precision(unary_union(mine), GRIDS[i])

registry = json.loads((ROOT / 'public/data/prc-province-registry.min.json').read_text())
q, arcs = registry['topology']['quantization'], [np.cumsum(np.reshape(a, (-1, 2)), axis=0) for a in registry['topology']['arcs']]


def ring(refs):
    lines = [arcs[~r][::-1] if r < 0 else arcs[r] for r in refs]
    return np.concatenate([lines[0], *(a[1:] for a in lines[1:])]) / q


def today(i):
    g = next(d for d in registry['divisions'] if d['divisionId'] == i)['geometry']
    rings = [g['arcs']] if g['type'] == 'Polygon' else g['arcs']
    return shapely.make_valid(shape({'type': 'MultiPolygon', 'coordinates': [[ring(r) for r in p] for p in rings]}))


for i, cities in NEIGHBOURS.items():
    was = today(i)
    city = unary_union([outlines[c] for c in cities])
    # Land that was the city's and is nobody's now goes to the neighbour it has an edge with; what is sea stays sea.
    sea = unary_union([areas[c].difference(whole[c]) for c in cities])
    apart = [p for c in cities for p in parts(whole[c]) if p.intersection(city).area < p.area / 2]  # Beijing's farms
    left = unary_union([today(c) for c in cities]).difference(unary_union([city, sea, *apart]))
    edge_with = lambda p, n: p.boundary.intersection(n.buffer(GRID)).length
    rivals = [today(n) for n in NEIGHBOURS if n != i and set(NEIGHBOURS[n]) & set(cities)]
    mine = [p for p in parts(left) if edge_with(p, was) > 20 * GRID and all(edge_with(p, was) >= edge_with(p, r) for r in rivals)]
    shape_now = shapely.difference(shapely.union_all([was, *mine], grid_size=GRID), city, grid_size=GRID)
    before = {tuple(p.representative_point().coords[0]) for p in parts(was)}
    kept = [p for p in parts(shape_now) if km2(p) > 2 or any(p.contains(Point(b)) for b in before)]
    outlines[i] = shapely.set_precision(unary_union(kept), GRID)

features = []
for i, g in outlines.items():
    assert shapely.is_valid(g), i
    before = today(i)
    print(f'{i}: {km2(before):8.0f} -> {km2(g):8.0f} km2, {shapely.get_num_coordinates(before)} -> {shapely.get_num_coordinates(g)} points, {len(parts(g))} parts, '
          f'{100 * km2(before.symmetric_difference(g)) / km2(g):.1f}% different')
    coordinates = [[[[round(x, 5), round(y, 5)] for x, y in r.coords] for r in (p.exterior, *p.interiors)] for p in parts(g)]
    features.append({'type': 'Feature', 'properties': {'id': i}, 'geometry': {'type': 'MultiPolygon', 'coordinates': coordinates}})
out = {'type': 'FeatureCollection', 'attribution': '© OpenStreetMap contributors, ODbL 1.0; Hebei, Jiangsu and Zhejiang: World Bank Official Boundaries, except beside the cities', 'features': features}
(ROOT / 'scripts/data/china-outlines-osm.geojson').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')) + '\n')
