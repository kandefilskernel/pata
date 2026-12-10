"""Transforme un texte en tracés SVG avec la police Fredoka (licence OFL).

Les lettres deviennent des formes : l'imprimeur n'a pas besoin de la police.
"""
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

_cache = {}


def police(chemin, graisse, largeur=100):
    cle = (chemin, graisse, largeur)
    if cle not in _cache:
        f = TTFont(chemin)
        if 'fvar' in f:
            axes = {a.axisTag for a in f['fvar'].axes}
            loc = {'wght': graisse}
            if 'wdth' in axes:
                loc['wdth'] = largeur
            f = instantiateVariableFont(f, loc)
        _cache[cle] = f
    return _cache[cle]


def tracer(f, texte, taille, approche=0):
    """Renvoie (d, largeur, montante, descendante) ; ligne de base à y=0."""
    gs = f.getGlyphSet()
    cmap = f.getBestCmap()
    upm = f['head'].unitsPerEm
    k = taille / upm
    x = 0.0
    morceaux = []
    for ch in texte:
        nom = cmap[ord(ch)]
        pen = SVGPathPen(gs)
        gs[nom].draw(TransformPen(pen, (k, 0, 0, -k, x, 0)))
        d = pen.getCommands()
        if d:
            morceaux.append(d)
        x += f['hmtx'][nom][0] * k + approche
    x -= approche
    os2 = f['OS/2']
    return ' '.join(morceaux), x, os2.sTypoAscender * k, -os2.sTypoDescender * k


def hauteur_x(f, taille):
    return f['OS/2'].sxHeight * taille / f['head'].unitsPerEm


def hauteur_cap(f, taille):
    return f['OS/2'].sCapHeight * taille / f['head'].unitsPerEm
