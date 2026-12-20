import sys,math,zlib,numpy as np,concurrent.futures as cf

from tiff import ifds,get
from utm import utm
P='v1/geotiffs/9'
T=[('41bc_2023_06_30/tile_EG2bTyoVHck.tif',258896,7269200),('41bc_2023_06_30/tile_OhYk79L1Ne4.tif',246396,7269200),('41bc_2023_06_30/tile_SBzuKDKoKao.tif',246396,7256700),('41bc_2023_06_30/tile_U-aoK-7Ngc8.tif',258896,7256700)]
pts=[utm(a,o,20) for a in(-24.825,-24.755) for o in(-65.437,-65.373)]
X0=math.floor(min(p[0] for p in pts));X1=math.ceil(max(p[0] for p in pts));Y0=math.floor(min(p[1] for p in pts));Y1=math.ceil(max(p[1] for p in pts))
W,H=X1-X0,Y1-Y0;out=np.zeros((3,H,W),np.float32);jobs=[]
for n,tx,ty in T:
    e,o=ifds(P+n)
    if n is T[0][0]:
        print([(t[256][0],t[322][0] if 322 in t else None,t.get(254)) for t in o]);print(o[0].get(42112,b'')[:900])
    t=[t for t in o if t[256][0]==12500 and (t.get(254,(0,))[0]&4)==0][0]
    tw=t[322][0];nx=math.ceil(12500/tw);ny=math.ceil(t[257][0]/tw)
    for b in range(3):
        for j in range(ny):
            for i in range(nx):
                gx,gy=tx+i*tw,ty-j*tw
                if gx<X1 and gx+tw>X0 and gy>Y0 and gy-tw<Y1:
                    k=b*nx*ny+j*nx+i;jobs.append((P+n,t[324][k],t[325][k],tw,b,gx,gy,t[317][0]))
print(W,H,len(jobs),sum(j[2] for j in jobs)/1e6,'MB')
def f(j):
    n,o,c,tw,b,gx,gy,pr=j
    if c==0:return
    d=np.frombuffer(zlib.decompress(get(n,o,o+c-1)),np.uint8).reshape(tw,tw*4)
    assert pr==3
    d=np.cumsum(d,axis=1,dtype=np.uint32).astype(np.uint8).reshape(tw,4,tw).transpose(0,2,1)
    a=d.copy().view('>f4')[:,:,0].astype(np.float32)
    x,y=gx-X0,Y1-gy
    xa,xb,ya,yb=max(0,x),min(W,x+tw),max(0,y),min(H,y+tw)
    out[b,ya:yb,xa:xb]=a[ya-y:yb-y,xa-x:xb-x]
with cf.ThreadPoolExecutor(8) as p:list(p.map(f,jobs))
for b in range(3):print(b,out[b].min(),np.percentile(out[b],[50,90,99,99.9]),out[b].max())
np.savez('h.npz',a=out.astype(np.float32),o=[X0,Y1])
