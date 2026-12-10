"""Logo Pata Leo — un service Mchango.

Symbole : dans le disque doré du soleil du jour, une maman du marché, foulard
(liputa) sur la tête et pagne noué, porte un panier tressé rempli de produits
et de pièces : « pata leo », ce qu'on gagne aujourd'hui.

Nom : police Fredoka (licence SIL OFL, voir OFL.txt), transformée en tracés :
l'imprimeur n'a besoin d'aucune police.

Usage : python source/logo.py <dossier de sortie>
"""
import itertools
import math
import os
import sys

ICI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ICI)
from texte import police, tracer, hauteur_cap  # noqa: E402

SORTIE = sys.argv[1]
os.makedirs(SORTIE + '/svg', exist_ok=True)
FREDOKA = os.path.join(ICI, 'Fredoka.ttf')

AUBERGINE = '#4A2C5E'
OR = '#F2B632'
ROUGE = '#D64532'
BLEU = '#1F86C9'
VERT = '#3E9A4B'
PEAU = '#6B3E26'
CREME = '#FCE9BC'
GRIS = '#857A70'
NOIR = '#1E1A14'
BLANC = '#FFFFFF'

COULEURS = dict(disque=CREME, robe=AUBERGINE, pagne=BLEU, motif=OR, peau=PEAU, foulard=ROUGE,
                panier='#C7832F', tresse='#93591C', panier_bord='#8A5318', feuille=VERT, fruit=ROUGE,
                piece=OR, piece_trait='#C98F12')

# ---------- Symbole : boîte 200 x 200 ----------
CX, CY, RD = 100, 112, 84


def ybord(x):
    return CY + math.sqrt(RD * RD - (x - CX) ** 2)


def elements():
    """Liste (rôle, élément SVG sans couleur, type) dans l'ordre de dessin.

    type : 'disque', 'plein' (forme), 'trait' (ligne épaisse), 'detail' (ornement fin), 'point'.
    """
    e = []
    xl, xr = 60, 140
    e.append(('disque', f'<circle cx="{CX}" cy="{CY}" r="{RD}"/>', 'disque'))
    # Bras levé, avec un coude (derrière la robe : il sort de l'épaule)
    e.append(('peau', '<path d="M78,152 C62,144 53,126 54,110 C55,98 57,88 60,80" stroke-width="10.5"/>', 'trait'))
    # Robe
    e.append(('robe', f'<path d="M92,140 C76,142 66,150 63,166 L{xl},{ybord(xl):.2f} A{RD},{RD} 0 0 0 {xr},{ybord(xr):.2f} '
                      f'L137,166 C134,150 124,142 108,140 Z"/>', 'plein'))
    # Pagne noué en travers
    e.append(('pagne', '<path d="M62,170 L138,158 L139.5,172 L61.5,184 Z"/>', 'plein'))
    for i in range(7):
        t = i / 6
        x, y = 68 + t * 64, 177.5 - t * 12
        e.append(('motif', f'<path d="M{x-4:.2f},{y+2.5:.2f} L{x:.2f},{y-2.5:.2f} L{x+4:.2f},{y+2.5:.2f}" stroke-width="2"/>', 'detail'))
    # Encolure, cou
    e.append(('peau', '<path d="M91,140 Q100,153 109,140 Z"/>', 'plein'))
    e.append(('peau', '<rect x="94" y="126" width="12" height="16" rx="3"/>', 'plein'))
    # Visage et boucles d'oreilles
    e.append(('peau', '<ellipse cx="100" cy="115" rx="14" ry="16"/>', 'plein'))
    e.append(('piece', '<circle cx="86.2" cy="122" r="2.6"/>', 'plein'))
    e.append(('piece', '<circle cx="113.8" cy="122" r="2.6"/>', 'plein'))
    # Foulard haut et son nœud
    e.append(('foulard', '<path d="M84.5,113 C80,100 84,88 99,84.5 C114,83 121,94 116.5,113 C109,104 92,104 84.5,113 Z"/>', 'plein'))
    e.append(('foulard', '<path d="M115,97 C124,88 133,94 127,101.5 C132.5,107 123.5,112 117,106.5 Z"/>', 'plein'))
    for x, y in [(92, 95), (101, 92.5), (110, 95), (96.5, 102), (105.5, 102)]:
        e.append(('motif', f'<circle cx="{x}" cy="{y}" r="1.9"/>', 'point'))
    # Panier tressé
    e.append(('panier', '<path d="M56,62 H144 Q142,86 100,88 Q58,86 56,62 Z"/>', 'plein'))
    e.append(('tresse', '<path d="M65,70 L72,83 M78,67 L84,86.5 M92,67 L95,88 M108,67 L105,88 M122,67 L116,86.5 M135,70 L128,83" stroke-width="2.4"/>', 'detail'))
    e.append(('panier_bord', '<rect x="52" y="57" width="96" height="9" rx="4.5"/>', 'plein'))
    # Main sur le bord du panier
    e.append(('peau', '<circle cx="59.5" cy="76" r="6.5"/>', 'plein'))
    # Produits et pièces
    e.append(('feuille', '<path d="M66,57 C58,38 80,28 92,40 C84,40 72,46 66,57 Z"/>', 'plein'))
    e.append(('fruit', '<circle cx="80" cy="50" r="11"/>', 'plein'))
    e.append(('piece', '<circle cx="101" cy="41" r="15"/>', 'plein'))
    e.append(('piece_trait', '<circle cx="101" cy="41" r="8.5" stroke-width="2.6"/>', 'detail'))
    e.append(('piece', '<circle cx="123" cy="50" r="11.5"/>', 'plein'))
    e.append(('piece_trait', '<circle cx="123" cy="50" r="6.2" stroke-width="2.4"/>', 'detail'))
    e.append(('fruit', '<circle cx="138" cy="55" r="5"/>', 'plein'))
    return e


def _attr(el, attrs):
    return el.replace('/>', f' {attrs}/>', 1)


def symbole_couleur(x=0, y=0, k=1.0):
    out = []
    for role, el, t in elements():
        c = COULEURS[role]
        if t in ('trait', 'detail'):
            out.append(_attr(el, f'fill="none" stroke="{c}" stroke-linecap="round" stroke-linejoin="round"'))
        else:
            out.append(_attr(el, f'fill="{c}"'))
    return f'<g transform="translate({x},{y}) scale({k})">{"".join(out)}</g>'


_ids = itertools.count(1)


def symbole_mono(encre, x=0, y=0, k=1.0):
    """Une seule encre : les parties sont séparées par un fin liseré vide,
    les ornements sont évidés, le disque devient un cercle fin."""
    m = f'pl{next(_ids)}'
    out = []
    for role, el, t in elements():
        if t == 'disque':
            out.append(_attr(el, 'fill="none" stroke="white" stroke-width="4.5"'))
        elif t == 'trait':
            w = float(el.split('stroke-width="')[1].split('"')[0])
            large = el.replace(f'stroke-width="{el.split(chr(115) + "troke-width=" + chr(34))[1].split(chr(34))[0]}"', f'stroke-width="{w + 6}"')
            out.append(_attr(large, 'fill="none" stroke="black" stroke-linecap="round"'))
            out.append(_attr(el, 'fill="none" stroke="white" stroke-linecap="round"'))
        elif t == 'detail':
            out.append(_attr(el, 'fill="none" stroke="black" stroke-linecap="round" stroke-linejoin="round"'))
        elif t == 'point':
            out.append(_attr(el, 'fill="black"'))
        else:
            out.append(_attr(el, 'fill="white" stroke="black" stroke-width="3" paint-order="stroke"'))
    masque = (f'<mask id="{m}" maskUnits="userSpaceOnUse" x="0" y="0" width="200" height="200">'
              f'<rect width="200" height="200" fill="black"/>{"".join(out)}</mask>')
    return (f'<g transform="translate({x},{y}) scale({k})">{masque}'
            f'<rect width="200" height="200" fill="{encre}" mask="url(#{m})"/></g>')


# Partie dessinée du symbole dans sa boîte 200 x 200
SX0, SY0, SX1, SY1 = 14, 25, 186, 197


def symbole(style, x, y, k=1.0):
    if style == 'couleur':
        return symbole_couleur(x, y, k)
    return symbole_mono(style, x, y, k)


# ---------- Nom et signature ----------
F_NOM = police(FREDOKA, 600)
F_SIG = police(FREDOKA, 500)
F_SIG_G = police(FREDOKA, 600)
TAILLE = 100
D_NOM, L_NOM, _, _ = tracer(F_NOM, 'Pata Leo', TAILLE, approche=-1)
CAP = hauteur_cap(F_NOM, TAILLE)
T_SIG = 14.5
APP = 3.4
D_S1, L_S1, _, _ = tracer(F_SIG, 'UN SERVICE ', T_SIG, approche=APP)
D_S2, L_S2, _, _ = tracer(F_SIG_G, 'MCHANGO', T_SIG, approche=APP)
ECART_SIG = 32  # de la ligne de base du nom à celle de la signature


L_SIG = L_S1 + APP + L_S2


def bloc_texte(c_nom, c_sig, c_sig2, x, base, centre=False):
    xs = x + (L_NOM - L_SIG) / 2 if centre else x + 4
    return (f'<path transform="translate({x:.2f},{base:.2f})" d="{D_NOM}" fill="{c_nom}"/>'
            f'<path transform="translate({xs:.2f},{base + ECART_SIG:.2f})" d="{D_S1}" fill="{c_sig}"/>'
            f'<path transform="translate({xs + L_S1 + APP:.2f},{base + ECART_SIG:.2f})" d="{D_S2}" fill="{c_sig2}"/>')


# ---------- Mises en page ----------

def svg(w, h, contenu, fond=None):
    f = f'<rect width="{w:.0f}" height="{h:.0f}" fill="{fond}"/>' if fond else ''
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w:.0f} {h:.0f}" width="{w*4:.0f}" height="{h*4:.0f}">'
            f'<title>Pata Leo — un service Mchango</title>{f}{contenu}</svg>\n')


def contenu_horizontal(style, c_nom, c_sig, c_sig2):
    m = 20
    hs = SY1 - SY0
    xt = m + (SX1 - SX0) + 34
    base = m + hs / 2 - (CAP + ECART_SIG) / 2 + CAP + 2
    c = symbole(style, m - SX0, m - SY0) + bloc_texte(c_nom, c_sig, c_sig2, xt, base)
    return c, xt + L_NOM + m, hs + 2 * m


def contenu_vertical(style, c_nom, c_sig, c_sig2):
    m = 20
    w = L_NOM + 2 * m
    base = m + (SY1 - SY0) + 26 + CAP
    c = symbole(style, (w - 200) / 2, m - SY0) + bloc_texte(c_nom, c_sig, c_sig2, m, base, centre=True)
    return c, w, base + ECART_SIG + m


def contenu_symbole(style):
    m = 16
    return symbole(style, m - SX0, m - SY0), (SX1 - SX0) + 2 * m, (SY1 - SY0) + 2 * m


VERSIONS = {
    # nom : (style du symbole, nom, « UN SERVICE », « MCHANGO », fond)
    'couleur': ('couleur', AUBERGINE, GRIS, AUBERGINE, None),
    'couleur-sur-aubergine': ('couleur', BLANC, '#CDBFD8', BLANC, AUBERGINE),
    'aubergine': (AUBERGINE, AUBERGINE, AUBERGINE, AUBERGINE, None),
    'noir': (NOIR, NOIR, NOIR, NOIR, None),
    'blanc': (BLANC, BLANC, BLANC, BLANC, None),
}

for v, (st, n, s1, s2, fond) in VERSIONS.items():
    for forme, fn in (('horizontal', contenu_horizontal), ('vertical', contenu_vertical)):
        c, w, h = fn(st, n, s1, s2)
        open(f'{SORTIE}/svg/pata-leo-{forme}-{v}.svg', 'w', encoding='utf-8').write(svg(w, h, c, fond))
    c, w, h = contenu_symbole(st)
    open(f'{SORTIE}/svg/pata-leo-symbole-{v}.svg', 'w', encoding='utf-8').write(svg(w, h, c, fond))


# ---------- Planche de présentation ----------

def polo(couleur, inner, iw, x, y, largeur):
    corps = (f'<path d="M60,20 L95,8 Q120,30 145,8 L180,20 L232,58 L210,100 L188,88 L188,250 '
             f'Q120,262 52,250 L52,88 L30,100 L8,58 Z" fill="{couleur}" stroke="#00000022" stroke-width="2"/>')
    col = (f'<path d="M95,8 L120,40 L145,8" fill="none" stroke="#00000033" stroke-width="3"/>'
           f'<path d="M120,40 V86" stroke="#00000033" stroke-width="3"/>'
           f'<circle cx="120" cy="56" r="2.6" fill="#00000044"/><circle cx="120" cy="72" r="2.6" fill="#00000044"/>')
    k = largeur / iw
    return f'<g transform="translate({x},{y})">{corps}{col}<g transform="translate(130,52) scale({k:.4f})">{inner}</g></g>'


def place(contenu, w, h, cx, cy, largeur):
    k = largeur / w
    return f'<g transform="translate({cx - w*k/2:.2f},{cy - h*k/2:.2f}) scale({k:.4f})">{contenu}</g>'


def planche():
    W, H = 1200, 1600
    f = 'font-family="Segoe UI, Roboto, Arial, sans-serif"'
    p = [f'<rect width="{W}" height="{H}" fill="#FAF7F2"/>']
    p.append(f'<text x="60" y="80" {f} font-size="34" font-weight="700" fill="{AUBERGINE}">Pata Leo — identité visuelle</text>')
    p.append(f'<text x="60" y="116" {f} font-size="18" fill="#5A5248">Dans le soleil du jour, une maman du marché porte le panier de ce qu\'elle a gagné aujourd\'hui.</text>')
    ch, wh, hh = contenu_horizontal('couleur', AUBERGINE, GRIS, AUBERGINE)
    p.append(f'<rect x="60" y="145" width="1080" height="360" rx="20" fill="#fff"/>')
    p.append(place(ch, wh, hh, 600, 325, 900))
    ca, _, _ = contenu_horizontal('couleur', BLANC, '#CDBFD8', BLANC)
    cn, _, _ = contenu_horizontal('couleur', BLANC, '#BDB5AA', BLANC)
    p.append(f'<rect x="60" y="530" width="530" height="250" rx="20" fill="{AUBERGINE}"/>')
    p.append(place(ca, wh, hh, 325, 655, 450))
    p.append(f'<rect x="610" y="530" width="530" height="250" rx="20" fill="{NOIR}"/>')
    p.append(place(cn, wh, hh, 875, 655, 450))
    cm, _, _ = contenu_horizontal(AUBERGINE, AUBERGINE, AUBERGINE, AUBERGINE)
    cb, _, _ = contenu_horizontal(BLANC, BLANC, BLANC, BLANC)
    p.append(f'<rect x="60" y="805" width="530" height="230" rx="20" fill="#fff"/>')
    p.append(place(cm, wh, hh, 325, 920, 450))
    p.append(f'<rect x="610" y="805" width="530" height="230" rx="20" fill="#2B2B2B"/>')
    p.append(place(cb, wh, hh, 875, 920, 450))
    p.append(f'<text x="60" y="1090" {f} font-size="22" font-weight="700" fill="{AUBERGINE}">Sur les polos</text>')
    p.append(polo('#FFFFFF', ch, wh, 90, 1115, 82))
    p.append(polo(AUBERGINE, ca, wh, 480, 1115, 82))
    p.append(polo('#2B2B2B', cb, wh, 870, 1115, 82))
    p.append(f'<g {f} font-size="15" fill="#5A5248">')
    for i, (nom, c) in enumerate([('Aubergine', AUBERGINE), ('Or', OR), ('Rouge', ROUGE), ('Bleu', BLEU),
                                  ('Vert', VERT), ('Peau', PEAU), ('Crème', CREME)]):
        x = 60 + i * 158
        p.append(f'<rect x="{x}" y="1420" width="38" height="38" rx="8" fill="{c}" stroke="#00000014"/>'
                 f'<text x="{x + 48}" y="1436">{nom}</text><text x="{x + 48}" y="1454" fill="#8A8178">{c}</text>')
    p.append('</g>')
    p.append(f'<text x="60" y="1535" {f} font-size="16" fill="#5A5248">Symbole seul : icône, manche, casquette, tampon</text>')
    for i, (fd, st) in enumerate([('#FFFFFF', 'couleur'), (AUBERGINE, 'couleur'), ('#FFFFFF', AUBERGINE), ('#2B2B2B', BLANC)]):
        x = 520 + i * 160
        p.append(f'<rect x="{x}" y="1485" width="96" height="96" rx="22" fill="{fd}" stroke="#E8DCC0"/>')
        c, w, h = contenu_symbole(st)
        p.append(place(c, w, h, x + 48, 1533, 86))
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}">{"".join(p)}</svg>\n'


open(f'{SORTIE}/pata-leo-planche.svg', 'w', encoding='utf-8').write(planche())
