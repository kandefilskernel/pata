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
import 'icones.dart';

/// Grand bouton de l'accueil : couleur, icône et mot (règles de conception, section 7).
/// L'icône est posée dans un cercle clair et une flèche montre qu'on peut toucher.
class GrosBouton extends StatelessWidget {
  const GrosBouton({
    super.key,
    required this.couleur,
    required this.icone,
    required this.texte,
    required this.onTap,
    this.couleurTexte = Colors.white,
    this.sousTitre,
  });

  final Color couleur;
  final Ico icone;
  final String texte;
  final VoidCallback onTap;
  final Color couleurTexte;
  final String? sousTitre;

  @override
  Widget build(BuildContext context) {
    return DecoratedBox(
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(24),
        boxShadow: [BoxShadow(color: couleur.withValues(alpha: 0.35), blurRadius: 16, offset: const Offset(0, 6))],
      ),
      child: Material(
        color: couleur,
        borderRadius: BorderRadius.circular(24),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: Container(
            constraints: const BoxConstraints(minHeight: 100),
            padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 14),
            child: Row(
              children: [
                Container(
                  width: 64,
                  height: 64,
                  decoration: BoxDecoration(color: couleurTexte.withValues(alpha: 0.18), shape: BoxShape.circle),
                  child: Icone(icone, size: 36, color: couleurTexte),
                ),
                const SizedBox(width: 16),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(texte, style: TextStyle(fontSize: 25, fontWeight: FontWeight.w800, color: couleurTexte)),
                      if (sousTitre != null)
                        Text(sousTitre!,
                            style: TextStyle(fontSize: 15, color: couleurTexte.withValues(alpha: 0.85))),
                    ],
                  ),
                ),
                Icone(Ic.arrowForwardRounded, size: 30, color: couleurTexte.withValues(alpha: 0.8)),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Icône posée dans un cercle teinté de sa couleur : on la reconnaît de loin, sans lire.
class IconeRonde extends StatelessWidget {
  const IconeRonde(this.icone, {super.key, this.couleur = Couleurs.marque, this.taille = 52});

  final Ico icone;
  final Color couleur;
  final double taille;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: taille,
      height: taille,
      decoration: BoxDecoration(color: couleur.withValues(alpha: 0.13), shape: BoxShape.circle),
      child: Icone(icone, size: taille * 0.55, color: couleur),
    );
  }
}

/// Petite bulle de compte (messages non lus, demandes en attente…).
class Bulle extends StatelessWidget {
  const Bulle(this.nombre, {super.key, this.couleur = Couleurs.rouge});
  final int nombre;
  final Color couleur;

  @override
  Widget build(BuildContext context) {
    return Container(
      constraints: const BoxConstraints(minWidth: 28),
      height: 28,
      padding: const EdgeInsets.symmetric(horizontal: 8),
      alignment: Alignment.center,
      decoration: BoxDecoration(color: couleur, borderRadius: BorderRadius.circular(14)),
      child: Text(nombre > 99 ? '99+' : '$nombre',
          style: const TextStyle(color: Colors.white, fontSize: 15, fontWeight: FontWeight.w800)),
    );
  }
}

/// Titre de section en petites capitales grises, au-dessus d'un groupe de cartes.
class TitreSection extends StatelessWidget {
  const TitreSection(this.texte, {super.key, this.icone});
  final String texte;
  final Ico? icone;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(left: 4, top: 8, bottom: 10),
      child: Row(
        children: [
          if (icone != null) ...[Icone(icone!, size: 20, color: Couleurs.gris), const SizedBox(width: 8)],
          Expanded(
            child: Text(texte.toUpperCase(),
                style: const TextStyle(
                    fontSize: 14, fontWeight: FontWeight.w800, letterSpacing: 0.8, color: Couleurs.gris)),
          ),
        ],
      ),
    );
  }
}

/// Bandeau vert en haut des écrans sans barre (inscription, code SMS) : titre en grand, une ligne dessous.
class EnTeteVert extends StatelessWidget {
  const EnTeteVert({super.key, required this.titre, this.sousTitre, this.icone, this.image});
  final String titre;
  final String? sousTitre;
  final Ico? icone;

  /// Une image à la place de l'icône (le logo, sur l'écran Bienvenue).
  final Widget? image;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      decoration: const BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [Couleurs.marque, Couleurs.marqueFonce],
        ),
        borderRadius: BorderRadius.vertical(bottom: Radius.circular(32)),
      ),
      child: SafeArea(
        bottom: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(22, 20, 22, 26),
          child: Row(
            children: [
              if (image != null) ...[
                image!,
                const SizedBox(width: 16),
              ] else if (icone != null) ...[
                Container(
                  width: 60,
                  height: 60,
                  decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.16), shape: BoxShape.circle),
                  child: Icone(icone!, size: 34, color: Colors.white),
                ),
                const SizedBox(width: 16),
              ],
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(titre, style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w800, color: Colors.white)),
                    if (sousTitre != null) ...[
                      const SizedBox(height: 6),
                      Text(sousTitre!, style: const TextStyle(fontSize: 17, color: Colors.white70)),
                    ],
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

/// Carte blanche aux coins arrondis et à l'ombre douce. Avec une [bordure] de couleur (orange,
/// vert…), elle se détache : quelque chose demande l'attention.
class Carte extends StatelessWidget {
  const Carte({super.key, required this.child, this.onTap, this.couleur = Colors.white, this.bordure = Couleurs.bordure});

  final Widget child;
  final VoidCallback? onTap;
  final Color couleur;
  final Color bordure;

  @override
  Widget build(BuildContext context) {
    final enAvant = bordure != Couleurs.bordure;
    return DecoratedBox(
      decoration: BoxDecoration(borderRadius: BorderRadius.circular(22), boxShadow: ombreDouce),
      child: Material(
        color: couleur,
        clipBehavior: Clip.antiAlias,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(22),
          side: enAvant ? BorderSide(color: bordure, width: 2) : BorderSide.none,
        ),
        child: InkWell(
          onTap: onTap,
          child: Padding(padding: const EdgeInsets.all(16), child: child),
        ),
      ),
    );
  }
}

/// Ligne de carte : icône ronde, titre, sous-titre et, si on peut toucher, une flèche ou une bulle.
class LigneCarte extends StatelessWidget {
  const LigneCarte({
    super.key,
    required this.icone,
    required this.titre,
    this.sousTitre,
    this.couleur = Couleurs.marque,
    this.bulle = 0,
    this.fleche = true,
  });

  final Ico icone;
  final String titre;
  final String? sousTitre;
  final Color couleur;
  final int bulle;
  final bool fleche;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        IconeRonde(icone, couleur: couleur),
        const SizedBox(width: 14),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(titre, style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w800)),
              if (sousTitre != null) Text(sousTitre!, style: const TextStyle(fontSize: 15, color: Couleurs.gris)),
            ],
          ),
        ),
        if (bulle > 0) ...[const SizedBox(width: 8), Bulle(bulle)],
        if (fleche) ...[const SizedBox(width: 6), const Icone(Ic.chevronRightRounded, size: 30, color: Couleurs.gris)],
      ],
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
    final couleur = couleurEtat(etat);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
      decoration: BoxDecoration(color: couleur.withValues(alpha: 0.13), borderRadius: BorderRadius.circular(20)),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(width: 14, height: 14, decoration: BoxDecoration(color: couleur, shape: BoxShape.circle)),
          const SizedBox(width: 8),
          Text(context.t(cleEtat(etat)),
              style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: Color.lerp(couleur, Colors.black, 0.25))),
        ],
      ),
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
            icon: Icone(ouvert ? Ic.phone : Ic.phoneDisabled, size: 24),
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
            icon: const Icone(Ic.chatOutlined, size: 24),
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
              const Icone(Ic.verifiedUserOutlined, size: 18, color: Couleurs.vert),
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
      icon: const Icone(Ic.directionsWalk),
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
                    const Center(child: Icone(Ic.brokenImageOutlined, color: Colors.white54, size: 96)),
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
                  icon: const Icone(Ic.close, size: 28),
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
      const ColoredBox(color: Color(0xFFF1E7D3), child: Icone(Ic.imageOutlined, color: Couleurs.gris));
}

/// Signature « Une œuvre de Mchango » : filets fins, petites capitales, nom en couleur de marque.
class MentionMchango extends StatelessWidget {
  const MentionMchango({super.key, this.marge = const EdgeInsets.only(top: 40, bottom: 12)});
  final EdgeInsets marge;

  @override
  Widget build(BuildContext context) {
    Widget filet() => Container(width: 32, height: 1, color: Couleurs.bordureChamp);
    return Semantics(
      label: '${context.t('oeuvre_de')} Mchango',
      excludeSemantics: true,
      child: Padding(
        padding: marge,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                filet(),
                const SizedBox(width: 10),
                Text(
                  context.t('oeuvre_de').toUpperCase(),
                  style: const TextStyle(fontSize: 11, letterSpacing: 2, fontWeight: FontWeight.w600, color: Couleurs.gris),
                ),
                const SizedBox(width: 10),
                filet(),
              ],
            ),
            const SizedBox(height: 4),
            const Text(
              'Mchango',
              style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800, letterSpacing: 0.6, color: Couleurs.marque),
            ),
          ],
        ),
      ),
    );
  }
}
