"""Logo Pata Leo + mchango : deux mamans du marché, en pagne wax et kitambala, qui mettent leurs pièces
dans le même kikapu (panier). Fond bleu ciel barré de rouge et de jaune : les couleurs de la RDC.

Depuis le dossier mobile :  python design/logo.py
Refait les icônes Android (mipmap-*), les icônes web et design/logo.png (icône + « Pata Leo + mchango »).
L'icône ne porte pas de texte : elle doit se reconnaître sans savoir lire.
"""
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont

S = 4  # sur-échantillonnage pour des bords lisses
BLEU_CLAIR, BLEU_FONCE = (0x1E, 0x90, 0xFF), (0x00, 0x4E, 0xA8)
ROUGE = (0xCE, 0x10, 0x21)
JAUNE = (0xF7, 0xD6, 0x18)
PEAU = (0x6B, 0x3E, 0x22)
OR, OR_FONCE = (0xFF, 0xC8, 0x2E), (0xB5, 0x7A, 0x00)
PANIER, PANIER_FONCE = (0xD9, 0x9A, 0x55), (0x8E, 0x5A, 0x2B)
VERT_WAX = (0x0B, 0x8A, 0x4A)
ORANGE_WAX = (0xF2, 0x7A, 0x00)
CREME = (0xFF, 0xF7, 0xEC)


def fond(taille):
    """Bleu ciel en dégradé, traversé du coin bas-gauche au coin haut-droit par une bande rouge bordée de jaune."""
    vertical = Image.linear_gradient('L')
    ligne = Image.blend(vertical, vertical.rotate(90), 0.5).resize((taille, taille))  # (x + y) / 2
    img = Image.composite(Image.new('RGB', (taille, taille), BLEU_FONCE), Image.new('RGB', (taille, taille), BLEU_CLAIR), ligne)
    d = ImageDraw.Draw(img)
    t = taille
    for largeur, couleur in ((0.17, JAUNE), (0.11, ROUGE)):
        e = largeur * t / 2
        d.polygon([(-e, t - e), (t - e, -e), (t + e, e), (e, t + e)], fill=couleur)
    return img.convert('RGBA')


def tissu(taille, base, motif, motif2, forme):
    """Un pagne wax : couleur de fond, cercles concentriques en quinconce. forme : 'cercles' ou 'losanges'."""
    img = Image.new('RGBA', (taille, taille), base + (255,))
    d = ImageDraw.Draw(img)
    pas = taille // 7
    for j in range(-1, 9):
        for i in range(-1, 9):
            cx = i * pas + (pas // 2 if j % 2 else 0)
            cy = j * pas
            r = pas * 0.42
            if forme == 'cercles':
                d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=motif)
                d.ellipse([cx - r * 0.6, cy - r * 0.6, cx + r * 0.6, cy + r * 0.6], fill=motif2)
                d.ellipse([cx - r * 0.25, cy - r * 0.25, cx + r * 0.25, cy + r * 0.25], fill=base)
            else:
                d.polygon([(cx, cy - r), (cx + r, cy), (cx, cy + r), (cx - r, cy)], fill=motif)
                q = r * 0.5
                d.polygon([(cx, cy - q), (cx + q, cy), (cx, cy + q), (cx - q, cy)], fill=motif2)
    return img


def scene(taille):
    """Les mamans, les pièces et le kikapu, sur fond transparent, dans un carré de 512 « unités »."""
    k = taille / 512
    img = Image.new('RGBA', (taille, taille), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    def e(x0, y0, x1, y1, c):
        d.ellipse([x0 * k, y0 * k, x1 * k, y1 * k], fill=c)

    def pagne(x0, y0, x1, y1, motif):
        """Le buste : un demi-disque taillé dans le tissu wax."""
        masque = Image.new('L', (taille, taille), 0)
        ImageDraw.Draw(masque).pieslice([x0 * k, y0 * k, x1 * k, y1 * k], 180, 360, fill=255)
        img.paste(motif, (0, 0), masque)

    def kitambala(cx, haut, couleur, motif, noeud_droite):
        """Foulard noué haut sur la tête, avec le nœud en éventail."""
        masque = Image.new('L', (taille, taille), 0)
        m = ImageDraw.Draw(masque)
        m.pieslice([(cx - 66) * k, (haut + 30) * k, (cx + 66) * k, (haut + 160) * k], 180, 360, fill=255)
        m.rounded_rectangle([(cx - 56) * k, haut * k, (cx + 56) * k, (haut + 70) * k], radius=40 * k, fill=255)
        nx = cx + (44 if noeud_droite else -44)
        for angle in (-38, 0, 38):  # les trois pans du nœud
            c = Image.new('L', (taille, taille), 0)
            ImageDraw.Draw(c).ellipse([(nx - 20) * k, (haut - 34) * k, (nx + 20) * k, (haut + 22) * k], fill=255)
            c = c.rotate(angle, center=(nx * k, (haut + 10) * k))
            masque.paste(255, (0, 0), c)
        couche = tissu(taille, couleur, motif, couleur, 'losanges')
        img.paste(couche, (0, 0), masque)

    # Maman de gauche : pagne jaune à cercles rouges, kitambala rouge
    pagne(34, 300, 270, 536, tissu(taille, JAUNE, ROUGE, ORANGE_WAX, 'cercles'))
    e(102, 196, 212, 306, PEAU)
    kitambala(157, 136, ROUGE, JAUNE, noeud_droite=False)
    # Maman de droite : pagne vert à cercles jaunes, kitambala rouge
    pagne(242, 300, 478, 536, tissu(taille, VERT_WAX, JAUNE, ORANGE_WAX, 'cercles'))
    e(300, 196, 410, 306, PEAU)
    kitambala(355, 136, JAUNE, VERT_WAX, noeud_droite=True)
    d = ImageDraw.Draw(img)

    # Pièces qui tombent dans le kikapu : le mchango de chacune
    for cx, cy, r in ((216, 104, 30), (300, 64, 34), (256, 168, 28)):
        e(cx - r, cy - r, cx + r, cy + r, OR_FONCE)
        e(cx - r + 6, cy - r + 6, cx + r - 6, cy + r - 6, OR)
        d.line([cx * k, (cy - r * 0.45) * k, cx * k, (cy + r * 0.45) * k], fill=OR_FONCE, width=max(2, int(5 * k)))

    # Kikapu tressé, devant les deux mamans, déjà plein de pièces
    for cx in (214, 256, 298):
        e(cx - 26, 312, cx + 26, 348, OR_FONCE)
        e(cx - 21, 315, cx + 21, 343, OR)
    d.polygon([(160 * k, 348 * k), (352 * k, 348 * k), (330 * k, 452 * k), (182 * k, 452 * k)], fill=PANIER)
    for y in (380, 414):
        d.line([(166 * k, y * k), (346 * k, y * k)], fill=PANIER_FONCE, width=int(7 * k))
    for x in (206, 256, 306):
        d.line([(x * k, 352 * k), ((x + (256 - x) * 0.15) * k, 450 * k)], fill=PANIER_FONCE, width=int(6 * k))
    d.rounded_rectangle([148 * k, 330 * k, 364 * k, 354 * k], radius=12 * k, fill=PANIER_FONCE)

    # Contour crème autour de tout le dessin : les mamans se détachent du bleu, du rouge et du jaune.
    epaisseur = max(3, int(9 * k)) | 1
    contour = img.getchannel('A').filter(ImageFilter.MaxFilter(epaisseur))
    out = Image.new('RGBA', (taille, taille), CREME + (0,))
    out.putalpha(contour)
    out.alpha_composite(img)
    return out


def icone(taille):
    g = taille * S
    img = fond(g)
    img.alpha_composite(scene(g))
    masque = Image.new('L', (g, g), 0)
    ImageDraw.Draw(masque).rounded_rectangle([0, 0, g - 1, g - 1], radius=int(g * 0.22), fill=255)
    out = Image.new('RGBA', (g, g), (0, 0, 0, 0))
    out.paste(img, (0, 0), masque)
    return out.resize((taille, taille), Image.LANCZOS)


def avant_plan(taille):
    """Icône adaptative Android : le dessin tient dans la zone sûre du centre ; le fond est ic_launcher_background.png."""
    g = taille * S
    out = Image.new('RGBA', (g, g), (0, 0, 0, 0))
    interieur = int(g * 0.62)
    out.alpha_composite(scene(interieur), ((g - interieur) // 2, (g - interieur) // 2))
    return out.resize((taille, taille), Image.LANCZOS)


def arriere_plan(taille):
    return fond(taille * S).resize((taille, taille), Image.LANCZOS)


def masquable(taille):
    """Icône web « maskable » : fond plein, dessin dans la zone sûre (80 % du centre)."""
    g = taille * S
    out = fond(g)
    interieur = int(g * 0.8)
    out.alpha_composite(scene(interieur), ((g - interieur) // 2, (g - interieur) // 2))
    return out.resize((taille, taille), Image.LANCZOS)


def police(taille, gras):
    for nom in (('segoeuib.ttf', 'arialbd.ttf') if gras else ('segoeui.ttf', 'arial.ttf')):
        try:
            return ImageFont.truetype(nom, taille)
        except OSError:
            pass
    return ImageFont.load_default()


def logo():
    l, h = 1600, 512
    img = Image.new('RGBA', (l * S, h * S), CREME + (255,))
    img.alpha_composite(icone(440).resize((440 * S, 440 * S), Image.LANCZOS), (36 * S, 36 * S))
    d = ImageDraw.Draw(img)
    d.text((540 * S, 70 * S), 'Pata Leo', font=police(190 * S, True), fill=BLEU_FONCE)
    d.text((548 * S, 300 * S), '+ mchango', font=police(120 * S, True), fill=ROUGE)
    d.rounded_rectangle([552 * S, 456 * S, 1180 * S, 470 * S], radius=7 * S, fill=JAUNE)
    return img.resize((l, h), Image.LANCZOS)


if __name__ == '__main__':
    mobile = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent
    res = mobile / 'android/app/src/main/res'
    grande = icone(512)
    for dossier, cote in (('mdpi', 48), ('hdpi', 72), ('xhdpi', 96), ('xxhdpi', 144), ('xxxhdpi', 192)):
        grande.resize((cote, cote), Image.LANCZOS).save(res / f'mipmap-{dossier}/ic_launcher.png')
        avant_plan(cote * 9 // 4).save(res / f'mipmap-{dossier}/ic_launcher_foreground.png')
        arriere_plan(cote * 9 // 4).save(res / f'mipmap-{dossier}/ic_launcher_background.png')
    web = mobile / 'web'
    grande.resize((32, 32), Image.LANCZOS).save(web / 'favicon.png')
    grande.resize((192, 192), Image.LANCZOS).save(web / 'icons/Icon-192.png')
    grande.save(web / 'icons/Icon-512.png')
    masquable(192).save(web / 'icons/Icon-maskable-192.png')
    masquable(512).save(web / 'icons/Icon-maskable-512.png')
    logo().save(mobile / 'design/logo.png')
    (mobile / 'assets').mkdir(exist_ok=True)
    icone(288).save(mobile / 'assets/logo.png')  # écran Bienvenue : 96 px à l'écran, net jusqu'à 3x
    print('Icones et logo refaits.')
