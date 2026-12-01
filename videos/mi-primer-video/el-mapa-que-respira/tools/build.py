"""Genera index.html (composición HyperFrames) a partir de voz/lineas.json.

Cada escena es un <div class="clip scene"> con un SVG dibujado aquí.
Toda la aleatoriedad usa random.Random(semilla) en Python, así el HTML es determinista.

Uso: python3 tools/build.py
"""
import json, math, random
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
ESCENAS = json.loads((RAIZ / "voz/lineas.json").read_text(encoding="utf-8"))
W, H, FADE = 1920, 1080, 0.8

# ---------------------------------------------------------------- paleta
C = dict(
    sky0="#030914", sky1="#0a2230", far="#0b2a2e", near="#06161a",
    tq="#3ef2d0", cy="#5fd4ff", vi="#9b5cff", mg="#e36bff", map="#c8fff6",
    ash="#8a8f96", ash2="#c9ccd1", crys="#e4edf3", blood="#ff3b4f", sil="#020408",
)

# ---------------------------------------------------------------- tiempos
EXTRA = {  # (entrada, cola) por escena, en segundos
    0: (1.6, 5.0), 4: (2.8, 1.4), 7: (0.8, 1.0), 8: (1.8, 2.2), 9: (0.6, 0.8),
    12: (0.8, 1.0), 13: (1.4, 1.8), 16: (0.8, 1.4), 17: (1.0, 1.0),
    18: (0.8, 2.4), 19: (1.2, 1.4), 20: (1.0, 9.0),
}
KAEL_DUR = {12: 3.8, 17: 6.0}


def calcular_tiempos():
    t = 0.0
    for e in ESCENAS:
        entrada, cola = EXTRA.get(e["esc"], (0.8, 1.2))
        e["start"] = round(t, 3)
        rel = entrada
        for ln in e["lineas"]:
            if ln["tipo"] == "narrador":
                rel += ln.get("pausa_antes", 0)
                ln["t"] = round(rel, 3)
                rel += ln["duracion"] + 0.5
            else:
                rel += 0.3
                ln["t"] = round(rel, 3)
                ln["duracion"] = KAEL_DUR[e["esc"]]
                rel += ln["duracion"] + 0.4
        e["dur"] = round(rel - 0.5 + cola, 3)
        t += e["dur"]
    return round(t, 3)


# ---------------------------------------------------------------- utilidades SVG
def f(x):
    return f"{x:.1f}".rstrip("0").rstrip(".")


def pts(p):
    return " ".join(f"{f(x)},{f(y)}" for x, y in p)


def circle(x, y, r, fill, op=1, extra=""):
    return f'<circle cx="{f(x)}" cy="{f(y)}" r="{f(r)}" fill="{fill}" opacity="{op}" {extra}/>'


DEFS = f"""
<svg width="0" height="0" style="position:absolute"><defs>
 <linearGradient id="gSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{C['sky0']}"/><stop offset="1" stop-color="{C['sky1']}"/></linearGradient>
 <linearGradient id="gFar" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#0e3438"/><stop offset=".5" stop-color="{C['far']}"/><stop offset="1" stop-color="#071b1f"/></linearGradient>
 <linearGradient id="gNear" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#0a2226"/><stop offset=".6" stop-color="{C['near']}"/><stop offset="1" stop-color="#030b0d"/></linearGradient>
 <radialGradient id="gT"><stop offset="0" stop-color="{C['tq']}" stop-opacity=".9"/><stop offset="1" stop-color="{C['tq']}" stop-opacity="0"/></radialGradient>
 <radialGradient id="gC"><stop offset="0" stop-color="{C['cy']}" stop-opacity=".9"/><stop offset="1" stop-color="{C['cy']}" stop-opacity="0"/></radialGradient>
 <radialGradient id="gV"><stop offset="0" stop-color="{C['vi']}" stop-opacity=".85"/><stop offset="1" stop-color="{C['vi']}" stop-opacity="0"/></radialGradient>
 <radialGradient id="gM"><stop offset="0" stop-color="{C['mg']}" stop-opacity=".8"/><stop offset="1" stop-color="{C['mg']}" stop-opacity="0"/></radialGradient>
 <radialGradient id="gW"><stop offset="0" stop-color="#ffffff" stop-opacity="1"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient>
 <radialGradient id="gR"><stop offset="0" stop-color="{C['blood']}" stop-opacity=".9"/><stop offset="1" stop-color="{C['blood']}" stop-opacity="0"/></radialGradient>
 <radialGradient id="gA"><stop offset="0" stop-color="{C['ash2']}" stop-opacity=".95"/><stop offset=".6" stop-color="{C['ash']}" stop-opacity=".7"/><stop offset="1" stop-color="{C['ash']}" stop-opacity="0"/></radialGradient>
 <radialGradient id="gVel" cx=".55" cy=".45" r=".6"><stop offset="0" stop-color="{C['cy']}" stop-opacity=".75"/><stop offset=".6" stop-color="{C['tq']}" stop-opacity=".32"/><stop offset="1" stop-color="{C['vi']}" stop-opacity=".18"/></radialGradient>
 <radialGradient id="gVelX" cx=".55" cy=".45" r=".6"><stop offset="0" stop-color="#ffffff" stop-opacity=".55"/><stop offset=".7" stop-color="{C['crys']}" stop-opacity=".25"/><stop offset="1" stop-color="{C['ash']}" stop-opacity=".2"/></radialGradient>
 <radialGradient id="gBack" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#f2fffd"/><stop offset=".07" stop-color="#9ff8ea"/><stop offset=".28" stop-color="#2fb8c4"/><stop offset=".58" stop-color="#4a2a9a"/><stop offset="1" stop-color="#0a0418"/></radialGradient>
 <radialGradient id="gBackGrey" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ffffff"/><stop offset=".1" stop-color="#d9dde2"/><stop offset=".4" stop-color="#7c8188"/><stop offset="1" stop-color="#121417"/></radialGradient>
 <radialGradient id="gDawn" cx=".5" cy="1" r="1"><stop offset="0" stop-color="#ffe9c9"/><stop offset=".2" stop-color="#7ff5e1"/><stop offset=".5" stop-color="#2a6f9a"/><stop offset="1" stop-color="#0a1230"/></radialGradient>
 <linearGradient id="gCity" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d7dde3"/><stop offset="1" stop-color="#5a6068"/></linearGradient>
</defs></svg>"""


# ---------------------------------------------------------------- piezas
def bosque(seed, cls="", luz=1.0):
    r = random.Random(seed)
    out = [f'<rect width="{W}" height="{H}" fill="url(#gSky)"/>']
    # bruma luminosa de fondo
    for _ in range(5):
        g = r.choice(["gT", "gV", "gC"])
        out.append(f'<ellipse cx="{r.randint(0, W)}" cy="{r.randint(200, 900)}" rx="{r.randint(300, 600)}" ry="{r.randint(160, 320)}" fill="url(#{g})" opacity="{0.18 * luz:.2f}"/>')
    # troncos lejanos
    far = []
    for i in range(11):
        x = i * 190 + r.randint(-60, 60)
        w = r.randint(50, 120)
        far.append(f'<polygon points="{pts([(x - w * .4, 0), (x + w * .4, 0), (x + w * .55, H), (x - w * .55, H)])}" fill="url(#gFar)" opacity=".85"/>')
        for _ in range(r.randint(3, 7)):
            yy = r.randint(80, H - 40)
            col = r.choice([C["tq"], C["cy"], C["vi"], C["mg"]])
            far.append(circle(x + r.uniform(-w * .35, w * .35), yy, r.uniform(1.6, 3.8), col, .85))
            far.append(circle(x + r.uniform(-w * .3, w * .3), yy, r.uniform(9, 16), "url(#gT)", .5 * luz))
    out.append(f'<g class="far {cls}">{"".join(far)}</g>')
    # lianas
    lianas = []
    for _ in range(14):
        x = r.randint(-50, W + 50)
        L = r.randint(250, 760)
        sway = r.randint(-60, 60)
        lianas.append(f'<path d="M{x},-10 C{x + sway},{L * .4} {x - sway},{L * .7} {x + sway * .3},{L}" stroke="#0f3a3e" stroke-width="{r.choice([2, 3, 4])}" fill="none"/>')
        for k in range(r.randint(3, 6)):
            tt = (k + 1) / 7
            yy = L * tt
            xx = x + sway * math.sin(tt * math.pi) * .6
            lianas.append(circle(xx, yy, r.uniform(2.5, 5), r.choice([C["tq"], C["mg"], C["cy"]]), .9))
            lianas.append(circle(xx, yy, r.uniform(12, 20), "url(#gC)", .45 * luz))
    out.append(f'<g class="mid {cls}">{"".join(lianas)}</g>')
    # troncos cercanos con hongos
    near = []
    for x, w in [(r.randint(-80, 60), r.randint(260, 380)), (r.randint(W - 120, W + 60), r.randint(300, 420))]:
        near.append(f'<polygon points="{pts([(x - w * .42, -20), (x + w * .42, -20), (x + w * .5, H + 20), (x - w * .5, H + 20)])}" fill="url(#gNear)"/>')
        for _ in range(4):
            yy = r.randint(150, H - 100)
            side = r.choice([-1, 1])
            fx = x + side * w * .45
            near.append(f'<ellipse cx="{f(fx)}" cy="{yy}" rx="{r.randint(30, 60)}" ry="{r.randint(8, 13)}" fill="{C["tq"]}" opacity=".75"/>')
            near.append(f'<ellipse cx="{f(fx)}" cy="{yy + 8}" rx="90" ry="40" fill="url(#gT)" opacity="{.55 * luz:.2f}"/>')
    out.append(f'<g class="near {cls}">{"".join(near)}</g>')
    return "".join(out)


def esporas(seed, n, cls, colores=None, rmax=3.5, area=(0, 0, W, H)):
    r = random.Random(seed)
    colores = colores or [C["tq"], C["cy"], C["mg"], C["map"]]
    s = []
    for _ in range(n):
        x, y = r.uniform(area[0], area[2]), r.uniform(area[1], area[3])
        col = r.choice(colores)
        rr = r.uniform(1, rmax)
        s.append(circle(x, y, rr, col, round(r.uniform(.5, 1), 2)))
        if rr > 2.2:
            s.append(circle(x, y, rr * 4, col, .12))
    return f'<g class="{cls}">{"".join(s)}</g>'


def velido(cx, cy, s, cls="", cristal=False, flip=False, anillos=True):
    body = "url(#gVelX)" if cristal else "url(#gVel)"
    edge = "#ffffff" if cristal else C["map"]
    tent_col = C["ash2"] if cristal else C["tq"]
    tent = []
    for i in range(8):
        x0 = -120 + i * 34
        L = 230 + (i * 47) % 140
        tent.append(f'<path d="M{x0},38 C{x0 - 30},{38 + L * .35} {x0 + 35},{38 + L * .65} {x0 - 10},{38 + L}" stroke="{tent_col}" stroke-width="{5 - i % 3}" stroke-linecap="round" fill="none" opacity=".6"/>')
    halo = "" if cristal else f'<ellipse cx="20" cy="-10" rx="300" ry="190" fill="url(#gT)" opacity=".42"/>'
    organos = "".join(circle(x, y, rr, C["vi"] if not cristal else "#ffffff", .55) for x, y, rr in [(-40, -30, 22), (30, -50, 15), (90, -20, 12)])
    ring = ""
    if anillos:
        ring = "".join(f'<circle class="ring r{k}" cx="210" cy="-14" r="26" fill="none" stroke="{C["tq"]}" stroke-width="3" opacity="0"/>' for k in range(3))
    sx = -s if flip else s
    return f"""<g transform="translate({f(cx)},{f(cy)}) scale({f(sx)},{f(s)})"><g class="vel {cls}">
 {halo}<g class="tent">{"".join(tent)}</g>
 <path d="M-170,40 C-175,-80 -70,-135 10,-132 C95,-128 190,-80 205,4 C170,48 -100,62 -170,40 Z" fill="{body}" stroke="{edge}" stroke-width="2.5" opacity=".95"/>
 <path d="M-150,30 C-120,-60 -40,-100 30,-104" stroke="{edge}" stroke-width="1.5" fill="none" opacity=".5"/>
 {organos}{circle(150, -26, 7, edge, .95)}{circle(150, -26, 22, "url(#gW)", .35 if not cristal else 0)}
 <g class="rings">{ring}</g></g></g>"""


# Poses: coordenadas en unidades de figura (pies en y=0, altura ~300). A = lado izquierdo de la pantalla.
POSE_BASE = dict(
    head=(0, -272), neck=(0, -250), shA=(-30, -236), shB=(30, -236),
    elA=(-40, -182), haA=(-44, -128), elB=(40, -182), haB=(44, -128),
    hiA=(-14, -128), hiB=(14, -128), knA=(-17, -66), ftA=(-20, 0), knB=(17, -66), ftB=(20, 0),
)


def pose(**cambios):
    p = dict(POSE_BASE)
    p.update(cambios)
    return p


def figura(x, y, s, p, quien="lira", fill=None, brazoA=True, tatuaje=False, pecho=False, viento=0, cuchillo=False, cls="", rot=0, borde=None):
    fill = fill or C["sil"]
    head, neck = p["head"], p["neck"]
    ancho = 34 if quien == "kael" else 30
    shA, shB = (p["shA"][0] - (ancho - 30), p["shA"][1]), (p["shB"][0] + (ancho - 30), p["shB"][1])
    partes = []
    # pelo detrás
    if quien == "lira":
        hx, hy = head
        partes.append(f'<path d="M{hx - 24},{hy - 4} C{hx - 30},{hy - 34} {hx + 30},{hy - 36} {hx + 25},{hy - 4} C{hx + 30 + viento * .4},{hy + 30} {hx + 34 + viento},{hy + 60} {hx + 26 + viento * 1.4},{hy + 82} L{hx + 6},{hy + 30} L{hx - 6},{hy + 30} L{hx - 26 + viento * 1.2},{hy + 84} C{hx - 34 + viento},{hy + 60} {hx - 30 + viento * .4},{hy + 30} {hx - 24},{hy - 4} Z" fill="{fill}"/>')
    # torso
    if quien == "lira":
        torso = [shA, shB, (21, -176), (34, -104), (-34, -104), (-21, -176)]
    else:
        torso = [shA, shB, (24, -176), (19, -120), (-19, -120), (-24, -176)]
    partes.append(f'<polygon points="{pts(torso)}" fill="{fill}" stroke="{fill}" stroke-width="6" stroke-linejoin="round"/>')
    if quien == "kael":
        partes.append(f'<rect x="-13" y="{neck[1] - 4}" width="26" height="18" rx="3" fill="{fill}"/>')
    # cuello y cabeza
    partes.append(f'<line x1="0" y1="{neck[1]}" x2="0" y2="{shA[1] + 4}" stroke="{fill}" stroke-width="13"/>')
    partes.append(circle(head[0], head[1], 22 if quien == "lira" else 23, fill))
    if quien == "kael":
        hx, hy = head
        partes.append(f'<polygon points="{pts([(hx - 25, hy - 2), (hx - 30, hy - 22), (hx - 16, hy - 18), (hx - 14, hy - 34), (hx - 2, hy - 22), (hx + 6, hy - 36), (hx + 12, hy - 20), (hx + 26, hy - 28), (hx + 24, hy - 4)])}" fill="{fill}"/>')

    def miembro(a, b, c, w):
        return f'<polyline points="{pts([a, b, c])}" fill="none" stroke="{fill}" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round"/>'
    # piernas
    partes.append(miembro(p["hiA"], p["knA"], p["ftA"], 17))
    partes.append(miembro(p["hiB"], p["knB"], p["ftB"], 17))
    # brazos
    if brazoA:
        partes.append(miembro(shA, p["elA"], p["haA"], 13))
    else:  # muñón redondeado
        partes.append(circle(shA[0] - 2, shA[1] + 6, 11, fill))
    partes.append(miembro(shB, p["elB"], p["haB"], 13))
    if cuchillo:
        hx, hy = p["haB"]
        partes.append(f'<polygon class="knife" points="{pts([(hx - 4, hy), (hx + 4, hy), (hx + 1, hy - 70), (hx - 1, hy - 70)])}" fill="{C["map"]}" opacity=".95"/>')
        partes.append(circle(hx, hy - 40, 30, "url(#gW)", .5))
    # tatuaje del brazo (sobre el brazo A = brazo derecho de Lira, de frente)
    tat = ""
    if tatuaje and brazoA:
        a, b, c = shA, p["elA"], p["haA"]
        camino = f"M{f(a[0])},{f(a[1] + 4)} L{f(b[0])},{f(b[1])} L{f(c[0])},{f(c[1])}"
        ramas = []
        for (u, v), k in [((a, b), .35), ((a, b), .75), ((b, c), .4), ((b, c), .8)]:
            px, py = u[0] + (v[0] - u[0]) * k, u[1] + (v[1] - u[1]) * k
            ang = math.atan2(v[1] - u[1], v[0] - u[0]) + (0.9 if k < .5 else -0.9)
            qx, qy = px + 9 * math.cos(ang), py + 9 * math.sin(ang)
            ramas.append(f"M{f(px)},{f(py)} L{f(qx)},{f(qy)}")
        nodos = "".join(circle(*q, 2.2, "#ffffff") for q in [a, b, c])
        tat = f'''<g class="tattoo"><path d="{camino}" stroke="{C["tq"]}" stroke-width="9" opacity=".35" fill="none" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="tline"/>
<path d="{camino} {' '.join(ramas)}" stroke="{C["map"]}" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="tline"/>{nodos}
<circle cx="{f(b[0])}" cy="{f(b[1])}" r="30" fill="url(#gT)" class="tglow"/></g>'''
    pec = ""
    if pecho:
        cxh, cyh = 9, -208   # corazón: lado izquierdo del personaje = derecha de pantalla
        r = random.Random(7)
        ramas = []
        for k in range(9):
            ang = k / 9 * math.tau + .3
            x1, y1 = cxh + 7 * math.cos(ang), cyh + 7 * math.sin(ang)
            x2, y2 = cxh + 17 * math.cos(ang + .25), cyh + 17 * math.sin(ang + .25)
            x3, y3 = cxh + r.uniform(24, 30) * math.cos(ang - .1), cyh + r.uniform(22, 28) * math.sin(ang - .1)
            ramas.append(f"M{f(x1)},{f(y1)} L{f(x2)},{f(y2)} L{f(x3)},{f(y3)}")
        pec = f'''<g class="chest"><circle cx="{cxh}" cy="{cyh}" r="44" fill="url(#gT)" class="cglow"/>
<path d="{' '.join(ramas)}" stroke="{C["map"]}" stroke-width="2" fill="none" stroke-linecap="round" pathLength="1" class="tline"/>
<circle cx="{cxh}" cy="{cyh}" r="6" fill="none" stroke="{C["map"]}" stroke-width="2"/>{circle(cxh, cyh, 2.5, "#ffffff")}</g>'''
    rot_attr = f" rotate({rot})" if rot else ""
    cuerpo = "".join(partes)
    if borde:  # luz de borde: copia desplazada hacia la fuente de luz, debajo del cuerpo
        cuerpo = (f'<g transform="translate(-2.2,-2.6)" opacity=".9">{cuerpo.replace(fill, borde)}</g>'
                  f'<g transform="translate(2,-1.5)" opacity=".45">{cuerpo.replace(fill, borde)}</g>{cuerpo}')
    return f'<g transform="translate({f(x)},{f(y)}) scale({f(s)}){rot_attr}"><g class="fig {cls}">{cuerpo}{tat}{pec}</g></g>'


def contraluz(cx, cy, r=1100, gris=False):
    g = "gBackGrey" if gris else "gBack"
    return f'<rect width="{W}" height="{H}" fill="#0a0418"/><circle cx="{cx}" cy="{cy}" r="{r}" fill="url(#{g})"/>'


def copa_arbol(y, fill=C["sil"]):
    """Silueta de la cima de un árbol gigante, como suelo."""
    r = random.Random(y)
    p = [(-20, H + 20), (-20, y + 60)]
    x = -20
    while x < W + 40:
        x += r.randint(60, 140)
        p.append((x, y + r.randint(-30, 50)))
    p += [(W + 20, H + 20)]
    ramas = "".join(f'<path d="M{a},{y + 20} Q{a + 60},{y - r.randint(40, 120)} {a + r.randint(140, 260)},{y - r.randint(60, 160)}" stroke="{fill}" stroke-width="{r.randint(6, 14)}" fill="none" stroke-linecap="round"/>' for a in range(80, W, 340))
    return f'<polygon points="{pts(p)}" fill="{fill}"/>{ramas}'


def grieta(cx, cy, L, cls="", abierta=False):
    r = random.Random(3)
    p = [(cx, cy - L / 2)]
    for k in range(1, 9):
        p.append((cx + r.randint(-26, 26), cy - L / 2 + L * k / 9))
    p.append((cx, cy + L / 2))
    d = "M" + " L".join(f"{f(x)},{f(y)}" for x, y in p)
    lente = f'<ellipse class="lens" cx="{cx}" cy="{cy}" rx="{L * .2:.0f}" ry="{L / 2:.0f}" fill="url(#gW)" opacity="{1 if abierta else 0}"/>'
    return f'''<g class="rift {cls}">{lente}
<circle cx="{cx}" cy="{cy}" r="{L * .55:.0f}" fill="url(#gC)" opacity=".45" class="rglow"/>
<path d="{d}" stroke="{C["tq"]}" stroke-width="30" opacity=".3" fill="none" stroke-linejoin="round"/>
<path d="{d}" stroke="{C["cy"]}" stroke-width="10" fill="none" stroke-linejoin="round"/>
<path d="{d}" stroke="#ffffff" stroke-width="3.5" fill="none" stroke-linejoin="round"/></g>'''


def svg(contenido):
    return f'<svg class="art" viewBox="0 0 {W} {H}" preserveAspectRatio="xMidYMid slice">{contenido}</svg>'


# ---------------------------------------------------------------- animación
class Anim:
    def __init__(self, esc):
        self.e = esc
        self.sel = f"#s{esc['esc']}"
        self.js = []

    def t(self, rel):
        return round(self.e["start"] + rel, 3)

    def to(self, sel, vars_, rel, frm=None):
        s = f'"{self.sel} {sel}"' if sel else f'"{self.sel}"'
        if frm is not None:
            self.js.append(f"tl.fromTo({s},{frm},{vars_},{self.t(rel)});")
        else:
            self.js.append(f"tl.to({s},{vars_},{self.t(rel)});")

    def set(self, sel, vars_, rel=0):
        s = f'"{self.sel} {sel}"'
        self.js.append(f"tl.set({s},{vars_},{self.t(rel)});")

    def linea(self, i):
        return self.e["lineas"][i]["t"]

    # patrones comunes
    def camara(self, desde=1.0, hasta=1.05):
        self.to(".cam", f"{{scale:{hasta},duration:{self.e['dur'] + FADE},ease:'none',svgOrigin:'960 540'}}", 0, f"{{scale:{desde},svgOrigin:'960 540'}}")

    def parallax(self, k=1.0):
        d = self.e["dur"] + FADE
        self.to(".far", f"{{x:{-25 * k},duration:{d},ease:'none'}}", 0)
        self.to(".mid", f"{{x:{-50 * k},duration:{d},ease:'none'}}", 0)
        self.to(".near", f"{{x:{-110 * k},duration:{d},ease:'none'}}", 0)

    def flotar(self, sel, amp=18, periodo=3.2, desde=0, hasta=None):
        hasta = hasta if hasta is not None else self.e["dur"] + FADE
        n = max(1, int((hasta - desde) / periodo))
        self.to(sel, f"{{y:{-amp},duration:{periodo},ease:'sine.inOut',yoyo:true,repeat:{n - 1}}}", desde)

    def tentaculos(self, sel=".tent", desde=0, hasta=None):
        hasta = hasta if hasta is not None else self.e["dur"] + FADE
        n = max(1, int((hasta - desde) / 2.6))
        self.to(sel, f"{{skewX:7,duration:2.6,ease:'sine.inOut',yoyo:true,repeat:{n - 1},transformOrigin:'50% 0%'}}", desde, "{skewX:-7}")

    def cantar(self, sel="", desde=0.3, hasta=None, periodo=2.4):
        hasta = hasta if hasta is not None else self.e["dur"] + FADE
        for k in range(3):
            ini = desde + k * periodo / 3
            n = max(1, int((hasta - ini) / periodo))
            self.to(f"{sel} .ring.r{k}", f"{{scale:4.2,opacity:0,duration:{periodo},ease:'sine.out',repeat:{n - 1},transformOrigin:'50% 50%'}}", ini, "{scale:.3,opacity:.95}")

    def esporas(self, sel=".spores", dy=-70):
        self.to(sel, f"{{y:{dy},duration:{self.e['dur'] + FADE},ease:'none'}}", 0)

    def dibujar(self, sel, rel, dur=1.6):
        self.to(sel, f"{{strokeDashoffset:0,duration:{dur},ease:'power2.inOut'}}", rel, "{strokeDasharray:'1 1.2',strokeDashoffset:1.1}")


def texto_kael(frase):
    palabras = "".join(f'<span class="w">{w}</span> ' for w in frase.split())
    return f'<div class="say">{palabras}</div>'


# ---------------------------------------------------------------- escenas
def esc0(e, a):
    p = pose(elA=(-96, -270), haA=(-160, -312), elB=(46, -180), haB=(52, -130))
    html = svg(contraluz(1180, 380) + copa_arbol(820) +
               f'<g class="cam">{figura(760, 830, 1.65, p, "lira", tatuaje=True, viento=-26)}</g>' +
               esporas(11, 50, "spores", [C["map"], C["tq"]]))
    html += '<div class="titulo"><span>EL MAPA</span><span>QUE RESPIRA</span></div>'
    a.camara(1.0, 1.06)
    a.esporas()
    a.dibujar(".tline", 0.6, 2.6)
    a.to(".tglow", "{opacity:1,scale:1.6,duration:1.2,yoyo:true,repeat:5,transformOrigin:'50% 50%'}", 0.8, "{opacity:.3,scale:1}")
    tt = a.linea(0) + a.e["lineas"][0]["duracion"] + 0.6
    a.to(".titulo span", "{opacity:1,scale:1,y:0,duration:2.2,stagger:.5,ease:'power2.out'}", tt, "{opacity:0,scale:1.12,y:12}")
    a.to(".titulo", "{opacity:0,duration:.8}", a.e["dur"] - 0.4)
    return html


def esc1(e, a):
    html = svg(f'<g class="cam">{bosque(101)}' +
               velido(620, 260, .85, "v1") + velido(1360, 170, .55, "v2", flip=True) +
               esporas(12, 90, "spores") + "</g>")
    a.camara(); a.parallax(1.2); a.esporas()
    a.to(".v1", "{x:220,duration:%s,ease:'none'}" % (e["dur"] + FADE), 0)
    a.to(".v2", "{x:180,duration:%s,ease:'none'}" % (e["dur"] + FADE), 0)
    a.flotar(".v1"); a.flotar(".v2", 12, 2.8); a.tentaculos(); a.cantar(" .v1", 1.0); a.cantar(" .v2", 2.2)
    return html


def esc2(e, a):
    nave = f'''<g transform="translate(1000,760) rotate(-14)">
 <path d="M-380,0 C-300,90 260,110 400,10 L330,-40 C120,-20 -160,-30 -330,-70 Z" fill="#0a1d21" stroke="#164a4c" stroke-width="3"/>
 {''.join(f'<line x1="{x}" y1="-40" x2="{x + 30}" y2="60" stroke="#164a4c" stroke-width="5"/>' for x in range(-280, 320, 70))}
 <line x1="-40" y1="-50" x2="-120" y2="-330" stroke="#0a1d21" stroke-width="16" stroke-linecap="round"/>
 <path d="M-120,-330 L-60,-250 L-100,-200" stroke="#0a1d21" stroke-width="9" fill="none"/>
 {''.join(circle(x, y, rr, C["tq"], .9) + circle(x, y, rr * 5, "url(#gT)", .5) for x, y, rr in [(-300, -50, 4), (-200, -30, 3), (-60, -36, 5), (90, -20, 3), (240, -10, 4), (330, -30, 3), (-110, -300, 3)])}
</g>
<g class="pod" transform="translate(1180,640)">
 <ellipse cx="0" cy="0" rx="70" ry="44" fill="#0d2a2e" stroke="{C["tq"]}" stroke-width="2"/>
 <path d="M-66,-10 C-50,-80 50,-80 66,-10" fill="#0d2a2e" stroke="{C["tq"]}" stroke-width="2" transform="rotate(-38,-66,-10)"/>
 <ellipse cx="0" cy="0" rx="46" ry="24" fill="url(#gW)" opacity=".55" class="podglow"/>
</g>'''
    html = svg(f'<g class="cam">{bosque(202, luz=.8)}{nave}' + velido(1500, 150, .6, "v1", flip=True) +
               esporas(21, 70, "spores") + "</g>")
    a.camara(1.02, 1.09); a.parallax(.6); a.esporas()
    a.to(".v1", "{x:-160,y:220,duration:%s,ease:'sine.inOut'}" % (e["dur"] * .9), 0.5)
    a.tentaculos(); a.cantar(" .v1", 3.0)
    a.to(".podglow", "{opacity:.9,duration:1.6,yoyo:true,repeat:%d}" % int(e["dur"] / 1.6), 0, "{opacity:.3}")
    return html


def esc3(e, a):
    p = pose(elA=(-48, -290), haA=(-56, -340), elB=(52, -292), haB=(48, -342),
             knA=(-46, -96), ftA=(-80, -44), knB=(30, -64), ftB=(58, -10))
    fig = figura(0, 0, 1.6, p, "lira", fill="#06191c", tatuaje=True, viento=30, borde=C["tq"])
    html = svg(f'<g class="cam">{bosque(303)}' + velido(1250, 300, .9, "v1", flip=True) +
               f'<g transform="translate(860,700)"><g class="jump">{fig}</g></g>' +
               f'<path d="M-40,880 C500,840 900,900 1500,820" stroke="{C["near"]}" stroke-width="34" fill="none" stroke-linecap="round"/>' +
               esporas(31, 80, "spores") + "</g>")
    a.camara(); a.parallax(1.4); a.esporas()
    a.to(".jump", "{x:260,y:-170,duration:2.6,ease:'sine.inOut',yoyo:true,repeat:%d}" % max(0, int(e["dur"] / 2.6) - 1), 0.4)
    a.flotar(".v1"); a.tentaculos(); a.cantar(" .v1", 0.6)
    a.dibujar(".tline", a.linea(0) + 4.0, 2.0)
    return html


def esc4(e, a):
    manchas = "".join(f'<ellipse class="stain" cx="{x}" cy="{y}" rx="{rx}" ry="{rx * .6:.0f}" fill="url(#gA)" opacity="0"/>' for x, y, rx in [(300, 760, 420), (1500, 380, 380), (960, 900, 520), (700, 200, 300), (1700, 900, 360)])
    html = svg(f'<g class="cam"><g class="color">{bosque(404)}' + velido(980, 360, .8, "v1") + '</g>' +
               f'<g class="ash">{manchas}</g>' + esporas(41, 90, "spores") + esporas(42, 70, "grey", [C["ash"], C["ash2"]]) + "</g>")
    a.camara(); a.parallax(.5)
    a.flotar(".v1", hasta=a.linea(0)); a.tentaculos(hasta=a.linea(0)); a.cantar(" .v1", 0.2, hasta=a.linea(0) - .2)
    t1 = a.linea(1)
    a.esporas(".spores", -40)
    a.set(".grey", "{opacity:0}")
    a.to(".color", "{filter:'grayscale(1) brightness(.75)',duration:%s,ease:'power1.in'}" % (e["dur"] - t1), t1 + 1.5, "{filter:'grayscale(0) brightness(1)'}")
    a.to(".stain", "{opacity:.9,scale:1.6,duration:5,stagger:.9,transformOrigin:'50% 50%',ease:'sine.out'}", t1 + 2.5, "{opacity:0,scale:.2}")
    a.to(".spores", "{opacity:0,duration:3}", t1 + 1.5)
    a.to(".grey", "{opacity:1,y:220,duration:%s,ease:'none'}" % (e["dur"] - t1), t1 + 2)
    a.to(".v1 path", "{opacity:.5,duration:3}", t1 + 4)
    return html


def esc5(e, a):
    html = svg(f'<g class="cam">{contraluz(960, 420)}{copa_arbol(860)}' +
               f'<g class="pair">{velido(700, 470, .95, "va", flip=False)}{velido(1240, 500, .85, "vb", flip=True)}</g>' +
               f'<g class="crys" opacity="0">{velido(700, 470, .95, "xa", cristal=True, anillos=False)}{velido(1240, 500, .85, "xb", cristal=True, flip=True, anillos=False)}</g>' +
               esporas(51, 40, "grey", [C["ash"], C["ash2"]]) + "</g>")
    a.camara(1.0, 1.04)
    a.flotar(".va", 10, 3.6, hasta=3.5); a.flotar(".vb", 8, 3.4, hasta=3.5)
    a.cantar(" .va", 0.2, hasta=2.6, periodo=2.6); a.cantar(" .vb", 1.1, hasta=4.0, periodo=2.6)
    a.to(".crys", "{opacity:1,duration:%s,ease:'sine.inOut'}" % (e["dur"] * .6), 1.2)
    a.to(".pair", "{opacity:0,duration:%s,ease:'sine.inOut'}" % (e["dur"] * .6), 1.6)
    a.to(".grey", "{y:120,duration:%s,ease:'none'}" % (e["dur"] + FADE), 0)
    return html


def esc6(e, a):
    p = pose(elA=(-84, -224), haA=(-136, -236))
    lira = figura(1180, 900, 1.6, p, "lira", fill="#05171a", tatuaje=True, viento=-10, cls="lira", borde=C["tq"])
    camino = f'<path class="route" d="M965,522 C900,420 1060,330 980,230 C900,130 1050,60 1000,-40" stroke="{C["map"]}" stroke-width="4" fill="none" stroke-linecap="round" pathLength="1" stroke-dasharray="1 1.2" stroke-dashoffset="1.1"/>'
    camino_glow = camino.replace('stroke-width="4"', 'stroke-width="18"').replace('class="route"', 'class="route" opacity=".35"').replace(C["map"], C["tq"])
    html = svg(f'<g class="cam">{bosque(606, luz=.7)}' + velido(560, 420, 1.0, "v1") +
               lira + camino_glow + camino + esporas(61, 60, "spores") + "</g>")
    a.camara(1.0, 1.06); a.parallax(.4); a.esporas()
    a.flotar(".v1", 10, 3.6); a.tentaculos(); a.cantar(" .v1", 0.5, hasta=4)
    a.to(".v1", "{x:300,duration:3.4,ease:'sine.inOut'}", 0.5)
    a.dibujar(".lira .tline", 2.6, 1.2)
    a.to(".lira .tglow", "{opacity:1,scale:2.4,duration:.6,yoyo:true,repeat:5,transformOrigin:'50% 50%'}", 3.4, "{opacity:.4,scale:1}")
    a.to(".route", "{strokeDashoffset:0,duration:4.2,ease:'power1.inOut'}", a.linea(0) + 4.2)
    return html


def esc7(e, a):
    lira = figura(960, 830, .75, pose(), "lira", viento=14)
    html = svg(f'<g class="cam">{contraluz(960, 260, 900)}' + grieta(960, 260, 380) + copa_arbol(840) + lira +
               esporas(71, 40, "spores", [C["map"], C["tq"]], area=(0, 0, W, 800)) + "</g>")
    a.camara(1.0, 1.08); a.esporas()
    a.to(".rift", "{opacity:.55,duration:.9,yoyo:true,repeat:%d,ease:'sine.inOut'}" % int(e["dur"] / .9), 0, "{opacity:1}")
    return html


def esc8(e, a):
    p = pose(elA=(-90, -240), haA=(-150, -250), elB=(50, -300), haB=(40, -360))
    lira = figura(960, 900, 1.9, p, "lira", tatuaje=True, cuchillo=True, viento=20, cls="lira")
    html = svg(f'<g class="cam">{contraluz(960, 240, 1000)}' + grieta(960, 200, 300) + copa_arbol(880) + lira + "</g>")
    html += '<div class="flash black"></div><div class="flash white"></div>'
    l0, l1 = a.linea(0), a.linea(1)
    a.camara(1.0, 1.1)
    a.set(".lira .tline", "{strokeDasharray:'1 1.2',strokeDashoffset:0}")
    a.to(".lira .knife", "{opacity:1,duration:.4}", 0.4, "{opacity:.2}")
    corte = l0 + a.e["lineas"][0]["duracion"] + 0.3
    a.to(".black", "{opacity:1,duration:.08}", corte, "{opacity:0}")
    a.to(".white", "{opacity:1,duration:.12}", corte + 1.1, "{opacity:0}")
    a.to(".white", "{opacity:0,duration:1.6,ease:'power2.out'}", corte + 1.3)
    a.set(".black", "{opacity:0}", corte + 1.25)
    a.set(".lira", "{opacity:0}", corte + 0.5)
    a.to(".rift .lens", "{opacity:1,scaleX:3,duration:1.8,transformOrigin:'50% 50%',ease:'power3.out'}", corte + 1.2, "{opacity:0,scaleX:.1}")
    return html


def esc9(e, a):
    p = pose(elA=(-70, -280), haA=(-110, -320), elB=(70, -290), haB=(116, -318), knA=(-40, -70), ftA=(-60, -10), knB=(26, -60), ftB=(70, -30))
    kael = figura(0, 0, 1.0, p, "kael", fill="#071a20", borde=C["cy"])
    html = svg(f'<g class="cam">{bosque(909, luz=.6)}<rect width="{W}" height="{H}" fill="#5fd4ff" opacity=".08"/>' +
               grieta(960, 200, 520, abierta=True) +
               f'<g transform="translate(960,240)"><g class="fall">{kael}</g></g>' + esporas(91, 60, "spores") + "</g>")
    a.camara(1.0, 1.05); a.parallax(.4)
    a.to(".fall", "{y:620,rotation:200,duration:2.4,ease:'power2.in'}", 0.9, "{y:-120,rotation:-20,transformOrigin:'50% 50%'}")
    a.to(".fall", "{opacity:0,duration:.3}", 3.1)
    a.to(".lens", "{scaleX:1.25,duration:1.2,yoyo:true,repeat:3,transformOrigin:'50% 50%',ease:'sine.inOut'}", 0, "{scaleX:1}")
    return html


def esc10(e, a):
    kael = figura(960, 1010, 2.6, pose(), "kael", fill="#04121a", pecho=True, cls="kael", borde=C["cy"])
    html = svg(f'<g class="cam">{bosque(1010, luz=.6)}' + kael + esporas(101, 60, "spores") + "</g>")
    a.camara(1.0, 1.09); a.parallax(.3); a.esporas()
    t = a.linea(0) + 3.3
    a.dibujar(".kael .tline", t, 1.8)
    a.to(".cglow", "{opacity:1,scale:1.5,duration:.5,yoyo:true,repeat:9,transformOrigin:'50% 50%'}", t, "{opacity:.0,scale:1}")
    return html


def esc11(e, a):
    r = random.Random(11)
    torres = []
    x = -40
    while x < W:
        w = r.randint(70, 160)
        h = r.randint(260, 700)
        torres.append(f'<polygon points="{pts([(x, H), (x, H - h), (x + w / 2, H - h - r.randint(40, 140)), (x + w, H - h), (x + w, H)])}" fill="url(#gCity)" opacity="{r.uniform(.55, .95):.2f}" stroke="#ffffff" stroke-opacity=".5" stroke-width="2"/>')
        x += w + r.randint(-20, 30)
    html = svg(f'<g class="cam"><rect width="{W}" height="{H}" fill="#2a2e33"/><circle cx="1400" cy="300" r="700" fill="url(#gBackGrey)" opacity=".5"/>'
               f'<g class="far">{"".join(torres)}</g>' + esporas(111, 160, "grey", [C["ash"], C["ash2"], "#ffffff"]) + "</g>")
    a.camara(1.0, 1.05)
    a.to(".far", "{x:-60,duration:%s,ease:'none'}" % (e["dur"] + FADE), 0)
    a.to(".grey", "{y:260,x:-80,duration:%s,ease:'none'}" % (e["dur"] + FADE), 0)
    return html


def esc12(e, a):
    p = pose(elB=(70, -224), haB=(118, -246))
    kael = figura(1240, 960, 1.7, p, "kael", fill="#04121a", pecho=True, cls="kael", borde=C["ash2"])
    gota = f'<g class="drop" transform="translate(1440,560)"><circle r="7" fill="{C["blood"]}"/><circle r="26" fill="url(#gR)"/></g>'
    html = svg(f'<g class="cam"><g class="color">{bosque(1212, luz=.5)}</g>' +
               velido(560, 520, .9, "x1", cristal=True, anillos=False) + kael + gota + esporas(121, 60, "grey", [C["ash"], C["ash2"]]) + "</g>")
    html += texto_kael(e["lineas"][1]["texto"])
    a.camara(1.0, 1.05)
    a.set(".color", "{filter:'grayscale(.7) brightness(.8)'}")
    a.set(".kael .tline", "{strokeDasharray:'1 1.2',strokeDashoffset:0}")
    a.to(".drop", "{opacity:1,scale:1,duration:.6}", a.linea(0) + 3.0, "{opacity:0,scale:.2}")
    a.to(".grey", "{y:120,duration:%s,ease:'none'}" % (e["dur"] + FADE), 0)
    tk = a.linea(1)
    a.to(".say .w", "{opacity:1,y:0,duration:.5,stagger:.32,ease:'power2.out'}", tk, "{opacity:0,y:14}")
    a.to(".say", "{opacity:0,duration:.6}", tk + e["lineas"][1]["duracion"])
    return html


def esc13(e, a):
    impacto = (980, 470)
    gotas = "".join(f'<g class="d{k}" transform="translate({impacto[0] + dx},{impacto[1]})"><ellipse rx="7" ry="11" fill="{C["blood"]}"/><circle r="24" fill="url(#gR)"/></g>' for k, dx in enumerate([0, 26]))
    capa_gris = f'<g class="greyL">{bosque(1313, luz=.5)}{velido(960, 560, 1.1, "x1", cristal=True, anillos=False)}</g>'
    capa_color = f'<g class="colorL">{bosque(1313)}{velido(960, 560, 1.1, "v1")}</g>'
    html = (f'<div class="layer grey">{svg(capa_gris)}</div>'
            f'<div class="layer col">{svg(capa_color + esporas(131, 90, "spores"))}</div>'
            f'<div class="layer top">{svg(gotas)}</div>')
    a.set(".grey", "{filter:'grayscale(1) brightness(.8)'}")
    a.set(".col", "{clipPath:'circle(0px at 980px 470px)'}")
    t0 = a.linea(0)
    a.to(".d0", "{y:0,opacity:1,duration:.7,ease:'power2.in'}", t0 + 0.1, "{y:-500,opacity:1}")
    a.to(".d0", "{opacity:0,scale:2,duration:.4}", t0 + 0.8)
    a.to(".d1", "{y:0,opacity:1,duration:.7,ease:'power2.in'}", t0 + 1.0, "{y:-500,opacity:1}")
    a.to(".d1", "{opacity:0,scale:2,duration:.4}", t0 + 1.7)
    a.to(".col", "{clipPath:'circle(220px at 980px 470px)',duration:1.2,ease:'power2.out'}", t0 + 0.85)
    a.to(".col", "{clipPath:'circle(2300px at 980px 470px)',duration:3.2,ease:'power2.inOut'}", t0 + 2.1)
    a.to(".layer", "{scale:1.05,duration:%s,ease:'none'}" % (e["dur"] + FADE), 0, "{scale:1}")
    a.flotar(".v1", 12, 3.2, desde=t0 + 2.4); a.tentaculos(" .colorL .tent", desde=t0 + 2.4); a.cantar(" .v1", t0 + 2.8)
    return html


def esc14(e, a):
    html = svg(f'<g class="cam">{contraluz(960, 300, 950)}' + grieta(960, 300, 460, abierta=True) + copa_arbol(860) +
               esporas(141, 110, "grey", [C["ash"], C["ash2"]], rmax=5, area=(760, 120, 1160, 480)) + "</g>")
    a.camara(1.0, 1.06)
    a.to(".lens", "{scaleX:1.3,duration:1,yoyo:true,repeat:5,transformOrigin:'50% 50%'}", 0, "{scaleX:1}")
    a.to(".grey", "{y:420,scale:2.2,opacity:.95,duration:%s,ease:'power1.in',transformOrigin:'50%% 0%%'}" % (e["dur"] + FADE), 0, "{y:0,scale:1,opacity:.3}")
    return html


def esc15(e, a):
    html = svg(f'<g class="cam"><g class="color">{bosque(1515)}{velido(700, 380, .7, "v1")}</g>' +
               esporas(151, 260, "grey", [C["ash"], C["ash2"], "#ffffff"], rmax=4.5, area=(-200, -900, W + 200, H)) + "</g>")
    a.camara(1.0, 1.06); a.parallax(.8)
    a.to(".color", "{filter:'grayscale(1) brightness(.7)',duration:%s,ease:'sine.in'}" % (e["dur"] * .8), 0.6, "{filter:'grayscale(0) brightness(1)'}")
    a.to(".grey", "{y:900,x:-260,duration:%s,ease:'none'}" % (e["dur"] + FADE), 0)
    a.flotar(".v1", 10, 3.0); a.tentaculos()
    return html


def esc16(e, a):
    lira = figura(860, 960, 1.9, pose(), "lira", brazoA=False, viento=-12)
    kael = figura(1080, 960, 1.95, pose(), "kael", pecho=True, cls="kael")
    html = svg(f'<g class="cam">{contraluz(960, 260, 1000)}' + grieta(960, 240, 420, abierta=True) + copa_arbol(900) + lira + kael +
               esporas(161, 90, "grey", [C["ash"], C["ash2"]], area=(0, -400, W, 700)) + "</g>")
    a.camara(1.0, 1.07)
    a.set(".kael .tline", "{strokeDasharray:'1 1.2',strokeDashoffset:0}")
    n = int((e["dur"] - 1) / 0.9)
    a.to(".cglow", "{opacity:1,scale:1.9,duration:.18,yoyo:true,repeat:1,transformOrigin:'50% 50%'}", 1.0, "{opacity:.2,scale:1}")
    for k in range(1, n):
        a.to(".cglow", "{opacity:1,scale:1.9,duration:.18,yoyo:true,repeat:1,transformOrigin:'50% 50%'}", 1.0 + k * 0.9)
    a.to(".grey", "{y:420,duration:%s,ease:'none'}" % (e["dur"] + FADE), 0)
    return html


def esc17(e, a):
    lira = figura(860, 980, 2.1, pose(elB=(56, -196), haB=(48, -150)), "lira", brazoA=False, viento=-14)
    kael = figura(1062, 980, 2.1, pose(elA=(-52, -196), haA=(-48, -150)), "kael", pecho=True, cls="kael")
    html = svg(f'<g class="cam">{contraluz(960, 200, 1000)}' + grieta(960, 200, 420, abierta=True) + copa_arbol(930) + lira + kael + "</g>")
    html += texto_kael(e["lineas"][0]["texto"])
    a.camara(1.0, 1.05)
    a.set(".kael .tline", "{strokeDasharray:'1 1.2',strokeDashoffset:0}")
    tk = a.linea(0)
    a.to(".say .w", "{opacity:1,y:0,duration:.55,stagger:.34,ease:'power2.out'}", tk, "{opacity:0,y:14}")
    a.to(".say", "{opacity:0,duration:.6}", tk + e["lineas"][0]["duracion"])
    return html


def esc18(e, a):
    kael = figura(0, 0, 1.6, pose(knA=(-20, -60), ftA=(-30, 0), knB=(22, -74), ftB=(30, -12)), "kael", pecho=True, cls="kael")
    lira = figura(560, 980, 1.9, pose(), "lira", brazoA=False, viento=-24)
    r = random.Random(18)
    lineas = "".join(f'<path d="M0,-200 L{r.randint(-260, 260)},{r.randint(-620, -260)}" stroke="{C["map"]}" stroke-width="2" pathLength="1" stroke-dasharray="1 1.2" stroke-dashoffset="1.1" class="burst"/>' for _ in range(18))
    html = svg(f'<g class="cam">{contraluz(960, 300, 1100)}' + grieta(960, 300, 460, abierta=True) + copa_arbol(920) + lira +
               f'<g transform="translate(960,960)"><g class="walk">{kael}<g transform="scale(1.6)">{lineas}</g></g></g>' + "</g>")
    html += '<div class="flash white"></div>'
    t0 = a.linea(0)
    a.camara(1.0, 1.08)
    a.set(".kael .tline", "{strokeDasharray:'1 1.2',strokeDashoffset:0}")
    a.to(".walk", "{y:-480,scale:.55,duration:%s,ease:'sine.in'}" % (t0 + 3.2), 0, "{y:0,scale:1}")
    a.to(".fig.kael", "{opacity:0,duration:1.4}", t0 + 2.4)
    a.to(".burst", "{strokeDashoffset:0,duration:1.4,stagger:.04,ease:'power2.out'}", t0 + 2.2)
    a.to(".lens", "{scaleX:0,duration:1.2,ease:'power3.in',transformOrigin:'50% 50%'}", t0 + 3.8)
    a.to(".white", "{opacity:1,duration:1.4,ease:'power2.in'}", e["dur"] - 1.4, "{opacity:0}")
    return html


def esc19(e, a):
    fondo = f'<rect width="{W}" height="{H}" fill="url(#gDawn)"/>'
    html = svg(f'<g class="cam">{fondo}<g opacity=".85">{bosque(1919, luz=1.4)}</g>' +
               velido(520, 300, .8, "v1") + velido(1350, 230, .65, "v2", flip=True) + velido(980, 520, .5, "v3") +
               esporas(191, 140, "spores", rmax=4.5) + "</g>")
    html += '<div class="flash white"></div>'
    a.set(".white", "{opacity:1}")
    a.to(".white", "{opacity:0,duration:2.2,ease:'power2.out'}", 0)
    a.camara(1.08, 1.0); a.parallax(1.0); a.esporas(dy=-120)
    for v, d in [(".v1", .2), (".v2", .9), (".v3", 1.6)]:
        a.flotar(v, 14, 3.0, desde=d); a.cantar(" " + v, d + .5, periodo=2.0)
    a.tentaculos()
    return html


def esc20(e, a):
    lira = figura(980, 1660, 5.4, pose(), "lira", fill="#04131a", brazoA=False, viento=-10, borde=C["tq"])
    # corazón sobre el muñón (hombro A)
    hx, hy = 980 + (-30 - 4) * 5.4, 1660 + (-236 + 6) * 5.4
    corazon = (f'<g transform="translate({f(hx)},{f(hy)})"><g class="heart">'
               f'<circle r="70" fill="url(#gT)" class="hglow" opacity="0"/>'
               f'<path d="M0,22 C-34,-6 -30,-34 -12,-34 C-4,-34 0,-26 0,-20 C0,-26 4,-34 12,-34 C30,-34 34,-6 0,22 Z" stroke="{C["map"]}" stroke-width="3" fill="none" stroke-linejoin="round" pathLength="1" class="hline"/>'
               f'<path d="M0,22 L0,40 M-12,-34 L-22,-48 M12,-34 L24,-46" stroke="{C["map"]}" stroke-width="2" fill="none" pathLength="1" class="hline"/></g></g>')
    html = svg(f'<g class="cam">{bosque(2020, luz=.6)}<rect width="{W}" height="{H}" fill="#020a10" opacity=".35"/>' + lira + corazon +
               esporas(201, 60, "spores") + "</g>")
    html += '<div class="titulo fin"><span>EL MAPA</span><span>QUE RESPIRA</span></div>'
    t0 = a.linea(0) + a.e["lineas"][0]["duracion"]
    a.camara(1.0, 1.06); a.parallax(.3); a.esporas()
    a.dibujar(".hline", a.linea(0) + 2.5, 3.0)
    a.to(".hglow", "{opacity:.9,scale:1.6,duration:.22,yoyo:true,repeat:1,transformOrigin:'50% 50%'}", t0 + 1.6, "{opacity:0,scale:1}")
    a.to(".heart", "{scale:1.18,duration:.22,yoyo:true,repeat:1,transformOrigin:'50% 50%'}", t0 + 1.6)
    a.to(".titulo span", "{opacity:1,scale:1,y:0,duration:2.4,stagger:.5,ease:'power2.out'}", t0 + 3.4, "{opacity:0,scale:1.12,y:12}")
    a.to(".cam", "{opacity:.12,duration:2}", t0 + 3.0)
    return html


FUNCS = {i: globals()[f"esc{i}"] for i in range(21)}
CORTES_DUROS = {9, 19}  # entran sin fundido cruzado


def main():
    total = calcular_tiempos()
    escenas, js, audios = [], [], []
    for e in ESCENAS:
        n = e["esc"]
        a = Anim(e)
        inner = FUNCS[n](e, a)
        dur_clip = round(e["dur"] + (0 if n == 20 else FADE), 3)
        escenas.append(f'<div id="s{n}" class="clip scene" data-start="{e["start"]}" data-duration="{dur_clip}" data-track-index="{n % 2}" style="z-index:{n + 1}">{inner}</div>')
        if n != 0 and n not in CORTES_DUROS:
            js.append(f'tl.fromTo("#s{n}",{{opacity:0}},{{opacity:1,duration:{FADE},ease:"sine.inOut"}},{e["start"]});')
        js.extend(a.js)
        for k, ln in enumerate(l for l in e["lineas"] if l["tipo"] == "narrador"):
            audios.append(f'<audio id="vo{n}_{k}" src="{ln["archivo"]}" data-start="{round(e["start"] + ln["t"], 3)}" data-duration="{ln["duracion"]}" data-track-index="3" data-volume="1"></audio>')

    html = PLANTILLA.format(
        total=total, defs=DEFS, escenas="\n".join(escenas), audios="\n".join(audios), js="\n".join(js),
        **C,
    )
    (RAIZ / "index.html").write_text(html, encoding="utf-8")
    tiempos = [(e["esc"], e["start"], e["dur"]) for e in ESCENAS]
    (RAIZ / "voz/tiempos.json").write_text(json.dumps(tiempos), encoding="utf-8")
    m, s = divmod(total, 60)
    print(f"index.html: {len(ESCENAS)} escenas, duración {int(m)}:{s:04.1f}")


PLANTILLA = """<!doctype html>
<html lang="es" data-resolution="landscape">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=1920, height=1080" />
<script src="assets/js/gsap.min.js"></script>
<style>
@font-face {{ font-family: 'Cinzel'; src: url('assets/fonts/cinzel-latin-400-normal.woff2') format('woff2'); font-weight: 400; }}
@font-face {{ font-family: 'Cinzel'; src: url('assets/fonts/cinzel-latin-700-normal.woff2') format('woff2'); font-weight: 700; }}
@font-face {{ font-family: 'Cormorant'; src: url('assets/fonts/cormorant-garamond-latin-500-italic.woff2') format('woff2'); font-style: italic; }}
* {{ margin: 0; padding: 0; box-sizing: border-box; }}
html, body {{ width: 1920px; height: 1080px; overflow: hidden; background: {sky0}; }}
#root {{ position: relative; width: 1920px; height: 1080px; overflow: hidden; background: {sky0}; }}
.scene {{ position: absolute; inset: 0; overflow: hidden; background: {sky0}; }}
.art {{ position: absolute; inset: 0; width: 100%; height: 100%; }}
.cam {{ transform-origin: 960px 540px; transform-box: view-box; }}
.layer {{ position: absolute; inset: 0; transform-origin: 50% 50%; }}
.tline {{ stroke-dasharray: 1 1.2; stroke-dashoffset: 1.1; }}
.tglow, .cglow {{ opacity: 0; }}
.drop {{ opacity: 0; }}
.titulo {{ position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px;
  font-family: 'Cinzel', serif; font-weight: 700; color: #eafffb; font-size: 104px; letter-spacing: .32em;
  text-shadow: 0 0 28px rgba(62,242,208,.75), 0 0 80px rgba(155,92,255,.45); padding-left: .32em; }}
.titulo span {{ opacity: 0; display: block; }}
.titulo span + span {{ font-size: 64px; font-weight: 400; }}
.say {{ position: absolute; left: 0; right: 0; bottom: 150px; text-align: center; font-family: 'Cormorant', serif; font-style: italic;
  font-size: 62px; color: #f2fffd; text-shadow: 0 2px 18px rgba(0,0,0,.9), 0 0 30px rgba(62,242,208,.5); padding: 0 160px; }}
.say .w {{ display: inline-block; opacity: 0; }}
.flash {{ position: absolute; inset: 0; opacity: 0; pointer-events: none; }}
.flash.black {{ background: #000; }}
.flash.white {{ background: #f4fffd; }}
</style>
</head>
<body>
{defs}
<div id="root" data-composition-id="main" data-start="0" data-duration="{total}" data-width="1920" data-height="1080">
{escenas}
{audios}
</div>
<script>
window.__timelines = window.__timelines || {{}};
const tl = gsap.timeline({{ paused: true }});
{js}
window.__timelines["main"] = tl;
tl.seek(0);
</script>
</body>
</html>
"""

if __name__ == "__main__":
    main()
