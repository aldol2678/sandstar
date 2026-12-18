"""Convert our one-mesh, uncompressed Meshy GLB into a tiny inline web geometry."""
import base64
import json
import math
import struct
from pathlib import Path

def pack(path):
    data=Path(path).read_bytes()
    magic,version,total=struct.unpack_from('<4sII',data)
    assert magic==b'glTF' and version==2 and total==len(data)
    size,kind=struct.unpack_from('<I4s',data,12)
    assert kind==b'JSON'
    doc=json.loads(data[20:20+size])
    m=20+size
    length,kind=struct.unpack_from('<I4s',data,m)
    assert kind==b'BIN\x00'
    binary=data[m+8:m+8+length]
    assert len(doc['meshes'])==len(doc['nodes'])==1
    assert not any(k in doc['nodes'][0] for k in ('matrix','translation','rotation','scale'))
    p,=doc['meshes'][0]['primitives']
    assert p.get('mode',4)==4 and not p.get('extensions')
    def read(i,typ,component,fmt):
        a=doc['accessors'][i]
        v=doc['bufferViews'][a['bufferView']]
        assert a['type']==typ and a['componentType']==component and not (a.get('sparse') or v.get('byteStride'))
        start=v.get('byteOffset',0)+a.get('byteOffset',0)
        return [struct.unpack_from('<'+fmt,binary,start+k*struct.calcsize('<'+fmt)) for k in range(a['count'])]
    pos=read(p['attributes']['POSITION'],'VEC3',5126,'3f')
    ids=read(p['indices'],'SCALAR',5125,'I')
    assert len(ids)%3==0 and 0<len(ids)<=3600 and all(i<len(pos)<65536 for i, in ids)
    assert all(math.isfinite(a) for point in pos for a in point)
    lo=[min(p[k] for p in pos) for k in range(3)]
    hi=[max(p[k] for p in pos) for k in range(3)]
    assert all(a<b for a,b in zip(lo,hi))
    enc=lambda b:base64.b64encode(b).decode('ascii')
    xyz=b''.join(struct.pack('<3f',*((p[k]-lo[k])/(hi[k]-lo[k])-(0 if k==1 else .5) for k in range(3))) for p in pos)
    idx=b''.join(struct.pack('<H',i) for i, in ids)
    return {'position':enc(xyz),'index':enc(idx),'triangles':len(ids)//3}

if __name__=='__main__':
    import sys
    print(json.dumps(pack(sys.argv[1]),separators=(',',':')))
