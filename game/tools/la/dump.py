# Step 1: flatten the glTF node tree into world-space, non-indexed triangles -> tris.npz (P, U, M material, G group).
from load import *
inst=collect()
P=[];U=[];Mt=[];Gp=[];gid={}
for i,M,path in inst:
    m=g['meshes'][N[i]['mesh']]
    for p in m['primitives']:
        pos=acc(p['attributes']['POSITION']).astype(np.float64)
        uv=acc(p['attributes']['TEXCOORD_0']).astype(np.float32)
        idx=acc(p['indices']).reshape(-1).astype(np.int64)
        w=(np.c_[pos,np.ones(len(pos))]@M.T)[:,:3]
        tri=idx.reshape(-1,3)
        if np.linalg.det(M[:3,:3])<0: tri=tri[:,[0,2,1]]
        P.append(w[tri].astype(np.float32)); U.append(uv[tri])
        Mt.append(np.full(len(tri),p['material'],np.int8))
        grp=path[4] if len(path)>4 else path[-1]
        gid.setdefault(grp,len(gid)); Gp.append(np.full(len(tri),gid[grp],np.int8))
np.savez('tris.npz',P=np.concatenate(P),U=np.concatenate(U),M=np.concatenate(Mt),G=np.concatenate(Gp))
print(gid)
