import json, math, struct, base64, numpy as np
from PIL import Image, ImageDraw, ImageFilter
D='/home/claude/dl/pkg/package/data'
# ---- 1) 어두운 별 (6~8등급) 바이너리 ----
bright=set(f['id'] for f in json.load(open(f'{D}/stars.6.json'))['features'])
out=bytearray(); n=0
for f in json.load(open(f'{D}/stars.8.json'))['features']:
    if f['id'] in bright: continue
    lon,lat=f['geometry']['coordinates']; m=f['properties']['mag']
    try: bv=float(f['properties']['bv'])
    except: bv=0.6
    out+=struct.pack('<HhBb', int((lon%360)/360*65535), int(lat/90*32767), max(0,min(255,int(round((m-4)*50)))), max(-127,min(127,int(round(bv*60)))))
    n+=1
open('faint.b64','w').write(base64.b64encode(bytes(out)).decode())
print('faint stars',n, len(out)//1024,'KB')
# ---- 2) 은하수 텍스처 (RGB, 적도좌표 등장방형) ----
W,H=2048,1024
m=json.load(open(f'{D}/mw.json'))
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
            if abs(pts[-1]-pts[0])>180: pts=pts+[pts[-1],pts[0]]; lats=lats+[90,90]
            for off in (-720,-360,0,360,720):
                d.polygon([((ra+off+360)/360*W,(90-la)/180*H) for ra,la in zip(pts,lats)], fill=255)
            layer ^= np.asarray(lay)>0
    acc+=layer[:,W:2*W].astype(np.float32)
acc/=acc.max()
def blur(a,r): return np.asarray(Image.fromarray((a*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r)),np.float32)/255
acc=acc**1.4
poly=0.35*blur(acc,2)+0.35*blur(acc,8)+0.3*blur(acc,26)
# 은하 좌표
ra=(np.arange(W)+0.5)/W*360; dec=90-(np.arange(H)+0.5)/H*180
RA,DEC=np.meshgrid(np.radians(ra),np.radians(dec))
x=np.cos(DEC)*np.cos(RA); y=np.cos(DEC)*np.sin(RA); z=np.sin(DEC)
Rg=np.array([[-0.0548755604,-0.8734370902,-0.4838350155],[0.4941094279,-0.4448296300,0.7469822445],[-0.8676661490,-0.1980763734,0.4559837762]])
gx=Rg[0,0]*x+Rg[0,1]*y+Rg[0,2]*z; gy=Rg[1,0]*x+Rg[1,1]*y+Rg[1,2]*z; gz=Rg[2,0]*x+Rg[2,1]*y+Rg[2,2]*z
l=np.degrees(np.arctan2(gy,gx)); b=np.degrees(np.arcsin(np.clip(gz,-1,1)))
glow=0.16*np.exp(-(b/8)**2)+0.06*np.exp(-(b/22)**2)
bulge=0.45*np.exp(-(l/22)**2-(b/10)**2)
# 얼룩 무늬 (프랙탈 노이즈)
rng=np.random.default_rng(3); noise=np.zeros((H,W),np.float32)
for oct_,amp in [(16,0.5),(40,0.3),(110,0.2)]:
    small=rng.random((H*oct_//W+2, oct_+2)).astype(np.float32)
    noise+=amp*np.asarray(Image.fromarray((small*255).astype(np.uint8)).resize((W,H),Image.BICUBIC),np.float32)/255
noise=(noise-noise.min())/(noise.max()-noise.min())
I=poly*(0.45+0.9*noise)*0.95+glow+bulge*(0.5+0.6*noise)
I=np.clip(I,0,None); I=I/np.percentile(I,99.95); I=np.clip(I,0,1)**0.9
warm=np.exp(-(l/50)**2)
r=I*(0.80+0.2*warm); g=I*(0.84+0.06*warm); bl=I*(1.0-0.25*warm)
img=np.stack([r,g,bl],-1)
im=Image.fromarray((np.clip(img,0,1)*255).astype(np.uint8)).resize((1024,512),Image.LANCZOS)
im.save('mw.jpg',quality=88)
im.resize((1024,512)).save('mw_view.jpg')
import os; print('mw.jpg', os.path.getsize('mw.jpg')//1024,'KB')
