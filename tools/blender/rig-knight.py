# Rig the knight. A generated A-pose mesh goes in; a skinned, game-ready character comes out:
#   - turned to face forward, scaled to height, reduced to the triangle budget
#   - a skeleton fitted to its limbs by measuring the mesh
#   - skin weights (Blender's bone heat; a distance-based solve stands in when the mesh defeats it)
#   - arms lowered and baked into a relaxed rest pose
#   - every joint left axis-aligned at rest, so the game can drive them with plain rotations
#
#   Blender -b --factory-startup --python tools/blender/rig-knight.py -- in.glb out.glb out.json [--review dir] [--height 1.92] [--tris 16000]
import bpy, json, math, os, sys
import numpy as np
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index('--') + 1:]
SRC, DST, META = argv[0], argv[1], argv[2]
opt = lambda name, d: (argv[argv.index(name) + 1] if name in argv else d)
REVIEW = opt('--review', None); HEIGHT = float(opt('--height', 1.92)); TRIS = int(opt('--tris', 16000))
REST_ARM = math.radians(13)     # how far the arms hang out from the body at rest

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
bpy.ops.object.select_all(action='DESELECT')
for o in meshes: o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
if len(meshes) > 1: bpy.ops.object.join()
body = bpy.context.view_layer.objects.active
bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
for o in list(bpy.context.scene.objects):
    if o != body: bpy.data.objects.remove(o, do_unlink=True)
body.name = 'knight'; me = body.data

def verts(): return np.array([v.co[:] for v in me.vertices], dtype=np.float64)
def transform(m):
    me.transform(m); me.update()

# ---- stand it up: x across the shoulders, -y forward, z up, feet on the ground
V = verts(); ext = V.max(0) - V.min(0)
if ext[1] > ext[0]: transform(Matrix.Rotation(math.pi / 2, 4, 'Z'))
V = verts(); s = HEIGHT / (V[:, 2].max() - V[:, 2].min()); transform(Matrix.Scale(s, 4))
V = verts(); H = HEIGHT
transform(Matrix.Translation((-(V[:, 0].max() + V[:, 0].min()) / 2, 0, -V[:, 2].min())))
V = verts()
toes = V[V[:, 2] < 0.035 * H][:, 1].mean(); shins = V[(V[:, 2] > 0.12 * H) & (V[:, 2] < 0.22 * H)][:, 1].mean()
if toes > shins: transform(Matrix.Rotation(math.pi, 4, 'Z'))
V = verts(); trunk = V[(V[:, 2] > 0.5 * H) & (V[:, 2] < 0.75 * H) & (np.abs(V[:, 0]) < 0.08 * H)]
transform(Matrix.Translation((0, -trunk[:, 1].mean(), 0)))

# ---- triangle budget
tris = sum(len(p.vertices) - 2 for p in me.polygons)
if tris > TRIS * 1.1:
    mod = body.modifiers.new('reduce', 'DECIMATE'); mod.ratio = TRIS / tris
    bpy.ops.object.modifier_apply(modifier=mod.name)
V = verts()
print('mesh', len(V), 'verts', sum(len(p.vertices) - 2 for p in me.polygons), 'tris')

# ---- measure the limbs
def centre(mask, fallback):
    return V[mask].mean(0) if mask.sum() > 8 else np.array(fallback, dtype=np.float64)
J = {}
z = V[:, 2] / H
for side, sg in (('L', 1), ('R', -1)):
    lat = V[:, 0] * sg
    ankle = centre((lat > 0.005) & (z > 0.07) & (z < 0.11), (sg * 0.055 * H, 0, 0.09 * H)); knee = centre((lat > 0.005) & (z > 0.27) & (z < 0.32) & (lat < 0.14 * H), (sg * 0.06 * H, 0, 0.3 * H))
    J['ankle' + side] = (ankle[0], ankle[1], 0.075 * H); J['knee' + side] = (knee[0], knee[1], 0.295 * H)
    J['hip' + side] = (knee[0] * 0.95, knee[1] * 0.4, 0.515 * H); J['toe' + side] = (ankle[0], ankle[1] - 0.085 * H, 0.012 * H)
    # the arm: everything well outside the trunk and above the hips, fitted with a line
    arm = V[(lat > 0.17 * H) & (z > 0.42)]
    c = arm.mean(0); u, sv, vt = np.linalg.svd(arm - c, full_matrices=False); d = vt[0]
    if d[0] * sg < 0: d = -d
    t = (arm - c) @ d; tip = c + d * t.max()
    sh = c + d * ((sg * 0.108 * H - c[0]) / d[0]); L = np.linalg.norm(tip - sh)
    J['shoulder' + side] = tuple(sh); J['elbow' + side] = tuple(sh + d * L * 0.43); J['wrist' + side] = tuple(sh + d * L * 0.79); J['tip' + side] = tuple(tip)
    J['armAngle' + side] = math.atan2(abs(d[0]), -d[2])
shz = (J['shoulderL'][2] + J['shoulderR'][2]) / 2
J['hips'] = (0, 0, 0.53 * H); J['waist'] = (0, 0, 0.6 * H); J['neck'] = (0, 0, min(0.83 * H, shz + 0.05 * H)); J['crown'] = (0, 0, 0.985 * H)
print('shoulder height', round(shz / H, 3), 'arm angle', round(math.degrees(J['armAngleL']), 1), round(math.degrees(J['armAngleR']), 1))

# ---- skeleton (limb-aligned for weighting; straightened afterwards)
BONES = [('hips', None, 'hips', 'waist'), ('torso', 'hips', 'waist', 'neck'), ('head', 'torso', 'neck', 'crown')]
for sd in 'LR':
    BONES += [('arm' + sd, 'torso', 'shoulder' + sd, 'elbow' + sd), ('fore' + sd, 'arm' + sd, 'elbow' + sd, 'wrist' + sd), ('hand' + sd, 'fore' + sd, 'wrist' + sd, 'tip' + sd),
              ('leg' + sd, 'hips', 'hip' + sd, 'knee' + sd), ('shin' + sd, 'leg' + sd, 'knee' + sd, 'ankle' + sd), ('foot' + sd, 'shin' + sd, 'ankle' + sd, 'toe' + sd)]
ad = bpy.data.armatures.new('rig'); rig = bpy.data.objects.new('rig', ad); bpy.context.scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig; bpy.ops.object.mode_set(mode='EDIT')
for name, parent, a, b in BONES:
    eb = ad.edit_bones.new(name); eb.head = Vector(J[a]); eb.tail = Vector(J[b])
    if parent: eb.parent = ad.edit_bones[parent]
bpy.ops.object.mode_set(mode='OBJECT')

# ---- skin
bpy.ops.object.select_all(action='DESELECT'); body.select_set(True); rig.select_set(True); bpy.context.view_layer.objects.active = rig
try: bpy.ops.object.parent_set(type='ARMATURE_AUTO')
except Exception as e: print('bone heat raised', e)
names = [b[0] for b in BONES]
def weight_table():
    W = np.zeros((len(me.vertices), len(names)))
    idx = {body.vertex_groups[n].index: i for i, n in enumerate(names) if n in body.vertex_groups}
    for v in me.vertices:
        for g in v.groups:
            if g.group in idx: W[v.index, idx[g.group]] = g.weight
    return W
W = weight_table(); bare = int((W.sum(1) < 1e-4).sum())
method = 'bone heat'
if bare > len(V) * 0.01 or any(n not in body.vertex_groups for n in names):
    # distance to each bone, with the limbs kept to their own side of the body
    method = 'distance'
    D = np.zeros((len(V), len(names)))
    for i, (name, parent, a, b) in enumerate(BONES):
        pa, pb = np.array(J[a]), np.array(J[b]); ab = pb - pa
        t = np.clip(((V - pa) @ ab) / (ab @ ab), 0, 1); D[:, i] = np.linalg.norm(V - (pa + t[:, None] * ab), axis=1)
        if name[-1] in 'LR' and name[:-1] in ('leg', 'shin', 'foot'):
            sg = 1 if name[-1] == 'L' else -1; D[:, i] += np.clip(-V[:, 0] * sg + 0.004 * H, 0, None) * 6
    W = 1.0 / (D ** 4 + 1e-9)
    order = np.argsort(-W, axis=1); keep = np.zeros_like(W, dtype=bool); np.put_along_axis(keep, order[:, :3], True, axis=1)
    W = np.where(keep, W, 0); W /= W.sum(1, keepdims=True)
    # relax along the mesh so plates bend rather than tear
    E = np.array([e.vertices[:] for e in me.edges])
    for _ in range(6):
        acc = W.copy(); cnt = np.ones(len(V))
        np.add.at(acc, E[:, 0], W[E[:, 1]]); np.add.at(acc, E[:, 1], W[E[:, 0]]); np.add.at(cnt, E[:, 0], 1); np.add.at(cnt, E[:, 1], 1)
        W = acc / cnt[:, None]
    if not any(m.type == 'ARMATURE' for m in body.modifiers):
        body.parent = rig; mod = body.modifiers.new('Armature', 'ARMATURE'); mod.object = rig
    for g in list(body.vertex_groups): body.vertex_groups.remove(g)
    for i, n in enumerate(names):
        g = body.vertex_groups.new(name=n)
        for vi in np.nonzero(W[:, i] > 0.01)[0]: g.add([int(vi)], float(W[vi, i]), 'REPLACE')
bpy.ops.object.select_all(action='DESELECT'); body.select_set(True); bpy.context.view_layer.objects.active = body
bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=4); bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False)
print('skinned by', method, '(', bare, 'vertices bone heat left bare )')

# ---- lower the arms and make that the rest pose
bpy.context.view_layer.objects.active = rig; bpy.ops.object.mode_set(mode='POSE')
for sd, sg in (('L', 1), ('R', -1)):
    pb = rig.pose.bones['arm' + sd]; sh = Vector(J['shoulder' + sd]); phi = (J['armAngle' + sd] - REST_ARM) * sg
    pb.matrix = Matrix.Translation(sh) @ Matrix.Rotation(phi, 4, 'Y') @ Matrix.Translation(-sh) @ pb.matrix
    bpy.context.view_layer.update()
bpy.ops.object.mode_set(mode='OBJECT')
bpy.context.view_layer.objects.active = body
for m in [m for m in body.modifiers if m.type == 'ARMATURE']: bpy.ops.object.modifier_apply(modifier=m.name)
bpy.context.view_layer.objects.active = rig; bpy.ops.object.mode_set(mode='POSE'); bpy.ops.pose.armature_apply(selected=False); bpy.ops.object.mode_set(mode='OBJECT')
mod = body.modifiers.new('Armature', 'ARMATURE'); mod.object = rig

# ---- straighten: every bone upright with no roll, so each joint's own axes are the model's
bpy.ops.object.mode_set(mode='EDIT')
for eb in ad.edit_bones:
    eb.use_connect = False; n = max(0.05, eb.length * 0.5); eb.tail = eb.head + Vector((0, 0, n)); eb.align_roll(Vector((0, -1, 0)))
joints = {eb.name: (round(eb.head.x, 4), round(eb.head.z, 4), round(-eb.head.y, 4)) for eb in ad.edit_bones}   # y up, z forward
bpy.ops.object.mode_set(mode='OBJECT')
out = {'height': HEIGHT, 'joints': joints, 'skin': method, 'tris': sum(len(p.vertices) - 2 for p in me.polygons)}
with open(META, 'w') as f: json.dump(out, f, indent=1)

bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=DST, export_format='GLB', export_skins=True, export_animations=False, export_yup=True, export_apply=False)
print('wrote', DST)

# ---- look at it: at rest, and bent the way the game will bend it
if REVIEW:
    os.makedirs(REVIEW, exist_ok=True)
    sc = bpy.context.scene; sc.render.engine = 'BLENDER_WORKBENCH'; sc.display.shading.light = 'STUDIO'; sc.display.shading.color_type = 'TEXTURE'
    sc.render.resolution_x = 900; sc.render.resolution_y = 1100; sc.render.film_transparent = False
    sc.world = bpy.data.worlds.new('w'); sc.world.color = (0.18, 0.18, 0.2)
    cd = bpy.data.cameras.new('cam'); cd.type = 'ORTHO'; cd.ortho_scale = 2.6; cam = bpy.data.objects.new('cam', cd); sc.collection.objects.link(cam); sc.camera = cam
    def shot(name, yaw):
        cam.location = Vector((math.sin(yaw) * 6, -math.cos(yaw) * 6, 1.0)); cam.rotation_euler = (math.pi / 2, 0, yaw)
        sc.render.filepath = os.path.join(REVIEW, name + '.png'); bpy.ops.render.render(write_still=True)
    shot('rest_front', 0); shot('rest_side', math.pi / 2); shot('rest_back', math.pi)
    def bend(name, rx=0, ry=0, rz=0):   # model axes: x across, y up, z forward (the game's)
        pb = rig.pose.bones[name]; pb.rotation_mode = 'XYZ'; pb.rotation_euler = (rx, ry, rz)
    bend('legL', -0.6); bend('shinL', 0.3); bend('legR', 0.55); bend('shinR', 0.9); bend('torso', 0.15); bend('armR', -1.3, 0, 0.1); bend('foreR', -0.5); bend('armL', 0.5); bend('foreL', -0.6); bend('head', 0, 0, 0)
    bpy.context.view_layer.update()
    shot('pose_front', 0.5); shot('pose_side', math.pi / 2); shot('pose_back', math.pi - 0.6)
