# Erzeugt karte-grund.jpg (Geländeschatten) und karte-grund.js (Grenzen, Orte): python3 tools/grund.py <Projektordner>
# Braucht im aktuellen Ordner dem/x_y.png (Terrain Tiles „terrarium“, Zoom 9) und ne/*.json (Natural Earth 10 m).
import numpy as np,json,base64,io,math,sys
from PIL import Image,ImageDraw
P,Z=sys.argv[1:3]
W,E,S,N=5.8,17.2,44.3,50.5
def uri(im,f,**k): o=io.BytesIO();im.save(o,f,**k);return 'data:image/%s;base64,'%f.lower()+base64.b64encode(o.getvalue()).decode()
fy=lambda la:(1-math.asinh(math.tan(math.radians(la)))/math.pi)/2*512
fx=lambda lo:(lo+180)/360*512
m=np.zeros((14*256,17*256),'f4')
for x in range(264,281):
  for y in range(172,186):
    a=np.asarray(Image.open(f'dem/{x}_{y}.png').convert('RGB')).astype('f4');m[(y-172)*256:(y-171)*256,(x-264)*256:(x-263)*256]=a[...,0]*256+a[...,1]+a[...,2]/256-32768
X0,X1,Y0,Y1=[(fx(W)-264)*256,(fx(E)-264)*256,(fy(N)-172)*256,(fy(S)-172)*256]
im=Image.fromarray(m).resize((2800,round(2800*(Y1-Y0)/(X1-X0))),Image.BILINEAR,box=(X0,Y0,X1,Y1));m=np.asarray(im)
px=(E-W)/2800*111320*math.cos(math.radians(47.5));gy,gx=np.gradient(m,px);v=1.6
sh=(1+v*(gx*.55+gy*.55))/np.sqrt(1+v*v*(gx**2+gy**2))/1.0  # Licht von links oben
g=np.clip(226+(sh-1)*95,95,255)[...,None]*np.array([.985,1,1.0]);R=Image.fromarray(np.clip(g,0,255).astype('u1'));d=ImageDraw.Draw(R)
pt=lambda c:((c[0]-W)/(E-W)*R.width,(fy(c[1])-fy(N))/(fy(S)-fy(N))*R.height)
def ringe(g): return [p[0] for p in ([g['coordinates']] if g['type']=='Polygon' else g['coordinates'])]
for f in json.load(open('ne/ne_10m_lakes.json'))['features']:
  for r in ringe(f['geometry']):
    if any(W<c[0]<E and S<c[1]<N for c in r): d.polygon([pt(c) for c in r],fill=(176,200,220))
gr=[]
for f in json.load(open('ne/ne_10m_admin_0_boundary_lines_land.json'))['features']:
  G=f['geometry']
  for l in ([G['coordinates']] if G['type']=='LineString' else G['coordinates']):
    t=[]
    for c in l+[[0,0]]:
      if W<c[0]<E and S<c[1]<N:t.append([round(c[1],3),round(c[0],3)])
      else:
        if len(t)>1:gr.append(t)
        t=[]
ST={'München':0,'Innsbruck':0,'Salzburg':0,'Zürich':0,'Bern':0,'Stuttgart':0,'Graz':0,'Wien':0,'Bolzano':'Bozen','Klagenfurt':0,'Linz':0,'Chur':0,'Sion':'Sitten','Milano':'Mailand','Freiburg':0,'Munich':'München','Zurich':'Zürich','Vienna':'Wien','Milan':'Mailand'}
st=[];ges=set()
for f in json.load(open('ne/ne_10m_populated_places_simple.json'))['features']:
  p=f['properties'];n=ST.get(p['name']) or p['name']
  if p['name'] in ST and W<p['longitude']<E and S<p['latitude']<N and n not in ges:ges.add(n);st.append([n,round(p['latitude'],3),round(p['longitude'],3)])
print('Städte',sorted(ges),'Grenzen',len(gr))
R.save(P+'/karte-grund.jpg',quality=70,optimize=True,progressive=True)
open(P+'/karte-grund.js','w').write('/* karte-grund.js – Grenzen und Orte (Natural Earth, gemeinfrei) zum Geländebild karte-grund.jpg. Erzeugt mit tools/grund.py. */\nvar GRUND = '+json.dumps(dict(grenzen=dict(w=W,e=E,s=S,n=N),linien=gr,orte=st),ensure_ascii=False,separators=(',',':'))+';\n')
