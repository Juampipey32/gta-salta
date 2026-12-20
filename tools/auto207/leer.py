import sys,json,struct,numpy as np
b=open(sys.argv[1],'rb').read()
n=struct.unpack('<I',b[12:16])[0]; j=json.loads(b[20:20+n])
print({k:(v if k in('asset','extensionsUsed','nodes','meshes','accessors','materials') else str(v)[:60]) for k,v in j.items()})
B=b[28+n:]
def acc(i):
    a=j['accessors'][i];v=j['bufferViews'][a['bufferView']];c={'SCALAR':1,'VEC2':2,'VEC3':3}[a['type']];d={5126:'<f4',5125:'<u4',5123:'<u2'}[a['componentType']]
    return np.frombuffer(B,d,a['count']*c,v.get('byteOffset',0)+a.get('byteOffset',0)).reshape(-1,c)
p=j['meshes'][0]['primitives'][0]
P=acc(p['attributes']['POSITION']);I=acc(p['indices']).reshape(-1,3)
print(P.min(0),P.max(0),I.shape)
np.savez(sys.argv[2],P=P,I=I)
