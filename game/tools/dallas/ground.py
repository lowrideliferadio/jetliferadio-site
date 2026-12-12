import numpy as np
from scipy import ndimage as nd
from PIL import Image
d=np.load('hmap.npz'); top=d['top']; x0,z0,C=float(d['x0']),float(d['z0']),float(d['C'])
valid=top>-1e8
# fill holes small
t=np.where(valid,top,np.nan)
big=999.
g0=nd.minimum_filter(np.where(valid,top,big),size=61)   # 120m
g0=nd.maximum_filter(g0,size=61)
g0=nd.uniform_filter(g0,size=31)
def nconv(vals,mask,sig):
    a=nd.gaussian_filter(np.where(mask,vals,0),sig); b=nd.gaussian_filter(mask.astype(float),sig)
    return a/np.maximum(b,1e-6), b
cand=valid&(top<g0+4)
g1,_=nconv(top,cand,12)
cand=valid&(np.abs(top-g1)<1.5)
g2,w2=nconv(top,cand,6)
cand=valid&(np.abs(top-g2)<0.8)
g3,w3=nconv(top,cand,4)
np.savez('ground.npz',g=g3.astype(np.float32),w=w3.astype(np.float32),x0=x0,z0=z0,C=C)
rel=np.where(valid,top-g3,0)
for name,(x,z) in {'reunion':(744,216),'tallest':(292,-183)}.items():
    j=int((x-x0)/C); i=int((z-z0)/C); w=rel[i-10:i+11,j-10:j+11]
    print(name,'top',top[i-10:i+11,j-10:j+11].max(),'ground',g3[i,j],'rel max',w.max())
print('ground range valid',np.nanpercentile(np.where(valid,g3,np.nan),[1,50,99]))
# blocked map: things taller than 3m above street
blk=valid&(rel>3.0)
np.save('blk.npy',blk)
im=np.zeros(top.shape+(3,),np.uint8); im[...,0]=np.clip(rel*4,0,255); im[...,1]=np.clip((g3+70)*2.5,0,255)*valid; im[~valid]=0
Image.fromarray(im).resize((1400,847)).save('rel.jpg')
gi=np.clip((g3-np.nanmin(g3[valid]))/ (np.nanmax(g3[valid])-np.nanmin(g3[valid]))*255,0,255).astype(np.uint8)*valid
Image.fromarray(gi).resize((1400,847)).save('g.jpg')
