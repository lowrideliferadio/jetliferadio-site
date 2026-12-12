import json, numpy as np
import os
SRC=os.environ.get('LONDON_SRC','/workspace/london-map/src/')
g=json.load(open(SRC+'scene.gltf')); BIN=np.fromfile(SRC+'scene.bin',dtype=np.uint8)
N=g['nodes']; A=g['accessors']; BV=g['bufferViews']
CT={5126:np.float32,5125:np.uint32,5123:np.uint16}
NC={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4}
def acc(i):
    a=A[i]; bv=BV[a['bufferView']]; dt=np.dtype(CT[a['componentType']]); nc=NC[a['type']]
    off=bv.get('byteOffset',0)+a.get('byteOffset',0); stride=bv.get('byteStride',dt.itemsize*nc)
    if stride==dt.itemsize*nc:
        return np.frombuffer(BIN[off:off+a['count']*stride].tobytes(),dtype=dt).reshape(a['count'],nc)
    raw=BIN[off:off+a['count']*stride].reshape(a['count'],stride)[:,:dt.itemsize*nc]
    return np.frombuffer(np.ascontiguousarray(raw).tobytes(),dtype=dt).reshape(a['count'],nc)
def mat(n):
    if 'matrix' in n: return np.array(n['matrix'],dtype=np.float64).reshape(4,4).T
    return np.eye(4)
def walk(i,M,path,out):
    n=N[i]; M2=M@mat(n); path=path+[n.get('name','')]
    if 'mesh' in n: out.append((i,M2,path))
    for c in n.get('children',[]): walk(c,M2,path,out)
def collect():
    out=[]; walk(0,np.eye(4),[],out); return out
