import json
from shapely.geometry import Polygon, Point
from shapely.prepared import prep
D='/home/claude/dl/pkg/package/data'
B=json.load(open(f'{D}/constellations.bounds.json'))['features']
polys=[]
for f in B:
    ring=f['geometry']['coordinates'][0]; pts=[]; prev=None
    for lon,lat in ring:
        ra=lon%360
        if prev is not None:
            while ra-prev>180: ra-=360
            while ra-prev<-180: ra+=360
        pts.append((ra,lat)); prev=ra
    if abs(pts[-1][0]-pts[0][0])>180:   # 극을 감싸는 별자리
        pole=90 if sum(p[1] for p in pts)>0 else -90
        pts=pts+[(pts[-1][0],pole),(pts[0][0],pole)]
    P=Polygon(pts).buffer(0); polys.append((f['id'],prep(P)))
def con_of(ra,dec):
    for off in (0,360,-360,720):
        pt=Point(ra+off,dec)
        for cid,P in polys:
            if P.contains(pt): return cid
    return None
if __name__=='__main__':
    for name,ra,dec in [('Capella',79.17,45.998),('M42',83.82,-5.39),('M31',10.68,41.27),('Polaris',37.95,89.26),('M13',250.42,36.46),('Sirius',101.29,-16.72),('SCP',0,-89.9),('NCP',120,89.9),('Vega',279.23,38.78)]:
        print(name, con_of(ra,dec))
