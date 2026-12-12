"""Garda Lure v7 lake model, built for shore fishing.

Inputs (open data, downloaded by hand, see docs/map-sources.md):
  --dem  Copernicus GLO-30 DSM tile N45 E010 (COG GeoTIFF, 1 arc-second)
  --osm  Overpass JSON with piers, breakwaters, marinas, beaches, cliffs, rock, rivers (tools/garda-osm-shore.json)
Coastline: assets/garda-lake-data.js (OpenStreetMap relation 8569, unchanged).

Depth is NOT surveyed. No open bathymetric grid of Garda exists (the Istituto Idrografico multibeam survey
and the Universita Cattolica / ISMAR-CNR database are not public). The model combines:
  1. a nearshore profile per 80 m of shoreline: a littoral shelf, then the drop-off. Its width and steepness
     come from the slope of the land behind the shore (Copernicus DEM) and OSM shore types: cliffs and steep
     mountainsides continue underwater, alluvial and moraine plains continue as wide shallow shelves;
  2. a basin envelope anchored on published figures: 346 m maximum between Brenzone and Gargnano,
     eastern southern basin about 60-80 m, the Sirmione - Punta San Vigilio ridge, Salo gulf.
Depth = min(nearshore profile, basin envelope). The same formula runs in assets/garda-shore.js.

Outputs: assets/garda-lake-data.js (coarse grid, compatible), assets/garda-depth.png, assets/garda-land.png,
assets/garda-shore.js, assets/lake-garda-v7.glb, assets/lake-garda-v7-metadata.json
"""
import argparse, json, math, re, struct
from pathlib import Path
import numpy as np
import tifffile
from PIL import Image
from scipy.spatial import cKDTree
from matplotlib.path import Path as MPath
from matplotlib.tri import Triangulation

ROOT = Path(__file__).resolve().parents[1]
LAKE_LEVEL = 65.0          # m a.s.l., mean level of Garda
STATIONS = [5, 10, 15, 20, 30, 40, 50, 60, 80, 100]  # metres from shore stored per shore point
SPACING = 0.08             # km between shore points

ap = argparse.ArgumentParser()
ap.add_argument('--dem', required=True)
ap.add_argument('--osm', default=str(ROOT / 'tools/garda-osm-shore.json'))
args = ap.parse_args()

src = (ROOT / 'assets/garda-lake-data.js').read_text()
lake = json.loads(src[len('window.GardaLakeData='):src.rindex('}') + 1])
outer = np.array(lake['outer']); holes = [np.array(h) for h in lake['holes']]
bounds = lake['bounds']; origin = np.array(lake['origin']); scale = np.array(lake['scale'])
paths = [MPath(outer)] + [MPath(h) for h in holes]

def in_lake(p):
    inside = paths[0].contains_points(p)
    for pth in paths[1:]: inside &= ~pth.contains_points(p)
    return inside

km = lambda ll: (np.asarray(ll) - origin) * scale
ll = lambda xy: np.asarray(xy) / scale + origin

# ---------- DEM ----------
dem = tifffile.imread(args.dem).astype(np.float32)
RES = 1 / 3600
def elev(lon, lat):
    c = (np.asarray(lon) - 10.0) / RES; r = (46.0 - np.asarray(lat)) / RES
    c0 = np.clip(np.floor(c).astype(int), 0, dem.shape[1] - 2); r0 = np.clip(np.floor(r).astype(int), 0, dem.shape[0] - 2)
    fc = np.clip(c - c0, 0, 1); fr = np.clip(r - r0, 0, 1)
    return (dem[r0, c0] * (1 - fc) * (1 - fr) + dem[r0, c0 + 1] * fc * (1 - fr) + dem[r0 + 1, c0] * (1 - fc) * fr + dem[r0 + 1, c0 + 1] * fc * fr)

# ---------- OSM shore features ----------
osm = json.loads(Path(args.osm).read_text())
FEAT = {'pier': 1, 'harbour': 2, 'beach': 4, 'cliff': 8, 'rock': 16, 'river': 32, 'slipway': 64, 'swim': 128}
feature_pts = {k: [] for k in FEAT}; river_mouths = []
def kind(t):
    if t.get('man_made') in ('pier', 'breakwater', 'groyne', 'quay'): return 'pier'
    if t.get('leisure') == 'marina' or t.get('landuse') == 'harbour' or 'harbour' in t: return 'harbour'
    if t.get('leisure') == 'slipway': return 'slipway'
    if t.get('leisure') == 'swimming_area': return 'swim'
    if t.get('natural') in ('beach', 'shingle'): return 'beach'
    if t.get('natural') == 'cliff': return 'cliff'
    if t.get('natural') == 'bare_rock': return 'rock'
    return None
keep = []
for e in osm['elements']:
    t = e.get('tags', {}); geom = e.get('geometry') or ([{'lon': e['lon'], 'lat': e['lat']}] if 'lon' in e else [])
    if e['type'] == 'relation':
        geom = [g for m in e.get('members', []) for g in (m.get('geometry') or [])]
    if not geom: continue
    pts = np.array([[g['lon'], g['lat']] for g in geom])
    if t.get('waterway') in ('river', 'stream', 'canal'):
        # mouths: line ends close to the lake polygon (checked against shore below)
        river_mouths += [(pts[0], t), (pts[-1], t)]
        continue
    k = kind(t)
    if k:
        feature_pts[k].append(pts)
        if k in ('pier', 'harbour'):
            keep.append({'k': k, 'n': t.get('name', ''), 'g': np.round(pts, 6).tolist()})

# ---------- shore points ----------
def resample(ring, step):
    xy = km(ring); seg = np.linalg.norm(np.diff(xy, axis=0), axis=1); s = np.concatenate([[0], np.cumsum(seg)])
    n = max(8, int(s[-1] / step)); t = np.linspace(0, s[-1], n, endpoint=False)
    return np.column_stack([np.interp(t, s, xy[:, 0]), np.interp(t, s, xy[:, 1])])
rings = [outer] + holes
shore_xy, shore_ring = [], []
for i, r in enumerate(rings):
    p = resample(r, SPACING); shore_xy.append(p); shore_ring += [i] * len(p)
shore_xy = np.vstack(shore_xy); shore_ring = np.array(shore_ring)
dense = np.vstack([resample(r, .008) for r in rings]); dense_tree = cKDTree(dense)

# water-side normal: test 25 m each side of the tangent
def normals(points, ring_ids):
    """Direction toward open water: the bearing with the most lake within 25-80 m."""
    ang = np.linspace(0, 2 * np.pi, 32, endpoint=False); dirs = np.column_stack([np.cos(ang), np.sin(ang)])
    out = np.zeros_like(points)
    for i in range(len(points)):
        score = np.zeros(len(dirs))
        for r in (.025, .045, .08):
            score += in_lake(ll(points[i] + dirs * r))
        sm = np.convolve(np.r_[score[-3:], score, score[:3]], np.ones(7) / 7, 'valid')
        out[i] = dirs[int(np.argmax(sm))]
    return out
nrm = normals(shore_xy, shore_ring)
shore_ll = ll(shore_xy)

# land slope behind each point, minus a building/tree allowance of the surface model
def land_slope(dists, allowance):
    out = []
    for d in dists:
        q = ll(shore_xy - nrm * d); h = elev(q[:, 0], q[:, 1]) - LAKE_LEVEL
        out.append(np.clip((h - allowance) / (d * 1000), 0, 3))
    return np.max(np.vstack(out), axis=0)
# near slope (shore itself, minus 12 m for buildings/trees in the surface model) and mountain flank 1-2 km back:
# Garda's northern trough continues the valley walls underwater, so a steep flank means deep water close in.
L = np.maximum(land_slope([.15, .3, .5], 12), .8 * land_slope([1.0, 1.5, 2.0], 0))

# features within 45 m of each shore point
flags = np.zeros(len(shore_xy), dtype=int)
tree = cKDTree(shore_xy)
for k, items in feature_pts.items():
    if not items: continue
    allp = km(np.vstack(items)); idx = tree.query_ball_point(allp, .045)
    for hit in idx:
        for h in hit: flags[h] |= FEAT[k]
named_rivers = re.compile(r'sarca|varone|toscolano|campione|san michele|barbarano|bornico|aril|tesino|gamberi|albola|ponale|brasa|bisone|tignalga', re.I)
for p, t in river_mouths:
    d, i = dense_tree.query(km(p))
    if d < .2 and (t.get('waterway') == 'river' or named_rivers.search(t.get('name', ''))):
        for h in tree.query_ball_point(km(p), .12): flags[h] |= FEAT['river']

# ---------- nearshore profile parameters ----------
def lerp(a, b, t): return a + (b - a) * t
t = np.clip((np.log10(np.maximum(L, .005)) - np.log10(.02)) / (np.log10(.8) - np.log10(.02)), 0, 1)
t = np.where(flags & FEAT['cliff'], np.maximum(t, .85), t)
t = np.where(flags & FEAT['rock'], np.maximum(t, .55), t)
# pebble beaches under steep flanks (Limone, Campione) still drop fast: cap only mildly
t = np.where(flags & FEAT['beach'], np.minimum(t, .62), t)
W = np.exp(lerp(np.log(180), np.log(3), t))           # littoral shelf width, m
HE = lerp(3.0, 1.5, t)                                # shelf edge depth, m
S2 = np.exp(lerp(np.log(.05), np.log(1.0), t))        # drop-off gradient (1 = 45 degrees)
W = np.where(flags & FEAT['beach'], W * 1.3, W)
delta = (flags & FEAT['river']) > 0
W = np.where(delta, np.maximum(W, 60), W); S2 = np.where(delta, np.maximum(S2, .35), S2)
harbour = ((flags & (FEAT['harbour'])) > 0)
W = np.where(harbour, 6, W); HE = np.where(harbour, 3.2, HE); S2 = np.where(harbour, np.minimum(S2, .15), S2)

# shore classes shown to the user
cls = np.select([harbour, delta, t >= .82, t >= .6, t >= .38, t >= .18], [5, 6, 4, 3, 2, 1], 0)

# ---------- basin envelope (published anchors) ----------
def envelope(p):
    lon, lat = p[..., 0], p[..., 1]
    northmax = np.interp(lat, [45.56, 45.60, 45.65, 45.70, 45.74, 45.79, 45.84, 45.88], [170, 250, 310, 346, 340, 310, 245, 80])
    westbasin = 178 * np.exp(-.5 * ((lon - 10.595) / .040) ** 2 - .5 * ((lat - 45.535) / .052) ** 2)
    eastbasin = 80 * np.exp(-.5 * ((lon - 10.703) / .050) ** 2 - .5 * ((lat - 45.535) / .065) ** 2) + 12
    blend = np.clip((lat - 45.575) / .045, 0, 1)
    e = np.maximum(westbasin, eastbasin) * (1 - blend) + northmax * blend
    a, b = km([10.608, 45.493]), km([10.675, 45.583]); q = km(p); v = b - a
    tt = np.clip(((q - a) @ v) / (v @ v), 0, 1); ridge = np.linalg.norm(q - a - tt[..., None] * v, axis=-1)
    e = e * (1 - .78 * np.exp(-.5 * (ridge / .65) ** 2) * np.clip((45.60 - lat) / .025, 0, 1))
    e = np.where((lon < 10.55) & (lat > 45.585) & (lat < 45.622), np.minimum(e, 110), e)
    e = e * (1 - .35 * np.exp(-.5 * ((lon - 10.56) / .013) ** 2 - .5 * ((lat - 45.57) / .025) ** 2))
    return np.clip(e, 4, 346)

def profile(x_m, w, he, s2):
    return np.where(x_m <= w, he * x_m / np.maximum(w, 1e-3), he + s2 * (x_m - w))

ptree = cKDTree(shore_xy)
def depth_at(p):
    """p: (n,2) lon/lat inside the lake."""
    q = km(p); dist, _ = dense_tree.query(q); x = dist * 1000
    dd, ii = ptree.query(q, k=4); wts = 1 / np.maximum(dd, .01) ** 2; wts /= wts.sum(1, keepdims=True)
    w = np.exp((np.log(W[ii]) * wts).sum(1)); he = (HE[ii] * wts).sum(1); s2 = np.exp((np.log(S2[ii]) * wts).sum(1))
    return np.minimum(profile(x, w, he, s2), envelope(p))

# depth along each shore point's normal at the stored stations
st = np.array(STATIONS) / 1000
station_depth = np.zeros((len(shore_xy), len(STATIONS)))
for j, s in enumerate(st):
    p = ll(shore_xy + nrm * s); w = in_lake(p); d = np.full(len(p), -1.0)
    d[w] = depth_at(p[w]); station_depth[:, j] = d

# ---------- grids ----------
def grid(step_km, pad_km=0):
    x0, y0 = km([bounds[0], bounds[1]]) - pad_km; x1, y1 = km([bounds[2], bounds[3]]) + pad_km
    nx = int(round((x1 - x0) / step_km)) + 1; ny = int(round((y1 - y0) / step_km)) + 1
    xs = np.linspace(x0, x1, nx); ys = np.linspace(y0, y1, ny); X, Y = np.meshgrid(xs, ys)
    return nx, ny, ll(np.column_stack([X.ravel(), Y.ravel()])), (x0, y0, x1, y1)

# fine 40 m depth + land rasters (north up: row 0 = north)
nx, ny, P, box = grid(.04, 3.0)
wet = in_lake(P); depth = np.zeros(len(P)); depth[wet] = depth_at(P[wet])
land = np.clip(elev(P[:, 0], P[:, 1]) - LAKE_LEVEL, 0, 2400); land[wet] = 0
D = depth.reshape(ny, nx)[::-1]; Wm = wet.reshape(ny, nx)[::-1]; H = land.reshape(ny, nx)[::-1]
enc = np.round(255 * np.sqrt(np.clip(D, 0, 350) / 350)).astype(np.uint8)
Image.fromarray(np.dstack([enc, np.where(Wm, 255, 0).astype(np.uint8)]), 'LA').save(ROOT / 'assets/garda-depth.png', optimize=True)
Image.fromarray(np.round(255 * np.sqrt(H / 2400)).astype(np.uint8), 'L').save(ROOT / 'assets/garda-land.png', optimize=True)
raster = {'bounds': [float(v) for v in ll([box[0], box[1]]).tolist() + ll([box[2], box[3]]).tolist()], 'nx': nx, 'ny': ny,
          'depthMax': 350, 'landMax': 2400, 'encoding': 'value = 255*sqrt(x/max); depth alpha 0 = land'}

# coarse grid kept for the recommendation engine and older code
cnx, cny = lake['nx'], lake['ny']
xs = np.linspace(bounds[0], bounds[2], cnx); ys = np.linspace(bounds[1], bounds[3], cny)
XX, YY = np.meshgrid(xs, ys); CP = np.column_stack([XX.ravel(), YY.ravel()]); cw = in_lake(CP)
cz = np.full(len(CP), -1.0); cz[cw] = depth_at(CP[cw]); cgrid = cz.reshape(cny, cnx)

# envelope grid for the browser (300 m)
enx, eny, EP, ebox = grid(.3, .3)
env = envelope(EP).reshape(eny, enx)

# ---------- contours on the fine grid ----------
def contours(levels, Dgrid, wet_grid, xs_ll, ys_ll):
    segs = []
    nyy, nxx = Dgrid.shape
    for level in levels:
        A = Dgrid
        for y in range(nyy - 1):
            row = A[y:y + 2]; m = wet_grid[y:y + 2]
            for x in np.where((np.minimum(np.minimum(row[0, :-1], row[0, 1:]), np.minimum(row[1, :-1], row[1, 1:])) < level) &
                              (np.maximum(np.maximum(row[0, :-1], row[0, 1:]), np.maximum(row[1, :-1], row[1, 1:])) >= level) &
                              m[0, :-1] & m[0, 1:] & m[1, :-1] & m[1, 1:])[0]:
                zs = [A[y, x], A[y, x + 1], A[y + 1, x + 1], A[y + 1, x]]; ps = [(x, y), (x + 1, y), (x + 1, y + 1), (x, y + 1)]; hits = []
                for i in range(4):
                    j = (i + 1) % 4
                    if (zs[i] < level) != (zs[j] < level):
                        f = (level - zs[i]) / (zs[j] - zs[i]); gx = ps[i][0] + f * (ps[j][0] - ps[i][0]); gy = ps[i][1] + f * (ps[j][1] - ps[i][1])
                        hits.append((float(np.interp(gx, range(nxx), xs_ll)), float(np.interp(gy, range(nyy), ys_ll))))
                for i in range(0, len(hits) - 1, 2): segs.append([level, *hits[i], *hits[i + 1]])
    return segs
coarse_contours = contours([5, 10, 20, 30, 50, 75, 100, 150, 200, 250, 300, 340], cgrid, cgrid >= 0, xs, ys)

# ---------- whole-lake GLB with terrain and a water surface ----------
EX = 2.0  # vertical exaggeration
def km3(lonlat, h_m): q = km(lonlat); return np.column_stack([q[:, 0], h_m / 1000 * EX, -q[:, 1]]).astype('<f4')
DEPTH_STOPS = np.array([0, 2, 5, 10, 20, 50, 100, 200, 350.0])
DEPTH_COLS = np.array([[238, 214, 160], [168, 222, 202], [104, 205, 196], [58, 182, 190], [36, 150, 178], [28, 118, 160], [22, 88, 135], [16, 62, 105], [10, 40, 78]]) / 255
LAND_STOPS = np.array([0, 60, 250, 600, 1100, 1600, 2400.0])
LAND_COLS = np.array([[196, 205, 158], [150, 176, 112], [112, 148, 88], [128, 134, 92], [150, 136, 112], [176, 170, 162], [236, 236, 232]]) / 255
def ramp(v, stops, cols): return np.column_stack([np.interp(v, stops, cols[:, i]) for i in range(3)])
def lin(c): return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)

# lakebed: 100 m grid points + shore points, Delaunay, reject faces over land
_, _, BP, _ = grid(.14); bw = in_lake(BP); BP = BP[bw]
shore_dense_ll = ll(resample(outer, .05)); hole_ll = [ll(resample(h, .03)) for h in holes]
bed_ll = np.vstack([BP, shore_dense_ll, *hole_ll]); nb = len(BP)
bed_z = np.zeros(len(bed_ll)); bed_z[:nb] = depth_at(BP)
tri = Triangulation(*km(bed_ll).T); F = tri.triangles
ok = in_lake(bed_ll[F].mean(1))
for i, j in [(0, 1), (1, 2), (2, 0)]: ok &= in_lake((bed_ll[F[:, i]] + bed_ll[F[:, j]]) / 2)
F = F[ok]
bed_pos = km3(bed_ll, -bed_z)
bed_col = lin(ramp(bed_z, DEPTH_STOPS, DEPTH_COLS))

# terrain: 150 m grid with 4 km margin; drop triangles fully in the lake
tnx, tny, TP, _ = grid(.25, 3.0); th = np.clip(elev(TP[:, 0], TP[:, 1]) - LAKE_LEVEL, -2, 2400); tw = in_lake(TP); th[tw] = 0
Xi = np.arange(tnx * tny).reshape(tny, tnx)
quads = np.column_stack([Xi[:-1, :-1].ravel(), Xi[:-1, 1:].ravel(), Xi[1:, 1:].ravel(), Xi[1:, :-1].ravel()])
TF = np.vstack([quads[:, [0, 1, 2]], quads[:, [0, 2, 3]]]); TF = TF[~tw[TF].all(1)]
ter_pos = km3(TP, th)
# baked hillshade from the north-west
gy, gx = np.gradient(th.reshape(tny, tnx), 250.0)
shade = np.clip(.75 + .55 * ((-gx + gy) / np.sqrt(1 + gx ** 2 + gy ** 2)).ravel(), .45, 1.15)
ter_col = lin(np.clip(ramp(th, LAND_STOPS, LAND_COLS) * shade[:, None], 0, 1))

def vnormals(pos, faces):
    n = np.zeros_like(pos); fn = np.cross(pos[faces[:, 1]] - pos[faces[:, 0]], pos[faces[:, 2]] - pos[faces[:, 0]])
    for k in range(3): np.add.at(n, faces[:, k], fn)
    flip = n[:, 1] < 0; n[flip] *= -1
    return (n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)).astype('<f4')
def upward(pos, faces):
    c = np.cross(pos[faces[:, 1]] - pos[faces[:, 0]], pos[faces[:, 2]] - pos[faces[:, 0]]); f = faces.copy(); f[c[:, 1] < 0] = f[c[:, 1] < 0][:, [0, 2, 1]]; return f
F = upward(bed_pos, F); TF = upward(ter_pos, TF)

chunks, views, accessors = [], [], []
def add(arr, typ, comp, minmax=False, norm=False):
    raw = arr.tobytes(); off = sum(len(c) for c in chunks); chunks.append(raw + b'\0' * ((-len(raw)) % 4))
    views.append({'buffer': 0, 'byteOffset': off, 'byteLength': len(raw)})
    a = {'bufferView': len(views) - 1, 'componentType': comp, 'count': len(arr), 'type': typ}
    if minmax: a.update(min=arr.min(0).tolist(), max=arr.max(0).tolist())
    if norm: a['normalized'] = True
    accessors.append(a); return len(accessors) - 1
def color4(c): return np.round(np.column_stack([c, np.ones(len(c))]) * 255).astype(np.uint8)
prims = []
prims.append({'attributes': {'POSITION': add(bed_pos, 'VEC3', 5126, True), 'NORMAL': add(vnormals(bed_pos, F), 'VEC3', 5126), 'COLOR_0': add(color4(bed_col), 'VEC4', 5121, norm=True)}, 'indices': add(F.astype('<u4').ravel(), 'SCALAR', 5125), 'material': 0})
# 3D isobaths on the lakebed
lines = []
for lvl, x1, y1, x2, y2 in contours([5, 20, 50, 100, 200], D[::-1], Wm[::-1], np.linspace(raster['bounds'][0], raster['bounds'][2], nx), np.linspace(raster['bounds'][1], raster['bounds'][3], ny)):
    lines += [[*km([x1, y1]), lvl], [*km([x2, y2]), lvl]]
lines = np.array(lines); lp = np.column_stack([lines[:, 0], -lines[:, 2] / 1000 * EX + .004, -lines[:, 1]]).astype('<f4')
prims.append({'attributes': {'POSITION': add(lp, 'VEC3', 5126, True)}, 'mode': 1, 'material': 1})
prims.append({'attributes': {'POSITION': add(ter_pos, 'VEC3', 5126, True), 'NORMAL': add(vnormals(ter_pos, TF), 'VEC3', 5126), 'COLOR_0': add(color4(ter_col), 'VEC4', 5121, norm=True)}, 'indices': add(TF.astype('<u4').ravel(), 'SCALAR', 5125), 'material': 2})
wat = bed_pos.copy(); wat[:, 1] = .002
prims.append({'attributes': {'POSITION': add(wat, 'VEC3', 5126, True)}, 'indices': add(F.astype('<u4').ravel(), 'SCALAR', 5125), 'material': 3})
coast = []
for r in rings:
    q = km(r)
    for a, b in zip(q[:-1], q[1:]): coast += [[a[0], .006, -a[1]], [b[0], .006, -b[1]]]
prims.append({'attributes': {'POSITION': add(np.array(coast, dtype='<f4'), 'VEC3', 5126, True)}, 'mode': 1, 'material': 4})
binary = b''.join(chunks)
gltf = {'asset': {'version': '2.0', 'generator': 'Garda Lure v7 shore model'}, 'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [{'mesh': 0}],
        'meshes': [{'primitives': prims}], 'extensionsUsed': ['KHR_materials_unlit'],
        'materials': [{'pbrMetallicRoughness': {'baseColorFactor': [1, 1, 1, 1], 'metallicFactor': 0, 'roughnessFactor': 1}, 'doubleSided': True},
                      {'pbrMetallicRoughness': {'baseColorFactor': [.05, .16, .22, 1]}, 'extensions': {'KHR_materials_unlit': {}}},
                      {'pbrMetallicRoughness': {'baseColorFactor': [1, 1, 1, 1], 'metallicFactor': 0, 'roughnessFactor': 1}, 'doubleSided': True},
                      {'pbrMetallicRoughness': {'baseColorFactor': [.55, .80, .90, .28], 'metallicFactor': 0, 'roughnessFactor': .2}, 'alphaMode': 'BLEND', 'doubleSided': True},
                      {'pbrMetallicRoughness': {'baseColorFactor': [.95, .97, .95, 1]}, 'extensions': {'KHR_materials_unlit': {}}}],
        'buffers': [{'byteLength': len(binary)}], 'bufferViews': views, 'accessors': accessors}
j = json.dumps(gltf, separators=(',', ':')).encode(); j += b' ' * ((-len(j)) % 4)
glb = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(j) + 8 + len(binary)) + struct.pack('<II', len(j), 0x4E4F534A) + j + struct.pack('<II', len(binary), 0x004E4942) + binary
(ROOT / 'assets/lake-garda-v7.glb').write_bytes(glb)

# ---------- place names ----------
idx = (ROOT / 'index.html').read_text()
spots = re.findall(r"(\w+):\{lon:([\d.]+),lat:([\d.]+),name:'([^']*)'\}", idx[idx.index('MAP_SPOT_COORDS={'):idx.index('MAP_SPOT_COORDS={') + 6000])
names = [s[3] for s in spots]; keys = [s[0] for s in spots]; sxy = km(np.array([[float(s[1]), float(s[2])] for s in spots]))
place = cKDTree(sxy).query(shore_xy)[1]

# ---------- outputs ----------
lake.update({'depths': np.round(cgrid, 1).ravel().tolist(), 'contours': [[c[0]] + [round(v, 6) for v in c[1:]] for c in coarse_contours],
             'colorStops': DEPTH_STOPS.tolist(), 'colors': np.round(DEPTH_COLS * 255).astype(int).tolist(), 'verticalExaggeration': EX,
             'surveyedDepths': False, 'model': 'v7: nearshore profile from Copernicus land slope + OSM shore types, basin envelope from published depths'})
(ROOT / 'assets/garda-lake-data.js').write_text('window.GardaLakeData=' + json.dumps(lake, separators=(',', ':')) + ';\n')

rng = np.random.default_rng(7); sel = np.where(wet)[0]
checks = []
for i in rng.choice(sel, 60, replace=False):
    q = km(P[i]); dist = dense_tree.query(q)[0]
    if dist < .4: checks.append([round(float(P[i][0]), 6), round(float(P[i][1]), 6), round(float(depth[i]), 2)])
shore = {'version': 7, 'origin': origin.tolist(), 'scale': scale.tolist(), 'stations': STATIONS, 'lakeLevel': LAKE_LEVEL,
         'flags': FEAT, 'classes': ['Secca ampia', 'Pendio dolce', 'Pendio medio', 'Scalino ripido', 'Parete', 'Porto / molo', 'Foce'],
         'names': names, 'keys': keys, 'raster': raster,
         'env': {'x0': ebox[0], 'y0': ebox[1], 'step': .3, 'nx': enx, 'ny': eny, 'z': np.round(env, 1).ravel().tolist()},
         'pts': [[round(float(a), 6), round(float(b), 6), round(float(c), 3), round(float(d), 3), int(k), round(float(l), 3), round(float(w), 1), round(float(h), 2), round(float(s), 3), int(f), int(r), int(pl),
                  [round(float(v), 1) for v in sd]]
                 for (a, b), (c, d), k, l, w, h, s, f, r, pl, sd in zip(shore_ll, nrm, cls, L, W, HE, S2, flags, shore_ring, place, station_depth)],
         'structures': keep, 'checks': checks}
(ROOT / 'assets/garda-shore.js').write_text('window.GardaShore=' + json.dumps(shore, separators=(',', ':')) + ';\n')
meta = {'model': lake['model'], 'verticalExaggeration': EX, 'origin': origin.tolist(), 'scaleKmPerDegree': scale.tolist(), 'units': '1 unit = 1 km',
        'lakebedVertices': len(bed_pos), 'lakebedTriangles': len(F), 'terrainVertices': len(ter_pos), 'terrainTriangles': len(TF), 'glbBytes': len(glb),
        'sources': {'coast': 'OpenStreetMap relation 8569, ODbL', 'terrain': 'Copernicus DEM GLO-30 (c) DLR e.V. 2010-2014 and (c) Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the EU and ESA',
                    'shoreFeatures': 'OpenStreetMap contributors, ODbL', 'depth': 'model, not survey (see docs/map-sources.md)'}}
(ROOT / 'assets/lake-garda-v7-metadata.json').write_text(json.dumps(meta, indent=1))
print(json.dumps({'shorePoints': len(shore_xy), 'classes': np.bincount(cls, minlength=7).tolist(), 'fine': [nx, ny], 'glbMB': round(len(glb) / 1e6, 2),
                  'structures': len(keep), 'checks': len(checks)}))
