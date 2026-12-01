"""Genera index.html (composición HyperFrames) a partir de voz/lineas.json.

- Los dibujos están en tools/arte.py.
- Los tiempos salen de la duración real de cada línea de voz.
- Escribe audio/eventos.json con los momentos sonoros (lo usa tools/sonido.py).

Uso: python3 tools/build.py
"""
import json, random, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from arte import (C, W, H, DEFS, f, circle, bosque, esporas, copos, bokeh, rayos, contraluz, copa_arbol,
                  hojas_colgantes, venas, velido, figura, pose, busto_lira, grieta, nave, ciudad)

RAIZ = Path(__file__).resolve().parent.parent
ESCENAS = json.loads((RAIZ / "voz/lineas.json").read_text(encoding="utf-8"))
FADE = 0.6
GAP = 0.3                    # silencio entre frases de una misma escena
PAUSA_MAX = 0.9              # "(pausa)" del guion, recortada
ENTRADA, COLA = 0.4, 0.5     # por defecto
EXTRA = {  # (entrada, cola)
    0: (0.8, 3.2), 4: (1.0, 0.6), 7: (0.4, 0.5), 8: (1.0, 1.6), 9: (0.6, 0.4),
    12: (0.4, 0.4), 13: (1.0, 0.8), 16: (0.4, 0.6), 17: (0.6, 0.4),
    18: (0.4, 1.6), 19: (0.8, 0.6), 20: (0.6, 5.2),
}
KAEL_DUR = {12: 2.8, 17: 4.2}
EVENTOS = []


def calcular_tiempos():
    t = 0.0
    for e in ESCENAS:
        entrada, cola = EXTRA.get(e["esc"], (ENTRADA, COLA))
        e["start"] = round(t, 3)
        rel = entrada
        for ln in e["lineas"]:
            if ln["tipo"] == "narrador":
                rel += min(ln.get("pausa_antes", 0), PAUSA_MAX)
                ln["t"] = round(rel, 3)
                rel += ln["duracion"] + GAP
            else:
                ln["t"] = round(rel, 3)
                ln["duracion"] = KAEL_DUR[e["esc"]]
                rel += ln["duracion"] + GAP
        e["dur"] = round(rel - GAP + cola, 3)
        t += e["dur"]
    return round(t, 3)


# ---------------------------------------------------------------- animación
def js(v):
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (int, float)):
        return repr(round(v, 3))
    return "'" + str(v) + "'"


def o(**k):
    return "{" + ",".join(f"{a}:{js(b)}" for a, b in k.items()) + "}"


class Anim:
    def __init__(self, esc):
        self.e = esc
        self.sel = f"#s{esc['esc']}"
        self.js = []
        self.D = esc["dur"] + FADE

    def t(self, rel):
        return round(self.e["start"] + rel, 3)

    def to(self, sel, vars_, rel, frm=None):
        s = f'"{self.sel} {sel}"' if sel else f'"{self.sel}"'
        if frm is not None:
            self.js.append(f"tl.fromTo({s},{frm},{vars_},{self.t(rel)});")
        else:
            self.js.append(f"tl.to({s},{vars_},{self.t(rel)});")

    def set(self, sel, vars_, rel=0):
        self.js.append(f'tl.set("{self.sel} {sel}",{vars_},{self.t(rel)});')

    def ev(self, nombre, rel, **datos):
        EVENTOS.append(dict(ev=nombre, t=self.t(rel), esc=self.e["esc"], **datos))

    def linea(self, i):
        return self.e["lineas"][i]["t"]

    def fin_linea(self, i):
        return self.e["lineas"][i]["t"] + self.e["lineas"][i]["duracion"]

    # patrones
    def camara(self, desde=1.0, hasta=1.05):
        self.to(".cam", o(scale=hasta, duration=self.D, ease="none", svgOrigin="960 540"), 0, o(scale=desde, svgOrigin="960 540"))

    def parallax(self, k=1.0):
        for capa, dx in ((".far", -25), (".mid", -50), (".near", -110), (".fore", -170), (".bokeh", -90)):
            self.to(capa, o(x=dx * k, duration=self.D, ease="none"), 0)

    def flotar(self, sel, amp=18, periodo=3.2, desde=0, hasta=None):
        hasta = self.D if hasta is None else hasta
        n = max(1, int((hasta - desde) / periodo))
        self.to(sel, o(y=-amp, duration=periodo, ease="sine.inOut", yoyo=True, repeat=n - 1), desde)

    def aletas(self, sel="", desde=0, hasta=None):
        hasta = self.D if hasta is None else hasta
        n = max(1, int((hasta - desde) / 2.2))
        self.to(f"{sel} .finF", o(rotation=9, duration=2.2, ease="sine.inOut", yoyo=True, repeat=n - 1, svgOrigin="40 15"), desde, o(rotation=-6, svgOrigin="40 15"))
        self.to(f"{sel} .finB", o(rotation=-7, duration=2.2, ease="sine.inOut", yoyo=True, repeat=n - 1, svgOrigin="0 20"), desde, o(rotation=5, svgOrigin="0 20"))

    def tentaculos(self, sel="", desde=0, hasta=None):
        hasta = self.D if hasta is None else hasta
        n = max(1, int((hasta - desde) / 2.6))
        self.to(f"{sel} .tent", o(skewX=7, duration=2.6, ease="sine.inOut", yoyo=True, repeat=n - 1, transformOrigin="50% 0%"), desde, o(skewX=-7))

    def vida(self, sel, desde=0, hasta=None, amp=16, periodo=3.2):
        """Vélido vivo: flota, mueve aletas y tentáculos."""
        self.flotar(sel, amp, periodo, desde, hasta)
        self.aletas(" " + sel, desde, hasta)
        self.tentaculos(" " + sel, desde, hasta)

    def cantar(self, sel="", desde=0.3, hasta=None, periodo=2.4, ev=True):
        hasta = self.D if hasta is None else hasta
        for k in range(3):
            ini = desde + k * periodo / 3
            n = max(1, int((hasta - ini) / periodo))
            self.to(f"{sel} .ring.r{k}", o(scale=4.2, opacity=0, duration=periodo, ease="sine.out", repeat=n - 1, transformOrigin="50% 50%"), ini, o(scale=.3, opacity=.95))
        if ev:
            self.ev("canto", desde)

    def esporas(self, sel=".spores", dy=-70):
        self.to(sel, o(y=dy, duration=self.D, ease="none"), 0)

    def dibujar(self, sel, rel, dur=1.6, stagger=0):
        self.to(sel, o(strokeDashoffset=0, duration=dur, ease="power2.inOut", stagger=stagger), rel, o(strokeDasharray="1 1.2", strokeDashoffset=1.1))

    def rayos(self, giro=6):
        self.to(".rays", o(rotation=giro, duration=self.D, ease="none", svgOrigin="0 0"), 0)

    def mostrar(self, sel, rel=0):
        self.set(sel, o(strokeDasharray="1 1.2", strokeDashoffset=0), rel)


def svg(contenido):
    return f'<svg class="art" viewBox="0 0 {W} {H}" preserveAspectRatio="xMidYMid slice">{contenido}</svg>'


def cam(contenido):
    return f'<g class="cam">{contenido}</g>'


def texto_kael(frase):
    return '<div class="say">' + "".join(f'<span class="w">{w}</span> ' for w in frase.split()) + "</div>"


def titulo(extra=""):
    return f'<div class="titulo {extra}"><span>EL MAPA</span><span>QUE RESPIRA</span></div>'


# ---------------------------------------------------------------- escenas
def esc0(e, a):
    p = pose(elA=(-92, -268), haA=(-152, -310), elB=(42, -182), haB=(48, -132))
    html = svg(cam(contraluz(1180, 380) + rayos(1180, 380, 0) + copa_arbol(820) + hojas_colgantes(0) +
                   figura(760, 830, 1.65, p, "lira", tatuaje=True, viento=-26)) + esporas(11, 50, "spores", [C["map"], C["tq"]]))
    html += titulo()
    a.camara(1.0, 1.06); a.esporas(); a.rayos()
    a.dibujar(".tline", 0.5, 2.4); a.ev("tatuaje", 0.5)
    a.to(".tglow", o(opacity=1, scale=1.6, duration=1.2, yoyo=True, repeat=5, transformOrigin="50% 50%"), 0.7, o(opacity=.3, scale=1))
    tt = a.fin_linea(0) + 0.3
    a.to(".titulo span", o(opacity=1, scale=1, y=0, duration=1.8, stagger=.4, ease="power2.out"), tt, o(opacity=0, scale=1.12, y=12))
    a.ev("titulo", tt)
    a.to(".titulo", o(opacity=0, duration=.6), e["dur"] - 0.3)
    return html


def esc1(e, a):
    html = svg(cam(bosque(101, modo="arriba") + velido(520, 300, .8, "v1") + velido(1420, 190, .5, "v2", flip=True, seed=9) +
                   esporas(12, 90, "spores")))
    a.camara(); a.parallax(1.2); a.esporas()
    a.to(".v1", o(x=320, duration=a.D, ease="none"), 0)
    a.to(".v2", o(x=-220, duration=a.D, ease="none"), 0)
    a.vida(".v1"); a.vida(".v2", amp=12, periodo=2.8)
    a.cantar(" .v1", 1.0); a.cantar(" .v2", 3.2)
    return html


def esc2(e, a):
    pod = f'''<g transform="translate(1190,600)"><ellipse cx="0" cy="0" rx="70" ry="44" fill="#0d2a2e" stroke="{C["tq"]}" stroke-width="2"/>
<path d="M-66,-10 C-50,-80 50,-80 66,-10" fill="#0d2a2e" stroke="{C["tq"]}" stroke-width="2" transform="rotate(-38,-66,-10)"/>
<ellipse cx="0" cy="0" rx="46" ry="24" fill="url(#gW)" opacity=".55" class="podglow"/></g>'''
    html = svg(cam(bosque(202, luz=.8, modo="rama") + nave() + pod + velido(1520, 170, .6, "v1", flip=True, seed=3) + esporas(21, 70, "spores")))
    a.camara(1.02, 1.09); a.parallax(.6); a.esporas()
    a.to(".v1", o(x=-200, y=230, duration=e["dur"] * .9, ease="sine.inOut"), 0.4)
    a.aletas(" .v1"); a.tentaculos(" .v1"); a.cantar(" .v1", 3.0)
    a.to(".podglow", o(opacity=.9, duration=1.6, yoyo=True, repeat=int(e["dur"] / 1.6)), 0, o(opacity=.3))
    return html


def esc3(e, a):
    p = pose(elA=(-48, -288), haA=(-56, -338), elB=(52, -290), haB=(48, -340),
             knA=(-46, -96), ftA=(-80, -44), knB=(30, -64), ftB=(58, -10))
    fig = figura(0, 0, 1.6, p, "lira", fill="#06191c", tatuaje=True, viento=30, borde=C["tq"])
    ramas = (f'<path d="M-60,900 C500,850 900,910 1500,830" stroke="{C["near"]}" stroke-width="40" fill="none" stroke-linecap="round"/>'
             f'<path d="M-60,884 C500,834 900,894 1500,814" stroke="#1a5552" stroke-width="4" fill="none"/>'
             f'<path d="M900,420 C1200,380 1500,430 1980,360" stroke="{C["near"]}" stroke-width="30" fill="none"/>')
    html = svg(cam(bosque(303, helechos=False) + ramas + velido(1250, 300, .9, "v1", flip=True, seed=4) +
                   f'<g transform="translate(820,820)"><g class="jump">{fig}</g></g>' + esporas(31, 80, "spores")))
    a.camara(); a.parallax(1.4); a.esporas()
    a.to(".jump", o(x=280, y=-200, duration=2.6, ease="sine.inOut", yoyo=True, repeat=max(0, int(e["dur"] / 2.6) - 1)), 0.3)
    a.vida(".v1"); a.cantar(" .v1", 0.6)
    a.dibujar(".tline", a.linea(0) + 4.0, 2.0); a.ev("tatuaje", a.linea(0) + 4.0)
    return html


def esc4(e, a):
    vena, esq = venas(44, [(-20, 1010, -.7), (1940, 980, -2.45), (980, -20, 1.6), (1300, 1100, -1.9)], prof=4, largo=130)
    html = svg(cam(f'<g class="color">{bosque(404)}{velido(980, 360, .8, "v1", seed=6)}</g>' +
                   f'<g class="ash">{vena}{esq}</g>' + esporas(41, 90, "spores") + copos(42, 110, "flakes")))
    l0, l1 = a.linea(0), a.linea(1)
    a.camara(); a.parallax(.5)
    a.vida(".v1", hasta=l0); a.cantar(" .v1", 0.1, hasta=l0 - .4, ev=False)
    a.ev("corte_musica", l0 - 0.35)
    a.set(".flakes", o(opacity=0))
    a.to(".color", o(filter="grayscale(1) brightness(.72)", duration=e["dur"] - l1, ease="power1.in"), l1 + 0.8, o(filter="grayscale(0) brightness(1)"))
    a.dibujar(".vein", l1 + 1.0, 2.2, stagger=.012); a.ev("ceniza", l1 + 1.0)
    a.to(".shard", o(opacity=1, scale=1, duration=.5, stagger=.01, transformOrigin="50% 50%"), l1 + 2.6, o(opacity=0, scale=0))
    a.to(".spores", o(opacity=0, duration=2.5), l1 + 1)
    a.to(".flakes", o(opacity=1, y=200, duration=e["dur"] - l1, ease="none"), l1 + 1.2)
    return html


def esc5(e, a):
    html = svg(cam(contraluz(960, 420) + rayos(960, 420, 5) + copa_arbol(860, seed=5) + hojas_colgantes(5) +
                   f'<g class="pair">{velido(690, 470, .95, "va", seed=1)}{velido(1250, 500, .85, "vb", flip=True, seed=2)}</g>' +
                   f'<g class="crys" opacity="0">{velido(690, 470, .95, "xa", cristal=True, anillos=False, seed=1)}{velido(1250, 500, .85, "xb", cristal=True, flip=True, anillos=False, seed=2)}</g>' +
                   copos(51, 50, "flakes")))
    a.camara(1.0, 1.04); a.rayos(3)
    a.vida(".va", hasta=3.4, amp=10, periodo=3.4); a.vida(".vb", hasta=3.4, amp=8, periodo=3.2)
    a.cantar(" .va", 0.2, hasta=2.6, periodo=2.6, ev=False); a.cantar(" .vb", 1.0, hasta=3.6, periodo=2.6, ev=False)
    a.to(".crys", o(opacity=1, duration=e["dur"] * .55, ease="sine.inOut"), 1.2)
    a.to(".pair", o(opacity=0, duration=e["dur"] * .55, ease="sine.inOut"), 1.6)
    a.ev("cristal", 1.2)
    a.to(".flakes", o(y=120, duration=a.D, ease="none"), 0)
    return html


def esc6(e, a):
    p = pose(elA=(-84, -224), haA=(-136, -236))
    lira = figura(1250, 900, 1.6, p, "lira", fill="#05171a", tatuaje=True, viento=-10, cls="lira", borde=C["tq"])
    hx, hy = 1250 - 136 * 1.6, 900 - 236 * 1.6
    d = f"M{f(hx)},{f(hy)} C{f(hx - 60)},{f(hy - 100)} {f(hx + 90)},{f(hy - 190)} {f(hx + 10)},{f(hy - 290)} C{f(hx - 70)},{f(hy - 390)} {f(hx + 60)},{f(hy - 460)} {f(hx + 20)},-40"
    ruta = (f'<path class="route" d="{d}" stroke="{C["tq"]}" stroke-width="18" opacity=".35" fill="none" stroke-linecap="round" pathLength="1"/>'
            f'<path class="route" d="{d}" stroke="{C["map"]}" stroke-width="4" fill="none" stroke-linecap="round" pathLength="1"/>')
    html = svg(cam(bosque(606, luz=.7) + velido(380, 440, 1.25, "v1", seed=8) + lira + ruta + esporas(61, 60, "spores")))
    a.camara(1.0, 1.06); a.parallax(.4); a.esporas()
    a.vida(".v1", amp=10, periodo=3.6); a.cantar(" .v1", 0.5, hasta=4)
    a.to(".v1", o(x=330, duration=3.2, ease="sine.inOut"), 0.4)
    a.dibujar(".lira .tline", 2.6, 1.2); a.ev("tatuaje", 2.6)
    a.to(".lira .tglow", o(opacity=1, scale=2.4, duration=.6, yoyo=True, repeat=5, transformOrigin="50% 50%"), 3.2, o(opacity=.4, scale=1))
    tr = a.linea(0) + 4.0
    a.dibujar(".route", tr, 4.0); a.ev("ruta", tr)
    return html


def esc7(e, a):
    lira = figura(960, 830, .75, pose(), "lira", viento=14)
    html = svg(cam(contraluz(960, 260, 900) + rayos(960, 260, 7) + grieta(960, 260, 380) + copa_arbol(840, seed=7) + hojas_colgantes(7) + lira +
                   esporas(71, 40, "spores", [C["map"], C["tq"]], area=(0, 0, W, 800))))
    a.camara(1.0, 1.08); a.esporas(); a.rayos(4)
    a.to(".rift", o(opacity=.55, duration=.9, yoyo=True, repeat=int(e["dur"] / .9), ease="sine.inOut"), 0, o(opacity=1))
    a.ev("grieta", 0)
    return html


def esc8(e, a):
    p = pose(elA=(-90, -240), haA=(-150, -250), elB=(48, -300), haB=(40, -360))
    lira = figura(960, 900, 1.9, p, "lira", tatuaje=True, cuchillo=True, viento=20, cls="lira")
    html = svg(cam(contraluz(960, 240, 1000) + rayos(960, 240, 8) + grieta(960, 200, 300) + copa_arbol(880, seed=8) + lira))
    html += '<div class="flash black"></div><div class="flash white"></div>'
    a.camara(1.0, 1.1); a.rayos(5)
    a.mostrar(".lira .tline")
    a.to(".lira .knife", o(opacity=1, duration=.4), 0.3, o(opacity=.2))
    a.ev("tension", 0.2)
    corte = a.fin_linea(0) + 0.2
    a.to(".black", o(opacity=1, duration=.06), corte, o(opacity=0))
    a.ev("corte", corte)
    a.set(".lira", o(opacity=0), corte + 0.3)
    a.set(".black", o(opacity=0), corte + 0.75)
    a.to(".white", o(opacity=1, duration=.1), corte + 0.7, o(opacity=0))
    a.ev("vidrio", corte + 0.7)
    a.to(".white", o(opacity=0, duration=1.4, ease="power2.out"), corte + 0.85)
    a.to(".rift .lens", o(opacity=1, scaleX=3, duration=1.6, transformOrigin="50% 50%", ease="power3.out"), corte + 0.8, o(opacity=0, scaleX=.1))
    a.ev("apertura", corte + 0.8)
    return html


def esc9(e, a):
    p = pose(elA=(-70, -280), haA=(-110, -320), elB=(70, -290), haB=(116, -318), knA=(-40, -70), ftA=(-60, -10), knB=(26, -60), ftB=(70, -30))
    kael = figura(0, 0, 1.0, p, "kael", fill="#071a20", borde=C["cy"])
    html = svg(cam(bosque(909, luz=.6, modo="arriba") + f'<rect width="{W}" height="{H}" fill="#5fd4ff" opacity=".07"/>' +
                   grieta(960, 190, 480, abierta=True) + f'<g transform="translate(960,240)"><g class="fall">{kael}</g></g>' + esporas(91, 60, "spores")))
    a.camara(1.0, 1.05); a.parallax(.4)
    a.to(".fall", o(y=640, rotation=200, duration=2.2, ease="power2.in"), 0.6, o(y=-120, rotation=-20, transformOrigin="50% 50%"))
    a.ev("caida", 0.6)
    a.to(".fall", o(opacity=0, duration=.25), 2.6)
    a.to(".lens", o(scaleX=1.25, duration=1.0, yoyo=True, repeat=3, transformOrigin="50% 50%", ease="sine.inOut"), 0, o(scaleX=1))
    return html


def esc10(e, a):
    kael = figura(960, 1010, 2.6, pose(), "kael", fill="#04121a", pecho=True, cls="kael", borde=C["cy"])
    html = svg(cam(bosque(1010, luz=.6, helechos=False) + bokeh(1010, 8, "bokeh back") + kael + esporas(101, 60, "spores") + bokeh(1011, 6)))
    a.camara(1.0, 1.09); a.parallax(.3); a.esporas()
    t = a.linea(0) + 3.0
    a.dibujar(".kael .tline", t, 1.8); a.ev("tatuaje", t)
    a.to(".cglow", o(opacity=1, scale=1.5, duration=.5, yoyo=True, repeat=9, transformOrigin="50% 50%"), t, o(opacity=0, scale=1))
    return html


def esc11(e, a):
    html = svg(cam(f'<rect width="{W}" height="{H}" fill="#2a2e33"/><circle cx="1400" cy="300" r="760" fill="url(#gBackGrey)" opacity=".55"/>'
                   f'<g class="far">{ciudad()}</g>' + velido(560, 330, .5, "x1", cristal=True, anillos=False) + copos(111, 220, "flakes", tam=(2, 8))))
    a.camara(1.0, 1.05)
    a.to(".far", o(x=-60, duration=a.D, ease="none"), 0)
    a.to(".flakes", o(y=260, x=-80, duration=a.D, ease="none"), 0)
    a.ev("cristal", 0.2)
    return html


def esc12(e, a):
    p = pose(elB=(70, -224), haB=(118, -246))
    kael = figura(1240, 960, 1.7, p, "kael", fill="#04121a", pecho=True, cls="kael", borde=C["ash2"])
    gota = f'<g class="drop" transform="translate({1240 + 126 * 1.7:.0f},{960 - 250 * 1.7:.0f})"><circle r="7" fill="{C["blood"]}"/><circle r="26" fill="url(#gR)"/></g>'
    html = svg(cam(f'<g class="color">{bosque(1212, luz=.5)}</g>' + velido(560, 500, .9, "x1", cristal=True, anillos=False) + kael + gota + copos(121, 70, "flakes")))
    html += texto_kael(e["lineas"][1]["texto"])
    a.camara(1.0, 1.05)
    a.set(".color", o(filter="grayscale(.75) brightness(.8)"))
    a.mostrar(".kael .tline")
    tg = a.fin_linea(0) - 1.2
    a.to(".drop", o(opacity=1, scale=1, duration=.5), tg, o(opacity=0, scale=.2)); a.ev("gota", tg)
    a.to(".flakes", o(y=120, duration=a.D, ease="none"), 0)
    tk = a.linea(1)
    a.to(".say .w", o(opacity=1, y=0, duration=.45, stagger=.28, ease="power2.out"), tk, o(opacity=0, y=14))
    a.to(".say", o(opacity=0, duration=.5), tk + e["lineas"][1]["duracion"])
    return html


def esc13(e, a):
    ix, iy = 980, 440
    gotas = "".join(f'<g class="d{k}" transform="translate({ix + dx},{iy})"><ellipse rx="7" ry="11" fill="{C["blood"]}"/><circle r="24" fill="url(#gR)"/></g>' for k, dx in enumerate([0, 26]))
    capa_gris = f'{bosque(1313, luz=.5)}{velido(960, 560, 1.1, "x1", cristal=True, anillos=False, seed=13)}'
    capa_color = f'<g class="colorL">{bosque(1313)}{velido(960, 560, 1.1, "v1", seed=13)}</g>'
    html = (f'<div class="layer grey">{svg(capa_gris)}</div>'
            f'<div class="layer col">{svg(capa_color + esporas(131, 90, "spores"))}</div>'
            f'<div class="layer top">{svg(gotas)}</div>')
    a.set(".grey", o(filter="grayscale(1) brightness(.8)"))
    a.set(".col", o(clipPath=f"circle(0px at {ix}px {iy}px)"))
    t0 = a.linea(0)
    for k, d in enumerate((0.1, 1.0)):
        a.to(f".d{k}", o(y=0, opacity=1, duration=.7, ease="power2.in"), t0 + d, o(y=-500, opacity=1))
        a.to(f".d{k}", o(opacity=0, scale=2, duration=.4), t0 + d + .7)
        a.ev("gota", t0 + d + .7)
    a.to(".col", o(clipPath=f"circle(220px at {ix}px {iy}px)", duration=1.2, ease="power2.out"), t0 + 0.85)
    a.to(".col", o(clipPath=f"circle(2300px at {ix}px {iy}px)", duration=3.0, ease="power2.inOut"), t0 + 2.1)
    a.ev("color", t0 + 0.85)
    a.to(".layer", o(scale=1.05, duration=a.D, ease="none"), 0, o(scale=1))
    a.vida(".v1", desde=t0 + 2.2, amp=12, periodo=3.0); a.cantar(" .v1", t0 + 2.6)
    return html


def esc14(e, a):
    html = svg(cam(contraluz(960, 300, 950) + rayos(960, 300, 14) + grieta(960, 300, 460, abierta=True) + copa_arbol(860, seed=14) + hojas_colgantes(14) +
                   copos(141, 140, "flakes", area=(760, 100, 1160, 500), tam=(3, 10))))
    a.camara(1.0, 1.06); a.rayos(-4)
    a.to(".lens", o(scaleX=1.3, duration=1, yoyo=True, repeat=5, transformOrigin="50% 50%"), 0, o(scaleX=1))
    a.to(".flakes", o(y=440, scale=2.4, opacity=.95, duration=a.D, ease="power1.in", transformOrigin="50% 0%"), 0, o(y=0, scale=1, opacity=.3))
    a.ev("amenaza", 0)
    return html


def esc15(e, a):
    vena, esq = venas(1515, [(-20, 700, -.3), (1940, 600, 3.3), (700, -20, 1.4), (1500, -20, 1.9)], prof=4, largo=140)
    html = svg(cam(f'<g class="color">{bosque(1515)}{velido(700, 380, .7, "v1", seed=15)}</g>' + f'<g class="ash">{vena}{esq}</g>' +
                   copos(151, 320, "flakes", area=(-200, -900, W + 200, H), tam=(3, 10))))
    a.camara(1.0, 1.06); a.parallax(.8)
    a.to(".color", o(filter="grayscale(1) brightness(.68)", duration=e["dur"] * .8, ease="sine.in"), 0.4, o(filter="grayscale(0) brightness(1)"))
    a.dibujar(".vein", 0.6, 2.0, stagger=.008)
    a.to(".shard", o(opacity=1, scale=1, duration=.4, stagger=.008, transformOrigin="50% 50%"), 2.0, o(opacity=0, scale=0))
    a.to(".flakes", o(y=900, x=-260, duration=a.D, ease="none"), 0)
    a.vida(".v1", amp=10, periodo=3.0)
    a.ev("tormenta", 0)
    return html


def esc16(e, a):
    lira = figura(860, 960, 1.9, pose(), "lira", brazoA=False, viento=-12)
    kael = figura(1080, 960, 1.95, pose(), "kael", pecho=True, cls="kael")
    html = svg(cam(contraluz(960, 260, 1000) + rayos(960, 260, 16) + grieta(960, 240, 420, abierta=True) + copa_arbol(900, seed=16) + lira + kael +
                   copos(161, 110, "flakes", area=(0, -400, W, 700))))
    a.camara(1.0, 1.07); a.rayos(3)
    a.mostrar(".kael .tline")
    n = int((e["dur"] - 1) / 0.9)
    for k in range(n):
        tk = 0.8 + k * 0.9
        a.to(".cglow", o(opacity=1, scale=1.9, duration=.18, yoyo=True, repeat=1, transformOrigin="50% 50%"), tk, o(opacity=.2, scale=1) if k == 0 else None)
        a.ev("latido", tk, fuerte=k % 2 == 0)
    a.to(".flakes", o(y=420, duration=a.D, ease="none"), 0)
    return html


def esc17(e, a):
    lira = figura(860, 980, 2.1, pose(elB=(54, -196), haB=(48, -150)), "lira", brazoA=False, viento=-14)
    kael = figura(1062, 980, 2.1, pose(elA=(-50, -196), haA=(-48, -150)), "kael", pecho=True, cls="kael")
    html = svg(cam(contraluz(960, 200, 1000) + rayos(960, 200, 17) + grieta(960, 200, 420, abierta=True) + copa_arbol(930, seed=17) + lira + kael))
    html += texto_kael(e["lineas"][0]["texto"])
    a.camara(1.0, 1.05); a.rayos(2)
    a.mostrar(".kael .tline")
    tk = a.linea(0)
    a.to(".say .w", o(opacity=1, y=0, duration=.5, stagger=.3, ease="power2.out"), tk, o(opacity=0, y=14))
    a.to(".say", o(opacity=0, duration=.5), tk + e["lineas"][0]["duracion"])
    return html


def esc18(e, a):
    kael = figura(0, 0, 1.6, pose(knA=(-20, -60), ftA=(-30, 0), knB=(22, -74), ftB=(30, -12)), "kael", pecho=True, cls="kael")
    lira = figura(560, 980, 1.9, pose(), "lira", brazoA=False, viento=-24)
    r = random.Random(18)
    lineas = "".join(f'<path d="M0,-200 L{r.randint(-260, 260)},{r.randint(-620, -260)}" stroke="{C["map"]}" stroke-width="2" pathLength="1" class="burst"/>' for _ in range(18))
    html = svg(cam(contraluz(960, 300, 1100) + rayos(960, 300, 18) + grieta(960, 300, 460, abierta=True) + copa_arbol(920, seed=18) + lira +
                   f'<g transform="translate(960,960)"><g class="walk">{kael}<g transform="scale(1.6)">{lineas}</g></g></g>'))
    html += '<div class="flash white"></div>'
    t0 = a.linea(0)
    a.camara(1.0, 1.08); a.rayos(8)
    a.mostrar(".kael .tline")
    a.to(".walk", o(y=-480, scale=.55, duration=t0 + 3.0, ease="sine.in"), 0, o(y=0, scale=1))
    a.ev("ascenso", 0)
    a.to(".fig.kael", o(opacity=0, duration=1.3), t0 + 2.2)
    a.dibujar(".burst", t0 + 2.0, 1.3, stagger=.04); a.ev("estallido", t0 + 2.0)
    a.to(".lens", o(scaleX=0, duration=1.1, ease="power3.in", transformOrigin="50% 50%"), t0 + 3.5)
    a.to(".white", o(opacity=1, duration=1.3, ease="power2.in"), e["dur"] - 1.3, o(opacity=0))
    a.ev("blanco", e["dur"] - 1.3)
    return html


def esc19(e, a):
    html = svg(cam(f'<rect width="{W}" height="{H}" fill="url(#gDawn)"/>' + '<g opacity=".5">' + rayos(960, 1200, 19, n=18) + "</g>" +
                   f'<g opacity=".88">{bosque(1919, luz=1.4, modo="arriba", cielo=False)}</g>' +
                   velido(520, 300, .8, "v1", seed=21) + velido(1350, 230, .65, "v2", flip=True, seed=22) + velido(980, 560, .5, "v3", seed=23) +
                   esporas(191, 140, "spores", rmax=4.5)))
    html += '<div class="flash white"></div>'
    a.set(".white", o(opacity=1))
    a.to(".white", o(opacity=0, duration=2.0, ease="power2.out"), 0)
    a.camara(1.08, 1.0); a.parallax(1.0); a.esporas(dy=-120); a.rayos(4)
    a.ev("amanecer", 0)
    for v, d in ((".v1", .2), (".v2", .9), (".v3", 1.6)):
        a.vida(v, desde=d, amp=14, periodo=3.0); a.cantar(" " + v, d + .5, periodo=2.0)
    return html


def esc20(e, a):
    hx, hy = 958, 618
    corazon = (f'<g transform="translate({hx},{hy}) scale(1.7)"><g class="heart">'
               f'<circle r="70" fill="url(#gT)" class="hglow" opacity="0"/>'
               f'<path d="M0,22 C-34,-6 -30,-34 -12,-34 C-4,-34 0,-26 0,-20 C0,-26 4,-34 12,-34 C30,-34 34,-6 0,22 Z" stroke="{C["map"]}" stroke-width="3" fill="none" stroke-linejoin="round" pathLength="1" class="hline"/>'
               f'<path d="M0,22 L0,40 M-12,-34 L-22,-48 M12,-34 L24,-46 M-26,-12 L-40,-14 M26,-12 L40,-14" stroke="{C["map"]}" stroke-width="2" fill="none" pathLength="1" class="hline"/></g></g>')
    html = svg(cam(bosque(2020, luz=.6, helechos=False) + f'<rect width="{W}" height="{H}" fill="#020a10" opacity=".35"/>' + bokeh(2020, 7, "bokeh back") +
                   busto_lira() + corazon + esporas(201, 60, "spores")))
    html += titulo("fin")
    t0 = a.fin_linea(0)
    a.camara(1.0, 1.06); a.parallax(.3); a.esporas()
    a.dibujar(".hline", a.linea(0) + 2.5, 3.0); a.ev("tatuaje", a.linea(0) + 2.5)
    a.to(".hglow", o(opacity=.9, scale=1.6, duration=.22, yoyo=True, repeat=1, transformOrigin="50% 50%"), t0 + 0.6, o(opacity=0, scale=1))
    a.to(".heart", o(scale=1.18, duration=.22, yoyo=True, repeat=1, transformOrigin="50% 50%"), t0 + 0.6)
    a.ev("latido", t0 + 0.6, fuerte=True)
    a.to(".cam", o(opacity=.12, duration=1.6), t0 + 1.8)
    a.to(".titulo span", o(opacity=1, scale=1, y=0, duration=2.0, stagger=.4, ease="power2.out"), t0 + 2.0, o(opacity=0, scale=1.12, y=12))
    a.ev("titulo", t0 + 2.0)
    return html


FUNCS = {i: globals()[f"esc{i}"] for i in range(21)}
CORTES_DUROS = {9, 19}


def main():
    total = calcular_tiempos()
    escenas, codigo, audios = [], [], []
    for e in ESCENAS:
        n = e["esc"]
        a = Anim(e)
        inner = FUNCS[n](e, a)
        dur_clip = round(e["dur"] + (0 if n == 20 else FADE), 3)
        escenas.append(f'<div id="s{n}" class="clip scene" data-start="{e["start"]}" data-duration="{dur_clip}" data-track-index="{n % 2}" style="z-index:{n + 1}">{inner}</div>')
        if n != 0 and n not in CORTES_DUROS:
            codigo.append(f'tl.fromTo("#s{n}",{{opacity:0}},{{opacity:1,duration:{FADE},ease:"sine.inOut"}},{e["start"]});')
        codigo.extend(x.replace(",None)", ")") for x in a.js)
        for k, ln in enumerate(l for l in e["lineas"] if l["tipo"] == "narrador"):
            audios.append(f'<audio id="vo{n}_{k}" src="{ln["archivo"]}" data-start="{round(e["start"] + ln["t"], 3)}" data-duration="{ln["duracion"]}" data-track-index="3" data-volume="1"></audio>')
    audios.append(f'<audio id="banda" src="audio/banda.wav" data-start="0" data-duration="{total}" data-track-index="4" data-volume="1"></audio>')

    html = PLANTILLA.format(total=total, defs=DEFS, escenas="\n".join(escenas), audios="\n".join(audios), js="\n".join(codigo), **C)
    (RAIZ / "index.html").write_text(html, encoding="utf-8")
    (RAIZ / "audio").mkdir(exist_ok=True)
    voz = [dict(t=round(e["start"] + ln["t"], 3), d=ln["duracion"]) for e in ESCENAS for ln in e["lineas"] if ln["tipo"] == "narrador"]
    escenas_t = [dict(esc=e["esc"], start=e["start"], dur=e["dur"]) for e in ESCENAS]
    (RAIZ / "audio/eventos.json").write_text(json.dumps(dict(total=total, escenas=escenas_t, voz=voz, eventos=EVENTOS), indent=1), encoding="utf-8")
    (RAIZ / "voz/tiempos.json").write_text(json.dumps([(e["esc"], e["start"], e["dur"]) for e in ESCENAS]), encoding="utf-8")
    m, s = divmod(total, 60)
    print(f"index.html: {len(ESCENAS)} escenas, duración {int(m)}:{s:04.1f}, {len(EVENTOS)} eventos de sonido")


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
.layer {{ position: absolute; inset: 0; transform-origin: 50% 50%; }}
.tline, .vein, .burst, .route, .hline {{ stroke-dasharray: 1 1.2; stroke-dashoffset: 1.1; }}
.tglow, .cglow, .drop, .shard {{ opacity: 0; }}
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
