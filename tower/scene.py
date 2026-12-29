"""Step 2: prepare everything Blender needs as plain arrays in work/<quality>/."""
import numpy as np

import objects
import terrain
from common import WORK


def run(quality):
    out = WORK / quality
    out.mkdir(parents=True, exist_ok=True)
    terrain.prepare()
    ground = terrain.Ground()
    x, y, z, rgb, mask = terrain.polar_mesh(quality, ground)
    print(f"  terrain: {x.shape[1]} x {x.shape[0]} points, {np.isnan(z).mean():.1%} without height")
    gravel = terrain.summer(x, y, rgb, mask)
    np.savez(out / "terrain.npz", x=x, y=y, z=np.nan_to_num(z, nan=-3000), rgb=rgb, mask=mask, gravel=gravel)
    objects.houses()
    np.save(out / "trees.npy", objects.trees(ground))
    np.save(out / "lamps.npy", objects.lamps(ground))
