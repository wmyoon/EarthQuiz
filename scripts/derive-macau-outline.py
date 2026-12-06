"""Derive Macau's land outline from OpenStreetMap (one-off; output: scripts/data/macau-land-osm.geojson).

The China registry's Macau shape (World Bank boundaries) is a 67-point sketch; Macau's own outline
(Learn, Silhouette, Bigger or Smaller) now uses this land outline instead (WM, 6 Dec 2026).

  # Macau SAR boundary, OSM relation 1867188, as GeoJSON -> admin.geojson
  # Overpass: way["natural"="coastline"](22.03,113.48,22.26,113.68);(._;>;);out body;  -> coast.json
  python3 -I scripts/derive-macau-outline.py admin.geojson coast.json > scripts/data/macau-land-osm.geojson
  node scripts/add-macau-outline.mjs

Needs numpy. Inputs (OSM, (c) OpenStreetMap contributors, ODbL):
  admin.geojson  the boundary of relation 1867188 (Macau SAR, includes its sea area)
  coast.json     Overpass JSON of natural=coastline ways around Macau
Output: Macau's land (admin area minus sea) as a GeoJSON MultiPolygon on stdout.

Method: rasterise at ~5 m, draw the coastline as 4-connected walls, flood the sea from points
known to be open water, keep what is inside the admin boundary and not sea, trace the cell
edges into rings and simplify them (Ramer-Douglas-Peucker, ~1.5 cells).
"""
import json
import math
import sys
from collections import deque

import numpy as np

admin_path, coast_path = sys.argv[1], sys.argv[2]
admin = json.load(open(admin_path))
coast = json.load(open(coast_path))

CELL_M = 5.0
PAD = 0.01
rings = [ring for poly in admin['coordinates'] for ring in poly]
lons = [p[0] for r in rings for p in r]
lats = [p[1] for r in rings for p in r]
lon0, lon1 = min(lons) - PAD, max(lons) + PAD
lat0, lat1 = min(lats) - PAD, max(lats) + PAD
mid = math.radians((lat0 + lat1) / 2)
dlat = CELL_M / 111_320.0
dlon = CELL_M / (111_320.0 * math.cos(mid))
W = int(math.ceil((lon1 - lon0) / dlon))
H = int(math.ceil((lat1 - lat0) / dlat))


def to_cell(lon, lat):
    return (lon - lon0) / dlon, (lat1 - lat) / dlat  # x, y (y down)


# 1. Coastline walls (4-connected: step one axis at a time).
wall = np.zeros((H, W), dtype=bool)
nodes = {e['id']: (e['lon'], e['lat']) for e in coast['elements'] if e['type'] == 'node'}
for way in (e for e in coast['elements'] if e['type'] == 'way'):
    pts = [to_cell(*nodes[n]) for n in way['nodes'] if n in nodes]
    for (xa, ya), (xb, yb) in zip(pts, pts[1:]):
        steps = int(max(abs(xb - xa), abs(yb - ya)) * 2) + 1
        prev = None
        for i in range(steps + 1):
            t = i / steps
            cx, cy = int(xa + (xb - xa) * t), int(ya + (yb - ya) * t)
            if prev and prev[0] != cx and prev[1] != cy:
                if 0 <= prev[1] < H and 0 <= cx < W:
                    wall[prev[1], cx] = True
            if 0 <= cy < H and 0 <= cx < W:
                wall[cy, cx] = True
            prev = (cx, cy)

# 2. Flood the sea from open-water seeds.
SEEDS = [(113.60, 22.10), (113.62, 22.16)]  # open water south-east of Coloane and east of Taipa
sea = np.zeros((H, W), dtype=bool)
queue = deque()
for lon, lat in SEEDS:
    x, y = to_cell(lon, lat)
    x, y = int(x), int(y)
    assert not wall[y, x], (lon, lat)
    sea[y, x] = True
    queue.append((y, x))
while queue:
    y, x = queue.popleft()
    for ny, nx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
        if 0 <= ny < H and 0 <= nx < W and not sea[ny, nx] and not wall[ny, nx]:
            sea[ny, nx] = True
            queue.append((ny, nx))

# 3. Inside the admin boundary (even-odd, sampled at cell centres).
inside = np.zeros((H, W), dtype=bool)
edges = []
for r in rings:
    cr = [to_cell(*p) for p in r]
    edges += list(zip(cr, cr[1:]))
xs_c = np.arange(W) + 0.5
for row in range(H):
    yc = row + 0.5
    xs = sorted(xa + (yc - ya) * (xb - xa) / (yb - ya) for (xa, ya), (xb, yb) in edges if (ya <= yc) != (yb <= yc))
    for a, b in zip(xs[0::2], xs[1::2]):
        inside[row, (xs_c >= a) & (xs_c < b)] = True

land = inside & ~sea

# 4. Trace cell boundaries into closed rings (land on the left).
out = {}
Lp = np.pad(land, 1)
for y in range(H):
    for x in range(W):
        if not land[y, x]:
            continue
        py, px = y + 1, x + 1
        # corners: (x, y) top-left. Edges directed counter-clockwise around land (y down => clockwise on screen)
        if not Lp[py - 1, px]:
            out[(x + 1, y)] = out.get((x + 1, y), []) + [(x, y)]          # top edge, right->left
        if not Lp[py + 1, px]:
            out[(x, y + 1)] = out.get((x, y + 1), []) + [(x + 1, y + 1)]  # bottom, left->right
        if not Lp[py, px - 1]:
            out[(x, y)] = out.get((x, y), []) + [(x, y + 1)]              # left, top->bottom
        if not Lp[py, px + 1]:
            out[(x + 1, y + 1)] = out.get((x + 1, y + 1), []) + [(x + 1, y)]  # right, bottom->top

traced = []
while out:
    start = next(iter(out))
    ring = [start]
    cur = start
    while True:
        nxt_list = out[cur]
        nxt = nxt_list.pop()
        if not nxt_list:
            del out[cur]
        if nxt == start:
            break
        ring.append(nxt)
        cur = nxt
    traced.append(ring)


def rdp(points, eps):
    if len(points) < 3:
        return points
    a, b = np.array(points[0], float), np.array(points[-1], float)
    pts = np.array(points, float)
    ab = b - a
    n = np.hypot(*ab)
    d = np.abs(ab[0] * (pts[:, 1] - a[1]) - ab[1] * (pts[:, 0] - a[0])) / n if n else np.hypot(*(pts - a).T)
    i = int(np.argmax(d))
    if d[i] > eps:
        return rdp(points[: i + 1], eps)[:-1] + rdp(points[i:], eps)
    return [points[0], points[-1]]


def ring_area(r):
    return 0.5 * sum(x0 * y1 - x1 * y0 for (x0, y0), (x1, y1) in zip(r, r[1:] + r[:1]))


sys.setrecursionlimit(100000)
EPS = 1.5
MIN_CELLS = 400  # drop islets under 0.01 km2
polys = []
for r in traced:
    a = ring_area(r)
    if abs(a) < MIN_CELLS:
        continue
    # split closed ring at its farthest point for RDP
    far = max(range(len(r)), key=lambda i: (r[i][0] - r[0][0]) ** 2 + (r[i][1] - r[0][1]) ** 2)
    s = rdp(r[: far + 1], EPS)[:-1] + rdp(r[far:] + [r[0]], EPS)[:-1]
    coords = [[round(lon0 + x * dlon, 5), round(lat1 - y * dlat, 5)] for x, y in s]
    coords.append(coords[0])
    polys.append((a, coords))

# In cell space (y down) land-on-left outer rings have negative shoelace area.
outers = [(a, c) for a, c in polys if a < 0]
holes = [(a, c) for a, c in polys if a > 0]
print(f'grid {W}x{H}, land cells {int(land.sum())}, area {land.sum() * CELL_M**2 / 1e6:.2f} km2, '
      f'{len(outers)} outer, {len(holes)} holes, {sum(len(c) for _, c in polys)} points', file=sys.stderr)


def pip(pt, ring):
    x, y = pt
    c = False
    for (x0, y0), (x1, y1) in zip(ring, ring[1:]):
        if (y0 > y) != (y1 > y) and x < x0 + (y - y0) * (x1 - x0) / (y1 - y0):
            c = not c
    return c


result = []
for a, c in sorted(outers):
    # GeoJSON: outer counter-clockwise in lon/lat. y-down negative area -> lon/lat positive (ccw). Good.
    result.append([c])
for a, h in holes:
    for poly in result:
        if pip(h[0], poly[0]):
            poly.append(h)
            break
json.dump({'type': 'MultiPolygon', 'coordinates': result}, sys.stdout, separators=(',', ':'))
