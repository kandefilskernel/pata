"""Pistes de logo Pata Leo (« gagne aujourd'hui ») — un service Mchango."""
import math, sys
A, O, BL = '#4A2C5E', '#E3A72F', '#FFFFFF'
T = 10  # trait des lettres
R, ARC = 20, 12


def mot(c):
    """« pata leo » en traits ronds. Base y=100, hauteur d'x 60→100."""
    d, x, e = [], 0.0, 15
    def rond(cx):
        return f'M{cx+R},80 A{R},{R} 0 1 1 {cx-R},80 A{R},{R} 0 1 1 {cx+R},80 Z'
    # p : rond + fût à gauche qui descend
    cx = x + R
    d.append(rond(cx) + f' M{x},60 V124'); x = cx + R + e
    # a
    cx = x + R
    d.append(rond(cx) + f' M{cx+R},60 V100'); x = cx + R + e
    # t
    d.append(f'M{x},44 V90 A10,10 0 0 0 {x+12},100 M{x-10},62 H{x+14}'); x += 14 + e
    # a
    cx = x + R
    d.append(rond(cx) + f' M{cx+R},60 V100'); x = cx + R + e + 22
    # l
    d.append(f'M{x},32 V100'); x += e
    # e : barre + rond ouvert en bas à droite
    cx = x + R
    ouv = math.radians(40)
    d.append(f'M{cx-R},80 H{cx+R} A{R},{R} 0 1 0 {cx + R*math.cos(ouv):.2f},{80 + R*math.sin(ouv):.2f}')
    x = cx + R + e
    # o
    cx = x + R
    d.append(rond(cx)); x = cx + R
    corps = ''.join(f'<path d="{p}" fill="none" stroke="{c}" stroke-width="{T}" stroke-linecap="round" stroke-linejoin="round"/>' for p in d)
    return corps, x


def soleil_panier(cg, co):
    # Le soleil d'aujourd'hui (une pièce) se lève derrière le panier du marché.
    p = [f'<circle cx="60" cy="50" r="22" fill="{co}"/>']
    for k in range(7):
        a = math.radians(180 + 30 * k)
        p.append(f'<path d="M{60+30*math.cos(a):.1f},{50+30*math.sin(a):.1f} L{60+40*math.cos(a):.1f},{50+40*math.sin(a):.1f}" stroke="{co}" stroke-width="7" stroke-linecap="round"/>')
    p.append(f'<path d="M14,62 H106 L94,108 Q93,112 89,112 H31 Q27,112 26,108 Z" fill="{cg}"/>')
    p.append(f'<path d="M30,78 H90 M34,94 H86" stroke="{BL}" stroke-width="5" stroke-linecap="round"/>')
    return p


def maman_panier(cg, co):
    # Une maman porte sur la tête un panier d'où sort la pièce.
    p = [f'<circle cx="60" cy="58" r="11" fill="{cg}"/>']  # tête
    p.append(f'<path d="M30,112 Q30,76 60,76 Q90,76 90,112 Z" fill="{cg}"/>')  # buste
    p.append(f'<path d="M34,32 H86 L80,46 H40 Z" fill="{cg}"/>')  # panier
    p.append(f'<circle cx="60" cy="20" r="12" fill="{co}"/>')  # pièce
    p.append(f'<path d="M60,46 V47" stroke="{cg}" stroke-width="4"/>')
    return p


def bulle_piece(cg, co):
    # Une bulle de parole (l'app parle) avec la pièce dedans et une flèche qui monte.
    p = [f'<path d="M20,16 H100 Q110,16 110,26 V80 Q110,90 100,90 H52 L32,108 V90 H20 Q10,90 10,80 V26 Q10,16 20,16 Z" fill="{cg}"/>']
    p.append(f'<circle cx="46" cy="53" r="18" fill="{co}"/>')
    p.append(f'<path d="M70,70 L84,52 L96,58 M86,40 H98 V52" fill="none" stroke="{BL}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>')
    return p


def p_monogramme(cg, co):
    # Le « p » de pata : son rond est la pièce du jour, le fût est un étal / un chemin.
    p = [f'<path d="M30,20 V108" stroke="{cg}" stroke-width="18" stroke-linecap="round"/>']
    p.append(f'<circle cx="66" cy="54" r="34" fill="none" stroke="{cg}" stroke-width="18"/>')
    p.append(f'<circle cx="66" cy="54" r="14" fill="{co}"/>')
    return p


pistes = [('1. Le soleil du jour', soleil_panier), ('2. La maman au panier', maman_panier),
          ('3. L\'app qui parle', bulle_piece), ('4. Le « p » pièce', p_monogramme)]
corps_mot, lm = mot(A)
g = ''
for i, (nom, f) in enumerate(pistes):
    y = 20 + i * 190
    g += f'<rect x="20" y="{y}" width="900" height="170" rx="18" fill="#fff"/>'
    g += f'<g transform="translate(50,{y + 25})">' + ''.join(f(A, O)) + '</g>'
    g += f'<g transform="translate(200,{y - 5}) scale(1.05)">{corps_mot}</g>'
    g += (f'<text x="205" y="{y + 150}" font-family="Segoe UI, Arial" font-size="15" letter-spacing="3" fill="#7A7068">UN SERVICE '
          f'<tspan font-weight="700" fill="{A}">MCHANGO</tspan></text>')
    g += f'<rect x="650" y="{y + 25}" width="120" height="120" rx="26" fill="{A}"/><g transform="translate(655,{y + 30}) scale(0.92)">' + ''.join(f(BL, O)) + '</g>'
    g += f'<text x="790" y="{y + 92}" font-family="Segoe UI, Arial" font-size="17" font-weight="700" fill="#1E1A14">{nom.split(". ")[0]}.</text>'
    g += f'<text x="790" y="{y + 115}" font-family="Segoe UI, Arial" font-size="13" fill="#5A5248">{nom.split(". ")[1]}</text>'
open(sys.argv[1], 'w', encoding='utf-8').write(
    f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 940 780" width="1410" height="1170"><rect width="940" height="780" fill="#F3EEE6"/>{g}</svg>')
