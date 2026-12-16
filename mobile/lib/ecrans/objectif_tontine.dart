import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../i18n/textes.dart';
import '../theme.dart';
import '../widgets/elements.dart';
import '../widgets/icones.dart';
import '../widgets/voix.dart';
import 'carnet.dart';
import 'likelemba_plus.dart' show AppelLikelemba;

/// Les buts qu'on peut se fixer dans une tontine : une icône et un mot chacun (se reconnaît sans lire).
/// Les clés sont celles du serveur (OBJECTIFS_LIKELEMBA).
const _objectifs = <(String, Ico)>[
  ('loyer', Ic.maison),
  ('ecole', Ic.menuBookOutlined),
  ('parcelle', Ic.terrain),
  ('commerce', Ic.storefrontOutlined),
  ('moto', Ic.moto),
  ('deuil', Ic.caisseSociale),
  ('dot', Ic.starRounded),
  ('soins', Ic.shieldOutlined),
  ('autre', Ic.savingsOutlined),
];

Ico _iconeObjectif(String cle) => _objectifs.where((o) => o.$1 == cle).firstOrNull?.$2 ?? Ic.savingsOutlined;

/// « Mon but » : pourquoi je cotise (loyer, école…), et où j'en suis. Personne d'autre ne le voit.
class BlocObjectif extends StatelessWidget {
  const BlocObjectif({super.key, required this.likelemba, required this.occupe, required this.appeler});
  final Map<String, dynamic> likelemba;
  final bool occupe;
  final AppelLikelemba appeler;

  Future<void> _choisir(BuildContext context, String? actuel) async {
    final choix = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      builder: (context) => SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(20, 18, 20, 20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(context.t('objectif_titre'), style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w700)),
                  ),
                  BoutonEcouter('${context.t('objectif_titre')}. ${context.t('objectif_aide')}'),
                ],
              ),
              const SizedBox(height: 4),
              Text(context.t('objectif_aide'), style: const TextStyle(fontSize: 16, color: Couleurs.gris)),
              const SizedBox(height: 14),
              Wrap(
                spacing: 10,
                runSpacing: 10,
                children: [
                  for (final (cle, icone) in _objectifs)
                    SizedBox(
                      width: 100,
                      child: Carte(
                        couleur: actuel == cle ? Couleurs.vertClair : Colors.white,
                        bordure: actuel == cle ? Couleurs.vert : Couleurs.bordure,
                        onTap: () => Navigator.of(context).pop(cle),
                        child: Padding(
                          padding: const EdgeInsets.symmetric(vertical: 4),
                          child: Column(
                            children: [
                              Icone(icone, size: 34, color: Couleurs.marque),
                              const SizedBox(height: 6),
                              Text(context.t('objectif_$cle'),
                                  textAlign: TextAlign.center, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                            ],
                          ),
                        ),
                      ),
                    ),
                ],
              ),
              if (actuel != null)
                TextButton(
                  onPressed: () => Navigator.of(context).pop(''),
                  child: Text(context.t('objectif_retirer'), style: const TextStyle(fontSize: 16)),
                ),
            ],
          ),
        ),
      ),
    );
    if (choix == null || choix == actuel) return;
    await appeler(
      (api) => api.put('/likelembas/${likelemba['id']}/moi', {'objectif': choix.isEmpty ? null : choix}),
      succes: 'enregistre',
    );
  }

  @override
  Widget build(BuildContext context) {
    final o = likelemba['monObjectif'] as Map<String, dynamic>?;
    if (o == null) {
      return Padding(
        padding: const EdgeInsets.only(top: 10),
        child: Carte(
          onTap: occupe ? null : () => _choisir(context, null),
          child: Row(
            children: [
              const Icone(Ic.savingsOutlined, size: 30, color: Couleurs.marque),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(context.t('objectif_titre'), style: const TextStyle(fontSize: 15, color: Couleurs.gris)),
                    Text(context.t('objectif_choisir'), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                  ],
                ),
              ),
              const Icone(Ic.chevronRight, color: Couleurs.gris),
            ],
          ),
        ),
      );
    }
    final cle = o['cle'] as String;
    final faites = o['faites'] as int;
    final total = o['total'] as int;
    final devise = likelemba['devise'] as String?;
    final prochain = o['prochainTour'] as int?;
    final pot = argent(o['pot'] as num, devise);
    final progression = context.t('objectif_progression', {'k': faites, 'n': total});
    final tousRecus = (o['recus'] as int) >= (o['jetons'] as List<dynamic>).where((e) => e == 'pot' || e == 'pot_recu').length;
    final recevoir = tousRecus
        ? context.t('objectif_pot_recu', {'montant': pot})
        : prochain == null
            ? context.t('objectif_pot_attente', {'montant': pot})
            : context.t('objectif_pot', {'montant': pot, 'tour': prochain});
    final mot = context.t('objectif_$cle');
    return Padding(
      padding: const EdgeInsets.only(top: 10),
      child: Carte(
        onTap: occupe ? null : () => _choisir(context, cle),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Container(
                  width: 52,
                  height: 52,
                  decoration: const BoxDecoration(color: Couleurs.marqueClair, shape: BoxShape.circle),
                  alignment: Alignment.center,
                  child: Icone(_iconeObjectif(cle), size: 30, color: Couleurs.marque),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(context.t('objectif_titre'), style: const TextStyle(fontSize: 15, color: Couleurs.gris)),
                      Text(mot, style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800)),
                    ],
                  ),
                ),
                BoutonEcouter('${context.t('objectif_titre')} : $mot. $progression. $recevoir'),
              ],
            ),
            const SizedBox(height: 12),
            Jetons(etats: (o['jetons'] as List<dynamic>).cast<String>()),
            const SizedBox(height: 8),
            Text(progression, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
            Text(recevoir, style: const TextStyle(fontSize: 16, color: Couleurs.gris)),
          ],
        ),
      ),
    );
  }
}

/// Un jeton par tour, comme les cases cochées du carnet : payé (vert, coche), mon pot (étoile dorée : pleine
/// une fois le pot reçu et confirmé, vide avant),
/// en retard (rouge, point d'exclamation), à venir (cercle vide). Couleur et forme : on lit sans lire.
class Jetons extends StatelessWidget {
  const Jetons({super.key, required this.etats, this.taille = 30});
  final List<String> etats;
  final double taille;

  @override
  Widget build(BuildContext context) {
    return Wrap(
      spacing: 6,
      runSpacing: 6,
      children: [
        for (final e in etats)
          Container(
            width: taille,
            height: taille,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: switch (e) {
                'paye' => Couleurs.vert,
                'pot_recu' => const Color(0xFFD29A00),
                _ => Colors.white,
              },
              border: Border.all(
                color: switch (e) {
                  'paye' => Couleurs.vert,
                  'pot' || 'pot_recu' => const Color(0xFFD29A00),
                  'retard' => Couleurs.rouge,
                  _ => Couleurs.bordure,
                },
                width: 2,
              ),
            ),
            alignment: Alignment.center,
            child: switch (e) {
              'paye' => Icone(Ic.check, size: taille * 0.6, color: Colors.white),
              'pot_recu' => Icone(Ic.starRounded, size: taille * 0.6, color: Colors.white),
              'pot' => Icone(Ic.starRounded, size: taille * 0.6, color: const Color(0xFFD29A00)),
              'retard' => Icone(Ic.warningAmberRounded, size: taille * 0.6, color: Couleurs.rouge),
              _ => null,
            },
          ),
      ],
    );
  }
}

/// C'est mon tour de recevoir : un vrai moment de fête, dit à voix haute (une fois à l'ouverture)
/// avec une vibration, plutôt qu'un simple montant.
class CarteFelicitations extends StatefulWidget {
  const CarteFelicitations({super.key, required this.likelemba, required this.nom});
  final Map<String, dynamic> likelemba;
  final String nom;

  @override
  State<CarteFelicitations> createState() => _CarteFelicitationsState();
}

class _CarteFelicitationsState extends State<CarteFelicitations> {
  bool _dit = false;

  String _message(BuildContext context, {required bool horsBuild}) {
    final l = widget.likelemba;
    String t(String cle, [Map<String, Object> p = const {}]) => horsBuild ? context.tHorsBuild(cle, p) : context.t(cle, p);
    final cagnotte = l['cagnotte'] as int;
    final montant = argentParle(l['tourPartage'] == true ? cagnotte ~/ 2 : cagnotte, l['devise'] as String?);
    final phrases = [t('felicitations_tour', {'nom': widget.nom, 'montant': montant})];
    final cle = (l['monObjectif'] as Map<String, dynamic>?)?['cle'] as String?;
    if (cle != null) phrases.add(t('felicitations_but', {'but': t('objectif_$cle').toLowerCase()}));
    return phrases.join(' ');
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_dit) return;
    _dit = true;
    HapticFeedback.heavyImpact();
    Voix.dire(_message(context, horsBuild: true));
  }

  @override
  Widget build(BuildContext context) {
    final message = _message(context, horsBuild: false);
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0.85, end: 1),
      duration: const Duration(milliseconds: 600),
      curve: Curves.elasticOut,
      builder: (context, echelle, enfant) => Transform.scale(scale: echelle, child: enfant),
      child: Carte(
        couleur: const Color(0xFFFFF4D6),
        bordure: const Color(0xFFD29A00),
        child: Row(
          children: [
            const Icone(Ic.starRounded, size: 44, color: Color(0xFFD29A00)),
            const SizedBox(width: 12),
            Expanded(
              child: Text(message, style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w800)),
            ),
            BoutonEcouter(message),
          ],
        ),
      ),
    );
  }
}

/// Mon pot de ce tour est déjà remis et confirmé : plus besoin de le fêter ni de le réclamer.
bool potRecuCeTour(Map<String, dynamic> l, String? moiId) => ((l['remises'] as List<dynamic>?) ?? const [])
    .cast<Map<String, dynamic>>()
    .any((r) => r['tour'] == l['tour'] && r['beneficiaireId'] == moiId && r['statut'] == 'recue');

/// Sur la liste des tontines : l'icône de mon but et mes jetons en petit.
class MiniObjectif extends StatelessWidget {
  const MiniObjectif({super.key, required this.objectif});
  final Map<String, dynamic> objectif;

  @override
  Widget build(BuildContext context) {
    final cle = objectif['cle'] as String;
    return Padding(
      padding: const EdgeInsets.only(top: 8),
      child: Row(
        children: [
          Icone(_iconeObjectif(cle), size: 22, color: Couleurs.marque),
          const SizedBox(width: 8),
          Expanded(child: Jetons(etats: (objectif['jetons'] as List<dynamic>).cast<String>(), taille: 20)),
        ],
      ),
    );
  }
}
