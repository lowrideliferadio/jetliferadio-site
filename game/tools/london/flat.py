import numpy as np, json
from scipy import ndimage as nd
d=np.load('tris.npz'); P=d['P'].astype(np.float64);U=d['U'];M=d['M']; names=json.load(open('names.json'))
n=np.cross(P[:,1]-P[:,0],P[:,2]-P[:,0]); ln=np.linalg.norm(n,axis=1)+1e-9; ny=n[:,1]/ln
ym=P[...,1].mean(1); ymin=P[...,1].min(1); ymax=P[...,1].max(1)
H=np.load('Htop.npy'); X0,Z0=-360.0,-1210.0
# street-level ground samples: horizontal faces of the street mesh below 1.5 m
si=names.index('WorldCityStreet1Mat')
s=(M==si)&(ny>0.85)&(ym<1.6)
c=P[s].mean(1)
NX,NZ=H.shape[1],H.shape[0]
G=np.full((NZ,NX),np.nan)
ji=((c[:,0]-X0)).astype(int); ii=((c[:,2]-Z0)).astype(int)
ok=(ji>=0)&(ji<NX)&(ii>=0)&(ii<NZ)
# take min height per cell (street under anything)
for i,j,y in zip(ii[ok],ji[ok],c[ok][:,1]):
    if np.isnan(G[i,j]) or y<G[i,j]: G[i,j]=y
print('ground cells',np.isfinite(G).sum())
# fill: nearest
mask=~np.isfinite(G)
ind=nd.distance_transform_edt(mask,return_distances=False,return_indices=True)
Gf=G[tuple(ind)]
# smooth
Gs=nd.median_filter(Gf,size=9)
Gs=nd.gaussian_filter(Gs,3)
np.save('Gs.npy',Gs)
vals,cnt=np.unique(np.round(Gs),return_counts=True)
print(sorted(zip(cnt,vals),reverse=True)[:12])
