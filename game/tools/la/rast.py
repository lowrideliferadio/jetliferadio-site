import numpy as np
from PIL import Image, ImageDraw
d=np.load('tris.npz'); P=d['P'];M=d['M'];G=d['G']
X0,Z0=-560.0,-300.0; CS=0.5
NX=int((720+560)/CS); NZ=int((340+300)/CS)
def raster(sel):
    im=Image.new('L',(NX,NZ),0); dr=ImageDraw.Draw(im)
    for a in P[sel]:
        dr.polygon([((v[0]-X0)/CS,(v[2]-Z0)/CS) for v in a],fill=255)
    return np.array(im)>0
n=np.cross(P[:,1]-P[:,0],P[:,2]-P[:,0]); ln=np.linalg.norm(n,axis=1)+1e-12; ny=n[:,1]/ln
ymean=P[...,1].mean(1)
asph=raster((M==3)&(ny>0.9)&(ymean<0.1)&(ymean>-0.1))
np.save('asph.npy',asph)
print(asph.sum()*CS*CS)
# runs along a few columns
for xw in [100,200,250,300,400]:
    col=asph[:,int((xw-X0)/CS)]
    runs=[];st=None
    for i,v in enumerate(col):
        if v and st is None: st=i
        if not v and st is not None: runs.append((round(Z0+st*CS),round((i-st)*CS,1))); st=None
    print(xw,runs[:14])
