import numpy as np, time
from PIL import Image
t=time.time()
V=[];T=[];F=[];FT=[];FM=[];m=-1
mats={}
for line in open('src/Dallas_City.obj'):
    c=line[:2]
    if c=='v ': V.append(line[2:])
    elif c=='vt': T.append(line[3:])
    elif c=='f ':
        p=line.split()[1:]
        idx=[q.split('/') for q in p]
        for k in range(1,len(idx)-1):
            a,b,cc=idx[0],idx[k],idx[k+1]
            F.append((int(a[0]),int(b[0]),int(cc[0]))); FT.append((int(a[1]),int(b[1]),int(cc[1]))); FM.append(m)
    elif line.startswith('usemtl'):
        nm=line.split()[1]; m=int(nm.split('_')[1].split('.')[0])
V=np.loadtxt(V); T=np.loadtxt(T)[:,:2]
F=np.array(F)-1; FT=np.array(FT)-1; FM=np.array(FM)
print('parsed',len(V),len(T),len(F),time.time()-t, np.unique(FM))
np.savez('/workspace/dallas-map/mesh.npz',V=V,T=T,F=F,FT=FT,FM=FM)
C=2.0
x0,z0=V[:,0].min(),V[:,2].min()
nx=int((V[:,0].max()-x0)/C)+1; nz=int((V[:,2].max()-z0)/C)+1
top=np.full(nz*nx,-1e9,np.float32); col=np.zeros((nz*nx,3),np.uint8)
texs={i:np.asarray(Image.open(f'tex2k/dallas_{i}.jpg')) for i in range(1,7)}
P=V[F]  # n,3,3
UV=T[FT]
L=np.max(np.linalg.norm(P[:,[1,2,0]]-P,axis=2),axis=1)
N=np.clip(np.ceil(L/(C*0.7)).astype(int),1,200)
for n in np.unique(N):
    sel=np.where(N==n)[0]
    i,j=np.meshgrid(np.arange(n+1),np.arange(n+1)); msk=(i+j)<=n
    a=(i[msk]/n); b=(j[msk]/n); cw=1-a-b
    W=np.stack([cw,a,b],1)  # k,3
    for s in range(0,len(sel),max(1,200000//len(W))):
        ss=sel[s:s+max(1,200000//len(W))]
        pts=np.einsum('kj,njd->nkd',W,P[ss]).reshape(-1,3)
        uv=np.einsum('kj,njd->nkd',W,UV[ss]).reshape(-1,2)
        mm=np.repeat(FM[ss],len(W))
        cx=((pts[:,0]-x0)/C).astype(int); cz=((pts[:,2]-z0)/C).astype(int)
        cell=cz*nx+cx
        order=np.argsort(pts[:,1])  # ascending; later writes win -> highest
        cell=cell[order]; y=pts[order,1]; uv=uv[order]; mm=mm[order]
        upd=y>top[cell]
        # take max per cell in this batch: use last occurrence
        u,last=np.unique(cell[::-1],return_index=True); last=len(cell)-1-last
        keep=last[y[last]>top[u]]
        cc=cell[keep]; top[cc]=y[keep]
        for ti in range(1,7):
            k2=keep[mm[keep]==ti]
            if len(k2)==0: continue
            px=np.clip((uv[k2,0]%1)*2048,0,2047).astype(int); py=np.clip((1-uv[k2,1]%1)*2048,0,2047).astype(int)
            col[cell[k2]]=texs[ti][py,px]
top=top.reshape(nz,nx); col=col.reshape(nz,nx,3)
np.savez('/workspace/dallas-map/hmap.npz',top=top,col=col,x0=x0,z0=z0,C=C)
Image.fromarray(col).save('ortho.png')
print('done',nx,nz,time.time()-t)
