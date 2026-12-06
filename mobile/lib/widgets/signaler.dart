import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../api/api_client.dart';
import '../i18n/textes.dart';
import '../theme.dart';
import 'elements.dart';
import 'voix.dart';
import 'icones.dart';

/// Ce qu'on signale : une photo (par son adresse) ou un collègue.
class CibleSignalement {
  const CibleSignalement.photo(String this.photoUrl) : vendeurId = null;
  const CibleSignalement.vendeur(String this.vendeurId) : photoUrl = null;
  final String? photoUrl;
  final String? vendeurId;

  Map<String, Object> get corps =>
      photoUrl != null ? {'cible': 'photo', 'photoUrl': photoUrl!} : {'cible': 'vendeur', 'vendeurId': vendeurId!};
}

/// Petit bouton drapeau « Signaler » : ouvre le choix du motif.
class BoutonSignaler extends StatelessWidget {
  const BoutonSignaler(this.cible, {super.key, this.surFondSombre = false});
  final CibleSignalement cible;
  final bool surFondSombre;

  @override
  Widget build(BuildContext context) {
    final couleur = surFondSombre ? Colors.white : Couleurs.gris;
    return TextButton.icon(
      style: TextButton.styleFrom(foregroundColor: couleur, minimumSize: const Size(0, 48)),
      onPressed: () => signaler(context, cible),
      icon: const Icone(Ic.flagOutlined, size: 22),
      label: Text(context.t('signaler'), style: const TextStyle(fontSize: 16)),
    );
  }
}

/// Une question, trois grandes réponses (icône, mot, voix) : on peut signaler sans savoir lire.
Future<void> signaler(BuildContext context, CibleSignalement cible) async {
  final motif = await showModalBottomSheet<String>(
    context: context,
    showDragHandle: true,
    builder: (contexte) {
      final estPhoto = cible.photoUrl != null;
      final question = contexte.t(estPhoto ? 'signaler_photo_question' : 'signaler_vendeur_question');
      Widget choix(String motif, Ico icone, String cle) => Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: Row(
              children: [
                Expanded(
                  child: GrosBouton(
                    couleur: Couleurs.orangeClair,
                    couleurTexte: Couleurs.texte,
                    icone: icone,
                    texte: contexte.t(cle),
                    onTap: () => Navigator.pop(contexte, motif),
                  ),
                ),
                const SizedBox(width: 8),
                BoutonEcouter(contexte.t(cle)),
              ],
            ),
          );
      return SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 12),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(children: [
                Expanded(child: Text(question, style: const TextStyle(fontSize: 21, fontWeight: FontWeight.w700))),
                BoutonEcouter(question),
              ]),
              const SizedBox(height: 12),
              if (estPhoto) choix('photo_choquante', Ic.hideImageOutlined, 'motif_photo_choquante'),
              choix('malhonnete', Ic.moneyOff, 'motif_malhonnete'),
              choix('autre', Ic.flagOutlined, 'motif_autre'),
            ],
          ),
        ),
      );
    },
  );
  if (motif == null || !context.mounted) return;

  final api = context.read<ApiClient>();
  final merci = context.tHorsBuild('signalement_envoye');
  final horsLigne = context.tHorsBuild('hors_ligne');
  try {
    await api.post('/signalements', {...cible.corps, 'motif': motif});
    if (context.mounted) annoncer(context, merci);
    Voix.dire(merci);
  } on HorsLigneException {
    if (context.mounted) annoncer(context, horsLigne);
  } on ApiException catch (e) {
    if (context.mounted) annoncer(context, e.message);
  }
}
