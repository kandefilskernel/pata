import 'package:material_ui/material_ui.dart';
import 'package:papicons/papicons.dart';

import '../theme.dart';
import 'icones.dart';

/// Le dessin d'une catégorie : on reconnaît « Légumes » ou « Poisson » sans lire le mot.
/// Les catégories sont écrites par l'équipe Pata, d'où la recherche par morceau de mot ;
/// une catégorie inconnue garde l'icône du colis.
Ico iconeCategorie(String? nom) {
  final n = (nom ?? '').toLowerCase();
  bool a(List<String> mots) => mots.any(n.contains);
  if (a(['légume', 'legume', 'mboga', 'ndunda'])) return PapIcons.strokeRoundedCarrot;
  if (a(['fruit', 'matunda'])) return PapIcons.strokeRoundedApple;
  if (a(['poisson', 'samaki', 'mbisi'])) return PapIcons.strokeRoundedFishFood;
  if (a(['huile', 'mafuta', 'mafuta'])) return PapIcons.strokeRoundedOilBarrel;
  if (a(['œuf', 'oeuf', 'mayi'])) return PapIcons.strokeRoundedEggs;
  if (a(['pain', 'farine', 'mkate', 'mapa'])) return PapIcons.strokeRoundedBread01;
  if (a(['café', 'cafe', 'thé', 'kahawa'])) return PapIcons.strokeRoundedCoffeeBeans;
  if (a(['vêtement', 'vetement', 'habit', 'tissu', 'pagne', 'nguo'])) return PapIcons.strokeRoundedShirt01;
  if (a(['chaussure', 'viatu', 'sapatu'])) return PapIcons.strokeRoundedHanger;
  if (a(['charbon', 'bois', 'makala', 'kuni'])) return PapIcons.strokeRoundedFire;
  if (a(['outil', 'quincaillerie', 'vifaa'])) return PapIcons.strokeRoundedTools;
  if (a(['meuble', 'samani'])) return PapIcons.strokeRoundedSofa01;
  return Ic.inventory2Outlined;
}

/// Grande puce à toucher : dessin + mot, pour filtrer par catégorie (zone d'au moins 56 px).
class PuceCategorie extends StatelessWidget {
  const PuceCategorie({super.key, required this.nom, required this.icone, required this.choisie, required this.onTap});
  final String nom;
  final Ico icone;
  final bool choisie;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      selected: choisie,
      label: nom,
      child: ExcludeSemantics(
        child: Material(
          color: choisie ? Couleurs.vertClair : Colors.white,
          shape: StadiumBorder(
            side: BorderSide(color: choisie ? Couleurs.vert : Couleurs.bordure, width: choisie ? 2 : 1),
          ),
          child: InkWell(
            customBorder: const StadiumBorder(),
            onTap: onTap,
            child: ConstrainedBox(
              constraints: const BoxConstraints(minHeight: 56),
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 16),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icone(icone, size: 26, color: choisie ? Couleurs.vert : Couleurs.gris),
                    const SizedBox(width: 8),
                    Text(nom, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w600)),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
