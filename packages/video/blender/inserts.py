"""Rooftop inserts. Each take lasts 96 frames at 24 fps."""
from math import cos, sin, pi


def shoot(s, take):
    camera = s.camera
    s.scene.frame_end = 96
    camera.animation_data_clear()
    camera.data.animation_data_clear()
    camera.data.dof.use_dof = True
    camera.data.dof.aperture_fstop = 1.8
    camera.data.dof.aperture_blades = 8
    lacquer = s.material("Navy lacquer","221a32",.55,.23)
    enamel = s.material("Sunset red","d7190c",.26,.3,.1)
    porcelain = s.material("Warm paper","ffdfad",.07,.42,.15)
    chrome = s.material("Bright trim","cbbfac",.78,.24)
    amber = s.material("Polished bronze","ff9f21",.6,.23,.12)
    neon = s.material("Meter","23ffb9",.22,.24,2.4)
    wood = s.material("Walnut","712c1d",.2,.28)

    def attach(parent, obj):
        obj.parent = parent
        return obj

    def mount(name, x, mat):
        for z, r, h, finish in [(1.61,1.26,.085,lacquer),(1.66,1.23,.018,mat),(1.79,1.22,.235,lacquer),
                                 (1.92,1.21,.032,mat),(1.952,1.19,.03,s.brass)]:
            s.cylinder("Turntable", (x,0,z),r,h,finish,96,bevel=.01)
        for i in range(56):
            a=i*pi/28
            mark=s.cube("Index",(x+1.226*sin(a),-1.226*cos(a),1.79),(.021,.018,.125 if i%4==0 else .064),mat)
            mark.rotation_euler.z=a
        return s.obj(name,None,(x,0,1.967))

    def tree(parent, x, z, size, frame):
        block = attach(parent,s.obj("Radical",None,(x,-.195,z)))
        for points in [
            [(-.39,.16),(.39,.16)], [(0,.43),(0,-.45)],
            [(-.03,.15),(-.12,-.03),(-.29,-.22),(-.46,-.34)],
            [(.03,.15),(.13,-.03),(.27,-.2),(.45,-.33)],
        ]:
            attach(block,s.line("Woodcut",[(px,0,pz) for px,pz in points],.049,lacquer))
        for offset,value in [(0,.001),(6,1.14),(12,1)]:
            s.key(block,"scale",frame+offset,(value*size,)*3)

    def tile(x):
        board = mount("Kanji flashcard",x,s.flare)
        attach(board,s.cube("Spine",(0,0,1.025),(2.06,.245,2.05),enamel,.115))
        attach(board,s.cube("Gold leaf",(0,-.083,1.025),(1.966,.157,1.963),amber,.078))
        attach(board,s.cube("Tile",(0,-.106,1.025),(1.903,.164,1.91),porcelain,.066))
        for n in range(15):
            a = -.89+n*.12
            for segment in [[(a,-.19,1.04),(a+.06,-.19,1.04)],[(0,-.19,1.04+a),(0,-.19,1.1+a)]]:
                attach(board,s.line("Rule",segment,.006,s.brass))
        for i,(xx,z,width) in enumerate([(0,1.49,.86),(-.444,.62,.82),(.444,.62,.82)]):
            tree(board,xx,z,width,1 if take=="duel" else 2+i*18)
        attach(board,s.cube("Seal",(.703,-.196,1.718),(.255,.035,.255),enamel,.018))
        attach(board,s.label("SF",(.703,-.22,1.711),.161,s.ivory,.006,.001))
        for xx in [-.72,.72]:
            attach(board,s.cube("Foot",(xx,0,.062),(.258,.627,.124),s.brass,.025))
        board.rotation_euler.z = .18 if take == "duel" else -.085

    def mixer(x):
        stand = mount("Mixer stand",x,s.cyan)
        attach(stand,s.cube("Cradle",(0,0,.254),(1.2,.54,.51),lacquer,.07))
        console = attach(stand,s.obj("Studio controller",None,(0,0,.998)))
        console.rotation_euler.x = -.24
        def box(name,x,y,z,w,d,h,mat,bevel=.01):
            return attach(console,s.cube(name,(x,y,z),(w,d,h),mat,bevel))
        def knob(x,z,r,mat):
            dial=attach(console,s.cylinder("Knob",(x,-.259,z),r,.118,mat,32,bevel=.008))
            dial.rotation_euler.x=pi/2
        box("Chassis",0,0,0,2.65,.384,1.59,lacquer,.103)
        box("Deck",0,-.166,0,2.652,.096,1.51,s.cobalt,.04)
        box("Face",0,-.19,0,2.57,.065,1.437,ink,.032)
        for i in [-1,1]:
            box("Wood rail",1.335*i,.012,0,.127,.44,1.65,wood,.044)
            for z in [-.68,.68]:
                knob(i*1.22,z,.023,chrome)
        box("Meters",-.302,-.237,.30,1.708,.047,.665,s.rubber,.027)
        for i in range(9):
            px = -1.047+i*.187
            for j in range(8):
                lamp=box("VU",px,-.271,.045+.069*j,.118,.018,.043,
                         s.flare if j==7 else s.gold if j>=5 else neon,.003)
                for f in range(1,98,3):
                    count=4+1.8*sin(i*.71+f*.37)+1.6*cos(i*1.14-f*.22)+sin(f*.63)
                    s.key(lamp,"scale",f,(1,1,1 if j<count else .018))
            box("Fader groove",px,-.248,-.305,.042,.026,.567,s.rubber)
            for j in range(6):
                box("Hash",px+.052,-.252,-.54+.093*j,.028,.016,.008,chrome,.002)
            z = -.31+.172*cos(i*1.68)
            box("Fader",px,-.295,z,.124,.097,.114,porcelain,.021)
            box("Level marker",px,-.345,z,.114,.006,.013,s.rubber,.002)
        attach(console,s.label("DEVICE",(.915,-.24,.545),.486,s.ivory,.008,.001))
        for i in range(3):
            px=.702+i*.211
            knob(px,.275,.088,chrome)
            box("Dial marker",px,-.325,.313,.014,.012,.065,ink,.002)
            for j in range(4):
                box("Pad",px,-.275,-.542+.175*j,.181,.105,.144,[s.gold,s.cyan,s.flare,neon][(i+j)%4],.033)
        stand.rotation_euler.z=-.2 if take=="duel" else .116

    def coin():
        root = s.obj("The first dollar",None,(0,0,2.62))
        def disc(r,depth,ma):
            o=attach(root,s.cylinder("Token",(0,0,0),r,depth,ma,128,bevel=.021))
            o.rotation_euler.x=pi/2
        disc(1,.16,amber)
        disc(.895,.19,s.brass)
        for side in [-1,1]:
            ring=attach(root,s.arc("Minted lip",(0,0,0),.842,s.gold,.014))
            ring.rotation_euler.x=pi/2
            ring.location.y=side*.098
            text=attach(root,s.label("$1",(0,.115*side,0),1.03,lacquer,.027,.009))
            if side==1: text.rotation_euler.z=pi
        for i in range(96):
            a=2*pi*i/96
            mark=attach(root,s.cube("Knurl",(.961*sin(a),0,.961*cos(a)),(.023,.176,.058),s.gold,.005))
            mark.rotation_euler.y=a
        for f in range(1,97):
            t=(f-1)/95
            a=pi*4*(1-t)**2.65
            s.key(root,"rotation_euler",f,(0,-.1*sin(pi*t),a))
        return root

    ink = s.ink
    if take == "kanly": tile(0)
    if take == "device": mixer(0)
    if take == "duel":
        tile(-1.64)
        mixer(1.64)
    if take == "dollar": coin()
    if take in ("archlang","pryzmera","draftmux","gomodel"):
        from props import build
        build(s,take,mount,attach,lacquer,porcelain,chrome,amber,enamel,wood,neon)
    s.light("Soft reflection",(-2,-3,5.3),(0,0,2.5),"ffe2bc",145,2.2)
    for f in range(1,97):
        t = (f-1)/95
        if take == "duel":
            pos=(-1.5+3*t,-9.7+2*t,6.6-1.33*t)
            target=(0,0,2.98)
            lens=37
        elif take == "dollar":
            pos=(-.12+.34*t,-3.51+.45*t,2.36+.33*t)
            target=(0,0,2.69)
            lens=24
        elif take == "archlang":
            pos=(-1.7+2.85*t,-3.22+.55*t,4.17+1.05*t)
            target=(0,-.06,2.39)
            lens=30
        else:
            sign=1 if take in ("kanly","draftmux") else -1
            pos=(sign*(-1.53+2.13*t),-3.02-.44*t,4.05-.85*t)
            target=(0,0,3.01 if take=="kanly" else 2.965)
            lens=25 if take=="kanly" else 28
        s.key(camera,"location",f,pos)
        s.aim(camera,target)
        camera.keyframe_insert("rotation_euler",frame=f)
        s.key(camera.data,"lens",f,lens)
        s.key(camera.data.dof,"focus_distance",f,(s.Vector(target)-s.Vector(pos)).length-.17)
