"""Hangneigung, Ausrichtung, Höhe eines Gebiets aus AWS-Terrarium-Kacheln (z13).
Aufruf: python3 tools/dem.py W S E N app/data/terrain-<gebiet>
"""
import math,io,json,sys,numpy as np,urllib.request,concurrent.futures as cf
from PIL import Image
# z13-Kacheln; Ausschnitt an Kachelgrenzen
W,S,E,N=[float(x) for x in sys.argv[1:5]];Z=13;n=2**Z
tx=lambda lo:(lo+180)/360*n
ty=lambda la:(1-math.asinh(math.tan(math.radians(la)))/math.pi)/2*n
px0,px1=int(tx(W)*256),int(math.ceil(tx(E)*256));py0,py1=int(ty(N)*256),int(math.ceil(ty(S)*256))
xs=range(px0//256-0,px1//256+1);ys=range(py0//256,py1//256+1)
def g(a):
    x,y=a
    for k in range(4):
        try:return a,np.array(Image.open(io.BytesIO(urllib.request.urlopen(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{x}/{y}.png',timeout=30).read())).convert('RGB')).astype(np.float32)
        except Exception as e:err=e
    raise err
H=np.zeros((len(ys)*256,len(xs)*256),np.float32)
with cf.ThreadPoolExecutor(8) as ex:
    for (x,y),t in ex.map(g,[(x,y) for x in xs for y in ys]):
        H[(y-ys[0])*256:(y-ys[0]+1)*256,(x-xs[0])*256:(x-xs[0]+1)*256]=t[...,0]*256+t[...,1]+t[...,2]/256-32768
lat=(S+N)/2;res=40075016.686/n/256*math.cos(math.radians(lat))
gy,gx=np.gradient(H,res)
sl=np.degrees(np.arctan(np.hypot(gx,gy)))
asp=(np.degrees(np.arctan2(-gx,gy))+360)%360 # Falllinie: Ost=-gx, Nord=+gy
o=np.zeros(H.shape+(3,),np.uint8);o[...,0]=np.clip(sl.round(),0,90);o[...,1]=((asp/45).round().astype(int)%8)*32;o[...,2]=np.clip((H/20).round(),0,255)
ax,ay=px0-xs[0]*256,py0-ys[0]*256
o=o[ay:ay+py1-py0,ax:ax+px1-px0]
Image.fromarray(o).save(sys.argv[5]+'.png')
lon=lambda p:p/256/n*360-180
la=lambda p:math.degrees(math.atan(math.sinh(math.pi*(1-2*p/256/n))))
a,b,c,d=lon(px0),la(py0),lon(px1),la(py1)
json.dump({"corners":[[a,b],[c,b],[c,d],[a,d]],"w":px1-px0,"h":py1-py0,"res":res,"note":"R=Neigung Grad, G=Ausrichtung*32 (0=N,1=NO..7=NW), B=Höhe/20 m"},open(sys.argv[5]+'.json','w'))
print(o.shape,res)
