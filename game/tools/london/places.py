import numpy as np, json
from scipy import ndimage as nd
free=np.load('free.npy')
X0,Z0=-360.0,-1210.0; CX,CZ=-10.0,-520.0
S=0.65
X0,Z0=(X0-CX)*S,(Z0-CZ)*S; CX,CZ=0.0,0.0
lab,k=nd.label(free)
i0,j0=int(150*S+CZ-Z0),int(0+CX-X0)
comp=lab==lab[i0,j0]
# trim far background pieces if any: keep comp only
ii,jj=np.where(comp)
a0,a1,b0,b1=ii.min(),ii.max(),jj.min(),jj.max()
sub=comp[a0:a1+1,b0:b1+1]
info=dict(x0=float(X0+b0-CX),z0=float(Z0+a0-CZ),cell=1.0,nx=int(sub.shape[1]),nz=int(sub.shape[0]))
print(info, sub.sum())
np.packbits(sub.astype(np.uint8),axis=None,bitorder='little').tofile('drive.bin')
json.dump(info,open('drive.json','w'))
dist=nd.distance_transform_edt(comp)
def g2c(xg,zg): return int(round(zg+CZ-Z0)), int(round(xg+CX-X0))
def run(i,j,a):
    dx,dz=np.sin(a),np.cos(a); r=0
    for s in range(1,80):
        jj_=int(round(j+dx*s)); ii_=int(round(i+dz*s))
        if not(0<=ii_<comp.shape[0] and 0<=jj_<comp.shape[1]) or not comp[ii_,jj_]: break
        r=s
    return r
L=[('southbank','SOUTH BANK','SOUTH BANK',(5,190),18),
   ('bridge','TOWER BRIDGE','TOWER BRIDGE',(10,-100),8),
   ('embankment','VICTORIA EMBANKMENT','EMBANKMENT',(0,-190),18),
   ('park','HYDE PARK','HYDE PARK',(-170,100),45),
   ('north','NORTH BANK','NORTH BANK',(-60,-330),22),
   ('city','THE CITY','THE CITY',(90,-300),25)]
out=[]
for id,label,short,(xg,zg),R in L:
    xg,zg,R=xg*S,zg*S,max(12,int(R*S))
    ci,cj=g2c(xg,zg)
    best=None
    for di in range(-R,R+1):
        for dj in range(-R,R+1):
            i,j=ci+di,cj+dj
            if not comp[i,j]: continue
            sc=(dist[i,j] if dist[i,j]>=4 else dist[i,j]-10) - 0.15*np.hypot(di,dj)
            if best is None or sc>best[0]: best=(sc,i,j)
    _,i,j=best
    ang=max((min(run(i,j,a),run(i,j,a+np.pi)),a) for a in np.arange(0,np.pi,np.pi/8))
    a=ang[1]
    if run(i,j,a)<run(i,j,a+np.pi): a=a+np.pi
    out.append(dict(id=id,label=label,short=short,x=round(float(j+X0-CX),1),z=round(float(i+Z0-CZ),1),yaw=round(float(a),3),clear=round(float(dist[i,j]),1),run=int(ang[0])))
    print(out[-1])
json.dump(out,open('places.json','w'))
