# Brand asset extractor. Run inside /workspace/work/adshop/brand after: pdftocairo -svg -f 1 -l 1 kadha-lawn-board.pdf p1.svg; pdftocairo -svg -f 2 -l 2 kadha-lawn-board.pdf p2.svg
# Writes src/renderer/img/brand/{mark,wordmark,lockup}[-dark].svg + mark-icon.svg; then run scripts/brand-raster.js
import re
OUT='/workspace/work/adshop/app/src/renderer/img/brand/'
INK='#11100D'; C='#52AFE6'; M='#EB038D'; Y='#F5F012'
def parse(f):
    s=open(f).read(); defs=s[s.index('<defs>'):s.index('</defs>')+7]; body=s.split('</defs>')[1].rsplit('</svg>',1)[0]
    return defs, body
def bbox(p):
    n=list(map(float,re.findall(r'-?\d+\.?\d*',re.search(r' d="([^"]*)"',p).group(1)))); return min(n[0::2]),min(n[1::2]),max(n[0::2]),max(n[1::2])
def norm(p): # recolour to exact hex, strip duplicates handled by caller
    p=re.sub(r'fill="rgb\(32[^"]*"','fill="%s"'%C,p); p=re.sub(r'fill="rgb\(92[^"]*"','fill="%s"'%M,p); p=re.sub(r'fill="rgb\(96[^"]*"','fill="%s"'%Y,p)
    p=re.sub(r'fill="rgb\(6\.4[^"]*"','fill="%s"'%INK,p); p=re.sub(r'fill="rgb\(100%[^"]*"','fill="#FFFFFF"',p)
    return re.sub(r' fill-opacity="1"','',p)
def r(v): return re.sub(r'(\d+\.\d{2})\d+',r'\1',v)
def svg(vb,inner,defs=''):
    return f'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="{vb}">{defs}{inner}</svg>\n'
for theme,f in (('', 'p1.svg'),('-dark','p2.svg')):
    defs,body=parse(f)
    paths=[]; seen={}
    for p in re.findall(r'<path [^>]*/>',body):
        x0,y0,x1,y1=bbox(p)
        if x1-x0>12000: continue # dark page background
        d=re.search(r' d="([^"]*)"',p).group(1)
        item=(x0,y0,x1,y1,r(norm(p)))
        if d in seen: paths[seen[d]]=item; continue  # a later copy wins (dark board repaints the black quadrant white)
        seen[d]=len(paths); paths.append(item)
    mark=[p for p in paths if p[1]>=600 and p[3]<=2140 and p[0]>=1200 and p[2]<=2740]
    word=[p for p in paths if p[1]>=2400 and p[2]<3500]
    tag=[p for p in paths if p[0]>=3800 and p[3]<2200]
    pad=0
    open(OUT+f'mark{theme}.svg','w').write(svg('1218.64 618.43 1515.68 1515.68',''.join(p[4] for p in mark)))
    open(OUT+f'wordmark{theme}.svg','w').write(svg('540 2400 2880 970',''.join(p[4] for p in word)))
    # full lockup: mark + wordmark + arabic name (paths) + english name (glyph uses)
    uses=re.findall(r'<g fill="[^"]*" fill-opacity="1">\s*(?:<use [^>]*/>\s*)+</g>',body)
    uses=list(dict.fromkeys(uses)); uses=[norm(u) for u in uses]
    gl=set(re.findall(r'#(glyph-[\d-]+)',''.join(uses)))
    gd=''.join(m.group(0) for m in re.finditer(r'<g id="(glyph-[\d-]+)">.*?</g>',defs,re.S) if m.group(1) in gl)
    open(OUT+f'lockup{theme}.svg','w').write(svg('500 560 11600 2860',''.join(p[4] for p in paths)+''.join(uses),'<defs><g>'+r(gd)+'</g></defs>'))
    print(theme,len(mark),len(word),len(tag),len(uses))
# app icon mark: white plate under the mark so the notch is white on any background
m=open(OUT+'mark.svg').read()
open(OUT+'mark-icon.svg','w').write(m.replace('viewBox="1218.64 618.43 1515.68 1515.68">','viewBox="1218.64 618.43 1515.68 1515.68"><rect x="1218.64" y="618.43" width="1515.68" height="1515.68" fill="#FFFFFF"/>'))
