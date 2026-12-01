"""Piezas de dibujo SVG para El mapa que respira.

Todo es determinista: la aleatoriedad usa random.Random(semilla).
Coordenadas de pantalla 1920x1080. Las figuras humanas usan unidades propias
(pies en y=0, altura ~300) y se colocan con translate/scale.
"""
import math, random

W, H = 1920, 1080

C = dict(
    sky0="#030914", sky1="#0a2230", far="#0b2a2e", near="#06161a",
    tq="#3ef2d0", cy="#5fd4ff", vi="#9b5cff", mg="#e36bff", map="#c8fff6",
    ash="#8a8f96", ash2="#c9ccd1", crys="#e4edf3", blood="#ff3b4f", sil="#020408",
)


# ---------------------------------------------------------------- utilidades
def f(x):
    return f"{x:.1f}".rstrip("0").rstrip(".")


def pts(p):
    return " ".join(f"{f(x)},{f(y)}" for x, y in p)


def circle(x, y, r, fill, op=1, extra=""):
    return f'<circle cx="{f(x)}" cy="{f(y)}" r="{f(r)}" fill="{fill}" opacity="{op}" {extra}/>'


def lerp(a, b, t):
    return a + (b - a) * t


def quad(p0, p1, p2, t):
    return ((1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * p1[0] + t * t * p2[0],
            (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * p1[1] + t * t * p2[1])


DEFS = f"""
<svg width="0" height="0" style="position:absolute"><defs>
 <linearGradient id="gSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{C['sky0']}"/><stop offset="1" stop-color="{C['sky1']}"/></linearGradient>
 <linearGradient id="gFar" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#0f383c"/><stop offset=".45" stop-color="{C['far']}"/><stop offset="1" stop-color="#061719"/></linearGradient>
 <linearGradient id="gNear" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#0c2a2e"/><stop offset=".55" stop-color="{C['near']}"/><stop offset="1" stop-color="#020809"/></linearGradient>
 <linearGradient id="gFog" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{C['tq']}" stop-opacity="0"/><stop offset=".6" stop-color="#2a8f8a" stop-opacity=".22"/><stop offset="1" stop-color="#0a2a30" stop-opacity=".5"/></linearGradient>
 <linearGradient id="gRay" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ffffff" stop-opacity=".22"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></linearGradient>
 <radialGradient id="gT"><stop offset="0" stop-color="{C['tq']}" stop-opacity=".9"/><stop offset="1" stop-color="{C['tq']}" stop-opacity="0"/></radialGradient>
 <radialGradient id="gC"><stop offset="0" stop-color="{C['cy']}" stop-opacity=".9"/><stop offset="1" stop-color="{C['cy']}" stop-opacity="0"/></radialGradient>
 <radialGradient id="gV"><stop offset="0" stop-color="{C['vi']}" stop-opacity=".85"/><stop offset="1" stop-color="{C['vi']}" stop-opacity="0"/></radialGradient>
 <radialGradient id="gM"><stop offset="0" stop-color="{C['mg']}" stop-opacity=".8"/><stop offset="1" stop-color="{C['mg']}" stop-opacity="0"/></radialGradient>
 <radialGradient id="gW"><stop offset="0" stop-color="#ffffff" stop-opacity="1"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient>
 <radialGradient id="gR"><stop offset="0" stop-color="{C['blood']}" stop-opacity=".9"/><stop offset="1" stop-color="{C['blood']}" stop-opacity="0"/></radialGradient>
 <radialGradient id="gA"><stop offset="0" stop-color="{C['ash2']}" stop-opacity=".9"/><stop offset="1" stop-color="{C['ash']}" stop-opacity="0"/></radialGradient>
 <linearGradient id="gVelB" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="{C['vi']}" stop-opacity=".45"/><stop offset=".55" stop-color="{C['tq']}" stop-opacity=".42"/><stop offset="1" stop-color="{C['cy']}" stop-opacity=".7"/></linearGradient>
 <linearGradient id="gVelBX" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="{C['ash']}" stop-opacity=".35"/><stop offset="1" stop-color="#ffffff" stop-opacity=".5"/></linearGradient>
 <radialGradient id="gDome" cx=".5" cy=".2" r=".9"><stop offset="0" stop-color="#ffffff" stop-opacity=".45"/><stop offset=".5" stop-color="{C['cy']}" stop-opacity=".18"/><stop offset="1" stop-color="{C['vi']}" stop-opacity=".08"/></radialGradient>
 <radialGradient id="gDomeX" cx=".5" cy=".2" r=".9"><stop offset="0" stop-color="#ffffff" stop-opacity=".5"/><stop offset="1" stop-color="{C['ash']}" stop-opacity=".12"/></radialGradient>
 <linearGradient id="gFin" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{C['cy']}" stop-opacity=".45"/><stop offset="1" stop-color="{C['vi']}" stop-opacity=".05"/></linearGradient>
 <linearGradient id="gFinX" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity=".4"/><stop offset="1" stop-color="{C['ash']}" stop-opacity=".05"/></linearGradient>
 <radialGradient id="gBack" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#f2fffd"/><stop offset=".07" stop-color="#9ff8ea"/><stop offset=".28" stop-color="#2fb8c4"/><stop offset=".58" stop-color="#4a2a9a"/><stop offset="1" stop-color="#0a0418"/></radialGradient>
 <radialGradient id="gBackGrey" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ffffff"/><stop offset=".1" stop-color="#d9dde2"/><stop offset=".4" stop-color="#7c8188"/><stop offset="1" stop-color="#121417"/></radialGradient>
 <linearGradient id="gDawn" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0a1a3a"/><stop offset=".45" stop-color="#1f6f8a"/><stop offset=".8" stop-color="#7ff5e1"/><stop offset="1" stop-color="#ffe9c9"/></linearGradient>
 <linearGradient id="gCity" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e6ebf0"/><stop offset="1" stop-color="#4d535b"/></linearGradient>
 <linearGradient id="gCity2" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ffffff" stop-opacity=".55"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></linearGradient>
</defs></svg>"""


# ---------------------------------------------------------------- vegetación
def helecho(x, y, s, ang=0, flip=False, fill="#03100f", punta=C["tq"], n=15, curva=60):
    """Fronda de helecho: tallo curvo con folíolos alternos y puntas luminosas."""
    p0, p1, p2 = (0, 0), (0, -170), (curva, -310)
    hojas, luces = [], []
    for k in range(1, n):
        t = k / n
        px, py = quad(p0, p1, p2, t)
        tx, ty = quad(p0, p1, p2, min(1, t + .01))
        a = math.atan2(ty - py, tx - px)
        L = 70 * (1 - t) + 12
        for lado in (-1, 1):
            b = a + lado * 1.15
            ex, ey = px + L * math.cos(b), py + L * math.sin(b)
            nx, ny = -math.sin(b) * 5, math.cos(b) * 5
            mx, my = (px + ex) / 2, (py + ey) / 2
            hojas.append(f'<path d="M{f(px)},{f(py)} Q{f(mx + nx)},{f(my + ny)} {f(ex)},{f(ey)} Q{f(mx - nx)},{f(my - ny)} {f(px)},{f(py)} Z" fill="{fill}"/>')
            if punta and k % 2 == 0:
                luces.append(circle(ex, ey, 2.4, punta, .95) + circle(ex, ey, 10, "url(#gT)", .5))
    tallo = f'<path d="M0,0 Q0,-170 {curva},-310" stroke="{fill}" stroke-width="6" fill="none" stroke-linecap="round"/>'
    sx = -s if flip else s
    return f'<g transform="translate({f(x)},{f(y)}) rotate({ang}) scale({f(sx)},{f(s)})">{tallo}{"".join(hojas)}{"".join(luces)}</g>'


def bulbos(r, x, y, n=4, col=None):
    out = []
    for _ in range(n):
        h = r.randint(60, 160)
        dx = r.randint(-50, 50)
        c = col or r.choice([C["mg"], C["vi"], C["tq"]])
        out.append(f'<path d="M{x},{y} Q{x + dx * .3},{y - h * .6} {x + dx},{y - h}" stroke="#04110f" stroke-width="4" fill="none"/>')
        out.append(f'<ellipse cx="{x + dx}" cy="{y - h - 8}" rx="9" ry="13" fill="{c}" opacity=".9"/>')
        out.append(circle(x + dx, y - h - 8, 34, "url(#gM)" if c == C["mg"] else "url(#gV)" if c == C["vi"] else "url(#gT)", .6))
    return "".join(out)


def hongos(r, x, y, lado, n=3):
    out = []
    for k in range(n):
        yy = y + k * r.randint(26, 40)
        rx = r.randint(26, 44) - k * 7
        cx = x + lado * rx * .55
        out.append(f'<path d="M{f(cx - rx)},{yy} Q{f(cx)},{yy - 22} {f(cx + rx)},{yy} Q{f(cx)},{yy + 8} {f(cx - rx)},{yy} Z" fill="{C["tq"]}" opacity=".85"/>')
        for g in range(-2, 3):
            out.append(f'<line x1="{f(cx + g * rx * .3)}" y1="{yy + 2}" x2="{f(cx + g * rx * .22)}" y2="{yy + 6}" stroke="#0b4a45" stroke-width="2"/>')
        out.append(f'<ellipse cx="{f(cx)}" cy="{yy + 10}" rx="{rx * 1.6:.0f}" ry="{rx * .7:.0f}" fill="url(#gT)" opacity=".45"/>')
    return "".join(out)


def corteza(r, top_c, top_w, bot_c, bot_w, col, n=3, w=2, op=.6):
    out = []
    for _ in range(n):
        u = r.uniform(-.32, .32)
        fase = r.uniform(0, 6)
        p = []
        for k in range(13):
            t = k / 12
            yy = -20 + t * (H + 40)
            xx = lerp(top_c + u * top_w, bot_c + u * bot_w, t) + 5 * math.sin(fase + t * 9)
            p.append((xx, yy))
        out.append(f'<polyline points="{pts(p)}" stroke="{col}" stroke-width="{w}" fill="none" opacity="{op}"/>')
    return "".join(out)


def bosque(seed, luz=1.0, modo="normal", helechos=True, cls="", cielo=True):
    """Selva bioluminiscente en capas: far / mid / near / fore (para parallax).
    modo: normal | arriba (mirando hacia el cielo, troncos convergentes) | rama (rama gigante horizontal)."""
    r = random.Random(seed)
    out = [f'<rect width="{W}" height="{H}" fill="url(#gSky)"/>'] if cielo else []
    if modo == "arriba":
        out.extend(circle(r.uniform(560, 1360), r.uniform(0, 380), r.uniform(.8, 2.2), "#ffffff", round(r.uniform(.4, .95), 2)) for _ in range(90))
    for _ in range(6):
        g = r.choice(["gT", "gV", "gC", "gV"])
        out.append(f'<ellipse cx="{r.randint(0, W)}" cy="{r.randint(150, 900)}" rx="{r.randint(320, 650)}" ry="{r.randint(160, 340)}" fill="url(#{g})" opacity="{.16 * luz:.2f}"/>')

    # troncos lejanos
    far = []
    for i in range(12):
        x = i * 175 + r.randint(-50, 50)
        w = r.randint(55, 125)
        if modo == "arriba":
            tc, tw = 960 + (x - 960) * .28, w * .3
        else:
            tc, tw = x, w * .8
        bc, bw = x, w * 1.1
        far.append(f'<polygon points="{pts([(tc - tw / 2, -20), (tc + tw / 2, -20), (bc + bw / 2, H + 20), (bc - bw / 2, H + 20)])}" fill="url(#gFar)" opacity=".85"/>')
        far.append(corteza(r, tc, tw, bc, bw, "#164448", 2, 2, .5))
        for _ in range(r.randint(3, 7)):
            t = r.uniform(.08, .95)
            yy = -20 + t * (H + 40)
            cx, ww = lerp(tc, bc, t), lerp(tw, bw, t)
            xx = cx + r.uniform(-.35, .35) * ww
            col = r.choice([C["tq"], C["cy"], C["vi"], C["mg"]])
            far.append(circle(xx, yy, r.uniform(1.6, 3.8), col, .85))
            far.append(circle(xx, yy, r.uniform(9, 16), "url(#gT)", round(.45 * luz, 2)))
    if modo == "arriba":  # dosel
        for _ in range(26):
            cx, cy = r.uniform(-100, W + 100), r.uniform(-60, 170)
            if 700 < cx < 1220 and cy > 40:
                continue
            far.append(f'<ellipse cx="{f(cx)}" cy="{f(cy)}" rx="{r.randint(90, 200)}" ry="{r.randint(50, 100)}" fill="#041214"/>')
            for _ in range(3):
                far.append(circle(cx + r.uniform(-80, 80), cy + r.uniform(-30, 40), r.uniform(1.5, 3), r.choice([C["tq"], C["mg"]]), .9))
    out.append(f'<g class="far {cls}">{"".join(far)}</g>')

    # lianas y musgo
    mid = []
    for _ in range(15):
        x = r.randint(-50, W + 50)
        L = r.randint(250, 760)
        sw = r.randint(-60, 60)
        mid.append(f'<path d="M{x},-10 C{x + sw},{L * .4:.0f} {x - sw},{L * .7:.0f} {x + sw * .3:.0f},{L}" stroke="#0f3a3e" stroke-width="{r.choice([2, 3, 4])}" fill="none"/>')
        for k in range(r.randint(3, 6)):
            t = (k + 1) / 7
            xx = x + sw * math.sin(t * math.pi) * .6
            mid.append(circle(xx, L * t, r.uniform(2.5, 5), r.choice([C["tq"], C["mg"], C["cy"]]), .9))
            mid.append(circle(xx, L * t, r.uniform(12, 20), "url(#gC)", round(.42 * luz, 2)))
    for _ in range(6):  # cortinas de musgo
        x = r.randint(0, W)
        for k in range(9):
            xx = x + k * 7
            mid.append(f'<line x1="{xx}" y1="-5" x2="{xx + r.randint(-6, 6)}" y2="{r.randint(60, 200)}" stroke="#123f3f" stroke-width="2" opacity=".8"/>')
    mid.append(f'<rect x="0" y="560" width="{W}" height="520" fill="url(#gFog)" opacity="{.9 * luz:.2f}"/>')
    out.append(f'<g class="mid {cls}">{"".join(mid)}</g>')

    # troncos cercanos con corteza, hongos y lianas enroscadas
    near = []
    if modo == "rama":
        y0 = 760
        near.append(f'<path d="M-60,{y0 - 70} C400,{y0 - 120} 1200,{y0 - 40} {W + 60},{y0 - 110} L{W + 60},{y0 + 90} C1300,{y0 + 140} 500,{y0 + 70} -60,{y0 + 120} Z" fill="url(#gNear)"/>')
        near.append(f'<path d="M-60,{y0 - 70} C400,{y0 - 120} 1200,{y0 - 40} {W + 60},{y0 - 110}" stroke="#1a5552" stroke-width="5" fill="none" opacity=".8"/>')
        for k in range(16):
            xx = 60 + k * 120 + r.randint(-30, 30)
            near.append(f'<ellipse cx="{xx}" cy="{y0 - 80 + r.randint(-10, 20)}" rx="{r.randint(30, 70)}" ry="12" fill="#0e3b36"/>')
            near.append(circle(xx, y0 - 86, r.uniform(2, 4), C["tq"], .95) + circle(xx, y0 - 86, 18, "url(#gT)", .5))
    lados = [(r.randint(-90, 40), r.randint(260, 380)), (r.randint(W - 100, W + 60), r.randint(300, 420))]
    for x, w in lados:
        near.append(f'<polygon points="{pts([(x - w * .42, -20), (x + w * .42, -20), (x + w * .52, H + 20), (x - w * .52, H + 20)])}" fill="url(#gNear)"/>')
        near.append(corteza(r, x, w * .84, x, w * 1.04, "#0f3236", 5, 3, .7))
        near.append(corteza(r, x, w * .84, x, w * 1.04, "#020607", 3, 4, .6))
        # liana enroscada
        lado = 1 if x < W / 2 else -1
        near.append(hongos(r, x + lado * w * .47, r.randint(300, 700), lado, n=2))
    out.append(f'<g class="near {cls}">{"".join(near)}</g>')

    # primer plano: helechos y bulbos
    if helechos:
        fore = [helecho(-40, H + 30, 1.25, 18, False), helecho(90, H + 60, .9, 32, False),
                helecho(W + 40, H + 30, 1.2, -16, True), helecho(W - 110, H + 70, .85, -34, True),
                bulbos(r, 230, H + 10, 3), bulbos(r, W - 260, H + 10, 3)]
        out.append(f'<g class="fore {cls}">{"".join(fore)}</g>')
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


def copos(seed, n, cls, area=(0, 0, W, H), tam=(3, 9)):
    """Copos de Ceniza: pequeños polígonos grises irregulares."""
    r = random.Random(seed)
    out = []
    for _ in range(n):
        x, y = r.uniform(area[0], area[2]), r.uniform(area[1], area[3])
        s = r.uniform(*tam)
        a = r.uniform(0, 6.28)
        p = [(x + s * math.cos(a + k * 2.1) * r.uniform(.6, 1.1), y + s * math.sin(a + k * 2.1) * r.uniform(.6, 1.1)) for k in range(3)]
        out.append(f'<polygon points="{pts(p)}" fill="{r.choice([C["ash"], C["ash2"], "#e9edf0"])}" opacity="{r.uniform(.5, .95):.2f}"/>')
    return f'<g class="{cls}">{"".join(out)}</g>'


def bokeh(seed, n=10, cls="bokeh"):
    r = random.Random(seed)
    out = [circle(r.uniform(0, W), r.uniform(0, H), r.uniform(30, 90), f"url(#{r.choice(['gT', 'gV', 'gC', 'gM'])})", round(r.uniform(.2, .45), 2)) for _ in range(n)]
    return f'<g class="{cls}">{"".join(out)}</g>'


def rayos(cx, cy, seed=1, n=14, cls="rays"):
    r = random.Random(seed)
    out = []
    for k in range(n):
        a = k / n * 360 + r.uniform(-8, 8)
        w = r.uniform(1.5, 4.5)
        L = 1500
        out.append(f'<polygon points="0,0 {L},{-L * math.tan(math.radians(w)):.0f} {L},{L * math.tan(math.radians(w)):.0f}" fill="url(#gRay)" opacity="{r.uniform(.4, 1):.2f}" transform="rotate({a:.1f})"/>')
    return f'<g transform="translate({cx},{cy})"><g class="{cls}">{"".join(out)}</g></g>'


def contraluz(cx, cy, r=1100, gris=False):
    g = "gBackGrey" if gris else "gBack"
    return f'<rect width="{W}" height="{H}" fill="#0a0418"/><circle cx="{cx}" cy="{cy}" r="{r}" fill="url(#{g})"/>'


def copa_arbol(y, fill=C["sil"], seed=None):
    """Cima de árbol gigante en silueta: borde de hojas, ramas y helechos."""
    r = random.Random(seed if seed is not None else y)
    p = [(-20, H + 20), (-20, y + 40)]
    x = -20
    while x < W + 40:
        x += r.randint(50, 110)
        p.append((x, y + r.randint(-24, 40)))
    p += [(W + 20, H + 20)]
    out = [f'<polygon points="{pts(p)}" fill="{fill}"/>']
    for k in range(22):  # grumos de hojas sobre el borde
        xx = r.randint(-40, W + 40)
        out.append(f'<ellipse cx="{xx}" cy="{y + r.randint(0, 30)}" rx="{r.randint(40, 110)}" ry="{r.randint(18, 40)}" fill="{fill}"/>')
    for a in range(60, W, 300):  # ramas
        out.append(f'<path d="M{a},{y + 20} Q{a + 60},{y - r.randint(50, 130)} {a + r.randint(150, 270)},{y - r.randint(70, 170)}" stroke="{fill}" stroke-width="{r.randint(6, 13)}" fill="none" stroke-linecap="round"/>')
        out.append(f'<ellipse cx="{a + 200}" cy="{y - 130}" rx="40" ry="10" fill="{fill}" transform="rotate(-20 {a + 200} {y - 130})"/>')
    for k in range(5):
        out.append(helecho(r.randint(0, W), y + 30, r.uniform(.5, .8), r.randint(-30, 30), r.random() < .5, fill=fill, punta=None))
    return "".join(out)


def hojas_colgantes(seed, fill=C["sil"]):
    r = random.Random(seed)
    out = []
    for x0, lado in ((0, 1), (W, -1)):
        for k in range(7):
            x = x0 + lado * r.randint(-20, 340)
            L = r.randint(120, 300)
            a = lado * r.uniform(5, 30)
            out.append(f'<path d="M0,0 C{-18},{L * .3:.0f} {-14},{L * .7:.0f} 0,{L} C14,{L * .7:.0f} 18,{L * .3:.0f} 0,0 Z" fill="{fill}" transform="translate({x},-10) rotate({a:.0f})"/>')
        out.append(f'<path d="M{x0 - lado * 20},-10 Q{x0 + lado * 200},60 {x0 + lado * 420},-10" stroke="{fill}" stroke-width="14" fill="none"/>')
    return f'<g class="hang">{"".join(out)}</g>'


# ---------------------------------------------------------------- Ceniza
def venas(seed, origenes, prof=4, largo=120, cls="vein"):
    """Venas de cristal gris que se ramifican desde unos puntos. Devuelve (venas, esquirlas)."""
    r = random.Random(seed)
    trazos, esq = [], []

    def rama(x, y, a, L, d):
        x2, y2 = x + L * math.cos(a), y + L * math.sin(a)
        cx, cy = (x + x2) / 2 + r.uniform(-L * .25, L * .25), (y + y2) / 2 + r.uniform(-L * .25, L * .25)
        ancho = 1.2 + d * 1.1
        trazos.append(f'<path d="M{f(x)},{f(y)} Q{f(cx)},{f(cy)} {f(x2)},{f(y2)}" stroke="{C["ash2"]}" stroke-width="{ancho:.1f}" fill="none" stroke-linecap="round" pathLength="1" class="{cls}"/>')
        if d > 0:
            for _ in range(r.choice([1, 2, 2, 3])):
                rama(x2, y2, a + r.uniform(-.75, .75), L * r.uniform(.62, .85), d - 1)
        else:
            s = r.uniform(10, 26)
            p = [(x2, y2), (x2 + s * .35 * math.cos(a + 1.57), y2 + s * .35 * math.sin(a + 1.57)), (x2 + s * math.cos(a), y2 + s * math.sin(a)), (x2 + s * .35 * math.cos(a - 1.57), y2 + s * .35 * math.sin(a - 1.57))]
            esq.append(f'<polygon points="{pts(p)}" fill="{C["crys"]}" stroke="#ffffff" stroke-width="1" opacity=".85" class="shard"/>')

    for x, y, a in origenes:
        for k in range(3):
            rama(x, y, a + (k - 1) * .5, largo, prof)
    return "".join(trazos), "".join(esq)


# ---------------------------------------------------------------- Vélido
def velido(cx, cy, s, cls="", cristal=False, flip=False, anillos=True, seed=5):
    """Ballena-medusa: cuerpo de ballena translúcido, cúpula de medusa en el lomo,
    aletas como alas, tentáculos colgando del vientre y anillos de canto."""
    r = random.Random(seed)
    body = "url(#gVelBX)" if cristal else "url(#gVelB)"
    dome = "url(#gDomeX)" if cristal else "url(#gDome)"
    fin = "url(#gFinX)" if cristal else "url(#gFin)"
    edge = "#ffffff" if cristal else C["map"]
    tcol = C["ash2"] if cristal else C["tq"]
    luz = "#ffffff" if cristal else C["map"]
    parts = []
    if not cristal:
        parts.append(f'<ellipse cx="0" cy="0" rx="340" ry="210" fill="url(#gT)" opacity=".35"/>')
    # tentáculos
    tent = []
    for i in range(12):
        x0 = -150 + i * 26
        L = r.randint(160, 330)
        sw = r.randint(18, 40)
        tent.append(f'<path d="M{x0},{30 + abs(x0) * .05:.0f} C{x0 - sw},{30 + L * .35:.0f} {x0 + sw},{30 + L * .7:.0f} {x0 - sw * .4:.0f},{30 + L}" stroke="{tcol}" stroke-width="{2 + i % 3}" stroke-linecap="round" fill="none" opacity=".55"/>')
        tent.append(circle(x0 - sw * .4, 30 + L, 2.6, luz, .9))
    parts.append(f'<g class="tent">{"".join(tent)}</g>')
    # aleta trasera
    parts.append(f'<path d="M10,20 C-40,90 -120,150 -190,170 C-130,120 -80,70 -40,30 Z" fill="{fin}" stroke="{edge}" stroke-width="1.5" opacity=".7" class="finB"/>')
    # cuerpo de ballena con cola
    parts.append(f'<path d="M215,-4 C215,-66 150,-104 60,-106 C-60,-108 -190,-72 -282,-16 C-302,-18 -334,-28 -374,-22 C-350,-9 -350,3 -374,14 C-334,20 -302,10 -282,6 C-190,46 -60,70 60,64 C150,60 215,46 215,-4 Z" fill="{body}" stroke="{edge}" stroke-width="2.4"/>')
    # línea lateral de luces y vientre
    parts.append(f'<path d="M190,8 C80,32 -100,28 -270,0" stroke="{edge}" stroke-width="1.4" fill="none" opacity=".55"/>')
    for k in range(14):
        t = k / 13
        xx = lerp(180, -262, t)
        yy = 12 + 18 * math.sin(t * math.pi)
        parts.append(circle(xx, yy, 2.2 if k % 2 else 3.2, luz, .9))
    # surcos ventrales
    for k in range(5):
        parts.append(f'<path d="M{150 - k * 30},{34 - k} C{60 - k * 30},{52 - k} {-40 - k * 25},{50 - k} {-120 - k * 20},{30 - k}" stroke="{edge}" stroke-width="1" fill="none" opacity=".25"/>')
    # órganos luminosos
    org = [(-30, -40, 24, C["vi"]), (40, -55, 16, C["mg"]), (100, -30, 12, C["vi"]), (-110, -20, 14, C["mg"])]
    for x, y, rr, col in org:
        col = "#ffffff" if cristal else col
        parts.append(circle(x, y, rr, col, .45) + circle(x, y, rr * .45, col, .8))
    # cúpula de medusa en el lomo
    parts.append(f'<path d="M-120,-80 C-120,-190 120,-200 125,-86 Z" fill="{dome}" stroke="{edge}" stroke-width="1.8" opacity=".95"/>')
    for k in range(-3, 4):
        parts.append(f'<path d="M{k * 10},-185 Q{k * 30},-140 {k * 34},-88" stroke="{edge}" stroke-width="1" fill="none" opacity=".4"/>')
    vol = "".join(f'<circle cx="{-110 + k * 26}" cy="{-84 + (k % 2) * 4}" r="9" fill="none" stroke="{edge}" stroke-width="1.2" opacity=".55"/>' for k in range(10))
    parts.append(vol)
    # aleta delantera (ala)
    parts.append(f'<path d="M70,10 C40,80 -30,150 -110,190 C-60,130 -10,80 20,25 Z" fill="{fin}" stroke="{edge}" stroke-width="1.6" opacity=".85" class="finF"/>')
    for k in range(3):
        parts.append(f'<path d="M{55 - k * 10},18 Q{10 - k * 20},{90 + k * 10} {-70 - k * 10},{170 - k * 15}" stroke="{edge}" stroke-width="1" fill="none" opacity=".4"/>')
    # ojo y boca
    parts.append(circle(160, -28, 7.5, luz, 1) + circle(162, -30, 2.5, "#03131a", .9))
    if not cristal:
        parts.append(circle(160, -28, 26, "url(#gW)", .4))
    parts.append(f'<path d="M205,-2 Q180,8 150,6" stroke="{edge}" stroke-width="1.5" fill="none" opacity=".6"/>')
    ring = ""
    if anillos:
        ring = "".join(f'<circle class="ring r{k}" cx="214" cy="-4" r="24" fill="none" stroke="{C["tq"]}" stroke-width="3" opacity="0"/>' for k in range(3))
    sx = -s if flip else s
    return f'<g transform="translate({f(cx)},{f(cy)}) scale({f(sx)},{f(s)})"><g class="vel {cls}">{"".join(parts)}<g class="rings">{ring}</g></g></g>'


# ---------------------------------------------------------------- figuras humanas
POSE_BASE = dict(
    head=(0, -272), shA=(-28, -236), shB=(28, -236),
    elA=(-38, -184), haA=(-42, -134), elB=(38, -184), haB=(42, -134),
    hiA=(-13, -128), hiB=(13, -128), knA=(-16, -66), ftA=(-19, 0), knB=(16, -66), ftB=(19, 0),
)


def pose(**cambios):
    p = dict(POSE_BASE)
    p.update(cambios)
    return p


def _seg(a, b, wa, wb, fill):
    ang = math.atan2(b[1] - a[1], b[0] - a[0])
    nx, ny = -math.sin(ang), math.cos(ang)
    p = [(a[0] + nx * wa / 2, a[1] + ny * wa / 2), (b[0] + nx * wb / 2, b[1] + ny * wb / 2),
         (b[0] - nx * wb / 2, b[1] - ny * wb / 2), (a[0] - nx * wa / 2, a[1] - ny * wa / 2)]
    return f'<polygon points="{pts(p)}" fill="{fill}"/>' + circle(*a, wa / 2, fill) + circle(*b, wb / 2, fill)


def _mano(el, ha, fill):
    ang = math.atan2(ha[1] - el[1], ha[0] - el[0])
    cx, cy = ha[0] + 6 * math.cos(ang), ha[1] + 6 * math.sin(ang)
    return f'<ellipse cx="{f(cx)}" cy="{f(cy)}" rx="8" ry="5.2" fill="{fill}" transform="rotate({math.degrees(ang):.0f} {f(cx)} {f(cy)})"/>'


def _pie(kn, ft, lado, fill):
    cx, cy = ft[0] + lado * 6, ft[1] - 3
    ang = math.degrees(math.atan2(ft[1] - kn[1], ft[0] - kn[0])) - 90
    return f'<ellipse cx="{f(cx)}" cy="{f(cy)}" rx="12" ry="4.6" fill="{fill}" transform="rotate({ang:.0f} {f(cx)} {f(cy)})"/>'


def figura(x, y, s, p, quien="lira", fill=None, brazoA=True, tatuaje=False, pecho=False, viento=0,
           cuchillo=False, cls="", rot=0, borde=None):
    """Figura de frente. A = lado izquierdo de pantalla (brazo derecho del personaje)."""
    fill = fill or C["sil"]
    hx, hy = p["head"]
    kel = quien == "kel"
    shA = (p["shA"][0] - (5 if kel else 0), p["shA"][1])
    shB = (p["shB"][0] + (5 if kel else 0), p["shB"][1])
    v = viento
    partes = []
    # --- pelo (detrás)
    if not kel:
        partes.append(f'<path d="M{hx - 20},{hy - 6} C{hx - 26},{hy - 34} {hx + 26},{hy - 36} {hx + 21},{hy - 6} '
                      f'C{hx + 27 + v * .3},{hy + 24} {hx + 30 + v * .8},{hy + 56} {hx + 24 + v * 1.4},{hy + 86} '
                      f'L{hx + 8},{hy + 26} L{hx - 8},{hy + 26} L{hx - 24 + v * 1.3},{hy + 88} '
                      f'C{hx - 31 + v * .8},{hy + 58} {hx - 27 + v * .3},{hy + 26} {hx - 20},{hy - 6} Z" fill="{fill}"/>')
        for k, (dx, L) in enumerate([(-14, 70), (-4, 84), (10, 76), (18, 62)]):
            partes.append(f'<path d="M{hx + dx},{hy + 10} Q{hx + dx + v * .7 - 6},{hy + L * .6} {hx + dx + v * 1.6 + (k - 1.5) * 6},{hy + L + 8} '
                          f'Q{hx + dx + v * .6 + 4},{hy + L * .55} {hx + dx + 5},{hy + 10} Z" fill="{fill}"/>')
    # --- piernas
    for lado, hi, kn, ft in ((-1, p["hiA"], p["knA"], p["ftA"]), (1, p["hiB"], p["knB"], p["ftB"])):
        partes.append(_seg(hi, kn, 19 if kel else 17, 12, fill) + _seg(kn, ft, 12, 7.5, fill) + _pie(kn, ft, lado, fill))
    # --- torso y ropa
    if kel:
        partes.append(f'<path d="M{shA[0]},{shA[1]} C{shA[0] - 4},{-214} {-24},{-196} {-23},{-176} C{-25},{-150} {-27},{-120} {-30},{-78} '
                      f'L{-20 + v * .3},{-70} L{-4},{-86} L{4},{-86} L{20 + v * .3},{-70} L{30},{-78} '
                      f'C{27},{-120} {25},{-150} {23},{-176} C{24},{-196} {shB[0] + 4},{-214} {shB[0]},{shB[1]} C{14},{-246} {-14},{-246} {shA[0]},{shA[1]} Z" fill="{fill}"/>')
        partes.append(f'<path d="M-15,-238 L-19,-266 L-6,-250 Z M15,-238 L19,-266 L6,-250 Z" fill="{fill}" stroke="{fill}" stroke-width="3" stroke-linejoin="round"/>')
    else:
        partes.append(f'<path d="M{shA[0]},{shA[1]} C{shA[0] - 3},{-214} {-21},{-196} {-18},{-176} C{-21},{-160} {-25},{-146} {-23},{-128} '
                      f'L23,-128 C25,-146 21,-160 18,-176 C21,-196 {shB[0] + 3},-214 {shB[0]},{shB[1]} C14,-244 -14,-244 {shA[0]},{shA[1]} Z" fill="{fill}"/>')
        hem = []
        for k in range(9):
            t = k / 8
            hem.append((lerp(36, -36, t) + v * .25, -96 + (8 if k % 2 else -4) + abs(t - .5) * 6))
        partes.append(f'<polygon points="{pts([(-21, -152), (21, -152)] + hem)}" fill="{fill}"/>')
        # fajín con extremos al viento
        partes.append(f'<path d="M14,-150 Q{24 + v * .8},{-138} {30 + v * 1.4},{-112} L{24 + v * 1.2},{-112} Q{18 + v * .6},{-134} 10,-146 Z" fill="{fill}"/>')
    # --- cuello y cabeza
    partes.append(f'<polygon points="-6,-256 6,-256 8,-236 -8,-236" fill="{fill}"/>')
    partes.append(f'<ellipse cx="{hx}" cy="{hy}" rx="{19 if kel else 18}" ry="{22 if kel else 21.5}" fill="{fill}"/>')
    if kel:  # pelo corto y revuelto: contorno redondeado con ondas suaves, un mechón al lado y flequillo barrido
        def P(dx, dy):
            return f"{f(hx + dx)},{f(hy + dy)}"
        pelo = (f"M{P(-21, 2)} C{P(-25, -14)} {P(-24, -26)} {P(-16, -32)} "
                f"C{P(-14, -38)} {P(-8, -36)} {P(-5, -37)} "
                f"C{P(-1, -42)} {P(6, -41)} {P(9, -37)} "
                f"C{P(14, -40)} {P(21, -36)} {P(22, -29)} "
                f"C{P(28, -28)} {P(31, -21)} {P(28, -15)} "
                f"C{P(25, -9)} {P(23, -4)} {P(21, 2)} "
                f"L{P(18, -7)} C{P(12, -13)} {P(4, -15)} {P(-4, -11)} "
                f"C{P(-10, -9)} {P(-15, -6)} {P(-19, -3)} Z")
        partes.append(f'<path d="{pelo}" fill="{fill}" transform="translate({hx},{hy}) scale(1,.84) translate({-hx},{-hy})"/>')
    else:
        partes.append(f'<path d="M{hx - 20},{hy - 4} C{hx - 18},{hy - 30} {hx + 18},{hy - 30} {hx + 20},{hy - 4} C{hx + 8},{hy - 18} {hx - 8},{hy - 18} {hx - 20},{hy - 4} Z" fill="{fill}"/>')
    # --- brazos
    if brazoA:
        partes.append(_seg(shA, p["elA"], 13, 10, fill) + _seg(p["elA"], p["haA"], 10, 7, fill) + _mano(p["elA"], p["haA"], fill))
    else:  # muñón con vendas
        partes.append(circle(shA[0] - 1, shA[1] + 6, 11.5, fill))
    partes.append(_seg(shB, p["elB"], 13, 10, fill) + _seg(p["elB"], p["haB"], 10, 7, fill) + _mano(p["elB"], p["haB"], fill))
    if kel:  # mangas del abrigo
        partes.append(_seg(shA, p["elA"], 16, 13, fill) + _seg(shB, p["elB"], 16, 13, fill))
    vendas = ""
    if not brazoA:
        vendas = "".join(f'<path d="M{shA[0] - 12},{shA[1] + k * 5} q10,-5 22,1" stroke="#9fb7bb" stroke-width="2.2" fill="none" opacity=".75"/>' for k in range(0, 4))
    if cuchillo:
        hb = p["haB"]
        partes.append(f'<polygon class="knife" points="{pts([(hb[0] - 4, hb[1] - 4), (hb[0] + 4, hb[1] - 4), (hb[0] + 1, hb[1] - 74), (hb[0] - 1, hb[1] - 74)])}" fill="{C["map"]}" opacity=".95"/>')
        partes.append(circle(hb[0], hb[1] - 42, 32, "url(#gW)", .5))
    # --- tatuaje del brazo
    tat = ""
    if tatuaje and brazoA:
        a, b, c = shA, p["elA"], p["haA"]
        camino = f"M{f(a[0])},{f(a[1] + 4)} L{f(b[0])},{f(b[1])} L{f(c[0])},{f(c[1])}"
        ramas = []
        for (u, w), k in [((a, b), .3), ((a, b), .7), ((b, c), .35), ((b, c), .75)]:
            px, py = lerp(u[0], w[0], k), lerp(u[1], w[1], k)
            ang = math.atan2(w[1] - u[1], w[0] - u[0]) + (.9 if k < .5 else -.9)
            ramas.append(f"M{f(px)},{f(py)} L{f(px + 9 * math.cos(ang))},{f(py + 9 * math.sin(ang))}")
        nodos = "".join(circle(*q, 2.2, "#ffffff") for q in [a, b, c])
        tat = (f'<g class="tattoo"><path d="{camino}" stroke="{C["tq"]}" stroke-width="9" opacity=".35" fill="none" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="tline"/>'
               f'<path d="{camino} {" ".join(ramas)}" stroke="{C["map"]}" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="tline"/>{nodos}'
               f'<circle cx="{f(b[0])}" cy="{f(b[1])}" r="30" fill="url(#gT)" class="tglow"/></g>')
    pec = ""
    if pecho:
        cxh, cyh = 9, -206
        r = random.Random(7)
        ramas = []
        for k in range(9):
            ang = k / 9 * math.tau + .3
            x1, y1 = cxh + 7 * math.cos(ang), cyh + 7 * math.sin(ang)
            x2, y2 = cxh + 17 * math.cos(ang + .25), cyh + 17 * math.sin(ang + .25)
            x3, y3 = cxh + r.uniform(24, 30) * math.cos(ang - .1), cyh + r.uniform(22, 28) * math.sin(ang - .1)
            ramas.append(f"M{f(x1)},{f(y1)} L{f(x2)},{f(y2)} L{f(x3)},{f(y3)}")
        pec = (f'<g class="chest"><circle cx="{cxh}" cy="{cyh}" r="44" fill="url(#gT)" class="cglow"/>'
               f'<path d="{" ".join(ramas)}" stroke="{C["map"]}" stroke-width="2" fill="none" stroke-linecap="round" pathLength="1" class="tline"/>'
               f'<circle cx="{cxh}" cy="{cyh}" r="6" fill="none" stroke="{C["map"]}" stroke-width="2"/>{circle(cxh, cyh, 2.5, "#ffffff")}</g>')
    cuerpo = "".join(partes)
    if borde:  # luz de borde: copias desplazadas hacia la fuente de luz, debajo del cuerpo
        cuerpo = (f'<g transform="translate(-2,-2.4)" opacity=".9">{cuerpo.replace(fill, borde)}</g>'
                  f'<g transform="translate(1.8,-1.4)" opacity=".4">{cuerpo.replace(fill, borde)}</g>{cuerpo}')
    rot_attr = f" rotate({rot})" if rot else ""
    return f'<g transform="translate({f(x)},{f(y)}) scale({f(s)}){rot_attr}"><g class="fig {cls}">{cuerpo}{vendas}{tat}{pec}</g></g>'


def busto_lira(fill="#04131a", borde=C["tq"]):
    """Primer plano de Lira de perfil mirando a la izquierda: se ve su hombro derecho sin brazo."""
    cuerpo = ('<path d="M1010,240 C1000,170 900,150 850,190 C825,210 815,250 818,285 C818,300 808,312 795,330 L790,340 '
              'C800,346 812,348 815,352 C812,360 814,366 820,368 C815,374 816,380 822,384 C820,396 826,412 840,420 '
              'C852,428 870,432 885,440 L880,520 C872,560 860,600 850,640 C830,760 815,900 810,1100 L1130,1100 '
              'C1120,900 1110,760 1090,660 C1070,580 1040,520 1010,480 C1020,430 1035,380 1030,330 C1040,280 1030,250 1010,240 Z" fill="FILL"/>'
              '<path d="M842,200 C880,140 1020,140 1044,236 C1084,300 1164,326 1270,334 C1206,356 1156,366 1116,378 '
              'C1186,418 1246,466 1310,478 C1226,490 1156,470 1096,450 C1116,500 1146,540 1200,584 C1126,574 1066,524 1032,470 '
              'L1012,480 C1036,380 1030,300 1000,252 C960,220 900,214 842,200 Z" fill="FILL"/>'
              '<path d="M846,196 C836,214 828,232 826,250 C846,226 872,214 904,210 Z" fill="FILL"/>'
              '<ellipse cx="958" cy="652" rx="108" ry="94" fill="FILL"/>')
    rim = cuerpo.replace("FILL", borde)
    cuerpo = cuerpo.replace("FILL", fill)
    mechones = "".join(f'<path d="M{1040 + k * 14},{300 + k * 30} Q{1140 + k * 20},{340 + k * 34} {1230 + k * 26},{350 + k * 44}" stroke="{fill}" stroke-width="7" fill="none" stroke-linecap="round"/>' for k in range(4))
    vendas = "".join(f'<path d="M{866 + k * 4},{676 + k * 20} Q958,{700 + k * 24} {1052 - k * 6},{672 + k * 20}" stroke="#9fb7bb" stroke-width="8" fill="none" opacity=".5"/>' for k in range(3))
    return (f'<g class="bust"><g transform="translate(-10,-9)" opacity=".9">{rim}</g><g transform="translate(8,-6)" opacity=".35">{rim}</g>'
            f'{cuerpo}{mechones}{vendas}</g>')


# ---------------------------------------------------------------- grieta, nave, ciudad
def grieta(cx, cy, L, cls="", abierta=False):
    r = random.Random(3)
    p = [(cx, cy - L / 2)]
    for k in range(1, 9):
        p.append((cx + r.randint(-26, 26), cy - L / 2 + L * k / 9))
    p.append((cx, cy + L / 2))
    d = "M" + " L".join(f"{f(x)},{f(y)}" for x, y in p)
    ramitas = []
    for (x, y) in p[2:-2:2]:
        lado = r.choice([-1, 1])
        ramitas.append(f"M{f(x)},{f(y)} L{f(x + lado * r.randint(20, 46))},{f(y + r.randint(-20, 20))}")
    lente = f'<ellipse class="lens" cx="{cx}" cy="{cy}" rx="{L * .2:.0f}" ry="{L / 2:.0f}" fill="url(#gW)" opacity="{1 if abierta else 0}"/>'
    return (f'<g class="rift {cls}">{lente}<circle cx="{cx}" cy="{cy}" r="{L * .6:.0f}" fill="url(#gC)" opacity=".45" class="rglow"/>'
            f'<path d="{d}" stroke="{C["tq"]}" stroke-width="30" opacity=".3" fill="none" stroke-linejoin="round"/>'
            f'<path d="{d} {" ".join(ramitas)}" stroke="{C["cy"]}" stroke-width="9" fill="none" stroke-linejoin="round" stroke-linecap="round"/>'
            f'<path d="{d}" stroke="#ffffff" stroke-width="3.5" fill="none" stroke-linejoin="round"/></g>')


def nave():
    costillas = "".join(f'<path d="M{x},-44 Q{x + 30},10 {x + 18},64" stroke="#1b5254" stroke-width="6" fill="none"/>' for x in range(-290, 330, 62))
    musgo = "".join(circle(x, y, rr, C["tq"], .95) + circle(x, y, rr * 5, "url(#gT)", .5) for x, y, rr in
                    [(-300, -50, 4), (-200, -34, 3), (-60, -40, 5), (90, -24, 3), (240, -14, 4), (330, -34, 3), (-110, -300, 3), (-20, 30, 3), (160, 40, 4)])
    vela = '<path d="M-118,-320 C-30,-300 30,-240 40,-160 C-20,-200 -80,-210 -110,-200 Z" fill="#0a1d21" stroke="#1b5254" stroke-width="2" opacity=".85"/>'
    vela += '<path d="M-110,-300 L20,-180 M-115,-260 L-10,-190" stroke="#1b5254" stroke-width="1.5" opacity=".7"/>'
    return f'''<g transform="translate(980,700) rotate(-12)">
 <path d="M-390,0 C-310,96 270,116 410,12 L340,-44 C120,-24 -160,-34 -340,-74 Z" fill="#0a1d21" stroke="#1b5254" stroke-width="3"/>
 {costillas}
 <path d="M-120,-60 L-80,-40 L-30,-64 L20,-36 L80,-58 L120,-30" stroke="#0a1d21" stroke-width="10" fill="none"/>
 <line x1="-40" y1="-56" x2="-120" y2="-330" stroke="#0a1d21" stroke-width="15" stroke-linecap="round"/>
 {vela}
 <path d="M120,-30 C150,-80 200,-90 260,-60" stroke="#0e2b2e" stroke-width="5" fill="none"/>
 {musgo}
</g>'''


def ciudad(seed=11):
    r = random.Random(seed)
    out = []
    for capa, (yb, op, hmin, hmax) in enumerate([(H - 120, .45, 300, 620), (H, .9, 240, 720)]):
        x = -40
        while x < W:
            w = r.randint(70, 170)
            h = r.randint(hmin, hmax)
            pico = r.randint(40, 160)
            cuerpo = [(x, yb), (x, yb - h), (x + w / 2, yb - h - pico), (x + w, yb - h), (x + w, yb)]
            out.append(f'<polygon points="{pts(cuerpo)}" fill="url(#gCity)" opacity="{op}" stroke="#ffffff" stroke-opacity=".55" stroke-width="2"/>')
            out.append(f'<polygon points="{pts([(x + w / 2, yb - h - pico), (x + w, yb - h), (x + w, yb), (x + w / 2, yb)])}" fill="#2a2f36" opacity=".35"/>')
            out.append(f'<line x1="{x + w * .25:.0f}" y1="{yb - h + 10}" x2="{x + w * .25:.0f}" y2="{yb - 20}" stroke="url(#gCity2)" stroke-width="3" opacity=".6"/>')
            for k in range(r.randint(0, 4)):  # ventanas apagadas
                yy = yb - h + 40 + k * 70
                out.append(f'<rect x="{x + w * .55:.0f}" y="{yy}" width="{w * .2:.0f}" height="26" fill="#1c2026" opacity=".5"/>')
            x += w + r.randint(-24, 30)
    return "".join(out)
