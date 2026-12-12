import numpy as np, json
from scipy import ndimage as nd
S=1.15;CX,CZ=160.0,64.0
info=json.load(open('drive.json')); comp=np.load('comp.npy'); f1=np.load('f1.npy')
# cut the exit tunnel in the far west, then repack
X0b=-(560+CX)*S; Z0b=-(300+CZ)*S
# comp indices are relative to X0b,Z0b (cell 1)
jcut=int((-600-X0b)/1.0); comp2=comp.copy(); comp2[:,:jcut]=False
ii,jj=np.where(comp2); i0,i1,j0,j1=ii.min(),ii.max(),jj.min(),jj.max()
sub=comp2[i0:i1+1,j0:j1+1]
info=dict(x0=float(X0b+j0),z0=float(Z0b+i0),cell=1.0,nx=int(sub.shape[1]),nz=int(sub.shape[0]))
np.packbits(sub.astype(np.uint8),axis=None,bitorder='little').tofile('drive.bin'); json.dump(info,open('drive.json','w')); print(info, sub.sum(), len(np.packbits(sub.astype(np.uint8),axis=None,bitorder='little')))
dist=nd.distance_transform_edt(comp2)
asph=np.load('asph.npy')
ys,xs=np.mgrid[0:comp2.shape[0],0:comp2.shape[1]]
sx=((xs+0.5+X0b)/S+CX); sz=((ys+0.5+Z0b)/S+CZ)
ai=np.clip(((sz+300)/0.5).astype(int),0,asph.shape[0]-1); aj=np.clip(((sx+560)/0.5).astype(int),0,asph.shape[1]-1)
onroad=asph[ai,aj]&comp2
rd=nd.distance_transform_edt(onroad)
dist=np.where(onroad,rd,0)
def g2c(x,z): return int((z-Z0b)),int((x-X0b))
def run(i,j,a):
    dx,dz=np.sin(a),np.cos(a); r=0
    for s in range(1,60):
        jj_=int(round(j+dx*s)); ii_=int(round(i+dz*s))
        if not(0<=ii_<comp2.shape[0] and 0<=jj_<comp2.shape[1]) or not comp2[ii_,jj_]: break
        r=s
    return r
L=[('center','HOOD CENTER','HOOD',(250,-48.2)),('market','ULTRA MARKET','ULTRA MARKET',(434,139)),('gas','GAS STATION','GAS STATION',(295,116)),
 ('pizza','PIZZA HOUSE','PIZZA HOUSE',(-186,-36)),('court','BASKETBALL COURT','HOOPS',(300,-100)),('park','PLAYGROUND','PLAYGROUND',(189,225)),
 ('loop','THE LOOP','THE LOOP',(600,60))]
out=[]
for id,label,short,(sx,sz) in L:
    gx,gz=(sx-CX)*S,(sz-CZ)*S
    ci,cj=g2c(gx,gz); R=60
    sl=(slice(max(0,ci-R),ci+R+1),slice(max(0,cj-R),cj+R+1)); dd=dist[sl]
    bi,bj=np.unravel_index(np.argmax(dd),dd.shape); i=max(0,ci-R)+bi; j=max(0,cj-R)+bj
    if id=='center': i,j=ci,cj
    ang=max((run(i,j,a),-abs(((a-np.arctan2(gx-(j+X0b),gz-(i+Z0b)))+np.pi)%(2*np.pi)-np.pi),a) for a in np.arange(0,2*np.pi,np.pi/8))
    a=ang[2]
    out.append(dict(id=id,label=label,short=short,x=round(float(j+0.5+X0b),1),z=round(float(i+0.5+Z0b),1),yaw=round(float(a),3),clear=round(float(dist[i,j]),1),run=ang[0]))
    print(out[-1])
json.dump(out,open('places.json','w'))
