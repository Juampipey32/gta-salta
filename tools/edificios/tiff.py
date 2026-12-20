import struct,urllib.request
B="https://storage.googleapis.com/open-buildings-temporal-data/"
T={1:'B',2:'s',3:'H',4:'I',5:'II',11:'f',12:'d',16:'Q',6:'b',8:'h',9:'i',13:'I'};S={1:1,2:1,3:2,4:4,5:8,11:4,12:8,16:8,6:1,8:2,9:4,13:4}
def get(n,a,b):
    return urllib.request.urlopen(urllib.request.Request(B+n,headers={"Range":f"bytes={a}-{b}"}),timeout=60).read()
def ifds(n):
    h=get(n,0,65535);e='<' if h[:2]==b'II' else '>';big=struct.unpack(e+'H',h[2:4])[0]==43
    off=struct.unpack(e+('Q' if big else 'I'),h[8:16] if big else h[4:8])[0];out=[]
    while off:
        if off+4000>len(h) : d=get(n,off,off+65535);base=off
        else: d=h;base=0
        p=off-base
        c=struct.unpack(e+('Q' if big else 'H'),d[p:p+(8 if big else 2)])[0];p+=8 if big else 2;t={}
        for i in range(c):
            if big: tag,ty,cn=struct.unpack(e+'HHQ',d[p:p+12]);v=d[p+12:p+20];p+=20
            else: tag,ty,cn=struct.unpack(e+'HHI',d[p:p+8]);v=d[p+8:p+12];p+=12
            sz=S.get(ty,1)*cn
            if sz>len(v):
                o=struct.unpack(e+('Q' if big else 'I'),v)[0]
                v=h[o:o+sz] if o+sz<=len(h) else get(n,o,o+sz-1)
            if ty in(2,):t[tag]=v[:sz]
            elif ty in T and ty!=5:t[tag]=struct.unpack(e+str(cn)+T[ty],v[:sz])
        out.append(t);off=struct.unpack(e+('Q' if big else 'I'),d[p:p+(8 if big else 4)])[0]
    return e,out
