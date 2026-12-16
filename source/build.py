import json, os, re
R='/home/claude/StarPointer/StarPointer/Resources'
S=json.load(open(f'{R}/stars.json')); D=json.load(open(f'{R}/dsos.json')); C=json.load(open(f'{R}/constellations.json'))
def trim(a):
    while a and a[-1]=='': a.pop()
    return a
import sys; sys.path.insert(0,'/home/claude/web'); from build_con import con_of
CON_IDX={c['id']:i for i,c in enumerate(C)}
NAMES=json.load(open('/home/claude/dl/pkg/package/data/starnames.json'))
def hd_of(h):
    v=NAMES.get(str(h),{}).get('hd','')
    return v.replace('HD','').replace('\u2009','').strip()
stars=[trim([round(s['r'],3),round(s['d'],3),s['m'],s['c'],s['h'],s.get('k',''),s.get('n',''),s.get('b',''),CON_IDX.get(con_of(s['r'],s['d']),-1),hd_of(s['h'])]) for s in S]
FIXNAME={'M35':'구두 죔쇠 성단','M36':'바람개비 성단'}
dsos=[[d['id'],d['ng'],d['en'],FIXNAME.get(d['id'],d['k']),d['t'],round(d['r'],3),round(d['d'],3),d['m'],d['z']] for d in D]
dsos+= [['NGC869','NGC 869·884','Double Cluster','이중성단 (h·χ 페르세우스)','산개성단',35.2,57.13,4.3,'60'],
        ['Cr399','Collinder 399',"Brocchi's Cluster",'옷걸이 성단','별무리',291.35,20.18,3.6,'60']]
cons=[[c['id'],c['en'],c['k'],round(c['r'],2),round(c['d'],2),[[[round(p[0],2),round(p[1],2)] for p in seg] for seg in c['l']]] for c in C]
for d in dsos: d.append(CON_IDX.get(con_of(d[5],d[6]),-1))
import base64
mw='data:image/jpeg;base64,'+base64.b64encode(open('/home/claude/web/mw.jpg','rb').read()).decode()
faint=open('/home/claude/web/faint.b64').read()
data='const DATA='+json.dumps(dict(stars=stars,dsos=dsos,cons=cons,mw=mw,faint=faint),ensure_ascii=False,separators=(',',':'))+';'
astro=open('src/astro.js').read(); app=open('src/app.js').read()
html=open('src/template.html').read()
for k,v in [('/*DATA*/',data),('/*ASTRO*/',astro),('/*APP*/',app)]:
    assert k in html; html=html.replace(k,v.replace('</script','<\\/script'))
os.makedirs('dist',exist_ok=True)
open('dist/index.html','w').write(html)
print('index.html',len(html.encode())//1024,'KB')
