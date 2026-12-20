import sys,numpy as np
d=np.load(sys.argv[1]);P=d['P'].astype(float);I=d['I'].astype(int)
s=3.872/1.8988
P=P-np.array([0.0456,-0.3444,-0.0017]); P=np.c_[-P[:,2],P[:,1],P[:,0]]*s
for z0 in(-1.24,1.24):
    for sg in(-1,1):
        q=P[(np.abs(P[:,2]-z0)<.35)&(P[:,1]<.1)&(P[:,0]*sg>.4)]
        print(z0,sg,'y',q[:,1].min().round(3),'z',((q[:,2].min()+q[:,2].max())/2).round(3),'x',q[:,0].min().round(3),q[:,0].max().round(3))
P.astype('<f4').tofile('pos.bin');I.astype('<u4').tofile('idx.bin');print(P.min(0).round(3),P.max(0).round(3))
