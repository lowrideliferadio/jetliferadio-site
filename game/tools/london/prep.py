# London prep: drop invisible layers, flatten both river banks + bridge deck to y=0, scale, recentre,
# build the drivable grid and dump per-group pos/uv buffers.
import numpy as np, json
from PIL import Image, ImageDraw
from scipy import ndimage as nd
d=np.load('tris.npz'); P=d['P'].astype(np.float64);U=d['U'];M=d['M']; names=json.load(open('names.json'))
n=np.cross(P[:,1]-P[:,0],P[:,2]-P[:,0]); ln=np.linalg.norm(n,axis=1)+1e-9; ny=n[:,1]/ln
ym=P[...,1].mean(1); ymin=P[...,1].min(1); ymax=P[...,1].max(1)
idx=lambda nm: names.index(nm)
X0,Z0=-360.0,-1210.0; NX,NZ=800,1340
def rast(sel,mode='mean'):
    im=Image.new('F',(NX,NZ),np.nan); dr=ImageDraw.Draw(im)
    for t in np.where(sel)[0]:
        v=float(P[t][:,1].mean()) if mode=='mean' else float(P[t][:,1].max())
        dr.polygon([((q[0]-X0),(q[2]-Z0)) for q in P[t]],fill=v)
    return np.array(im)
def mask(sel):
    im=Image.new('L',(NX,NZ),0); dr=ImageDraw.Draw(im)
    for t in np.where(sel)[0]:
        dr.polygon([((q[0]-X0),(q[2]-Z0)) for q in P[t]],fill=255)
    return np.array(im)>0
street=rast((M==idx('WorldCityStreet1Mat'))&(ny>0.85)&(ym<1.6)&(ym>-12))
deck=rast((M==idx('WorldCityBridgeAndTunnelMat.001'))&(ny>0.7)&(ym>-6.0),mode='max')
# ground field: street level, nearest fill, smooth; bridge deck overrides where it is higher
G=street.copy(); miss=~np.isfinite(G)
ind=nd.distance_transform_edt(miss,return_distances=False,return_indices=True)
G=G[tuple(ind)]
G=nd.median_filter(G,size=7); G=nd.gaussian_filter(G,2.0)
dm=np.isfinite(deck)
deckf=deck.copy(); deckf[~dm]=-99
deckf=nd.maximum_filter(deckf,size=3)
use=dm|(nd.binary_dilation(dm,iterations=1)&(deckf>G+0.5))
G[use]=np.maximum(G[use],deckf[use])
G=np.where(use,nd.gaussian_filter(G,1.0),G)
np.save('G.npy',G)
def ground_at(x,z):
    j=np.clip((x-X0).astype(int),0,NX-1); i=np.clip((z-Z0).astype(int),0,NZ-1)
    return G[i,j]
# ---- geometry selection
drop=np.array([('Lightmap' in nm) or nm in ('CollisionTrafficMat.001','WorldCityInvisibleWallMat.001') for nm in names])
keep=~drop[M]
# group: 0 buildings1 .., by texture
groups={'b1':['WorldCityBuildings1Mat'],'b2':['WorldCityBuildings2Mat'],'b3':['WorldCityBuildings3Mat'],
 'b4':['WorldCityBuildings4Mat'],'b5':['WorldCityBuildings5Mat'],'b6':['WorldCityBuildings6Mat'],
 'street':['WorldCityStreet1Mat'],'ads':['WorldCityAdvertisementsMat.001'],'bridge':['WorldCityBridgeAndTunnelMat.001'],
 'misc':['WorldCityMisc1Mat.001'],'sea':['WorldCitySeaMat.001'],'glass':['WorldCityTransparentMat.001'],
 'cross':['CrossesMat.001'],'park':['ParkingMat.001']}
gid=np.full(len(names),-1)
gname=list(groups)
for gi,(k,v) in enumerate(groups.items()):
    for nm in v: gid[idx(nm)]=gi
assert (gid[M[keep]]>=0).all()
Q=P.copy()
for k in range(3):
    Q[:,k,1]-=ground_at(Q[:,k,0],Q[:,k,2])
# scale & recentre
S=0.65; CX,CZ=-10.0,-520.0
Q[...,0]=(Q[...,0]-CX)*S; Q[...,2]=(Q[...,2]-CZ)*S; Q[...,1]*=S
np.savez('flat.npz',Q=Q.astype(np.float32),U=U,M=M,keep=keep,gid=gid[M],names=np.array(gname))
print('kept tris',keep.sum())
# ---- drivable grid (1 m cells in game coords)
# ground surfaces: near y=0 after flattening, upward
Qf=Q
yk=Qf[...,1].mean(1)
up=(ny>0.8)
groundish=keep&up&(yk>-0.6*S)&(yk<0.6*S)&~np.isin(M,[idx('WorldCitySeaMat.001')])
# buildings / obstacles: anything rising above 1.2 m whose base is below 1.0
obst=keep&(ymax-0>0)&(Qf[...,1].max(1)>1.2*S)&(Qf[...,1].min(1)<1.0*S)&~up
roof=keep&up&(yk>1.2*S)&np.isin(M,[idx(x) for x in ['WorldCityBuildings1Mat','WorldCityBuildings2Mat','WorldCityBuildings3Mat','WorldCityBuildings4Mat','WorldCityBuildings5Mat','WorldCityBuildings6Mat']])
CS=1.0
GX0=(X0-CX)*S; GZ0=(Z0-CZ)*S
GW=int(NX*S/CS)+2; GH=int(NZ*S/CS)+2
def rastg(sel,line=False):
    im=Image.new('L',(GW,GH),0); dr=ImageDraw.Draw(im)
    for t in np.where(sel)[0]:
        poly=[((q[0]-GX0)/CS,(q[2]-GZ0)/CS) for q in Qf[t]]
        dr.polygon(poly,fill=255)
        if line: dr.line(poly+[poly[0]],fill=255,width=1)
    return np.array(im)>0
gm=rastg(groundish); gm=nd.binary_closing(gm,iterations=2)
ob=rastg(obst,True)|rastg(roof)
ob=nd.binary_dilation(ob,iterations=1)
sea=rastg(keep&(M==idx('WorldCitySeaMat.001')))
sea=nd.binary_dilation(sea,iterations=2)
deckm=rastg(keep&(M==idx('WorldCityBridgeAndTunnelMat.001'))&(ny>0.7)&(yk>-1.5*S)&(yk<1.5*S))
sea=sea&~gm
free=gm&~ob&~sea
np.save('free.npy',free); np.save('gm.npy',gm); np.save('ob.npy',ob)
print('free cells',free.sum(),'ground',gm.sum(),'obst',ob.sum())
