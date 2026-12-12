# Convert the Cadillac FBX to a y-up GLB with Blender (headless), as input for prepare-cadillac.mjs:
#   blender -b -P tools/cadillac-fbx-to-glb.py -- /path/to/cadillac.fbx /tmp/caddy_raw.glb
import sys, bpy
src, out = sys.argv[sys.argv.index('--') + 1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=src)
for o in list(bpy.data.objects):
    if o.type in ('CAMERA', 'LIGHT', 'CURVE', 'EMPTY'):
        bpy.data.objects.remove(o)
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_apply=True, export_yup=True,
                          export_cameras=False, export_lights=False, export_image_format='NONE')
