import 'dart:typed_data';

import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:uuid/uuid.dart';

import '../config.dart';
import '../donnees/synchro.dart';
import '../etat/stock_etat.dart';
import '../i18n/textes.dart';
import '../theme.dart';
import 'signaler.dart';

/// Grand bouton de l'accueil : couleur, icône et mot (règles de conception, section 7).
class GrosBouton extends StatelessWidget {
  const GrosBouton({
    super.key,
    required this.couleur,
    required this.icone,
    required this.texte,
    required this.onTap,
    this.couleurTexte = Colors.white,
  });

  final Color couleur;
  final IconData icone;
  final String texte;
  final VoidCallback onTap;
  final Color couleurTexte;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: couleur,
      borderRadius: BorderRadius.circular(18),
      child: InkWell(
        borderRadius: BorderRadius.circular(18),
        onTap: onTap,
        child: Container(
          constraints: const BoxConstraints(minHeight: 96),
          padding: const EdgeInsets.symmetric(horizontal: 24),
          child: Row(
            children: [
              Icon(icone, size: 40, color: couleurTexte),
              const SizedBox(width: 18),
              Expanded(
                child: Text(texte,
                    style: TextStyle(fontSize: 26, fontWeight: FontWeight.w700, color: couleurTexte)),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Carte blanche à bord beige, comme dans la maquette.
class Carte extends StatelessWidget {
  const Carte({super.key, required this.child, this.onTap, this.couleur = Colors.white, this.bordure = Couleurs.bordure});

  final Widget child;
  final VoidCallback? onTap;
  final Color couleur;
  final Color bordure;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: couleur,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(20),
        side: BorderSide(color: bordure, width: 2),
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(20),
        onTap: onTap,
        child: Padding(padding: const EdgeInsets.all(16), child: child),
      ),
    );
  }
}

Color couleurEtat(EtatStock etat) => switch (etat) {
      EtatStock.jEnAi => Couleurs.vert,
      EtatStock.peu => Couleurs.orange,
      EtatStock.fini => Couleurs.rouge,
    };

String cleEtat(EtatStock etat) => switch (etat) {
      EtatStock.jEnAi => 'j_en_ai',
      EtatStock.peu => 'peu',
      EtatStock.fini => 'fini',
    };

/// Pastille de couleur toujours accompagnée de son mot (vert « J'en ai », orange « Peu », rouge « Fini »).
class PastilleEtat extends StatelessWidget {
  const PastilleEtat(this.etat, {super.key});
  final EtatStock etat;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(
          width: 16,
          height: 16,
          decoration: BoxDecoration(color: couleurEtat(etat), shape: BoxShape.circle),
        ),
        const SizedBox(width: 8),
        Text(context.t(cleEtat(etat)), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
      ],
    );
  }
}

/// Boutons « Appeler » et « WhatsApp » (contact en un clic, section 5.1).
/// Étal fermé (heures d'ouverture, section 5.2) : pas d'appel, WhatsApp reste possible.
class BoutonsContact extends StatelessWidget {
  const BoutonsContact({super.key, required this.telephone, this.ouvert = true});
  final String telephone;
  final bool ouvert;

  /// Depuis un vendeur renvoyé par le serveur (champ « ouvert » : false seulement si l'étal est fermé).
  factory BoutonsContact.pour(Map<String, dynamic> vendeur) =>
      BoutonsContact(telephone: vendeur['telephone'] as String, ouvert: vendeur['ouvert'] != false);

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        // Icônes avec le mot (règles de conception, section 7) : on reconnaît le téléphone et la bulle
        // de message sans avoir à lire.
        Expanded(
          child: FilledButton.icon(
            style: FilledButton.styleFrom(
              minimumSize: const Size.fromHeight(50),
              padding: const EdgeInsets.symmetric(horizontal: 12),
            ),
            onPressed: ouvert ? () => launchUrl(Uri(scheme: 'tel', path: telephone)) : null,
            icon: Icon(ouvert ? Icons.phone : Icons.phone_disabled, size: 24),
            label: _surUneLigne(context.t(ouvert ? 'appeler' : 'ferme')),
          ),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: OutlinedButton.icon(
            style: OutlinedButton.styleFrom(padding: const EdgeInsets.symmetric(horizontal: 12)),
            onPressed: () => launchUrl(
              Uri.parse('https://wa.me/${telephone.replaceAll('+', '')}'),
              mode: LaunchMode.externalApplication,
            ),
            icon: const Icon(Icons.chat_outlined, size: 24),
            label: _surUneLigne(context.t('whatsapp')),
          ),
        ),
      ],
    );
  }

  /// Le mot ne se coupe jamais en deux (« WhatsAp / p ») : sur un petit téléphone, il rétrécit un peu.
  static Widget _surUneLigne(String texte) =>
      FittedBox(fit: BoxFit.scaleDown, child: Text(texte, maxLines: 1, softWrap: false));
}

/// « Note 4,8 sur 5 » et le badge « Vendeur fiable » (section 5.2).
class LigneReputation extends StatelessWidget {
  const LigneReputation(this.vendeur, {super.key});
  final Map<String, dynamic> vendeur;

  @override
  Widget build(BuildContext context) {
    final moyenne = vendeur['moyenne'] as num?;
    final fiable = vendeur['vendeurFiable'] == true;
    if (moyenne == null && !fiable) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: 4),
      child: Wrap(
        spacing: 10,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: [
          if (moyenne != null)
            Text(context.t('note_sur_5', {'note': moyenne.toString().replaceAll('.', ',')}),
                style: const TextStyle(fontSize: 15, color: Couleurs.gris)),
          if (fiable)
            Row(mainAxisSize: MainAxisSize.min, children: [
              const Icon(Icons.verified_user_outlined, size: 18, color: Couleurs.vert),
              const SizedBox(width: 4),
              Text(context.t('vendeur_fiable'),
                  style: const TextStyle(fontSize: 15, color: Couleurs.vert, fontWeight: FontWeight.w700)),
            ]),
        ],
      ),
    );
  }
}

/// « J'envoie le client » : crée le dépannage, envoyé même sans réseau (file d'envoi).
class BoutonEnvoyerClient extends StatelessWidget {
  const BoutonEnvoyerClient({super.key, required this.collegue, this.demandeId});
  final Map<String, dynamic> collegue;
  final String? demandeId;

  @override
  Widget build(BuildContext context) {
    return TextButton.icon(
      style: TextButton.styleFrom(
        foregroundColor: Couleurs.bleu,
        minimumSize: const Size.fromHeight(48),
        textStyle: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700),
      ),
      onPressed: () async {
        final message = context.tHorsBuild('client_envoye', {'nom': collegue['nom'] ?? ''});
        await context.read<Synchro>().ajouter(TypeEnvoi.recommandation, {
          'id': const Uuid().v4(),
          'destinationId': collegue['id'],
          if (demandeId != null) 'demandeId': demandeId,
        });
        if (context.mounted) annoncer(context, message);
      },
      icon: const Icon(Icons.directions_walk),
      label: Text(context.t('envoyer_client')),
    );
  }
}

/// Message court en bas de l'écran.
void annoncer(BuildContext context, String message) {
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(message, style: const TextStyle(fontSize: 17))));
}

/// Photo d'un article, vue par les collègues : une vignette qu'on touche pour l'agrandir.
/// [chemin] vient du serveur (/fichiers/…), [octets] d'une photo pas encore envoyée.
/// Sans photo, ou si elle ne se charge pas (réseau faible), une image grise à la place.
/// En grand, la photo d'un collègue peut être signalée ([signalable] : faux pour mes propres photos).
class PhotoArticle extends StatelessWidget {
  const PhotoArticle({super.key, this.chemin, this.octets, this.taille = 64, this.signalable = true});

  final String? chemin;
  final Uint8List? octets;
  final double taille;
  final bool signalable;

  ImageProvider? get _image {
    if (octets != null) return MemoryImage(octets!);
    if (chemin != null) return NetworkImage(Config.fichier(chemin!));
    return null;
  }

  @override
  Widget build(BuildContext context) {
    final image = _image;
    final vignette = ClipRRect(
      borderRadius: BorderRadius.circular(12),
      child: SizedBox(
        width: taille,
        height: taille,
        child: image == null
            ? const _SansPhoto()
            : Image(image: image, fit: BoxFit.cover, errorBuilder: (_, _, _) => const _SansPhoto()),
      ),
    );
    if (image == null) return vignette;
    return Semantics(
      button: true,
      label: context.t('photo_article'),
      child: GestureDetector(
        onTap: () => _agrandir(context, image, signalable && octets == null ? chemin : null),
        child: vignette,
      ),
    );
  }

  /// Plein écran, sur fond noir : on peut zoomer avec deux doigts ; on ferme avec le gros bouton.
  static void _agrandir(BuildContext context, ImageProvider image, String? aSignaler) {
    showDialog<void>(
      context: context,
      barrierColor: Colors.black,
      builder: (contexte) => Stack(
        children: [
          Positioned.fill(
            child: InteractiveViewer(
              maxScale: 5,
              child: Image(
                image: image,
                fit: BoxFit.contain,
                errorBuilder: (_, _, _) =>
                    const Center(child: Icon(Icons.broken_image_outlined, color: Colors.white54, size: 96)),
              ),
            ),
          ),
          Positioned(
            top: 0,
            right: 0,
            child: SafeArea(
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: FilledButton.icon(
                  style: FilledButton.styleFrom(
                    backgroundColor: Colors.white,
                    foregroundColor: Couleurs.texte,
                    minimumSize: const Size(0, 56),
                  ),
                  onPressed: () => Navigator.pop(contexte),
                  icon: const Icon(Icons.close, size: 28),
                  label: Text(contexte.t('fermer'), style: const TextStyle(fontSize: 18)),
                ),
              ),
            ),
          ),
          if (aSignaler != null)
            Positioned(
              bottom: 0,
              left: 0,
              child: SafeArea(
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: BoutonSignaler(CibleSignalement.photo(aSignaler), surFondSombre: true),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class _SansPhoto extends StatelessWidget {
  const _SansPhoto();

  @override
  Widget build(BuildContext context) =>
      const ColoredBox(color: Color(0xFFF1E7D3), child: Icon(Icons.image_outlined, color: Couleurs.gris));
}
