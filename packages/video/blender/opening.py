"""Blender 5.2. Run from the repository root as described in docs/10-studio.md."""
import argparse
import math
import random
import sys
from pathlib import Path

import bpy
from mathutils import Vector

args = argparse.ArgumentParser()
args.add_argument("--folder", default=".tmp/studio/frames")
args.add_argument("--font", default=".tmp/studio/barlow.ttf")
args.add_argument("--width", type=int, default=1920)
args.add_argument("--samples", type=int, default=10)
args.add_argument("--frames", default="1:288")
args.add_argument("--save", action="store_true")
args.add_argument("--insert", choices=["kanly","device","dollar","duel","archlang","pryzmera","draftmux","gomodel"])
opt = args.parse_args(sys.argv[sys.argv.index("--") + 1:])
output = Path(opt.folder).resolve()
output.mkdir(exist_ok=True, parents=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.samples = opt.samples
scene.cycles.max_bounces = 3
scene.cycles.diffuse_bounces = 1
scene.cycles.glossy_bounces = 2
scene.cycles.use_denoising = True
scene.render.use_persistent_data = True
scene.render.resolution_x = opt.width
scene.render.resolution_y = round(opt.width * 9 / 16)
scene.render.resolution_percentage = 100
scene.render.fps = 24
scene.frame_end = 288
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Medium High Contrast"
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGB"
scene.render.image_settings.compression = 20
scene.world = bpy.data.worlds.new("Blue hour")
scene.world.color = (.046, .057, .12)
devices = bpy.context.preferences.addons["cycles"].preferences
if sys.platform == "darwin":
    devices.compute_device_type = "METAL"
    devices.refresh_devices()
    if any(d.use and d.type == "METAL" for d in devices.devices):
        scene.cycles.device = "GPU"

rng = random.Random(96)
pi, sin, cos = math.pi, math.sin, math.cos
font = bpy.data.fonts.load(str(Path(opt.font).resolve()))

def color(code):
    return tuple((v / 255) ** 2.2 for v in bytes.fromhex(code)) + (1,)

def material(name, code, metal=0, rough=.4, glow=0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    shader = m.node_tree.nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value = color(code)
    shader.inputs["Metallic"].default_value = metal
    shader.inputs["Roughness"].default_value = rough
    if glow:
        shader.inputs["Emission Color"].default_value = color(code)
        shader.inputs["Emission Strength"].default_value = glow
    return m

def obj(name, data, loc, mat=None):
    o = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(o)
    o.location = loc
    if mat:
        o.data.materials.append(mat)
    return o

def mesh(name, points, faces, mat, loc=(0, 0, 0)):
    geo = bpy.data.meshes.new(name)
    geo.from_pydata(points, [], faces)
    return obj(name, geo, loc, mat)

def chamfer(o, width):
    if width:
        b = o.modifiers.new("Catchlight", "BEVEL")
        b.width = width
        b.segments = 3
    return o

faces = [(0, 4, 6, 2), (1, 3, 7, 5), (0, 1, 5, 4), (2, 6, 7, 3), (0, 2, 3, 1), (4, 5, 7, 6)]
def cube(name, loc, size, mat, bevel=0):
    x, y, z = [v / 2 for v in size]
    pts = [(i, j, k) for i in [-x, x] for j in [-y, y] for k in [-z, z]]
    return chamfer(mesh(name, pts, faces, mat, loc), bevel)

def line(name, points, rad, mat):
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = rad
    curve.bevel_resolution = 2
    poly = curve.splines.new("POLY")
    poly.points.add(len(points) - 1)
    for point, pos in zip(poly.points, points):
        point.co = (*pos, 1)
    return obj(name, curve, (0, 0, 0), mat)

def cylinder(name, loc, r, h, mat, count=48, top=None, bevel=0):
    pts = [(radius * cos(i*2*pi/count), radius*sin(i*2*pi/count), z)
           for radius, z in [(r, -h/2), (r if top is None else top, h/2)] for i in range(count)]
    sides = [(i, (i+1)%count, count+(i+1)%count, i+count) for i in range(count)]
    sides += [list(reversed(range(count))), list(range(count, count*2))]
    return chamfer(mesh(name, pts, sides, mat, loc), bevel)

def label(body, loc, width, mat, depth=.02, bevel=.005, floor=False, spacing=1.0):
    curve = bpy.data.curves.new(body, "FONT")
    curve.body, curve.font = body, font
    curve.space_character = spacing
    curve.align_x, curve.align_y = "CENTER", "CENTER"
    curve.extrude, curve.bevel_depth = depth, bevel
    curve.resolution_u = 10
    o = obj(body, curve, loc, mat)
    if not floor:
        o.rotation_euler.x = pi/2
    bpy.context.view_layer.update()
    o.scale *= width / o.dimensions.x
    return o

def aim(o, target):
    o.rotation_euler = (Vector(target) - o.location).to_track_quat("-Z", "Y").to_euler()

def light(name, loc, target, code, energy, size, kind="AREA"):
    data = bpy.data.lights.new(name, kind)
    data.color, data.energy = color(code)[:3], energy
    if kind == "AREA":
        data.shape, data.size = "DISK", size
    if kind == "SPOT":
        data.spot_size, data.spot_blend = size, .6
    if kind == "SUN":
        data.angle = size
    o = obj(name, data, loc)
    aim(o, target)
    return o

def key(o, field, frame, value):
    setattr(o, field, value)
    o.keyframe_insert(field, frame=frame)

def arc(name, center, r, mat, tube, n=96):
    x,y,z = center
    return line(name, [(x+r*cos(i*2*pi/n), y+r*sin(i*2*pi/n), z) for i in range(n+1)], tube, mat)

ink = material("Blackened steel", "121128", .55, .3)
rubber = material("Padding", "170f23", .04, .48)
brass = material("Burnished brass", "e69746", .78, .25)
gold = material("Sodium", "ff952b", .36, .24, 2.6)
lamp = material("Practical", "ffdb90", .1, .28, 6)
cyan = material("Electric blue", "30c5ff", .16, .2, 4)
cobalt = material("Blue leather", "117aaa", .35, .31)
red = material("Vermilion", "ee3415", .33, .3, .34)
flare = material("Racing red", "ff310c", .12, .19, 5)
ivory = material("Ivory", "ffebc1", .15, .24, .6)
white = material("High beams", "f1eeff", .2, .19, 7)
asphalt = material("Wet roadway", "292037", .4, .26)
glass = material("Glass", "262348", .55, .24)
concrete = material("Granite", "35263f", .16, .62)
steel = material("Mirror steel", "797485", .86, .2)
daylight = light("Last light", (-28, 50, 21), (0,0,0), "ff9651", 3.6, .12, "SUN")
light("Ambient sky", (60,-60,100), (0,0,0), "7199ff", 1.3, .3, "SUN")

sky = material("Pacific sunset", "140f34")
nt = sky.node_tree
position = nt.nodes.new("ShaderNodeNewGeometry")
xyz = nt.nodes.new("ShaderNodeSeparateXYZ")
scale = nt.nodes.new("ShaderNodeMapRange")
scale.inputs["From Min"].default_value = -50
scale.inputs["From Max"].default_value = 130
ramp = nt.nodes.new("ShaderNodeValToRGB")
ramp.color_ramp.elements.remove(ramp.color_ramp.elements[1])
for i, (v, c) in enumerate([(0,"76254c"),(.22,"ff6434"),(.32,"ffaa54"),(.45,"f45238"),
                             (.61,"99355a"),(.78,"372151"),(1,"090d2b")]):
    k = ramp.color_ramp.elements.new(v) if i else ramp.color_ramp.elements[0]
    k.position, k.color = v, color(c)
emit = nt.nodes.new("ShaderNodeEmission")
emit.inputs["Strength"].default_value = 1.7
nt.links.new(position.outputs["Position"], xyz.inputs[0])
nt.links.new(xyz.outputs["Z"], scale.inputs[0])
nt.links.new(scale.outputs[0], ramp.inputs[0])
nt.links.new(ramp.outputs[0], emit.inputs[0])
nt.links.new(emit.outputs[0], nt.nodes["Material Output"].inputs[0])
cube("West", (0, 186, 40), (1400,1,680), sky)
cube("West return", (-565,0,40), (1,500,680), sky)
cube("East return", (565,0,40), (1,500,680), sky)
sun = cylinder("Sundown", (-51,166,23), 17, 1, lamp, 112)
sun.rotation_euler.x = pi/2
cloud = material("High clouds", "f46144", glow=.95)
for i in range(45):
    x,y,z = rng.uniform(-180,180), rng.uniform(134,162), rng.uniform(17,58)
    cylinder("Cloud streak", (x,y,z), 1,.15,cloud,16).scale = (rng.uniform(6,34), 1, rng.uniform(1,5))
for j in range(3):
    hill = material("Marin", ["994557","6c3452","41243f"][j], glow=.48)
    peaks = [(i*5, 125-j*12, 3+5*sin(i*.4+j*2)+rng.random()*2-j*3) for i in range(-112,113)]
    mesh("Headlands", peaks+[(560,125-j*12,-30),(-560,125-j*12,-30)], [list(range(len(peaks)+2))], hill)
water = material("Bay", "261b43", .7, .23)
nt = water.node_tree
noise = nt.nodes.new("ShaderNodeTexNoise")
coord = nt.nodes.new("ShaderNodeTexCoord")
stretch = nt.nodes.new("ShaderNodeVectorMath")
stretch.operation = "MULTIPLY"
stretch.inputs[1].default_value = (.28, 1.8, .5)
nt.links.new(coord.outputs["Object"], stretch.inputs[0])
nt.links.new(stretch.outputs[0], noise.inputs["Vector"])
noise.inputs["Scale"].default_value = 1.2
bump = nt.nodes.new("ShaderNodeBump")
bump.inputs["Strength"].default_value = .43
bump.inputs["Distance"].default_value = .18
nt.links.new(noise.outputs[0], bump.inputs["Height"])
nt.links.new(bump.outputs[0], nt.nodes["Principled BSDF"].inputs["Normal"])
cube("Bay", (0,0,-19.2), (520,540,.4),water)
# Geometry for the lit windows is batched by material.
windows = [[], [], []]
facades = [material("Tower", code, .5, .34) for code in ["291733","221a36","211e41","211734","312745"]]
for j in range(6):
    for i in range(-15, 16):
        x, y = i*5+rng.uniform(-1,1), 19+j*8+rng.uniform(-1.2,1.2)
        h = rng.uniform(2,11) + j*.7 - 7
        if abs(x)<6 or x < -15:
            h -= 4
        if 8 < x < 25:
            h += rng.uniform(0,12)
        w,d = rng.uniform(2,4.3),rng.uniform(2,5)
        cube("Market St", (x,y,(h-19)/2), (w,d,h+19), rng.choice(facades))
        if rng.random() < .54:
            cube("Cooling", (x,y,h+.32), (w*.61,d*.75,.64), ink)
        if rng.random() < .18:
            line("Aerial",[(x,y,h),(x,y,h+1.8)],.045,steel)
            cube("Aircraft warning", (x,y,h+1.8), (.12,.12,.14), flare)
        for z in range(-16, int(h*1.4)-1):
            for k in range(int(w*1.7)):
                if rng.random() > .34:
                    continue
                wx, wy, wz = x-w/2+.4+k*.55, y-d/2-.014, z*.69
                bucket = windows[rng.choices([0,1,2],[5,5,1])[0]]
                bucket.extend([(wx-.15,wy,wz), (wx+.15,wy,wz), (wx+.15,wy,wz+.22), (wx-.15,wy,wz+.22)])
for pts, mat in zip(windows, [gold, lamp, cyan]):
    mesh("Windows", pts, [[i,i+1,i+2,i+3] for i in range(0,len(pts),4)],mat)
for i in range(53):
    z=i*.58-5
    radius = 3.05-(i/52)**4*1.3
    cylinder("Salesforce Tower", (13,35,z),radius,.56,glass if i<45 else cyan,24)
    cylinder("Louvers", (13,35,z+.22),radius+.033,.072,steel,24)
spire=cylinder("Transamerica", (-9,26,5),4.8,29,ivory,4,.06)
spire.rotation_euler.z=pi/4
for i in range(30):
    z = i*.62-3
    width=3.4*(19.5-z)/29
    cube("Pyramid louvers",(-9,26,z),(width*2+.05,width*2+.05,.13), glass)
cube("Beacon",(-9,26,19.5),(.21,.21,.28),flare)
for i in [-1,1]:
    cube("Pyramid wing",(-9+1.25*i,26,5),(.55,1.1,12),ivory)
# Golden Gate roadbed, Art Deco towers and parabolic main cables.
road=-3.0
by=-46
cube("Roadway",(0,by,road),(272,8,.8),asphalt,.08)
cube("Truss",(0,by,road-1.1),(272,7.8,1.42),ink)
for y in [by-3.85,by+3.85]:
    for z in [-1.8,-.49,.7]:
        cube("Railing",(0,y,road+z),(272,.18,.18),red)
    for x in range(-134,134,2):
        line("Lattice",[(x,y,road-1.8),(x+1,y,road-.49),(x+2,y,road-1.8)],.11,red)
        line("Post",[(x,y,road),(x,y,road+.78)],.07,red)
for x in [-40,40]:
    cube("Pier",(x,by,-17),(6,16,5),concrete,.3)
    for sign in [-1,1]:
        y=by+sign*4.7
        for base,cap,width in [(-15,1,2.5),(1,13,2.0),(13,24,1.68)]:
            cube("International orange",(x,y,(base+cap)/2),(width,width,cap-base),red,.07)
            for side in [-1,1]:
                cube("Tower edges",(x+side*width*.34,y-width/2,(base+cap)/2),(.17,.2,cap-base),red,.04)
        for j in range(3):
            cube("Step",(x,y,24+j*.38),(1.7-j*.37,1.7-j*.37,.39),red,.05)
        cylinder("Beacon",(x,y,25.3),.16,.38,flare)
        light("Tower wash",(x-3,y-2,-2),(x,y,16),"ff3715",5300,.61,"SPOT")
    for z in [-13,-9,-5,1.5,6.7,12.0,17.4,22.85]:
        cube("Portal",(x,by,z),(1.48,8.1,1.25),red,.09)
        cube("Portal trim",(x,by,z-.62),(1.56,8.1,.14),red,.05)
for y in [by-4.45,by+4.45]:
    for c in [-80,0,80]:
        def cable(x):
            return (x+c,y,1.0+23*(x/40)**2)
        line("Suspension",[cable(x) for x in range(-40,41)],.24,red)
        for x in range(-38,39,2):
            line("Hanger",[(x+c,y,road),cable(x)],.046,red)
        for x in range(-38,39,4):
            cube("Marker",cable(x),(.14,.14,.15),lamp)
    for x in range(-120,120,6):
        line("Light post",[(x,y,road),(x,y,road+2.4)],.055,ink)
        cylinder("Light",(x,y,road+2.4),.135,.2,lamp,10)
for i in range(46):
    x = rng.uniform(-100,100)
    sign = rng.choice([1,-1])
    y = by+sign*rng.choice([1.05,2.65])
    body = cube("Car",(0,0,0),(1.45,.71,.47),rng.choice([ink,red,ivory,steel]),.1)
    roof = cube("Roof",(0,0,.3),(.86,.62,.25),glass,.09)
    roof.parent=body
    for j in [-1,1]:
        for k in [-1,1]:
            bulb = cube("Lamp",(k*.73,j*.21,.06),(.035,.17,.13),white if sign==k else flare)
            bulb.parent=body
    key(body,"location",1,(x,y,road+.7))
    key(body,"location",288,(x+sign*48,y,road+.7))
# The central arena.
cylinder("Pier building",(0,0,-10),11,19,ink,12)
for j in range(10):
    cylinder("Office lights",(0,0,-1-j*1.65),11.015,.22,cyan if j%3==1 else gold,12)
cylinder("Pier 39",(0,0,-.34),11.3,.68,asphalt,96,bevel=.1)
for r in [10.92,10.55,8.4,7.95,6.9]:
    arc("Runway line",(0,0,.015),r,brass,.044)
for i in range(84):
    angle=i*pi/42
    for r in [8.2,10.76]:
        stripe=cube("Tick mark",(r*sin(angle),r*cos(angle),.018),(.055,.19,.027),gold if i%3==0 else ivory)
        stripe.rotation_euler.z=-angle
cylinder("Rotunda",(0,0,.15),6.48,.3,ink,32,bevel=.06)
arc("Ringside neon",(0,0,.23),6.52,gold,.045)
for i in range(6):
    cube("Stepped dais",(0,0,.34+i*.103),(8.89-i*.18,8.89-i*.18,.1),ink if i%2==0 else brass,.025)
cube("Apron",(0,0,1.15),(8,8,.63),ink,.08)
cube("Canvas",(0,0,1.5),(8,8,.12),concrete,.035)
for z in [1.0,1.41]:
    for s in [-1,1]:
        cube("Rim",(0,s*4,z),(7.85,.025,.036),gold)
        cube("Rim",(s*4,0,z),(.025,7.85,.036),gold)
label("S F   F I G H T   C L U B",(0,-4.02,1.2),3.4,ivory,.003,.001)
label("SF",(0,.08,1.567),2.5,ivory,.001,.0004,True)
for r in [2.23,2.35]:
    arc("Fight seal",(0,0,1.566),r,gold,.022)
for s in [-1,1]:
    for k in [-1,1]:
        x,y=3.78*s,3.78*k
        mat,edge = (red,flare) if s<0 else (cobalt,cyan)
        cylinder("Post",(x,y,2.46),.13,2.03,steel,16)
        cube("Corner",(x*.97,y*.97,2.53),(.35,.35,1.83),mat,.10)
        cube("LED strip",(x*.97,y*.97-.18,2.54),(.05,.02,1.46),edge,.009)
        cylinder("Cap",(x,y,3.49),.15,.088,brass,16,bevel=.024)
        for z in [1.93,2.38,2.82,3.24]:
            for axis in range(2):
                end=(x,0,z) if axis else (0,y,z)
                start=(x,y,z)
                line("Rope",[start, (Vector(start)+Vector(end))*.5-Vector((0,0,.022)),end],.039,
                     ivory if z==2.38 or z==2.82 else mat)
                line("Tensioner",[start,Vector(start).lerp(Vector(end),.16)],.076,rubber)
    for d in [-1.63,1.63]:
        line("Strap",[(d,3.78*s,1.93),(d,3.78*s,3.24)],.043,ivory)
        line("Strap",[(3.78*s,d,1.93),(3.78*s,d,3.24)],.043,ivory)
    for x in [5.4,8.5]:
        k = 1 if x==5.4 else -.29
        loc=Vector((s*x,6.9*k,7.9 if k>0 else 6.6))
        for dx in [-.35,.35]:
            line("Lighting tower",[(loc.x+dx,loc.y,.08),(loc.x+dx,loc.y,loc.z)],.059,steel)
        line("Cross struts",[(loc.x+.35*(-1)**j,loc.y,j*.55) for j in range(14 if k>0 else 11)],.04,steel)
        flood = cube("Flood panel",loc,(2.45,.25,1.12),ink,.08)
        flood.rotation_euler.z = s*.55
        flood.rotation_euler.x = .27
        for u in range(-3,4):
            for v in [-1,0,1]:
                bulb=cylinder("Fresnel",(u*.32,-.17,v*.31),.116,.08,white if v else lamp,12)
                bulb.rotation_euler.x=pi/2
                bulb.parent=flood
        light("Corner key",loc-Vector((.7*s,.6,0)),(0,0,1.5),"ff6634" if s<0 else "55bbff",1850,3)
    light("Rim light",(s*4.4,-4,.92),(s*3.5,1,2.2),"ff3108" if s<0 else "019bff",220,1.1)
    for i in range(13):
        x = s*(4.4+i*.47)
        cube("Ringside lamps",(x,4.3,.72),(.3,.3,.37),flare if s<0 else cyan,.045)
light("Softbox",(0,-4,8),(0,0,1.5),"ffeacc",1350,5)
light("Camera fill",(-1,-9,2.6),(0,0,2.2),"fff0d5",580,4)
# Suspended enamel and bronze title. The bell lands on frame 225.
title = obj("Marquee", None, (0,0,0))
def sign(part):
    part.parent = title
    return part

def plate(y, scale, mat):
    shape = [(-4.41, .89),(-3.62, .89),(-3.4, 1.79),(-1.16, 1.79),(-.94, 2.14),
             (1.18, 2.14),(.99, 1.79),(3.85, 1.79),(3.66,.89),(4.76,.89),
             (4.35,-.97),(3.37,-.97),(3.15,-1.65),(-3.59,-1.65),(-3.4,-.97),(-4.83,-.97)]
    points = [(x*scale, y+dy, z*scale) for dy in [0,.115] for x,z in shape]
    n=len(shape)
    sides=[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)]
    sides += [list(reversed(range(n))), list(range(n,n*2))]
    sign(chamfer(mesh("Shield",points,sides,mat),.027))
plate(.62,1.04,brass)
plate(.49,1.025,gold)
plate(.36,1,ink)
for s in [-1,1]:
    for i in range(3):
        width = 2.23-i*.24
        sign(cube("Wing",(s*(.93+width/2),.07,1.54-i*.17),(width,.12,.078),gold,.025))
sign(label("SF",(0,0,1.45),1.13,gold,.049,.009))
sign(label("FIGHT CLUB",(0,.12,-.095),8.35,red,.055,.014))
sign(label("FIGHT CLUB",(0,-.117,.023),8.18,ivory,.035,.007))
sign(cube("Nameplate",(0,.08,-1.23),(6.46,.18,.62),gold,.045))
sign(label("TWO IDEAS    /    ONE WINNER",(0,-.05,-1.24),5.37,ink,.008,.002,spacing=1.35))
for frame,y,size in [(1,0,.00001),(208,0,.00001),(209,.36,.09),(216,-.3,.51),(222,-1,.82),(225,-1.6,1.09),(229,-.9,1),(242,-.76,1),(288,-.61,1)]:
    key(title,"scale",frame,(size,)*3)
    key(title,"location",frame,(0,y,5.32))
    key(title,"rotation_euler",frame,(0,0, max(0,225-frame)*.034 if frame>208 else .6))

for i in range(120):
    direction = (-1)**i
    a=rng.uniform(.17,2.51)
    seed=Vector((direction*3,-1,4.98))
    velocity=Vector((direction*rng.uniform(2,8),rng.uniform(-3,3),rng.uniform(1,7)))
    spark=cube("Brass fleck",seed,(.023,.017,rng.uniform(.04,.135)),rng.choice([gold,lamp,brass]))
    start=222+rng.randrange(0,6)
    key(spark,"scale",start-1,(0,0,0))
    for tick in range(0,74,3):
        t=tick/24.
        key(spark,"location",start+tick,seed+velocity*t+Vector((0,0,-4.9*t*t)))
        key(spark,"rotation_euler",start+tick,(a*t*4,direction*t*5,a*t))
        key(spark,"scale",start+tick,(max(0,1-t*.58),)*3)
camera = obj("Broadcast",bpy.data.cameras.new("Zoom"),(0,0,0))
camera.data.clip_end=950
scene.camera=camera
for f in range(1,289):
    if f<=67:
        p=(f-1)/66
        pos=(-69+46*p,-86+23*p,6+16*p)
        target=(-31+33*p,-44+25*p,5.7-.4*p)
        lens=33-5*p
    elif f<=129:
        p=(f-68)/61
        a=-1.04+.73*p
        dist=33-20*p
        pos=(dist*sin(a),-dist*cos(a),16-11.5*p)
        target=(0,0,1.85+p*.68)
        lens=36
    elif f<=185:
        p=(f-130)/55
        pos=(5.7-4.6*p,-5.75-.57*p,2.26+1.31*p)
        target=(-2.35+2.44*p,.7,2.89)
        lens=37-9*p
    elif f<=208:
        p=(f-186)/22
        pos=(.07,-.28,10+6.8*p)
        target=(0,0,1.4)
        lens=35
    else:
        p=(f-209)/79
        pos=(0,-12.35-1.75*p,4.38+.54*p)
        target=(0,0,4.94)
        lens=32+4.2*p
    key(camera,"location",f,pos)
    aim(camera,target)
    if 186<=f<=208:
        camera.rotation_euler.z += .87-p*.85
    camera.keyframe_insert("rotation_euler",frame=f)
    key(camera.data,"lens",f,lens)
# A small lens bloom on practical lights.
tree = bpy.data.node_groups.new("Broadcast finish","CompositorNodeTree")
scene.compositing_node_group=tree
tree.interface.new_socket(name="Image",in_out="OUTPUT",socket_type="NodeSocketColor")
layers=tree.nodes.new("CompositorNodeRLayers")
glare=tree.nodes.new("CompositorNodeGlare")
glare.inputs["Type"].default_value="Fog Glow"
glare.inputs["Quality"].default_value="High"
glare.inputs["Threshold"].default_value=1.8
glare.inputs["Size"].default_value=.58
glare.inputs["Strength"].default_value=.26
group=tree.nodes.new("NodeGroupOutput")
tree.links.new(layers.outputs["Image"],glare.inputs["Image"])
tree.links.new(glare.outputs["Image"],group.inputs["Image"])
if opt.insert:
    from types import SimpleNamespace
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from inserts import shoot
    shoot(SimpleNamespace(**globals()), opt.insert)
    output = output / opt.insert
    output.mkdir(exist_ok=True)
    if opt.frames == "1:288":
        opt.frames = "1:96"
if opt.save:
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=str(output.parent/((opt.insert or "Fight Night") + ".blend")))
for span in opt.frames.split(","):
    ends=[int(n) for n in span.split(":")]
    for frame in range(ends[0],ends[-1]+1):
        filename=output/f"shot-{frame:04}.png"
        if filename.exists():
            continue
        scene.frame_set(frame)
        scene.render.filepath=str(filename)
        bpy.ops.render.render(write_still=True)
