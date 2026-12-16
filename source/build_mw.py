import json
from PIL import Image, ImageDraw, ImageFilter
import numpy as np
W,H=1024,512
m=json.load(open('/home/claude/dl/pkg/package/data/mw.json'))
acc=np.zeros((H,W),np.float32)
for f in m['features']:
    layer=np.zeros((H,W*3),bool)
    for poly in f['geometry']['coordinates']:
        for ring in poly:
            lay=Image.new('L',(W*3,H),0); d=ImageDraw.Draw(lay)
            pts=[]; prev=None
            for lon,lat in ring:
                ra=lon%360
                if prev is not None:
                    while ra-prev>180: ra-=360
                    while ra-prev<-180: ra+=360
                pts.append(ra); prev=ra
            lats=[lat for lon,lat in ring]
            if abs(pts[-1]-pts[0])>180:   # 하늘을 한 바퀴 도는 고리 → 북극까지 닫아서 XOR
                pts=pts+[pts[-1],pts[0]]; lats=lats+[90,90]
            for off in (-720,-360,0,360,720):
                xy=[((ra+off+360)/360*W, (90-lat)/180*H) for ra,lat in zip(pts,lats)]
                d.polygon(xy, fill=255)
            layer ^= np.asarray(lay)>0
    acc+=layer[:,W:2*W].astype(np.float32)
img=acc/acc.max()
im=Image.fromarray((img*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(3))
arr=np.asarray(im,np.float32)/255
arr=np.power(arr,0.85)
im=Image.fromarray((arr*255).astype(np.uint8))
im=im.resize((512,256),Image.LANCZOS)
im.save('mw.png',optimize=True)
s=np.asarray(im)
def at(ra,dec): return s[int((90-dec)/180*255), int(ra/360*511)]
print('GC',at(266.4,-28.9),'Cygnus',at(305,40),'Cas',at(15,60),'NGP',at(192.9,27.1),'Orion belt',at(84,-1),'Polaris',at(37,89))
import os; print(os.path.getsize('mw.png'))
