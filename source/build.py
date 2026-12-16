import json, os, re
R='/home/claude/StarPointer/StarPointer/Resources'
S=json.load(open(f'{R}/stars.json')); D=json.load(open(f'{R}/dsos.json')); C=json.load(open(f'{R}/constellations.json'))
def trim(a):
    while a and a[-1]=='': a.pop()
    return a
stars=[trim([round(s['r'],3),round(s['d'],3),s['m'],s['c'],s['h'],s.get('k',''),s.get('n',''),s.get('b','')]) for s in S]
dsos=[[d['id'],d['ng'],d['en'],d['k'],d['t'],round(d['r'],3),round(d['d'],3),d['m'],d['z']] for d in D]
cons=[[c['id'],c['en'],c['k'],round(c['r'],2),round(c['d'],2),[[[round(p[0],2),round(p[1],2)] for p in seg] for seg in c['l']]] for c in C]
data='const DATA='+json.dumps(dict(stars=stars,dsos=dsos,cons=cons),ensure_ascii=False,separators=(',',':'))+';'
astro=open('src/astro.js').read(); app=open('src/app.js').read()
html=open('src/template.html').read()
for k,v in [('/*DATA*/',data),('/*ASTRO*/',astro),('/*APP*/',app)]:
    assert k in html; html=html.replace(k,v.replace('</script','<\\/script'))
os.makedirs('dist',exist_ok=True)
open('dist/index.html','w').write(html)
print('index.html',len(html.encode())//1024,'KB')
