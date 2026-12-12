# Drivable grid: free = not (surface > 3.2 m, or wall samples 1.1-3.2 m, or no scan); keep the
# connected component that holds the Main St spawn. Run from the work dir after flatten.py.
import numpy as np
from scipy import ndimage as nd
c=np.load('coll.npz'); wall=c['wall']; cover=c['cover']; top=c['top']; gx0,gz0,cs=float(c['gx0']),float(c['gz0']),float(c['cs'])
blk=(top>3.2)|(wall>2)|(cover==0)
lab,n=nd.label(blk); sz=nd.sum(blk,lab,range(1,n+1)); blk=blk&~np.isin(lab,np.where(sz<4)[0]+1)
lab,n=nd.label(~blk); comp=lab==lab[int((116.7-gz0)/cs),int((39.4-gx0)/cs)]
ii,jj=np.where(comp); sub=comp[ii.min():ii.max()+1,jj.min():jj.max()+1]
print('x0',gx0+jj.min()*cs,'z0',gz0+ii.min()*cs,'nx',sub.shape[1],'nz',sub.shape[0])
np.packbits(sub.astype(np.uint8),axis=None,bitorder='little').tofile('drive.bin')
