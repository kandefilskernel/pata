"""Icônes de l'application à partir du logo Pata Leo (../logo-pata-leo).

Le symbole : dans le disque doré du soleil du jour, une maman du marché porte
un panier de produits et de pièces. L'icône ne porte pas de texte : elle doit
se reconnaître sans savoir lire.

Depuis le dossier mobile :  python design/logo.py
Refait les icônes Android (mipmap-*), les icônes web, assets/logo.png (écran
Bienvenue), assets/mchango.png (signature « Une œuvre de Mchango »),
design/logo.png et les icônes et logos de l'administration.
Source : logo-pata-leo/png/pata-leo-symbole-couleur.png (regénéré par
logo-pata-leo/source/logo.py).
"""
from pathlib import Path
from PIL import Image

AUBERGINE = (0x4A, 0x2C, 0x5E, 255)

mobile = Path(__file__).resolve().parent.parent
racine = mobile.parent
SOURCE = racine / 'logo-pata-leo/png/pata-leo-symbole-couleur.png'
VERTICAL = racine / 'logo-pata-leo/png/pata-leo-vertical-couleur.png'

symbole = Image.open(SOURCE).convert('RGBA')
symbole = symbole.crop(symbole.getbbox())  # retire la marge transparente


def pose(taille, part, fond=None):
    """Le symbole centré, sa plus grande dimension = part de la taille."""
    img = Image.new('RGBA', (taille, taille), fond or (0, 0, 0, 0))
    cote = round(taille * part)
    k = cote / max(symbole.size)
    s = symbole.resize((round(symbole.width * k), round(symbole.height * k)), Image.LANCZOS)
    img.alpha_composite(s, ((taille - s.width) // 2, (taille - s.height) // 2))
    return img


def icone(taille):
    """Icône pleine : fond aubergine, symbole bien visible."""
    return pose(taille, 0.84, AUBERGINE)


def avant_plan(taille):
    """Icône adaptative Android : le dessin tient dans la zone sûre (66 % du centre)."""
    return pose(taille, 0.62)


def arriere_plan(taille):
    return Image.new('RGBA', (taille, taille), AUBERGINE)


def masquable(taille):
    """Icône web « maskable » : même règle de zone sûre que l'icône adaptative."""
    return pose(taille, 0.66, AUBERGINE)


if __name__ == '__main__':
    res = mobile / 'android/app/src/main/res'
    for dossier, cote in (('mdpi', 48), ('hdpi', 72), ('xhdpi', 96), ('xxhdpi', 144), ('xxxhdpi', 192)):
        icone(cote).save(res / f'mipmap-{dossier}/ic_launcher.png')
        avant_plan(cote * 9 // 4).save(res / f'mipmap-{dossier}/ic_launcher_foreground.png')
        arriere_plan(cote * 9 // 4).save(res / f'mipmap-{dossier}/ic_launcher_background.png')
    web = mobile / 'web'
    icone(32).save(web / 'favicon.png')
    icone(192).save(web / 'icons/Icon-192.png')
    icone(512).save(web / 'icons/Icon-512.png')
    masquable(192).save(web / 'icons/Icon-maskable-192.png')
    masquable(512).save(web / 'icons/Icon-maskable-512.png')
    pose(288, 1.0).save(mobile / 'assets/logo.png')  # écran Bienvenue : 96 px à l'écran, net jusqu'à 3x
    v = Image.open(VERTICAL).convert('RGBA')
    v.resize((1000, round(v.height * 1000 / v.width)), Image.LANCZOS).save(mobile / 'design/logo.png')
    # Signature « Une œuvre de Mchango » : le logo de la startup, Mchango.
    m = Image.open(racine / 'logo-mchango/png/mchango-horizontal-couleur.png').convert('RGBA')
    m = m.crop(m.getbbox())
    m.resize((540, round(m.height * 540 / m.width)), Image.LANCZOS).save(mobile / 'assets/mchango.png')
    admin = racine / 'admin/public'
    admin.mkdir(exist_ok=True)
    icone(64).save(admin / 'favicon.png')
    pose(160, 1.0).save(admin / 'logo.png')
    svg = (racine / 'logo-mchango/svg/mchango-horizontal-couleur.svg').read_text(encoding='utf-8')
    (admin / 'mchango.svg').write_text(svg, encoding='utf-8')
    # Barre latérale sombre : personnes et nom en blanc, pièce en or.
    (admin / 'mchango-blanc.svg').write_text(svg.replace('#4A2C5E', '#FFFFFF'), encoding='utf-8')
    print('icônes refaites')
