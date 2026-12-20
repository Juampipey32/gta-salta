# Parte la malla del 207 en materiales, con cortes nítidos, y escribe un GLB.
import json,struct,sys,numpy as np
from scipy.sparse import coo_matrix,diags
from scipy.spatial import cKDTree
P0=np.fromfile('pos.bin','<f4').reshape(-1,3).astype(float)
I0=np.fromfile('idx.bin','<u4').reshape(-1,3).astype(int);I=np.fromfile('idx2.bin','<u4').reshape(-1,3).astype(int)
# normales suavizadas sobre la malla completa, sin cruzar los quiebres
T=P0[I0];fn=np.cross(T[:,1]-T[:,0],T[:,2]-T[:,0]);N=np.zeros_like(P0)
for k in range(3):np.add.at(N,I0[:,k],fn)
nz=lambda a:a/(np.linalg.norm(a,axis=1,keepdims=True)+1e-12)
N=nz(N);e=np.vstack([I0[:,[0,1]],I0[:,[1,2]],I0[:,[2,0]]])
for _ in range(int(sys.argv[2]) if len(sys.argv)>2 else 10):
    w=np.clip((np.einsum('ij,ij->i',N[e[:,0]],N[e[:,1]])-.86)/.14,0,1)**2
    W=coo_matrix((np.r_[w,w],(np.r_[e[:,0],e[:,1]],np.r_[e[:,1],e[:,0]])),shape=(len(P0),)*2).tocsr()
    N=nz(N+W@N)
V=np.hstack([P0,N])[I]            # triángulos con pos+normal
# fuera las ruedas
c=V[:,:,:3].mean(1)
for z in(-1.239,1.228):
    keep=~((np.hypot(c[:,2]-z,c[:,1]-.271)<.283)&(abs(c[:,0])>.5));V=V[keep];c=c[keep]
def split(V,ax,a,b):
    """corta los triángulos que toca el segmento a-b (en los ejes ax, con |x| espejado)"""
    q=V[:,:,list(ax)].copy()
    if 0 in ax:q[:,:,ax.index(0)]=abs(q[:,:,ax.index(0)])
    a=np.array(a,float);b=np.array(b,float);d=b-a;L=np.hypot(*d);d/=L;n=np.array([-d[1],d[0]])
    s=(q-a)@n;t=(q-a)@d
    hit=(s.max(1)>1e-5)&(s.min(1)<-1e-5)&(t.max(1)>-1e-3)&(t.min(1)<L+1e-3)
    out=[V[~hit]]
    for tri,sd in zip(V[hit],s[hit]):
        pos,neg=[],[]
        for i in range(3):
            p,r,sp,sr=tri[i],tri[(i+1)%3],sd[i],sd[(i+1)%3]
            (pos if sp>=0 else neg).append(p)
            if sp*sr<0:
                m=p+(r-p)*(sp/(sp-sr));pos.append(m);neg.append(m)
        for g in(pos,neg):
            for i in range(1,len(g)-1):out.append(np.array([[g[0],g[i],g[i+1]]]))
    return np.concatenate(out)
def inside(p,poly):
    x,y=p.T;r=np.zeros(len(p),bool);poly=np.array(poly)
    for (x1,y1),(x2,y2) in zip(poly,np.roll(poly,-1,0)):
        if y1!=y2:r^=((y1>y)!=(y2>y))&(x<(x2-x1)*(y-y1)/(y2-y1)+x1)
    return r
S,F=(2,1),(0,1)
exec(open('zonas.py',encoding='utf8').read())
mat=None
for name,cond,polys in ZONAS:
    for ax,poly in polys:
        C=V[:,:,:3].mean(1);near=cond(C,V[:,:,3:].mean(1));A,B=V[near],V[~near]
        for a,b in zip(poly,poly[1:]+poly[:1]):A=split(A,ax,a,b)
        V=np.concatenate([A,B])
C=V[:,:,:3].mean(1);M=V[:,:,3:].mean(1);mat=np.full(len(V),'paint',dtype='<U12')
for name,cond,polys in ZONAS:
    ok=cond(C,M)
    for ax,poly in polys:
        q=C[:,list(ax)].copy()
        if 0 in ax:q[:,ax.index(0)]=abs(q[:,ax.index(0)])
        ok&=inside(q,poly)
    mat[ok]=name
# vidrios: normal de una superficie curva ajustada a cada paño, sin las ondas de la malla
for side in(-1,1):
    for lo,hi in((-.7,.25),(.25,1.1)):
        k=(mat=='glass')&(C[:,0]*side>.42)&(C[:,2]>lo)&(C[:,2]<hi)&(abs(M[:,0])>.25);p=V[k][:,:,:3].reshape(-1,3);z,y=p[:,2],p[:,1]
        co=np.linalg.lstsq(np.c_[np.ones(len(z)),z,y,z*z,z*y,y*y],p[:,0],rcond=None)[0]
        n=nz(np.c_[np.ones(len(z)),-(co[2]+co[4]*z+2*co[5]*y),-(co[1]+2*co[3]*z+co[4]*y)])*side
        V[k,:,3:]=n.reshape(-1,3,3)
for k in((C[:,2]<-.1)&(M[:,2]<-.2),(C[:,2]>1.3)&(M[:,2]>.2)):
    k=k&(mat=='glass')&~((abs(C[:,0])>.42)&(abs(M[:,0])>.6));p=V[k][:,:,:3].reshape(-1,3);x,y=p[:,0],p[:,1]
    co=np.linalg.lstsq(np.c_[np.ones(len(x)),x*x,y,y*y,x**4],p[:,2],rcond=None)[0];sg=np.sign(M[k][:,2].mean())
    V[k,:,3:]=(nz(np.c_[-(2*co[1]*x+4*co[4]*x**3),-(co[2]+2*co[3]*y),np.ones(len(x))])*sg).reshape(-1,3,3)
js=dict(asset=dict(version='2.0'),scene=0,scenes=[dict(nodes=[0])],nodes=[dict(name='car_207_root',children=[])],meshes=[],materials=[],accessors=[],bufferViews=[],buffers=[{}]);buf=b''
def acc(a,ct,ty,tg,mm=False):
    global buf
    js['bufferViews'].append(dict(buffer=0,byteOffset=len(buf),byteLength=a.nbytes,target=tg));buf+=a.tobytes();buf+=b'\0'*(-len(buf)%4)
    d=dict(bufferView=len(js['bufferViews'])-1,componentType=ct,count=len(a),type=ty)
    if mm:d.update(min=a.min(0).tolist(),max=a.max(0).tolist())
    js['accessors'].append(d);return len(js['accessors'])-1
for k,m in enumerate(sorted(set(mat))):
    v=V[mat==m].reshape(-1,6);v[:,3:]=nz(v[:,3:]);u,ix=np.unique(np.round(v,5).astype('<f4'),axis=0,return_inverse=True);ix=ix.ravel().astype('<u4')
    print(m,len(ix)//3)
    js['materials'].append(dict(name=m));js['nodes'][0]['children'].append(k+1);js['nodes'].append(dict(name='207_'+m,mesh=k))
    js['meshes'].append(dict(name='207_'+m,primitives=[dict(attributes=dict(POSITION=acc(u[:,:3].copy(),5126,'VEC3',34962,True),NORMAL=acc(u[:,3:].copy(),5126,'VEC3',34962)),indices=acc(ix,5125,'SCALAR',34963),material=k)]))
js['buffers'][0]['byteLength']=len(buf);j=json.dumps(js).encode();j+=b' '*(-len(j)%4)
open(sys.argv[1],'wb').write(struct.pack('<4sII',b'glTF',2,28+len(j)+len(buf))+struct.pack('<I4s',len(j),b'JSON')+j+struct.pack('<I4s',len(buf),b'BIN\0')+buf)
