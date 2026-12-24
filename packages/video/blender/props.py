"""Animated tabletop illustrations for the architecture and engineering bouts."""
from math import cos, sin, pi


def build(s,take,mount,attach,navy,paper,chrome,honey,enamel,wood,mint):
    root = mount("Pitch model",0,s.flare if take in ("archlang","draftmux") else s.cyan)
    def box(name,xyz,whd,finish,b=.01,parent=root):
        return attach(parent,s.cube(name,xyz,whd,finish,b))

    def line(name,coords,r,finish,parent=root):
        return attach(parent,s.line(name,coords,r,finish))

    def mark(body,xyz,size,finish,parent=root):
        return attach(parent,s.label(body,xyz,size,finish,.004,.001))

    def stand(width,height,case,finish):
        box("Plinth",(0,0,.145),(1.16,.48,.29),navy,.048)
        panel = attach(root,s.obj("Folio",None,(0,0,1.034)))
        panel.rotation_euler.x=-.14
        box("Case",(0,.08,0),(width+.16,.246,height+.156),case,.077,panel)
        box("Trim",(0,-.04,0),(width+.074,.048,height+.079),chrome,.019,panel)
        box("Face",(0,-.072,0),(width,.042,height),finish,.019,panel)
        return panel

    def model():
        box("Model base",(0,0,.08),(2.754,1.97,.16),wood,.061)
        oak=s.material("Oak parquet","ac6644",.02,.52)
        box("Model floor",(0,0,.175),(2.686,1.89,.043),oak)
        for n in range(12):
            y=-.89+.16*n
            box("Tile",(0,y,.202),(2.612,.007,.01),honey,.001)
        for x in (-1.266,1.266):
            box("Outer wall",(x,0,.55),(.083,1.812,.7),s.ivory)
            for n in range(7):
                box("Louver",(x+(.052 if x>0 else -.052),.72-.24*n,.55),(.036,.047,.7),wood)
        box("Header",(0,.87,.832),(2.49,.091,.137),paper)
        for x in (-1.14,-.61,.03,.42,1.14):
            box("Window jamb",(x,.87,.482),(.096,.081,.57),paper)
        box("Divider",(.428,.32,.475),(.078,1.1,.55),s.ivory)
        box("Counter",(.838,.56,.365),(.57,.37,.325),navy,.027)
        box("Countertop",(.838,.56,.546),(.604,.392,.055),paper)
        for i in range(5):
            box("Stair",(.52+.132*i,-.464,.247+i*.047),(.127,.528,.092+i*.094),honey,.006)
        box("Rug",(-.546,.365,.213),(.879,.581,.022),s.cobalt,.008)
        box("Sofa",(-.64,.69,.302),(.863,.302,.18),navy,.048)
        for x in [-.842,-.44]:
            box("Cushion",(x,.733,.43),(.382,.17,.237),s.cobalt,.056)
        box("Coffee table",(-.62,.243,.294),(.47,.247,.12),wood,.027)
        box("Tabletop",(-.62,.243,.364),(.533,.28,.05),chrome,.017)
        for x in (-.577,.741):
            box("Threshold wall",(x,-.878,.298),(1.032,.078,.193),paper)
        left=box("Before the doorway",(0,-.187,.49),(1,.084,.582),s.ivory)
        right=box("After the doorway",(0,-.187,.49),(1,.084,.582),s.ivory)
        hinge=attach(root,s.obj("Hinge",None,(-.962,-.248,.2)))
        box("Vermilion door",(.202,0,.267),(.398,.051,.534),enamel,.012,hinge)
        box("Doorknob",(.33,-.041,.258),(.04,.04,.04),s.gold,.014,hinge)
        for x in (-.035,.457):
            box("Door trim",(x,.047,.298),(.052,.143,.603),honey,.01,hinge)
        box("Lintel",(.21,.047,.608),(.572,.144,.055),honey,.01,hinge)
        for f,x in [(1,-1.033),(12,-1.033),(47,-.354),(96,-.354)]:
            s.key(hinge,"location",f,(x,-.246,.202))
            for panel,start,end in [(left,-1.23,x),(right,x+.43,1.23)]:
                s.key(panel,"location",f,((start+end)/2,-.187,.49))
                s.key(panel,"scale",f,(end-start,1,1))
        for f,a in [(1,0),(48,0),(82,-1.38),(96,-1.38)]:
            s.key(hinge,"rotation_euler",f,(0,0,a))

    def drawing():
        blue = s.material("Cyanotype","0b3974",.06,.57)
        panel = stand(2.68,1.68,navy,blue)
        for n in range(-12,13):
            x=n*.1
            line("Graph",[(x,-.096,-.76),(x,-.096,.76)],.0019,s.cobalt,panel)
        for n in range(-7,8):
            z=n*.1
            line("Graph",[(-1.26,-.096,z),(1.26,-.096,z)],.0019,s.cobalt,panel)
        def stroke(coords,r=.014,finish=s.ivory):
            line("Plan",[(x,-.102,z) for x,z in coords],r,finish,panel)
        def rect(x,z,w,h,r=.009):
            stroke([(x,z),(x+w,z),(x+w,z+h),(x,z+h),(x,z)],r)
        rect(-1.2,-.694,2.4,1.39,.006)
        rect(-1.115,-.612,2.23,1.225,.019)
        stroke([(-.349,.62),(-.349,.042),(-.755,.042)])
        stroke([(-1.12,.042),(-.986,.042)])
        stroke([(-.236,-.61),(-.236,-.353)])
        stroke([(-.236,-.042),(-.236,.124),(.316,.124),(.316,.614)])
        for i in range(9):
            rect(.438+i*.068,-.55,.065,.443,.005)
        for x,z,w,h in [(-1.036,.202,.572,.319),(-.96,.279,.155,.181),(-.15,.32,.372,.219),(.524,.261,.46,.183),
                        (-.993,-.514,.543,.176),(-.97,-.28,.256,.127)]:
            rect(x,z,w,h)
        stroke([(-.755,.042),(-.755,-.192)]+[(-.755-.231*sin(a*pi/32),.042-.231*cos(a*pi/32)) for a in range(17)],.008)
        stroke([(-.236,-.04),(.074,-.04)]+[(-.236+.31*cos(a*pi/32),-.04-.31*sin(a*pi/32)) for a in range(17)],.009,s.gold)
        loupe=attach(panel,s.obj("Inspector",None,(.33,-.208,0)))
        for rr,mat,r in [(.409,honey,.045),(.373,chrome,.019),(.342,s.cyan,.009)]:
            ring=attach(loupe,s.arc("Loupe",(0,0,0),rr,mat,r))
            ring.rotation_euler.x=pi/2
        line("Stem",[(.294,0,-.292),(.64,0,-.64)],.05,chrome,loupe)
        line("Handle",[(.405,0,-.405),(.795,0,-.795)],.089,navy,loupe)
        line("Ferrule",[(.431,0,-.431),(.482,0,-.482)],.095,honey,loupe)
        for f,x,z in [(1,.666,.38),(36,-.846,.19),(74,-.09,-.162),(96,-.09,-.162)]:
            s.key(loupe,"location",f,(x,-.207,z))

    def notes():
        panel=stand(2.597,1.639,enamel,wood)
        for side in (-1,1):
            for i in range(3):
                box("Paper",(side*(.636+.012*i),-.106-.017*i,.014*i),(1.165,.022,1.503),paper,.008,panel)
            mark("DRAFT" if side<0 else "PREVIEW",(.67*side,-.16,.531),.445 if side<0 else .59,navy,panel)
            for row,w in enumerate([.774,.905,.507,.81,.61,.894,.702]):
                x=.671*side-.47
                z=.299-row*.121
                bar=box("Copy",(x+w/2,-.16,z),(w,.014,.032),navy,.005,panel)
                if side==1:
                    for f,val in [(1,.001),(19+row*6,.001),(33+row*6,1)]:
                        s.key(bar,"scale",f,(val,1,1))
                        s.key(bar,"location",f,(x+w*val/2,-.16,z))
        for n in range(8):
            ring=attach(panel,s.arc("Binding",(0,0,0),.113,chrome,.016))
            ring.location=(0,-.124,.642-.178*n)
        correction=box("Strike through",(-.73,-.172,.059),(.783,.018,.029),enamel,.005,panel)
        for f,val in [(1,.001),(16,.001),(47,1)]:
            s.key(correction,"scale",f,(val,1,1))
            s.key(correction,"location",f,(-1.135+.3915*val,-.172,.059))
        pen=attach(panel,s.obj("Proof pencil",None,(0,-.19,.12)))
        def shaft(z,r,length,mat,top=None):
            attach(pen,s.cylinder("Pencil",(0,0,z),r,length,mat,8,top=top))
        shaft(.034,.004,.067,navy,.023)
        shaft(.109,.023,.09,paper,.055)
        shaft(.495,.055,.689,honey)
        shaft(.857,.059,.063,chrome)
        shaft(.932,.055,.086,enamel)
        for f,x,y,z,angle in [(1,-1.132,-.35,.312,-.61),(16,-1.131,-.193,.059,-.53),
                               (47,-.351,-.191,.059,-.46),(68,-.375,-.248,.203,-.76),(96,-.512,-.265,.142,-.76)]:
            s.key(pen,"location",f,(x,y,z))
            s.key(pen,"rotation_euler",f,(.16,angle,0))

    def router():
        panel=stand(2.662,1.601,navy,s.rubber)
        for x,z,label in [(-1.01,0,"APP"),(-.276,0,"GATE"),(1.084,.5,"A"),(1.084,0,"B"),(1.084,-.5,"C")]:
            box("Terminal",(x,-.18,z),(.417,.177,.32),chrome,.039,panel)
            box("Key",(x,-.265,z),(.356,.045,.262),navy,.022,panel)
            mark(label,(x,-.301,z),.242 if len(label)>1 else .102,paper,panel)
        line("Input",[(-.866,-.182,0),(-.464,-.182,0)],.015,s.cyan,panel)
        for i,z in enumerate([.5,0,-.5]):
            route=[(-.087,-.182,0),(.098,-.182,0),(.526,-.182,z),(.893,-.182,z)]
            line("Conduit",route,.022,chrome,panel)
            line("Signal",[(x,-.211,y) for x,_,y in route],.014,[s.flare,s.gold,mint][i],panel)
            for n in range(3):
                pulse=box("Packet",(0,0,0),(.084,.061,.082),[s.flare,s.gold,mint][i],.023,panel)
                start=i*22+5*n-4
                for offset,x,y in [(0,-.87,0),(6,-.464,0),(9,-.087,0),(13,.098,0),(22,.526,z),(28,.893,z)]:
                    s.key(pulse,"location",start+offset,(x,-.23,y))
                for offset,k in [(0,.001),(2,1),(26,1),(28,.001)]:
                    s.key(pulse,"scale",start+offset,(k,)*3)
            indicator=box("Status",(.721,-.119,z+.112),(.209,.02,.06),[s.flare,s.gold,mint][i],.008,panel)
            for f,k in [(1,.001),(19+i*22,.001),(23+i*22,1)]:
                s.key(indicator,"scale",f,(k,1,1))
        mark("ROUTER",(-.66,-.116,.487),.629,paper,panel)
        for i in range(14):
            box("Budget",(-1.123+.073*i,-.118,-.508),(.048,.028,.156),s.cyan if i<9 else s.steel,.008,panel)

    {"archlang":model,"pryzmera":drawing,"draftmux":notes,"gomodel":router}[take]()
