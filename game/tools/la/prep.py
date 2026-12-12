# LA map prep: flatten, scale, recentre, drivable grid + per-material buffers.
import numpy as np, json
from PIL import Image, ImageDraw
from scipy import ndimage as nd
d=np.load('tris.npz'); P=d['P'].astype(np.float64);U=d['U'];M=d['M'];G=d['G']
S=1.15; CX,CZ=160.0,64.0
n=np.cross(P[:,1]-P[:,0],P[:,2]-P[:,0]); ln=np.linalg.norm(n,axis=1)+1e-12; ny=n[:,1]/ln
ymin=P[...,1].min(1); ymax=P[...,1].max(1); ymean=P[...,1].mean(1)
# ---- ground / blockers in the ORIGINAL heights
ground=(ny>0.9)&(ymean<0.45)&(ymax<0.6)&(M!=2)
wallish=(ymin<0.6)&(ymax>1.0)
roof=(ny>0.9)&(ymean>0.9)&np.isin(G,[1,6,7,0])&(M!=2)
CS=0.5
X0,Z0=(-560-CX)*S,(-300-CZ)*S
NX=int(1280*S/CS)+2; NZ=int(640*S/CS)+2
def raster(sel,line=False):
    im=Image.new('L',(NX,NZ),0); dr=ImageDraw.Draw(im)
    for a in P[sel]:
        pts=[((v[0]-CX)*S-X0)/CS for v in a],[((v[2]-CZ)*S-Z0)/CS for v in a]
        poly=list(zip(*pts))
        dr.polygon(poly,fill=255)
        if line: dr.line(poly+[poly[0]],fill=255,width=1)
    return np.array(im)>0
gr=raster(ground); gr=nd.binary_closing(gr,iterations=1)
bl=raster(wallish,True)|raster(roof)
bl=nd.binary_dilation(bl,iterations=1)
free=gr&~bl
# down to 1 m cells: all 4 sub-cells free
f1=free[:NZ//2*2,:NX//2*2].reshape(NZ//2,2,NX//2,2).all(axis=(1,3))
CELL=1.0; X0b,Z0b=X0,Z0
lab,k=nd.label(f1)
def cell(sx,sz): return int((((sz-CZ)*S)-Z0b)/CELL),int((((sx-CX)*S)-X0b)/CELL)
# spawn: main E-W street (src z=-54+5.75 centre), x=250
spawn_src=(250.0,-48.2)
si,sj=cell(*spawn_src)
print('spawn cell free',f1[si,sj], 'label',lab[si,sj])
comp=lab==lab[si,sj]
print('component cells',comp.sum(),'of free',f1.sum())
ii,jj=np.where(comp); i0,i1,j0,j1=ii.min(),ii.max(),jj.min(),jj.max()
sub=comp[i0:i1+1,j0:j1+1]
gx0=X0b+j0*CELL; gz0=Z0b+i0*CELL
info=dict(x0=gx0,z0=gz0,cell=CELL,nx=int(sub.shape[1]),nz=int(sub.shape[0]))
print(info)
np.packbits(sub.astype(np.uint8),axis=None,bitorder='little').tofile('drive.bin')
json.dump(info,open('drive.json','w'))
np.save('comp.npy',comp); np.save('f1.npy',f1)
# preview
prev=np.zeros(comp.shape+(3,),np.uint8); prev[f1]=(80,80,255); prev[comp]=(60,255,60); prev[bl[:NZ//2*2:2,:NX//2*2:2][:comp.shape[0],:comp.shape[1]]&~f1]=(120,0,0)
Image.fromarray(prev).save('drive_prev.png')
# ---- output geometry: flatten, scale, recentre; drop down-facing + underground
keep=~((ny<-0.95))&~(ymax<-0.3)
Q=P[keep].copy(); Q[...,1]=np.maximum(0,Q[...,1]-0.2)
Q[...,0]=(Q[...,0]-CX)*S; Q[...,2]=(Q[...,2]-CZ)*S; Q[...,1]*=S
Uk=U[keep]; Mk=M[keep]
Q[Mk==4,:,1]=-0.05  # the grass layer sits just under the streets (coplanar with them it z-fights and hides the asphalt)
print('kept tris',len(Q),'of',len(P))
for m in range(5):
    s=Mk==m
    Q[s].astype(np.float32).tofile('m%d.pos'%m); Uk[s].astype(np.float32).tofile('m%d.uv'%m)
    print(m,s.sum())
# landmarks (src coords) -> game coords
json.dump(dict(S=S,CX=CX,CZ=CZ),open('xf.json','w'))
