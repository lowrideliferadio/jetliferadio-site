# Step 1: flatten the glTF node tree into world-space triangles -> tris.npz (P, U, M = material index, names.json).
from load import *
import numpy as np, json
inst=collect()
res={}
for i,M,path in inst:
    m=g['meshes'][N[i]['mesh']]
    for p in m['primitives']:
        mat=g['materials'][p.get('material',0)]
        pos=acc(p['attributes']['POSITION']).astype(np.float64)
        uv=acc(p['attributes']['TEXCOORD_0']).astype(np.float32) if 'TEXCOORD_0' in p['attributes'] else np.zeros((len(pos),2),np.float32)
        idx=acc(p['indices']).reshape(-1).astype(np.int64).reshape(-1,3)
        if np.linalg.det(M[:3,:3])<0: idx=idx[:,[0,2,1]]
        w=(np.c_[pos,np.ones(len(pos))]@M.T)[:,:3]
        res.setdefault(mat['name'],[]).append((w[idx],uv[idx]))
P=[];U=[];Mn=[];names=[]
for k,v in res.items():
    P.append(np.concatenate([a for a,b in v])); U.append(np.concatenate([b for a,b in v]))
    Mn.append(np.full(len(P[-1]),len(names))); names.append(k)
np.savez('tris.npz',P=np.concatenate(P).astype(np.float32),U=np.concatenate(U),M=np.concatenate(Mn).astype(np.int16))
json.dump(names,open('names.json','w'))
