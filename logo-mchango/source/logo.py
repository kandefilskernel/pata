"""Logo Mchango : symbole (quatre personnes autour du pot commun) + nom en lettres géométriques.

Tout est dessiné en formes simples (cercles, traits ronds), sans police : imprimable,
brodable, lisible en une seule couleur.
"""
import math
import os
import sys

SORTIE = sys.argv[1]
os.makedirs(SORTIE + '/svg', exist_ok=True)

AUBERGINE = '#4A2C5E'
OR = '#E3A72F'
NOIR = '#1E1A14'
BLANC = '#FFFFFF'

# ---------- Symbole (boîte 120 x 120, centre 60,60) ----------

def symbole(c_gens, c_pot, x=0, y=0, echelle=1.0):
    t = f'translate({x},{y}) scale({echelle})'
    parts = [f'<g transform="{t}">']
    # Le pot commun : une pièce au centre.
    parts.append(f'<circle cx="60" cy="60" r="13" fill="{c_pot}"/>')
    # Cinq personnes assises en cercle, tournées vers le pot : épaules en demi-disque, tête ronde.
    rc, rb, rt, ecart = 22, 13.5, 8, 4
    for k in range(5):
        a = math.radians(-90 + 72 * k)
        ux, uy = math.cos(a), math.sin(a)
        vx, vy = -uy, ux
        bx, by = 60 + rc * ux, 60 + rc * uy
        x0, y0 = bx + rb * vx, by + rb * vy
        x1, y1 = bx - rb * vx, by - rb * vy
        parts.append(f'<path d="M{x0:.2f},{y0:.2f} A{rb},{rb} 0 0 0 {x1:.2f},{y1:.2f} Z" fill="{c_gens}"/>')
        dt = rc + rb + ecart + rt
        parts.append(f'<circle cx="{60 + dt * ux:.2f}" cy="{60 + dt * uy:.2f}" r="{rt}" fill="{c_gens}"/>')
    parts.append('</g>')
    return '\n'.join(parts)


# ---------- Nom « mchango » en traits géométriques ----------
# Ligne de base y=100, hauteur d'x 40 (60→100), ascendante 32, descendante 124. Trait 10.
TRAIT = 10
R = 20  # rayon des lettres rondes
ARCHE = 12  # rayon des arches de m, n, h


def lettres():
    """Renvoie (chemins, largeur) du mot, origine x=0."""
    d = []
    x = 0.0
    esp = 15

    # m
    d.append(f'M{x},60 V100 M{x},72 A{ARCHE},{ARCHE} 0 0 1 {x+24},72 V100 M{x+24},72 A{ARCHE},{ARCHE} 0 0 1 {x+48},72 V100')
    x += 48 + esp
    # c : cercle ouvert à droite
    cx = x + R
    ouv = math.radians(42)
    d.append(f'M{cx + R*math.cos(ouv):.2f},{80 - R*math.sin(ouv):.2f} A{R},{R} 0 1 0 {cx + R*math.cos(ouv):.2f},{80 + R*math.sin(ouv):.2f}')
    x = cx + R * math.cos(ouv) + esp - 2
    # h
    d.append(f'M{x},32 V100 M{x},72 A{ARCHE},{ARCHE} 0 0 1 {x+24},72 V100')
    x += 24 + esp
    # a : rond + fût à droite
    cx = x + R
    d.append(f'M{cx+R},80 A{R},{R} 0 1 1 {cx-R},80 A{R},{R} 0 1 1 {cx+R},80 Z M{cx+R},60 V100')
    x = cx + R + esp
    # n
    d.append(f'M{x},60 V100 M{x},72 A{ARCHE},{ARCHE} 0 0 1 {x+24},72 V100')
    x += 24 + esp
    # g : rond + fût qui descend et revient en crochet
    cx = x + R
    d.append(f'M{cx+R},80 A{R},{R} 0 1 1 {cx-R},80 A{R},{R} 0 1 1 {cx+R},80 Z M{cx+R},60 V106 A{R},{R} 0 0 1 {cx-17},118')
    x = cx + R + esp
    # o
    cx = x + R
    d.append(f'M{cx+R},80 A{R},{R} 0 1 1 {cx-R},80 A{R},{R} 0 1 1 {cx+R},80 Z')
    x = cx + R
    return d, x


def mot(couleur, x=0, y=0, echelle=1.0):
    chemins, _ = lettres()
    corps = ''.join(
        f'<path d="{c}" fill="none" stroke="{couleur}" stroke-width="{TRAIT}" stroke-linecap="round" stroke-linejoin="round"/>'
        for c in chemins
    )
    return f'<g transform="translate({x},{y}) scale({echelle})">{corps}</g>'


LARGEUR_MOT = lettres()[1]


def svg(w, h, contenu, fond=None):
    f = f'<rect width="{w}" height="{h}" fill="{fond}"/>' if fond else ''
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w*4}" height="{h*4}">'
            f'<title>Mchango</title>{f}{contenu}</svg>\n')


def horizontal(c_gens, c_pot, c_mot, fond=None):
    # Symbole 120 à gauche, mot à droite (le mot occupe y 32→124 → centré sur le symbole).
    marge = 16
    w = marge + 120 + 28 + LARGEUR_MOT + TRAIT / 2 + marge
    h = 120 + 2 * marge
    contenu = symbole(c_gens, c_pot, marge, marge) + mot(c_mot, marge + 120 + 28 + TRAIT / 2, marge + 60 - 78)
    return svg(round(w), h, contenu, fond)


def vertical(c_gens, c_pot, c_mot, fond=None):
    marge = 16
    w = max(120, LARGEUR_MOT + TRAIT) + 2 * marge
    h = marge + 120 + 18 + 96 + marge
    contenu = symbole(c_gens, c_pot, (w - 120) / 2, marge) + mot(c_mot, (w - LARGEUR_MOT) / 2, marge + 120 + 18 - 30)
    return svg(round(w), round(h), contenu, fond)


def seul(c_gens, c_pot, fond=None):
    return svg(152, 152, symbole(c_gens, c_pot, 16, 16), fond)


VERSIONS = {
    'couleur': (AUBERGINE, OR, AUBERGINE, None),
    'aubergine': (AUBERGINE, AUBERGINE, AUBERGINE, None),
    'noir': (NOIR, NOIR, NOIR, None),
    'blanc-sur-aubergine': (BLANC, OR, BLANC, AUBERGINE),
    'blanc': (BLANC, BLANC, BLANC, None),
}

for nom, (g, p, m, fond) in VERSIONS.items():
    open(f'{SORTIE}/svg/mchango-horizontal-{nom}.svg', 'w', encoding='utf-8').write(horizontal(g, p, m, fond))
    open(f'{SORTIE}/svg/mchango-vertical-{nom}.svg', 'w', encoding='utf-8').write(vertical(g, p, m, fond))
    open(f'{SORTIE}/svg/mchango-symbole-{nom}.svg', 'w', encoding='utf-8').write(seul(g, p, fond))

print('largeur du mot', LARGEUR_MOT)


# ---------- Planche de présentation, avec un polo ----------

def polo(couleur, logo_svg_inner, x, y):
    """Silhouette simple de polo (240 x 260) avec le logo sur le cœur."""
    corps = (f'<path d="M60,20 L95,8 Q120,30 145,8 L180,20 L232,58 L210,100 L188,88 L188,250 '
             f'Q120,262 52,250 L52,88 L30,100 L8,58 Z" fill="{couleur}" stroke="#00000022" stroke-width="2"/>')
    col = (f'<path d="M95,8 L120,40 L145,8" fill="none" stroke="#00000033" stroke-width="3"/>'
           f'<path d="M120,40 V86" stroke="#00000033" stroke-width="3"/>'
           f'<circle cx="120" cy="56" r="2.6" fill="#00000044"/><circle cx="120" cy="72" r="2.6" fill="#00000044"/>')
    return f'<g transform="translate({x},{y})">{corps}{col}<g transform="translate(131,64) scale(0.098)">{logo_svg_inner}</g></g>'


def contenu_horizontal(c_gens, c_pot, c_mot):
    marge = 16
    return symbole(c_gens, c_pot, marge, marge) + mot(c_mot, marge + 120 + 28 + TRAIT / 2, marge + 60 - 78)


def planche():
    W, H = 1200, 1500
    p = [f'<rect width="{W}" height="{H}" fill="#FAF7F2"/>']
    titre = 'font-family="Segoe UI, Roboto, Arial, sans-serif"'
    p.append(f'<text x="60" y="80" {titre} font-size="34" font-weight="700" fill="{AUBERGINE}">Mchango — identité visuelle</text>')
    p.append(f'<text x="60" y="118" {titre} font-size="18" fill="#5A5248">Cinq personnes autour du pot commun : chacun apporte, le groupe avance ensemble.</text>')
    # Bloc 1 : couleur sur blanc
    p.append(f'<rect x="60" y="150" width="1080" height="300" rx="18" fill="#fff"/>')
    p.append(f'<g transform="translate(150,215) scale(1.35)">{contenu_horizontal(AUBERGINE, OR, AUBERGINE)}</g>')
    # Bloc 2 : blanc sur aubergine / or sur noir
    p.append(f'<rect x="60" y="480" width="530" height="260" rx="18" fill="{AUBERGINE}"/>')
    p.append(f'<g transform="translate(85,555) scale(0.8)">{contenu_horizontal(BLANC, OR, BLANC)}</g>')
    p.append(f'<rect x="610" y="480" width="530" height="260" rx="18" fill="{NOIR}"/>')
    p.append(f'<g transform="translate(635,555) scale(0.8)">{contenu_horizontal(BLANC, OR, BLANC)}</g>')
    # Bloc 3 : une seule couleur + symbole seul
    p.append(f'<rect x="60" y="770" width="530" height="200" rx="18" fill="#fff"/>')
    p.append(f'<g transform="translate(85,810) scale(0.8)">{contenu_horizontal(NOIR, NOIR, NOIR)}</g>')
    p.append(f'<rect x="610" y="770" width="530" height="200" rx="18" fill="#fff"/>')
    for i, (g, o, f) in enumerate([(AUBERGINE, OR, '#fff'), (BLANC, OR, AUBERGINE), (AUBERGINE, AUBERGINE, '#fff')]):
        p.append(f'<rect x="{650 + i*160}" y="800" width="140" height="140" rx="70" fill="{f}" stroke="#E8DCC0"/>')
        p.append(symbole(g, o, 650 + i*160 + 10, 810, 1.0))
    # Bloc 4 : polos
    p.append(f'<text x="60" y="1030" {titre} font-size="22" font-weight="700" fill="{AUBERGINE}">Sur les polos</text>')
    p.append(polo('#FFFFFF', contenu_horizontal(AUBERGINE, OR, AUBERGINE), 90, 1060))
    p.append(polo(AUBERGINE, contenu_horizontal(BLANC, OR, BLANC), 480, 1060))
    p.append(polo('#2B2B2B', contenu_horizontal(BLANC, OR, BLANC), 870, 1060))
    # Couleurs
    p.append(f'<g {titre} font-size="16" fill="#5A5248">'
             f'<rect x="60" y="1400" width="40" height="40" rx="8" fill="{AUBERGINE}"/><text x="112" y="1426">Aubergine #4A2C5E</text>'
             f'<rect x="330" y="1400" width="40" height="40" rx="8" fill="{OR}"/><text x="382" y="1426">Or #E3A72F</text>'
             f'<rect x="560" y="1400" width="40" height="40" rx="8" fill="{NOIR}"/><text x="612" y="1426">Noir #1E1A14</text></g>')
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}">{"".join(p)}</svg>\n'


open(f'{SORTIE}/mchango-planche.svg', 'w', encoding='utf-8').write(planche())
