import 'package:flutter_tts/flutter_tts.dart';
import 'package:material_ui/material_ui.dart';

import '../i18n/textes.dart';
import '../theme.dart';
import 'icones.dart';

/// Lecture à voix haute (Pata.pdf, règles de conception : « icônes et voix pour limiter le texte ») :
/// une vendeuse qui ne lit pas touche le haut-parleur et entend ce que dit l'écran.
class Voix {
  static final _tts = FlutterTts();
  static String? _langueReglee;

  static Future<void> dire(String texte) async {
    if (_langueReglee != langueCourante) {
      // Kiswahili si le téléphone a cette voix. Le lingála n'a pas de voix : la voix française
      // le lit correctement, son orthographe se prononce presque comme le français.
      final voulue = langueCourante == 'sw' ? 'sw-KE' : 'fr-FR';
      final dispo = await _tts.isLanguageAvailable(voulue) == true;
      await _tts.setLanguage(dispo ? voulue : 'fr-FR');
      await _tts.setSpeechRate(0.45); // lentement
      _langueReglee = langueCourante;
    }
    await _tts.stop();
    await _tts.speak(texte);
  }

  static Future<void> arreter() => _tts.stop();
}

/// 5000 CDF → « 5000 francs congolais », pour la voix (« 5 000 FC » se lit mal).
String argentParle(num montant, String? devise) =>
    '${montant.round()} ${texte(langueCourante, devise == 'USD' ? 'mot_dollars' : 'mot_francs')}';

/// « 0811111103 » → « 0 8 1 1 1 1 1 1 0 3 » : un numéro se dit chiffre par chiffre.
String chiffresParles(String chiffres) => chiffres.replaceAll(RegExp(r'[^0-9]'), '').split('').join(' ');

/// Rond haut-parleur « Écouter » : lit [texte] à voix haute.
class BoutonEcouter extends StatelessWidget {
  const BoutonEcouter(this.texte, {super.key, this.taille = 30});
  final String texte;
  final double taille;

  @override
  Widget build(BuildContext context) {
    return IconButton.filledTonal(
      iconSize: taille,
      style: IconButton.styleFrom(backgroundColor: Couleurs.marqueClair, foregroundColor: Couleurs.marque),
      tooltip: context.t('ecouter'),
      onPressed: () => Voix.dire(texte),
      icon: const Icone(Ic.volumeUp),
    );
  }
}

/// Haut-parleur dans l'en-tête de l'écran : lit à voix haute à quoi sert l'écran et quoi toucher.
/// [cleAide] est la clé d'un texte « aide_… » (français, lingála, kiswahili).
class EcouterEcran extends StatelessWidget {
  const EcouterEcran(this.cleAide, {super.key});
  final String cleAide;

  @override
  Widget build(BuildContext context) {
    return Padding(padding: const EdgeInsets.only(right: 12), child: BoutonEcouter(context.t(cleAide), taille: 30));
  }
}

/// Grande tuile à toucher : icône, mot, couleur (une action claire, même sans savoir lire).
class GrandeTuile extends StatelessWidget {
  const GrandeTuile({
    super.key,
    required this.icone,
    required this.texte,
    required this.couleur,
    required this.onTap,
    this.sousTexte,
    this.choisie = false,
  });
  final Ico icone;
  final String texte;
  final String? sousTexte;
  final Color couleur;
  final VoidCallback? onTap;
  final bool choisie;

  @override
  Widget build(BuildContext context) {
    final actif = onTap != null;
    return Material(
      color: choisie ? couleur : (actif ? Colors.white : Couleurs.creme),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(20),
        side: BorderSide(color: actif ? couleur : Couleurs.bordure, width: 3),
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(20),
        onTap: onTap,
        child: Container(
          constraints: const BoxConstraints(minHeight: 84),
          padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 12),
          child: Row(
            children: [
              Icone(icone, size: 44, color: choisie ? Colors.white : (actif ? couleur : Couleurs.gris)),
              const SizedBox(width: 16),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      texte,
                      style: TextStyle(
                        fontSize: 22,
                        fontWeight: FontWeight.w800,
                        color: choisie ? Colors.white : Couleurs.texte,
                      ),
                    ),
                    if (sousTexte != null)
                      Text(sousTexte!, style: TextStyle(fontSize: 16, color: choisie ? Colors.white : Couleurs.gris)),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Gros bouton d'action : icône + mot + couleur (vert = oui / continuer, rouge = non).
class GrosBoutonAction extends StatelessWidget {
  const GrosBoutonAction({
    super.key,
    required this.icone,
    required this.texte,
    required this.onPressed,
    this.couleur = Couleurs.vert,
  });
  final Ico icone;
  final String texte;
  final VoidCallback? onPressed;
  final Color couleur;

  @override
  Widget build(BuildContext context) {
    return FilledButton.icon(
      style: FilledButton.styleFrom(
        backgroundColor: couleur,
        minimumSize: const Size.fromHeight(68),
        textStyle: const TextStyle(fontSize: 21, fontWeight: FontWeight.w800),
      ),
      onPressed: onPressed,
      icon: Icone(icone, size: 32),
      label: Text(texte),
    );
  }
}

/// Initiale dans un grand rond de couleur, pour reconnaître une personne sans lire son nom.
class Initiale extends StatelessWidget {
  const Initiale(this.nom, {super.key, this.taille = 26});
  final String nom;
  final double taille;

  static const _couleurs = [Couleurs.vert, Couleurs.bleu, Couleurs.orange, Color(0xFF7B4FA0), Color(0xFF8C5A2C)];

  @override
  Widget build(BuildContext context) {
    final lettre = nom.trim().isEmpty ? '?' : nom.trim()[0].toUpperCase();
    return CircleAvatar(
      radius: taille,
      backgroundColor: _couleurs[nom.codeUnits.fold(0, (a, b) => a + b) % _couleurs.length],
      child: Text(
        lettre,
        style: TextStyle(color: Colors.white, fontSize: taille * 0.9, fontWeight: FontWeight.w800),
      ),
    );
  }
}
