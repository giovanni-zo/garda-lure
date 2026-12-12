import json,struct,math
from pathlib import Path
r=Path(__file__).resolve().parents[1]
s=(r/'assets/garda-lake-data.js').read_text();d=json.loads(s[len('window.GardaLakeData='):-2])
assert len(d['outer'])>1000
assert d['outer'][0]==d['outer'][-1]
assert len(d['holes'])>=5
assert len(d['depths'])==d['nx']*d['ny']
def inside(lon,lat,ring):
 hit=False
 for a,b in zip(ring,ring[1:]):
  if (a[1]>lat)!=(b[1]>lat) and lon<(b[0]-a[0])*(lat-a[1])/(b[1]-a[1])+a[0]:hit=not hit
 return hit
def water(lon,lat):return inside(lon,lat,d['outer']) and not any(inside(lon,lat,h) for h in d['holes'])
assert not water(10.609,45.486),'Sirmione peninsula must remain land'
assert water(10.591,45.49),'Water west of Sirmione must remain lake'
assert water(10.54,45.602),'Salò gulf must remain lake'
assert not water(10.49,45.70)
assert all(-1<=z<=346 for z in d['depths'])
blob=(r/'assets/lake-garda-v7.glb').read_bytes();magic,version,length=struct.unpack('<III',blob[:12]);assert magic==0x46546c67 and version==2 and length==len(blob)
n,kind=struct.unpack('<II',blob[12:20]);gltf=json.loads(blob[20:20+n]);prims=gltf['meshes'][0]['primitives']
assert len(prims)>=4,'lakebed, isobaths, terrain and water surface'
assert any(p.get('mode')==1 for p in prims),'3D isobaths and coastline must be included'
assert any(m.get('alphaMode')=='BLEND' for m in gltf['materials']),'transparent water surface'
assert len(blob)<6_000_000,'3D model must stay light enough for phones'
s2=(r/'assets/garda-shore.js').read_text();sh=json.loads(s2[len('window.GardaShore='):s2.rindex('}')+1])
assert len(sh['pts'])>2000 and len(sh['structures'])>300,'shore points and OSM piers/harbours'
assert {c for p in sh['pts'] for c in [p[4]]}=={0,1,2,3,4,5,6},'every shore class is present'
assert not d['surveyedDepths']
print('Coast, Sirmione, islands, depth grid, shore data and 3D lake checks passed.')
