"""Build the World outlines: one accurate shape per place, for the screens that draw a place on its own (one-off).

The maps, the globe and the scoring keep the registry's shapes. Only run this again for a newer source or a
changed fix, then run `npm test` and look at the outlines that changed.

  # 1.1 GB; listed in https://data.fieldmaps.io/adm0.json as osm_all_adm0, 2025-07-29
  # sha256 aa328af1c82da464f234423a42fad1c8ff33ad0ce20f42b7d4745788713ef3dc
  curl -O https://data.fieldmaps.io/adm0/osm/all/adm0_polygons.parquet
  python3 -I scripts/build-outlines.py adm0_polygons.parquet

Needs duckdb, numpy and shapely 2.1 or newer. Takes a few minutes and about 10 GB of memory.

Then, each time, for the two places that share an island (Sint Maarten and Saint Martin: each is drawn with all of it):

  node scripts/share-island-outlines.mjs

In:
  adm0_polygons.parquet                    coasts from OpenStreetMap, borders from the U.S. Department of State, joined
                                           by FieldMaps, with disputed land as pieces of its own (ODbL 1.0)
  public/data/country-registry.json        today's map in full detail: who has which land
  public/data/country-registry.min.json    today's outlines: which islands are drawn
  public/data/world-facts.json             land borders, for Silhouette's neighbour clues
  scripts/data/major-lakes-ne10m.geojson   the lakes the maps show as water
  scripts/data/outline-fixes.json          where today's map is kept instead of the source, and why
Out:
  public/data/outlines/{ID}.json           one per place, about 1 kB (the format is described in src/data/outlines.ts)
  public/data/outlines.json                the same files in one, for the offline copy
"""
import json
import math
import sys
import zlib
from pathlib import Path

import duckdb
import numpy as np
import shapely
from shapely.geometry import shape

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / 'public/data'
EARTH_KM = 6371.0

# The box an outline is drawn in (OutlinePreview.tsx). Simplified to a third of a unit, about a third of a phone's pixel.
BOX_W, BOX_H, BOX_PAD = 280, 220, 18
TOLERANCE = 0.35
# Each line gets the coarsest of these grids (degrees) that moves its points by less than half the tolerance.
STEPS = (5e-2, 2e-2, 1e-2, 5e-3, 2e-3, 1e-3, 5e-4, 2e-4, 1e-4, 5e-5, 2e-5, 1e-5, 5e-6, 2e-6, 1e-6)
# 64 characters that need no escaping in JSON: five bits of a number each, and one that says whether more follow.
ALPHABET = ''.join(chr(c) for c in range(35, 127) if c != 92)[:64]


# --- Shapes ------------------------------------------------------------------------------------------------

def polygons(geometry):
    """Every polygon in a geometry (or in a list of them), and nothing else."""
    if isinstance(geometry, (list, tuple, np.ndarray)):
        return [p for g in geometry for p in polygons(g)]
    if geometry.geom_type == 'Polygon':
        return [] if geometry.is_empty else [geometry]
    return polygons(list(geometry.geoms)) if hasattr(geometry, 'geoms') else []


def valid(polys):
    return polygons([p if shapely.is_valid(p) else shapely.make_valid(p) for p in polys])


def ring_km2(coords):
    """As sinusoidalAreaKm2 in src/lib/geo.ts."""
    x = np.radians(coords[:, 0]) * np.cos(np.radians(coords[:, 1]))
    y = np.radians(coords[:, 1])
    return abs(np.sum((x[:-1] + x[1:]) * (y[1:] - y[:-1]))) / 2 * EARTH_KM**2


def area_km2(polygon):
    return ring_km2(shapely.get_coordinates(polygon.exterior))


def crosses_180(coords):
    """Whether the shape is narrower with the Pacific in the middle (shouldWrapLongitudeFit in src/lib/geo.ts)."""
    lng = coords[:, 0]
    east = np.where(lng < 0, lng + 360, lng)
    return np.ptp(east) + 1e-6 < np.ptp(lng)


def eastward(geometry):
    return shapely.transform(geometry, lambda c: np.column_stack([np.where(c[:, 0] < 0, c[:, 0] + 360, c[:, 0]), c[:, 1]]))


def drawn_by_the_app(polys):
    """outlinePolygons in src/lib/geo.ts: the largest part, the islands near it, and any other big part."""
    if len(polys) <= 1:
        return list(polys)

    def gap(a, b):
        lng = min(max(0, a[0] - (b[2] + turn), b[0] + turn - a[2]) for turn in (0, 360, -360))
        lat = max(0, a[1] - b[3], b[1] - a[3])
        middle = math.radians((max(a[1], b[1]) + min(a[3], b[3])) / 2)
        return math.hypot(lng * math.cos(middle), lat) * 111.195

    def diagonal(b):
        return math.hypot((b[2] - b[0]) * math.cos(math.radians((b[1] + b[3]) / 2)), b[3] - b[1]) * 111.195

    items = sorted(((area_km2(p), p.bounds, p) for p in polys), key=lambda item: -item[0])
    largest = items[0][0]
    chosen, group = [items[0]], items[0][1]
    waiting = [item for item in items[1:] if item[0] >= largest * 0.0005]
    while True:
        reach = max(150, diagonal(group) * 0.25)
        big = max(largest * 0.25, 10_000)
        near = [item for item in waiting if item[0] >= big or any(gap(c[1], item[1]) <= reach for c in chosen)]
        if not near:
            return [item[2] for item in chosen]
        chosen += near
        waiting = [item for item in waiting if not any(item is n for n in near)]
        boxes = np.array([item[1] for item in chosen])
        group = (*boxes[:, :2].min(0), *boxes[:, 2:].max(0))


class Frame:
    """The app's picture of an outline: equal-area, centred on the shape, scaled to fill the box."""

    def __init__(self, polys):
        coords = np.concatenate([shapely.get_coordinates(p.exterior) for p in polys])
        self.wrap = crosses_180(coords)
        lng = np.where(coords[:, 0] < 0, coords[:, 0] + 360, coords[:, 0]) if self.wrap else coords[:, 0]
        self.lng = (lng.min() + lng.max()) / 2
        self.lat = math.radians((coords[:, 1].min() + coords[:, 1].max()) / 2)
        width, height = np.ptp(self.project(coords), axis=0)
        self.scale = min((BOX_W - 2 * BOX_PAD) / width, (BOX_H - 2 * BOX_PAD) / height)

    def project(self, coords):
        """Radians from the centre (lambertAzimuthal in src/lib/projection.ts)."""
        lng, lat = np.radians(coords[:, 0] - self.lng), np.radians(coords[:, 1])
        cos_c = math.sin(self.lat) * np.sin(lat) + math.cos(self.lat) * np.cos(lat) * np.cos(lng)
        k = np.sqrt(2 / np.maximum(1e-9, 1 + cos_c))
        return np.column_stack([k * np.cos(lat) * np.sin(lng), k * (math.cos(self.lat) * np.sin(lat) - math.sin(self.lat) * np.cos(lat) * np.cos(lng))])

    def units(self, coords):
        return self.project(coords) * self.scale


# --- Reading -----------------------------------------------------------------------------------------------

def read_source(path):
    """{piece: (the place's code, its polygons)}; disputed pieces have codes starting with X."""
    db = duckdb.connect()
    db.execute("INSTALL spatial; LOAD spatial; SET enable_progress_bar = false")
    rows = db.execute("SELECT adm0_src, iso_3, ST_AsWKB(geometry) FROM read_parquet(?)", [str(path)]).fetchall()
    return {piece: (iso, shapely.get_parts(shapely.from_wkb(bytes(wkb)))) for piece, iso, wkb in rows}


def read_registry():
    """Today's map in full detail: ({place: shape}, {name: shape of land outside the quiz})."""
    registry = json.loads((DATA / 'country-registry.json').read_text())
    places = {c['iso3']: shapely.make_valid(shape(c['geometry'])) for c in registry['countries']}
    return places, {c['name']: shapely.make_valid(shape(c['geometry'])) for c in registry['contextLand']}


def read_todays_outlines():
    """Today's simplified shapes, as the app decodes them (src/lib/registryArcs.ts): {place: all its polygons}."""
    registry = json.loads((DATA / 'country-registry.min.json').read_text())
    arcs = [np.cumsum(np.array(a).reshape(-1, 2), axis=0) / registry['topology']['quantization'] for a in registry['topology']['arcs']]

    def ring(refs):
        lines = [arcs[r] if r >= 0 else arcs[~r][::-1] for r in refs]
        return np.concatenate([line[1 if i else 0:] for i, line in enumerate(lines)])

    def decode(geometry):
        shapes = [geometry['arcs']] if geometry['type'] == 'Polygon' else geometry['arcs']
        return [shapely.Polygon(ring(rings[0]), [ring(r) for r in rings[1:]]) for rings in shapes]

    return {c['iso3']: decode(c['geometry']) for c in registry['countries']}


# --- Who has which land ------------------------------------------------------------------------------------

def owners(pieces, places, outside):
    """Each piece of the source goes to whoever has most of it on today's map, so disputed land stays where it was."""
    everyone = {**places, **{f'outside:{name}': g for name, g in outside.items()}}
    names = list(everyone)
    tree = shapely.STRtree([everyone[n] for n in names])
    owned = {place: [] for place in places}
    for piece, (iso, polys) in pieces.items():
        area = shapely.area(polys)
        large = polys[area >= area.max() * 1e-5]
        rough = shapely.make_valid(shapely.simplify(shapely.multipolygons(large), max(min(math.sqrt(area.max()) * 0.002, 0.005), 1e-5)))
        shares = {names[i]: shapely.area(shapely.intersection(rough, everyone[names[i]])) / shapely.area(rough) for i in tree.query(rough)}
        most = max(shares, key=shares.get, default=None)
        owner = most if most and shares[most] > 0.5 else iso
        if owner in owned:
            owned[owner].append(piece)
    return owned


def keep_today(polys, today, area):
    """The shape with everything inside `area` replaced by today's map."""
    touching = shapely.intersects(polys, area)
    if not touching.any() and not today.intersects(area):
        return polys
    outside = shapely.union_all(polys[touching]).difference(area)
    return np.array([*polys[~touching], *polygons(shapely.union_all([outside, today.intersection(area)]))], dtype=object)


def cut(polys, hole):
    touching = shapely.intersects(polys, hole)
    return np.array([*polys[~touching], *polygons([p.difference(hole) for p in polys[touching]])], dtype=object) if touching.any() else polys


def beyond(land, today, degrees=0.05):
    """Land on the far side of one of today's borders, carried out past its other edges: the source draws those elsewhere."""
    return land.union(land.buffer(degrees).difference(today))


def open_water(area, everyone):
    """Today's water inside `area`, without the strips less than about 1 km wide where two coastlines merely differ."""
    land = shapely.union_all([g.intersection(area) for g in everyone if g.intersects(area)])
    return area.difference(land).buffer(-0.004).buffer(0.004)


def cut_lakes(polys, lakes):
    """The source draws the Great Lakes and the Caspian as coast, but not the maps' other lakes."""
    out = []
    for p in polys:
        near = [lake for lake in lakes if lake.intersects(shapely.box(*p.bounds))]
        if near:
            rough = shapely.simplify(p, 0.005).buffer(0)
            near = [lake for lake in near if rough.intersection(lake).area > 0.02]
        out += polygons(p.difference(shapely.union_all(near))) if near else [p]
    return np.array(out, dtype=object)


def compose(pieces, places, outside, fixes):
    """Everything each place has, in full detail."""
    lakes = [shapely.make_valid(shape(f['geometry'])) for f in json.loads((ROOT / 'scripts/data/major-lakes-ne10m.geojson').read_text())['features']]
    todays = [shapely.box(*fix['box']) for fix in fixes['todaysMap']]
    water = [open_water(shapely.box(*fix['box']), [*places.values(), *outside.values()]) for fix in fixes['openWater']]
    owned = owners(pieces, places, outside)
    owned['CYP'] += ['XUK_1', 'XUK_2']  # the two British bases: part of the island (WM, 16 Dec 2026)
    shapes = {}
    for place, names in owned.items():
        polys = np.concatenate([pieces[n][1] for n in names])
        area = shapely.area(polys)
        polys = np.array(valid(polys[area >= area.max() * 1e-5]), dtype=object)  # the rest are rocks
        if len(names) > 1:
            polys = np.array(polygons(shapely.union_all(polys)), dtype=object)
        for fix in fixes['outsideTheQuiz']:
            if fix['place'] == place:
                polys = cut(polys, beyond(outside[fix['land']], places[place]))
        for box in todays:
            polys = keep_today(polys, places[place], box)
        for hole in water:
            polys = cut(polys, hole)
        shapes[place] = cut_lakes(polys, lakes)
    # One island, with no gaps left between its pieces.
    whole = shapely.union_all(shapes['CYP']).buffer(1e-6).buffer(-1e-6)
    shapes['CYP'] = np.array([shapely.Polygon(p.exterior) for p in polygons(whole)], dtype=object)
    return shapes


def counted_part(polys, places, outside):
    """Cyprus without the north and the UN buffer zone, which are drawn in grey. Returns (the whole island, the part that counts).

    The coast is the source's and the dividing line is today's map's, carried out to the new coast.
    """
    north = shapely.union_all([outside['Turkish Republic of Northern Cyprus'], outside['United Nations Buffer Zone in Cyprus']]).buffer(1e-6)
    south = shapely.union_all([places['CYP'], outside['Akrotiri Sovereign Base Area'], outside['Dhekelia Cantonment']]).buffer(1e-6)
    grey = beyond(north, south)
    whole = shapely.union_all(polys)
    counted = [p for p in polygons(whole.difference(grey)) if area_km2(p) > 3]
    rest = whole.difference(shapely.union_all(counted))
    # Joined again, so that the whole island has the two points where the dividing line meets its coast.
    return polygons(shapely.union_all([*counted, rest])), counted


# --- What is drawn -----------------------------------------------------------------------------------------

def chosen(polys, today, left_out):
    """The same islands as today, each of them whole, with any others inside the same frame that are big enough to see.

    Then land within 10 km that today's map lacks, if it is a twentieth of the largest island (the west of Saint
    Martin, Singapore's Jurong Island) or hardly changes the picture's size. What today leaves out stays out.
    """
    area = np.array([area_km2(p) for p in polys])
    largest = area.max()
    visible = min(largest * 0.0003, 1.5 * (EARTH_KM / Frame(today).scale) ** 2)  # 1.5 square units of the picture
    if crosses_180(np.concatenate([shapely.get_coordinates(p) for p in today])):
        east, today, left_out = ([eastward(p) for p in some] for some in (polys, today, left_out))
    else:
        east = polys
    west, south, right, north = shapely.total_bounds(today)
    frame = shapely.box(west, south, right, north).buffer(0.02 * max(right - west, north - south))
    keep = (area >= visible) & shapely.within(east, frame)
    tree = shapely.STRtree(east)
    for old in valid(today):
        for i in tree.query(old):
            keep[i] |= shapely.intersection(shapely.make_valid(east[i]), old).area >= 0.15 * old.area

    close, far = shapely.union_all(valid(today)), shapely.union_all(valid(left_out))
    others = [i for i in np.argsort(-area) if not keep[i] and area[i] >= largest * 0.003]
    others = [i for i in others if shapely.dwithin(close, east[i], 10 / 111) and not far.intersects(east[i])]
    for i in others:
        keep[i] = area[i] >= largest * 0.05
    for i in others:
        if not keep[i]:
            drawn = [p for p, k in zip(polys, keep) if k]
            keep[i] = Frame([*drawn, polys[i]]).scale > 0.97 * Frame(drawn).scale
    return [p for p, k in zip(polys, keep) if k]


def clues(facts, drawn_today, all_today):
    """Silhouette's neighbour clues, as landNeighbours in src/engine/silhouette.ts chooses them: {place: [ids, shortest border first]}."""

    def sample(polys, holes):
        rings = [r for p in polys for r in ((p.exterior, *p.interiors) if holes else (p.exterior,))]
        coords = np.concatenate([shapely.get_coordinates(r) for r in rings])
        return np.radians(coords[:: max(1, math.ceil(len(coords) / 400))])

    def within(a, b, km):
        lat = (b[None, :, 1] - a[:, None, 1]) / 2
        lng = (b[None, :, 0] - a[:, None, 0]) / 2
        h = np.sin(lat) ** 2 + np.cos(a[:, None, 1]) * np.cos(b[None, :, 1]) * np.sin(lng) ** 2
        return bool((2 * EARTH_KM * np.arcsin(np.sqrt(h)) <= km).any())

    near = {}
    for unit in facts['units']:
        place = unit['id']
        links = [n for n in unit['neighbours'] if n['kind'] == 'land' and n['id'] in all_today]
        if len(drawn_today[place]) < len(all_today[place]):
            seen = sample(drawn_today[place], True)
            links = [n for n in links if within(seen, sample(all_today[n['id']], False), 150)]
        near[place] = [n['id'] for n in sorted(links, key=lambda n: (n.get('borderKm', 0), n['id']))]
    return near


def far_parts(shapes, drawn, near):
    """Land that a place's own outline leaves out but that borders a neighbour: French Guiana, when France is drawn beside Brazil."""
    def rough(polys):
        return valid(shapely.simplify(np.array(polys, dtype=object), 0.005))

    away = {}
    outlines = {place: shapely.union_all(rough(polys)) for place, polys in drawn.items()}
    for place, neighbours in near.items():
        here = outlines[place].buffer(0.03) if neighbours else None
        for other in neighbours:
            if not outlines[other].intersects(here):
                away.setdefault(other, set()).update(i for i, p in enumerate(shapes[other]) if p.intersects(here))
    return {place: [shapes[place][i] for i in sorted(parts)] for place, parts in away.items() if parts}


# --- Lines -------------------------------------------------------------------------------------------------

def cut_into_lines(entries):
    """Cuts every ring where three borders meet, and keeps each line once, however many shapes use it.

    Returns the lines, who uses each, and each shape as polygons of rings of (line, reversed).
    """
    coords, meta = [], []
    for i, polys in enumerate(entries):
        for j, p in enumerate(polys):
            for ring in (p.exterior, *p.interiors):
                c = shapely.get_coordinates(ring)[:-1]
                if len(c) >= 3:
                    coords.append(c)
                    meta.append((i, j, len(c)))
    flat = np.concatenate(coords)
    end = np.cumsum([n for *_, n in meta])
    start = np.concatenate([[0], end[:-1]])
    grid = np.round(flat * 1e7).astype(np.int64)
    _, vertex = np.unique(((grid[:, 0] + (1 << 31)) << 32) | (grid[:, 1] + (1 << 31)), return_inverse=True)
    following = np.arange(len(flat)) + 1
    following[end - 1] = start
    a, b = vertex, vertex[following]
    count = int(vertex.max()) + 1
    edges = np.unique((np.minimum(a, b) * count + np.maximum(a, b))[a != b])
    meets = np.bincount(edges // count, minlength=count) + np.bincount(edges % count, minlength=count) > 2

    lines, users, known = [], [], {}
    shapes = [[[] for _ in polys] for polys in entries]

    def add(v, c, i):
        forward, backward = (v[0], v[1], v[-1], len(v)), (v[-1], v[-2], v[0], len(v))
        turned = backward < forward
        key = min(forward, backward)
        if key not in known:
            known[key] = len(lines)
            lines.append(c[::-1] if turned else c)
            users.append(set())
        users[known[key]].add(i)
        return known[key], turned

    for (i, j, _), s, e in zip(meta, start, end):
        v, c = vertex[s:e], flat[s:e]
        new = np.concatenate([[True], v[1:] != v[:-1]])
        v, c = v[new], c[new]
        if len(v) > 1 and v[0] == v[-1]:
            v, c = v[:-1], c[:-1]
        if len(v) < 3:
            continue
        cuts = np.flatnonzero(meets[v])
        first = cuts[0] if len(cuts) else int(np.argmin(v))
        v, c = np.roll(v, -first), np.roll(c, -first, axis=0)
        v, c = np.append(v, v[0]), np.vstack([c, c[:1]])
        ends = np.append(cuts - first, len(v) - 1) if len(cuts) else np.array([0, len(v) - 1])
        shapes[i][j].append([add(v[x:y + 1], c[x:y + 1], i) for x, y in zip(ends[:-1], ends[1:])])
    return lines, users, shapes


def with_points_along(line, degrees=0.2):
    """A long straight border is a curve in the picture, so it needs points along it."""
    out = [line[:1]]
    for a, b in zip(line[:-1], line[1:]):
        n = max(1, math.ceil(math.hypot(*(b - a)) / degrees))
        out.append(a + (b - a) * (np.arange(1, n + 1) / n)[:, None] if n > 1 else b[None])
    return np.concatenate(out)


def simplified(line, frame):
    """Douglas-Peucker in the picture of the smallest place that uses the line, so that every user gets the same one."""
    def keep(xy, tolerance):
        if len(xy) <= 2:
            return np.arange(len(xy))
        numbered = shapely.linestrings(np.column_stack([xy, np.arange(len(xy))]))
        return shapely.get_coordinates(shapely.simplify(numbered, tolerance, preserve_topology=False), include_z=True)[:, 2].astype(int)

    xy = frame.units(line)
    if not (len(line) > 3 and np.array_equal(line[0], line[-1])):
        return line[keep(xy, TOLERANCE)]
    # A ring of its own: two halves, and never less than a triangle.
    far = int(np.argmax(np.hypot(*(xy - xy[0]).T)))
    size = np.ptp(xy, axis=0).max()
    tolerance = min(TOLERANCE, size * (0.3 if size < 1.5 else 0.12))
    index = np.concatenate([keep(xy[: far + 1], tolerance), keep(xy[far:], tolerance)[1:] + far])
    if len(index) < 4:
        chord = xy[far] - xy[0]
        off = np.abs((xy[:, 0] - xy[0, 0]) * chord[1] - (xy[:, 1] - xy[0, 1]) * chord[0])
        index = np.unique([0, int(np.argmax(off)), far, len(xy) - 1])
    return line[index]


def on_grid(line, frame):
    """The line as whole numbers on the coarsest grid that is fine enough: (number of the grid, points)."""
    degrees = TOLERANCE * 0.45 / frame.scale * EARTH_KM / 111.195
    step = next((i for i, s in enumerate(STEPS) if s <= degrees), len(STEPS) - 1)
    points = np.round(line / STEPS[step]).astype(int)
    return step, points[np.concatenate([[True], np.any(points[1:] != points[:-1], axis=1)])]


def as_text(step, points):
    out = []
    moves = np.diff(points, axis=0, prepend=[[0, 0]]).ravel().tolist()
    for n in [step, *((m << 1) ^ (m >> 63) for m in moves)]:
        while n >= 32:
            out.append(ALPHABET[32 | (n & 31)])
            n >>= 5
        out.append(ALPHABET[n])
    return ''.join(out)


def encode(entries):
    """Each shape (a list of polygons) as the app reads it: polygons of rings of [text] or [text, 1] for a line run backwards."""
    frames = [Frame(polys) for polys in entries]
    lines, users, shapes = cut_into_lines(entries)
    grids = []
    for line, who in zip(lines, users):
        frame = max((frames[i] for i in who), key=lambda f: f.scale)
        grids.append(on_grid(simplified(with_points_along(line), frame), frame))
    texts = [as_text(*g) for g in grids]

    def visible(ring):
        points = np.concatenate([grids[n][1] * STEPS[grids[n][0]] for n, _ in ring])
        return len(np.unique(np.round(points, 7), axis=0)) >= 3

    out = []
    for polys in shapes:
        shown = [[[[texts[n], 1] if turned else [texts[n]] for n, turned in ring] for ring in rings if visible(ring)] for rings in polys if rings and visible(rings[0])]
        out.append(shown)
    return out


# --- Writing -----------------------------------------------------------------------------------------------

def build(pieces):
    fixes = json.loads((ROOT / 'scripts/data/outline-fixes.json').read_text())
    places, outside = read_registry()
    all_today = read_todays_outlines()
    norway = shapely.box(4, 57, 32, 72)  # outlineFrame in src/data/world-aliases.ts: the mainland, without Svalbard
    in_frame = {**all_today, 'NOR': [p for p in all_today['NOR'] if shapely.box(*p.bounds).centroid.within(norway)]}
    drawn_today = {place: drawn_by_the_app(polys) for place, polys in in_frame.items()}

    shapes = compose(pieces, places, outside, fixes)
    shapes['CYP'], counted = counted_part(shapes['CYP'], places, outside)
    left_out = {place: [p for p in polys if not any(p is q for q in drawn_today[place])] for place, polys in all_today.items()}
    drawn = {place: chosen(polys, drawn_today[place], left_out[place]) for place, polys in shapes.items()}
    near = clues(json.loads((DATA / 'world-facts.json').read_text()), drawn_today, all_today)
    away = far_parts(shapes, drawn, near)

    ids = sorted(shapes)
    keys = [*((i, 'polygons') for i in ids), ('CYP', 'counted'), *((i, 'away') for i in sorted(away))]
    encoded = encode([{'polygons': drawn, 'counted': {'CYP': counted}, 'away': away}[kind][place] for place, kind in keys])
    files = {place: {'id': place, 'near': near[place]} for place in ids}
    for (place, kind), polys in zip(keys, encoded):
        files[place][kind] = polys
    return files


def write(files):
    folder = DATA / 'outlines'
    folder.mkdir(exist_ok=True)
    for old in folder.glob('*.json'):
        old.unlink()
    sizes = {}
    for place, file in files.items():
        text = json.dumps(file, separators=(',', ':'))
        (folder / f'{place}.json').write_text(text)
        sizes[place] = len(zlib.compress(text.encode(), 9))
    text = json.dumps(files, separators=(',', ':'))
    (DATA / 'outlines.json').write_text(text)
    middle = sorted(sizes.values())[len(sizes) // 2]
    largest = max(sizes, key=sizes.get)
    print(f'{len(files)} outlines. Compressed: {middle} bytes in the middle, {sizes[largest]} the largest ({largest}), {len(zlib.compress(text.encode(), 9))} for all in one')


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    write(build(read_source(sys.argv[1])))
