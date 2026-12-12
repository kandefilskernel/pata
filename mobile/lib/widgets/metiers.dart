import 'package:material_ui/material_ui.dart';

import '../i18n/textes.dart';
import '../theme.dart';
import 'elements.dart';
import 'icones.dart';
import 'voix.dart';

/// Ce que fait la personne, choisi à l'inscription (« Je suis… ») : un dessin, une couleur et un mot,
/// pour qui ne lit pas. Le vendeur travaille au marché ; les autres donnent une ville et leurs quartiers.
class Metier {
  const Metier(this.cle, this.icone, this.couleur, {this.suggestions = const []});

  /// La valeur envoyée au serveur : vendeur, commissionnaire, terrains, transporteur ou artisan.
  final String cle;
  final Ico icone;
  final Color couleur;

  /// À toucher au lieu d'écrire, pour le transporteur (son moyen) et l'artisan (sa spécialité).
  final List<String> suggestions;

  bool get auMarche => cle == 'vendeur';

  /// Le moyen de transport ou la spécialité est demandé (le vendeur, lui, dit ce qu'il vend).
  bool get aSpecialite => cle == 'transporteur' || cle == 'artisan';

  /// Le nom du métier : « Vendeur au marché », « Commissionnaire »…
  String nom(BuildContext context) => context.t('metier_$cle');

  /// Une phrase qui explique le métier, sous le nom et dite par la voix.
  String explication(BuildContext context) => context.t('metier_${cle}_sous');

  /// Le libellé et l'exemple du champ « emplacement » : étal pour le vendeur, quartiers pour les autres.
  String libelleEmplacement(BuildContext context) => context.t(auMarche ? 'emplacement' : 'quartiers_$cle');
  String exempleEmplacement(BuildContext context) => context.t(auMarche ? 'ex_emplacement' : 'ex_quartiers_$cle');

  /// Le libellé et l'exemple du champ « catégorie » : ce que je vends, mon moyen de transport, mon métier.
  String libelleSpecialite(BuildContext context) => context.t(auMarche ? 'ce_que_je_vends' : 'specialite_$cle');
  String exempleSpecialite(BuildContext context) => context.t(auMarche ? 'ex_vends' : 'ex_specialite_$cle');

  static const vendeur = Metier('vendeur', Ic.storefrontOutlined, Couleurs.marque);
  static const commissionnaire = Metier('commissionnaire', Ic.maison, Couleurs.bleu);
  static const terrains = Metier('terrains', Ic.terrain, Couleurs.vertFonce);
  static const transporteur = Metier(
    'transporteur',
    Ic.moto,
    Couleurs.orange,
    suggestions: ['Taxi-moto', 'Pousse-pousse', 'Porteur', 'Camionnette', 'Taxi'],
  );
  static const artisan = Metier(
    'artisan',
    Ic.outils,
    Couleurs.rouge,
    suggestions: ['Couturier', 'Cordonnier', 'Réparateur de téléphones', 'Coiffeur', 'Menuisier', 'Soudeur'],
  );

  static const tous = [vendeur, commissionnaire, terrains, transporteur, artisan];

  /// Les métiers de l'annuaire de « Mon réseau », à côté des vendeurs du marché.
  static const services = [commissionnaire, terrains, transporteur, artisan];

  static Metier de(String? cle) => tous.firstWhere((m) => m.cle == cle, orElse: () => vendeur);
}

/// Une grande carte de métier : dessin rond, nom, explication et la voix qui la lit.
class CarteMetier extends StatelessWidget {
  const CarteMetier({super.key, required this.metier, required this.onTap, this.choisi = false, this.fleche = true});

  final Metier metier;
  final VoidCallback onTap;
  final bool choisi;
  final bool fleche;

  @override
  Widget build(BuildContext context) {
    return Carte(
      onTap: onTap,
      couleur: choisi ? metier.couleur.withValues(alpha: 0.10) : Colors.white,
      bordure: choisi ? metier.couleur : Couleurs.bordure,
      child: Row(
        children: [
          Expanded(
            child: LigneCarte(
              icone: metier.icone,
              couleur: metier.couleur,
              titre: metier.nom(context),
              sousTitre: metier.explication(context),
              fleche: fleche,
            ),
          ),
          const SizedBox(width: 6),
          BoutonEcouter('${metier.nom(context)}. ${metier.explication(context)}', taille: 36),
        ],
      ),
    );
  }
}

/// Puces à toucher pour remplir un champ (moyen de transport, spécialité) ; le champ reste libre.
class SuggestionsTexte extends StatelessWidget {
  const SuggestionsTexte({super.key, required this.champ, required this.suggestions});
  final TextEditingController champ;
  final List<String> suggestions;

  @override
  Widget build(BuildContext context) {
    if (suggestions.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: 8),
      child: ListenableBuilder(
        listenable: champ,
        builder: (context, _) => Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            for (final s in suggestions)
              ChoiceChip(
                label: Text(s, style: const TextStyle(fontSize: 16)),
                selected: champ.text.trim().toLowerCase() == s.toLowerCase(),
                onSelected: (_) => champ.text = s,
              ),
          ],
        ),
      ),
    );
  }
}
