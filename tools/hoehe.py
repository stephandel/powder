# Erzeugt tools/hoehe.gz: mittlere Geländehöhe je Kartenpunkt (1000 × 805, ein Byte = 20 m). Aufruf im Ordner mit dem/x_y.png (Terrain Tiles „terrarium“, Zoom 9):
# python3 hoehe.py <Zieldatei>
import numpy as np, math, gzip, sys
from PIL import Image
W,E,S,N,B=5.8,17.2,44.3,50.5,1000
fy=lambda la:(1-math.asinh(math.tan(math.radians(la)))/math.pi)/2*512
fx=lambda lo:(lo+180)/360*512
x0,x1,y0,y1=int(fx(W)),int(fx(E)),int(fy(N)),int(fy(S))
H=round(B*(math.asinh(math.tan(math.radians(N)))-math.asinh(math.tan(math.radians(S))))/math.radians(E-W))
m=np.zeros(((y1-y0+1)*256,(x1-x0+1)*256),'f4')
for x in range(x0,x1+1):
  for y in range(y0,y1+1):
    a=np.asarray(Image.open(f'dem/{x}_{y}.png').convert('RGB')).astype('f4'); m[(y-y0)*256:(y-y0+1)*256,(x-x0)*256:(x-x0+1)*256]=a[...,0]*256+a[...,1]+a[...,2]/256-32768
h=np.asarray(Image.fromarray(np.maximum(m,0)).resize((B,H),Image.BOX,box=((fx(W)-x0)*256,(fy(N)-y0)*256,(fx(E)-x0)*256,(fy(S)-y0)*256)))
open(sys.argv[1],'wb').write(gzip.compress(np.clip(np.round(h/20),0,255).astype('u1').tobytes(),9,mtime=0)); print(h.shape,h.max())
