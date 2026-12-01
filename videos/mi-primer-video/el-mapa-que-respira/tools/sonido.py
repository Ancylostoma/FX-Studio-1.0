"""Banda sonora original de El mapa que respira (música + efectos), sintetizada aquí.

Lee audio/eventos.json (lo escribe tools/build.py) y genera audio/banda.wav:
- música por secciones según la historia, que se agacha (ducking) cuando habla el narrador;
- efectos en los momentos marcados: cantos de Vélido, cristal, latidos, golpe de vidrio...

Todo se genera con osciladores y ruido: no usa grabaciones de terceros, así que no hay licencias.
Uso: python3 tools/sonido.py
"""
import json
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.signal import butter, sosfilt, oaconvolve

RAIZ = Path(__file__).resolve().parent.parent
SR = 44100
DATOS = json.loads((RAIZ / "audio/eventos.json").read_text())
TOTAL = DATOS["total"]
N = int((TOTAL + 1) * SR)
S = {e["esc"]: e["start"] for e in DATOS["escenas"]}
EV = DATOS["eventos"]
rng = np.random.default_rng(1999)


def evs(nombre):
    return [e for e in EV if e["ev"] == nombre]


def ev1(nombre):
    return evs(nombre)[0]["t"]


def hz(midi):
    return 440.0 * 2 ** ((midi - 69) / 12)


NOTAS = {n: i for i, n in enumerate(["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"])}


def nota(txt):  # "D3", "A#2"
    return hz(12 * (int(txt[-1]) + 1) + NOTAS[txt[:-1]])


def filtro(x, tipo, fc, orden=2):
    sos = butter(orden, fc, btype=tipo, fs=SR, output="sos")
    return sosfilt(sos, x, axis=0)


def estereo(x, pan=0.0):
    l, r = np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)
    return np.stack([x * l, x * r], axis=1)


def poner(bus, sig, t0, gain=1.0):
    i = int(t0 * SR)
    if i >= len(bus):
        return
    if i < 0:
        sig, i = sig[-i:], 0
    n = min(len(sig), len(bus) - i)
    bus[i:i + n] += sig[:n] * gain


def env(n, a, r, sustain=1.0):
    e = np.full(n, sustain)
    na, nr = min(n, int(a * SR)), min(n, int(r * SR))
    if na:
        e[:na] = np.linspace(0, sustain, na)
    if nr:
        e[-nr:] *= np.linspace(1, 0, nr)
    return e


def norm_pico(x, db):
    p = np.max(np.abs(x)) or 1
    return x / p * 10 ** (db / 20)


# ---------------------------------------------------------------- instrumentos
def pad(notas, dur, brillo=0.5, ataque=1.6, caida=1.8, vib=0.0):
    n = int(dur * SR)
    t = np.arange(n) / SR
    out = np.zeros(n)
    for k, txt in enumerate(notas):
        f0 = nota(txt) if isinstance(txt, str) else txt
        for cents in (-6, 5):
            f = f0 * 2 ** (cents / 1200)
            fase = 2 * np.pi * f * t + rng.uniform(0, 6.28)
            if vib:
                fase += vib * np.sin(2 * np.pi * 4.8 * t + k)
            for h in range(1, 7):
                if f * h > 6000:
                    break
                out += np.sin(fase * h) * (1 / h ** (1.9 - brillo))
    out *= (0.82 + 0.18 * np.sin(2 * np.pi * 0.13 * t)) * env(n, ataque, caida)
    out = filtro(out, "lowpass", 700 + 2600 * brillo)
    return out / (len(notas) * 2)


def campana(f, dur=2.6, brillo=1.0):
    n = int(dur * SR)
    t = np.arange(n) / SR
    out = np.zeros(n)
    for mult, amp, dec in ((1, 1, 2.2), (2.0, .45, 1.3), (2.76, .3 * brillo, .9), (5.4, .14 * brillo, .45)):
        out += amp * np.sin(2 * np.pi * f * mult * t) * np.exp(-t / dec)
    out *= env(n, .004, .3)
    return out


def canto(base=330.0, dur=2.6, forma=(1.0, 1.5, 1.22, 1.32)):
    """Canto de Vélido: glissandos tipo ballena con vibrato."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    puntos = np.linspace(0, dur, len(forma))
    f = np.interp(t, puntos, np.array(forma) * base)
    f *= 1 + .014 * np.sin(2 * np.pi * 5.2 * t)
    fase = 2 * np.pi * np.cumsum(f) / SR
    x = np.sin(fase) + .35 * np.sin(2 * fase) + .12 * np.sin(3 * fase)
    x *= np.sin(np.pi * np.clip(t / dur, 0, 1)) ** 1.5
    return filtro(x, "lowpass", 2200)


def tintineo(n_notas=14, dur=1.6, fmin=2200, fmax=6500, seed=0):
    r = np.random.default_rng(seed)
    out = np.zeros(int((dur + .6) * SR))
    for _ in range(n_notas):
        f = r.uniform(fmin, fmax)
        d = r.uniform(.12, .5)
        s = campana(f, d, .6) * r.uniform(.3, 1)
        poner(out, s, r.uniform(0, dur))
    return out


def vidrio():
    x = tintineo(70, .45, 1800, 9000, seed=7)
    n = int(.6 * SR)
    ruido = filtro(rng.standard_normal(n), "highpass", 2500) * np.exp(-np.arange(n) / SR / .09)
    poner(x, ruido * 1.4, 0)
    return x


def golpe(f0=48, dur=2.4):
    n = int(dur * SR)
    t = np.arange(n) / SR
    f = f0 * (1 + 1.6 * np.exp(-t / .06))
    x = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / .7)
    x += filtro(rng.standard_normal(n), "lowpass", 180) * np.exp(-t / .25) * .6
    return x


def latido(fuerte=True):
    def thump(amp):
        n = int(.35 * SR)
        t = np.arange(n) / SR
        f = 42 + 38 * np.exp(-t / .03)
        s = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / .09)
        s += filtro(rng.standard_normal(n), "lowpass", 140) * np.exp(-t / .03) * .5
        return s * amp
    out = np.zeros(int(.8 * SR))
    poner(out, thump(1.0 if fuerte else .75), 0)
    poner(out, thump(.65 if fuerte else .5), .27)
    return out


def soplo(dur=1.6, f_ini=300, f_fin=3000):
    """Whoosh: ruido con banda que barre de f_ini a f_fin."""
    n = int(dur * SR)
    ruido = rng.standard_normal(n)
    out = np.zeros(n)
    centros = np.geomspace(f_ini, f_fin, 8)
    pos = np.linspace(0, 1, n)
    for k, c in enumerate(centros):
        banda = filtro(ruido, "bandpass", [c / 1.4, min(c * 1.4, SR / 2 - 100)])
        peso = np.clip(1 - np.abs(pos * 7 - k), 0, 1)
        out += banda * peso
    return out * np.sin(np.pi * pos) ** 2


def subida(dur):
    n = int(dur * SR)
    t = np.arange(n) / SR
    f = 120 * (12 ** (t / dur))
    x = np.sin(2 * np.pi * np.cumsum(f) / SR) * .5 + filtro(rng.standard_normal(n), "highpass", 1500) * .5
    return x * (t / dur) ** 2.2


def zumbido(dur, base=110.0):
    n = int(dur * SR)
    t = np.arange(n) / SR
    x = sum(np.sin(2 * np.pi * base * m * t) * a for m, a in ((1, 1), (1.503, .6), (2.007, .4), (3.01, .15)))
    x *= .7 + .3 * np.sin(2 * np.pi * .6 * t)
    return x * env(n, .8, .8)


def viento(dur, fc=500, var=0.5):
    n = int(dur * SR)
    t = np.arange(n) / SR
    x = filtro(rng.standard_normal(n), "lowpass", fc)
    return x * (1 - var + var * (.5 + .5 * np.sin(2 * np.pi * .17 * t) * np.sin(2 * np.pi * .05 * t + 1))) * env(n, 1.5, 1.5)


def gota():
    n = int(.25 * SR)
    t = np.arange(n) / SR
    f = 520 + 1100 * (1 - np.exp(-t / .02))
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / .06)


def reverb(x, segundos=2.8, mezcla=.35, seed=3):
    r = np.random.default_rng(seed)
    n = int(segundos * SR)
    t = np.arange(n) / SR
    ir = np.stack([r.standard_normal(n), r.standard_normal(n)], 1) * np.exp(-t / (segundos / 6.9))[:, None]
    ir = filtro(ir, "lowpass", 5000)
    ir /= np.sqrt(np.sum(ir ** 2, axis=0))
    mojado = np.stack([oaconvolve(x[:, c], ir[:, c])[:len(x)] for c in range(2)], 1)
    return x * (1 - mezcla) + mojado * mezcla * 1.6


# ---------------------------------------------------------------- música por secciones
def progresion(bus, t0, t1, acordes, seg, brillo=.5, gain=1.0, vib=0.0):
    t, k = t0, 0
    while t < t1:
        dur = min(seg + 1.8, t1 - t + 1.8)
        x = pad(acordes[k % len(acordes)], dur, brillo, ataque=1.4, caida=1.8, vib=vib)
        poner(bus, estereo(x, .25 * ((k % 2) * 2 - 1)), t, gain)
        t += seg
        k += 1


def arpegio(bus, t0, t1, escala, paso=.75, gain=.25, seed=0, oct_alta=False):
    r = np.random.default_rng(seed)
    t = t0
    while t < t1:
        nt = escala[r.integers(len(escala))]
        if oct_alta and r.random() < .3:
            nt = nt[:-1] + str(int(nt[-1]) + 1)
        poner(bus, estereo(campana(nota(nt), 2.4) * r.uniform(.5, 1), r.uniform(-.6, .6)), t, gain)
        t += paso * r.choice([1, 1, 2, .5])


def cortar(bus, t, fundido=.08):
    i = int(t * SR)
    nf = int(fundido * SR)
    bus[i:i + nf] *= np.linspace(1, 0, nf)[:, None]
    bus[i + nf:] = 0


def main():
    musica = np.zeros((N, 2))
    sfx = np.zeros((N, 2))

    corte_m = ev1("corte_musica")
    t_ceniza = ev1("ceniza")
    t_tension, t_corte, t_vidrio = ev1("tension"), ev1("corte"), ev1("vidrio")
    t_color = ev1("color")
    t_amenaza = ev1("amenaza")
    t_desp = S[16] - .4
    t_blanco, t_amanecer = ev1("blanco"), ev1("amanecer")
    t_final = evs("titulo")[-1]["t"]

    # A · selva viva (Re menor, cálido) — se corta en seco cuando "la selva deja de cantar"
    a = np.zeros((N, 2))
    progresion(a, 0, corte_m + 2, [["D2", "F3", "A3", "C4", "E4"], ["A#1", "D3", "F3", "A3"], ["F2", "A3", "C4", "E4"], ["C2", "E3", "G3", "D4"]], 5.6, .55)
    arpegio(a, 1.2, corte_m, ["D5", "F5", "G5", "A5", "C6"], .8, .22, seed=1)
    cortar(a, corte_m)
    musica += a

    # B · la Ceniza (dron oscuro y disonante) hasta la tensión del cuchillo
    b = np.zeros((N, 2))
    dur_b = t_tension - t_ceniza + 1.0
    nb = int(dur_b * SR)
    tb = np.arange(nb) / SR
    dron = (np.sin(2 * np.pi * nota("D1") * tb) + .7 * np.sin(2 * np.pi * nota("A1") * tb)) * env(nb, 3, 1)
    poner(b, estereo(dron * .5), t_ceniza)
    racimo = pad(["D3", "D#3", "A3"], dur_b, .2, ataque=6, caida=1.5) * np.linspace(.4, 1, nb)
    poner(b, estereo(racimo, -.2), t_ceniza, 1.1)
    poner(b, estereo(viento(dur_b, 380), .3), t_ceniza, .25)
    # destello de esperanza cuando los Vélidos leen el mapa (esc 6)
    progresion(b, S[6], S[7], [["D3", "A3", "E4", "F4"], ["A#2", "F3", "D4", "A4"]], 5.5, .45, .8)
    arpegio(b, S[6] + 1, S[7], ["A4", "D5", "E5", "F5", "A5"], 1.1, .16, seed=6)
    musica += b

    # C · tensión → corte a negro → silencio → vidrio
    poner(sfx, estereo(subida(t_corte - t_tension)), t_tension, 1.0)
    cortar(musica, t_corte, .05)
    poner(sfx, estereo(soplo(.35, 800, 5000)), t_corte - .2, .9)

    # D · misterio frío (tras abrirse la grieta) hasta que vuelve el color
    d = np.zeros((N, 2))
    progresion(d, t_vidrio + .4, t_color + .5, [["D3", "F3", "A4", "E5"], ["G2", "D3", "A#3", "E4"], ["A#2", "F3", "A3", "E5"], ["A2", "E3", "G3", "D4"]], 6.0, .35, .9, vib=.002)
    arpegio(d, t_vidrio + 3, t_color - 1, ["D6", "E6", "A5", "F6"], 1.6, .12, seed=4)
    cortar(d, t_color + .6, 1.2)
    musica += d

    # E · el color vuelve (Re mayor, se abre)
    e = np.zeros((N, 2))
    progresion(e, t_color - .4, t_amenaza + 1, [["D2", "F#3", "A3", "E4"], ["G2", "B3", "D4", "F#4"], ["A2", "C#4", "E4", "A4"]], 4.0, .65, 1.1)
    arpegio(e, t_color + .6, t_amenaza, ["D5", "E5", "F#5", "A5", "B5"], .55, .2, seed=5)
    cortar(e, t_amenaza + .6, 1.0)
    musica += e

    # F · amenaza y tormenta
    f = np.zeros((N, 2))
    dur_f = t_desp - t_amenaza + 1.5
    nf = int(dur_f * SR)
    tf = np.arange(nf) / SR
    pulso = np.sin(2 * np.pi * nota("D1") * tf) * (.5 + .5 * np.sign(np.sin(2 * np.pi * 1.1 * tf))) * np.linspace(.3, 1, nf)
    poner(f, estereo(filtro(pulso, "lowpass", 200) * env(nf, 1, 1.4)), t_amenaza, .55)
    poner(f, estereo(pad(["D3", "D#3", "G#3", "A3"], dur_f, .3, ataque=4, caida=1.4) * np.linspace(.5, 1, nf), .2), t_amenaza, 1.0)
    musica += f
    poner(sfx, estereo(viento(S[16] - ev1("tormenta") + 1, 900, .7), -.1), ev1("tormenta"), .55)

    # G · despedida (tierna) con crescendo hasta el blanco
    g = np.zeros((N, 2))
    progresion(g, t_desp, t_blanco + 1.5, [["D2", "F3", "A3", "D4"], ["A#1", "F3", "A#3", "D4"], ["G2", "D3", "A#3", "G4"], ["A1", "E3", "A3", "C#4"]], 4.6, .45, 1.0)
    t_asc = ev1("ascenso")
    nc = int((t_blanco - t_asc + 1.4) * SR)
    coro = pad(["D4", "A4", "D5", "F#5", "A5"], nc / SR, .7, ataque=nc / SR * .9, caida=.4, vib=.004)
    poner(g, estereo(coro), t_asc, 1.3)
    cortar(g, t_blanco + 1.3, .3)
    musica += g

    # H · amanecer (Re mayor luminoso) y final
    h = np.zeros((N, 2))
    progresion(h, t_amanecer - .3, TOTAL + 1, [["D2", "F#3", "A3", "C#4", "E4"], ["C#2", "E3", "A3", "E4"], ["B1", "F#3", "A3", "D4"], ["G1", "D3", "B3", "F#4"]], 4.2, .6, 1.0)
    arpegio(h, t_amanecer + .4, S[20], ["D5", "E5", "F#5", "A5", "B5", "D6"], .45, .24, seed=8, oct_alta=True)
    arpegio(h, S[20] + .5, t_final - 1, ["A4", "D5", "F#5"], 1.4, .14, seed=9)
    nfin = int((TOTAL - t_final + 1) * SR)
    poner(h, estereo(pad(["D2", "A2", "D3", "F#3", "A3", "E4"], nfin / SR, .5, ataque=.6, caida=nfin / SR * .8)), t_final - .2, 1.2)
    poner(h, estereo(campana(nota("D6"), 4)), t_final, .5)
    musica += h

    # ---------------------------------------------------------------- efectos
    bases = [300, 360, 270, 330, 400, 310]
    for k, e_ in enumerate(evs("canto")):
        forma = [(1.0, 1.5, 1.22, 1.32), (1.2, .95, 1.4, 1.1), (1.0, 1.3, 1.6, 1.25)][k % 3]
        poner(sfx, estereo(canto(bases[k % len(bases)], 2.6, forma), (-.5, .5, 0)[k % 3]), e_["t"], .5)
    for e_ in evs("tatuaje") + evs("ruta"):
        poner(sfx, estereo(tintineo(8, .9, 1500, 3800, seed=int(e_["t"]))), e_["t"], .22)
    for e_ in evs("cristal"):
        poner(sfx, estereo(tintineo(26, 2.6, 2500, 7500, seed=int(e_["t"]))), e_["t"], .3)
    poner(sfx, estereo(tintineo(30, 3.0, 2000, 6000, seed=44)), t_ceniza + 1.2, .28)
    poner(sfx, estereo(zumbido(S[8] - ev1("grieta") + 1.0, 110)), ev1("grieta"), .2)
    poner(sfx, estereo(vidrio()), t_vidrio, 1.0)
    poner(sfx, estereo(golpe(46)), t_vidrio, 1.0)
    poner(sfx, estereo(pad(["D5", "A5", "E6", "F#6"], 3.2, .9, ataque=.05, caida=2.6)), ev1("apertura"), .9)
    poner(sfx, estereo(soplo(2.0, 3000, 250)), ev1("caida"), .7)
    poner(sfx, estereo(golpe(60, 1.0)), ev1("caida") + 2.0, .45)
    for e_ in evs("gota"):
        poner(sfx, estereo(gota()), e_["t"], .5)
    poner(sfx, estereo(pad(["D3", "F#3", "A3", "D4", "F#4"], 3.0, .7, ataque=1.0, caida=1.6)), t_color - .3, .9)
    poner(sfx, estereo(zumbido(S[15] - t_amenaza, 73.4)), t_amenaza, .22)
    for e_ in evs("latido"):
        poner(sfx, estereo(latido(e_.get("fuerte", True))), e_["t"], .9)
    poner(sfx, estereo(tintineo(34, 1.2, 1500, 5000, seed=18)), ev1("estallido"), .35)
    poner(sfx, estereo(soplo(1.4, 400, 6000)), t_blanco, .5)
    poner(sfx, estereo(pad(["D3", "A3", "D4", "F#4", "A4", "D5"], 4.0, .8, ataque=.08, caida=3.5)), t_amanecer, .8)
    poner(sfx, estereo(campana(nota("A5"), 3)), evs("titulo")[0]["t"], .35)

    # ---------------------------------------------------------------- mezcla
    musica = reverb(musica, 3.2, .4, seed=1)
    sfx = reverb(sfx, 2.4, .3, seed=2)

    # ducking: la música baja cuando habla Alex
    voz = np.zeros(N)
    for v in DATOS["voz"]:
        i0, i1 = int((v["t"] - .1) * SR), int((v["t"] + v["d"]) * SR)
        voz[max(0, i0):i1] = 1
    k = int(.35 * SR)
    suave = np.convolve(voz, np.ones(k) / k, mode="same")
    musica *= (1 - .62 * suave)[:, None]
    sfx *= (1 - .3 * suave)[:, None]

    # niveles: referencia = volumen medio de la voz
    vs = np.concatenate([sf.read(p)[0] for p in sorted((RAIZ / "voz").glob("e*.wav"))])
    vs = vs[np.abs(vs) > 0.01]
    ref = np.sqrt(np.mean(vs ** 2))
    activo = musica[np.abs(musica[:, 0]) > 1e-5]
    rms_m = np.sqrt(np.mean(activo ** 2)) if len(activo) else 1
    musica *= ref * 10 ** (-5 / 20) / rms_m          # sin voz ~5 dB bajo la voz; con voz ~13 dB
    sfx = norm_pico(sfx, -4.0)
    banda = musica + sfx
    banda = np.tanh(banda * 1.1) / 1.1                 # limitador suave
    banda = norm_pico(banda, -1.5) if np.max(np.abs(banda)) > 10 ** (-1.5 / 20) else banda
    banda *= env(len(banda), .02, 1.5)[:, None]
    out = RAIZ / "audio/banda.wav"
    sf.write(out, banda[:int(TOTAL * SR)].astype(np.float32), SR, subtype="PCM_16")
    print(f"{out.name}: {TOTAL:.1f}s, voz rms {20 * np.log10(ref):.1f} dB, pico banda {20 * np.log10(np.max(np.abs(banda))):.1f} dB")


if __name__ == "__main__":
    main()
