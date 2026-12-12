import numpy as np
from scipy import ndimage as nd
m=np.load('mesh.npz'); V=m['V'].copy(); T=m['T']; F=m['F']; FT=m['FT']; FM=m['FM']
g=np.load('ground.npz'); G=g['g']; x0,z0,C=float(g['x0']),float(g['z0']),float(g['C'])
# fill nan / invalid in G by nearest
G=np.where(np.isfinite(G),G,np.nan)
inv=~np.isfinite(G)
if inv.any():
    idx=nd.distance_transform_edt(inv,return_distances=False,return_indices=True)
    G=G[tuple(idx)]
G=nd.gaussian_filter(G,2)
fx=(V[:,0]-x0)/C; fz=(V[:,2]-z0)/C
gv=nd.map_coordinates(G,[fz,fx],order=1,mode='nearest')
h=V[:,1]-gv
# compress small bumps near the street
k=np.abs(h)<0.7
h=np.where(k,h*0.25,np.where(h>0,h-0.525,h+0.525))
h=h-0.06
S=1.15
CX,CZ=300.0,-300.0   # recenter roughly on downtown core
P=np.stack([(V[:,0]-CX)*S,h*S,(V[:,2]-CZ)*S],1).astype(np.float32)
np.save('flatP.npy',P)
out={}
for part in range(1,7):
    sel=FM==part
    f=F[sel]; ft=FT[sel]
    key=f.astype(np.int64)*10_000_000+ft
    u,inv=np.unique(key.ravel(),return_inverse=True)
    vi=(u//10_000_000).astype(int); ti=(u%10_000_000).astype(int)
    pos=P[vi]; uv=T[ti].astype(np.float32).copy(); uv[:,1]=1-uv[:,1]
    idx=inv.reshape(-1,3).astype(np.uint32)
    pos.tofile(f'part{part}.pos'); uv.tofile(f'part{part}.uv'); idx.tofile(f'part{part}.idx')
    print(part,len(pos),len(idx), pos.min(0).round(1), pos.max(0).round(1))
# collision/wall map in game coords (meters), 2m cells
cs=2.0
gx0,gz0=P[:,0].min(),P[:,2].min()
nx=int((P[:,0].max()-gx0)/cs)+1; nz=int((P[:,2].max()-gz0)/cs)+1
wall=np.zeros(nz*nx,np.int32); cover=np.zeros(nz*nx,np.int32); topm=np.full(nz*nx,-1e9,np.float32)
Pt=P[F]
L=np.max(np.linalg.norm(Pt[:,[1,2,0]]-Pt,axis=2),axis=1)
N=np.clip(np.ceil(L/(cs*0.4)).astype(int),1,400)
for n in np.unique(N):
    sel=np.where(N==n)[0]
    i,j=np.meshgrid(np.arange(n+1),np.arange(n+1)); msk=(i+j)<=n
    W=np.stack([1-(i[msk]+j[msk])/n,i[msk]/n,j[msk]/n],1)
    step=max(1,300000//len(W))
    for s in range(0,len(sel),step):
        ss=sel[s:s+step]
        pts=np.einsum('kj,njd->nkd',W,Pt[ss]).reshape(-1,3)
        cell=((pts[:,2]-gz0)/cs).astype(int)*nx+((pts[:,0]-gx0)/cs).astype(int)
        np.add.at(cover,cell,1)
        w=(pts[:,1]>1.1)&(pts[:,1]<3.2)
        np.add.at(wall,cell[w],1)
        np.maximum.at(topm,cell,pts[:,1])
wall=wall.reshape(nz,nx); cover=cover.reshape(nz,nx); topm=topm.reshape(nz,nx)
np.savez('coll.npz',wall=wall,cover=cover,top=topm,gx0=gx0,gz0=gz0,cs=cs)
print('grid',nx,nz,gx0,gz0)
