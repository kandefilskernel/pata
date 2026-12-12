import 'dart:typed_data';

import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:speech_to_text/speech_to_text.dart';
import 'package:uuid/uuid.dart';

import '../api/api_client.dart';
import '../donnees/synchro.dart';
import '../etat/session.dart';
import '../etat/stock_etat.dart';
import '../i18n/textes.dart';
import '../theme.dart';
import '../widgets/elements.dart';
import '../widgets/voix.dart';
import '../widgets/signaler.dart';
import '../widgets/icones.dart';
import 'messages.dart';

/// Écran « Un client cherche… » : recherche voix ou texte, résultats, appel, WhatsApp,
/// photo de l'article (Pata-modifications.md) et alerte au réseau.
class ClientChercheEcran extends StatefulWidget {
  const ClientChercheEcran({super.key, this.rechercheInitiale});

  /// Produit à chercher tout de suite (ex. depuis une alerte de pénurie).
  final String? rechercheInitiale;

  @override
  State<ClientChercheEcran> createState() => _ClientChercheEcranState();
}

class _ClientChercheEcranState extends State<ClientChercheEcran> {
  final _recherche = TextEditingController();
  final _voix = SpeechToText();
  List<Map<String, dynamic>>? _resultats;
  Map<String, dynamic>? _produit; // le produit du catalogue qui correspond à la recherche
  String? _message;
  bool _occupe = false;
  bool _ecoute = false;
  Uint8List? _photo;
  bool _envoyee = false; // la demande est partie : on dit où voir les réponses
  /// Dernière demande envoyée au réseau : liée au dépannage quand on envoie le client.
  String? _demandeId;

  String get _langue => context.read<Session>().langue;

  @override
  void initState() {
    super.initState();
    final initiale = widget.rechercheInitiale;
    if (initiale != null) {
      _recherche.text = initiale;
      WidgetsBinding.instance.addPostFrameCallback((_) => _chercher());
    }
  }

  Future<void> _chercher() async {
    final q = _recherche.text.trim();
    if (q.length < 2) return;
    FocusScope.of(context).unfocus();
    if (!context.read<Session>().reseauActif) {
      setState(() => _message = texte(_langue, 'activer_reseau'));
      return;
    }
    final api = context.read<ApiClient>();
    setState(() {
      _occupe = true;
      _message = null;
    });
    try {
      final resultats = (await api.get('/recherche', {'q': q}) as List<dynamic>).cast<Map<String, dynamic>>();
      final produits = (await api.get('/produits', {'q': q}) as List<dynamic>).cast<Map<String, dynamic>>();
      // Deux attentes réseau d'affilée : l'écran peut avoir été quitté entre-temps.
      if (mounted) {
        setState(() {
          _resultats = resultats;
          _produit =
              produits.where((p) => (p['nom'] as String).toLowerCase() == q.toLowerCase()).firstOrNull ??
              produits.firstOrNull;
        });
      }
    } on HorsLigneException {
      if (mounted) setState(() => _message = texte(_langue, 'hors_ligne_recherche'));
    } on ApiException catch (e) {
      if (mounted) setState(() => _message = e.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  Future<void> _parler() async {
    if (_ecoute) {
      await _voix.stop();
      if (mounted) setState(() => _ecoute = false);
      return;
    }
    final disponible = await _voix.initialize(
      onStatus: (statut) {
        if (mounted && (statut == 'done' || statut == 'notListening')) setState(() => _ecoute = false);
      },
    );
    if (!mounted) return;
    if (!disponible) {
      annoncer(context, texte(_langue, 'voix_indisponible'));
      return;
    }
    setState(() => _ecoute = true);
    await _voix.listen(
      listenOptions: SpeechListenOptions(
        localeId: switch (_langue) {
          'sw' => 'sw',
          'ln' => 'ln',
          _ => 'fr_FR',
        },
      ),
      onResult: (resultat) {
        if (!mounted) return;
        setState(() => _recherche.text = resultat.recognizedWords);
        if (resultat.finalResult) _chercher();
      },
    );
  }

  Future<void> _prendrePhoto() async {
    final image = await ImagePicker().pickImage(source: ImageSource.camera, maxWidth: 1024, imageQuality: 60);
    if (image != null) {
      final octets = await image.readAsBytes();
      if (mounted) setState(() => _photo = octets);
    }
  }

  /// « Prévenir tout le réseau » : la demande passe par la file d'envoi et part même plus tard, hors-ligne.
  Future<void> _prevenir() async {
    final q = _recherche.text.trim();
    // Le nom suffit, la photo seule aussi : une vendeuse qui ne sait pas écrire montre l'article du client.
    if (q.length < 2 && _photo == null) {
      annoncer(context, texte(_langue, 'chercher_dabord'));
      return;
    }
    final synchro = context.read<Synchro>();
    final api = context.read<ApiClient>();
    final session = context.read<Session>();
    setState(() => _occupe = true);
    try {
      // Produit encore inconnu du catalogue commun : on l'y ajoute.
      if (q.length >= 2) {
        _produit ??= await api.post('/produits', {
          'nom': q,
          'categorie': session.profil?['categoriePrincipale'],
        }) as Map<String, dynamic>;
      }
      final demandeId = const Uuid().v4();
      _demandeId = demandeId;
      // « avecPhoto » : le serveur attend la photo pour prévenir le réseau, que tous la voient.
      await synchro.ajouter(TypeEnvoi.demande, {
        'id': demandeId,
        'produitId': _produit?['id'],
        'avecPhoto': _photo != null,
      });
      if (_photo != null) {
        await synchro.ajouter(TypeEnvoi.photoDemande, {'demandeId': demandeId}, octets: _photo);
      }
      final horsLigne = (await Connectivity().checkConnectivity()).contains(ConnectivityResult.none);
      if (mounted) annoncer(context, texte(_langue, horsLigne ? 'demande_en_attente' : 'reseau_prevenu'));
      if (mounted) {
        setState(() {
          _photo = null;
          _envoyee = true;
        });
      }
    } on HorsLigneException {
      if (mounted) annoncer(context, texte(_langue, 'hors_ligne'));
    } on ApiException catch (e) {
      if (mounted) annoncer(context, e.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  @override
  void dispose() {
    _voix.cancel();
    _recherche.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final resultats = _resultats;

    return Scaffold(
      appBar: AppBar(title: Text(context.t('client_cherche')), actions: const [EcouterEcran('aide_client_cherche')]),
      body: SafeArea(
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 18, 20, 8),
              child: Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _recherche,
                      textInputAction: TextInputAction.search,
                      style: const TextStyle(fontSize: 20),
                      decoration: InputDecoration(hintText: _ecoute ? context.t('parlez') : null),
                      onSubmitted: (_) => _chercher(),
                    ),
                  ),
                  const SizedBox(width: 10),
                  SizedBox(
                    width: 60,
                    height: 60,
                    child: FilledButton(
                      style: FilledButton.styleFrom(
                        backgroundColor: _ecoute ? Couleurs.rouge : Couleurs.orange,
                        foregroundColor: Couleurs.texte,
                        padding: EdgeInsets.zero,
                        minimumSize: const Size(60, 60),
                      ),
                      onPressed: _parler,
                      child: Icone(_ecoute ? Ic.stop : Ic.micNone, size: 30, semanticLabel: context.t('parlez')),
                    ),
                  ),
                ],
              ),
            ),
            Expanded(
              child: ListView(
                padding: const EdgeInsets.symmetric(horizontal: 20),
                children: [
                  if (_occupe)
                    const Padding(
                      padding: EdgeInsets.all(20),
                      child: Center(child: CircularProgressIndicator()),
                    ),
                  if (_message != null)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 12),
                      child: Text(_message!, style: const TextStyle(fontSize: 17, color: Couleurs.gris)),
                    ),
                  if (_envoyee)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 12),
                      child: Carte(
                        couleur: Couleurs.vertClair,
                        bordure: Couleurs.vert,
                        onTap: () =>
                            Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const MessagesEcran())),
                        child: LigneCarte(
                          icone: Ic.checkCircle,
                          couleur: Couleurs.vert,
                          titre: context.t('reseau_cherche'),
                          sousTitre: context.t('reseau_cherche_suite'),
                        ),
                      ),
                    ),
                  if (resultats != null && !_occupe) ...[
                    Text(switch (resultats.length) {
                      0 => context.t('aucun_vendeur'),
                      1 => context.t('un_vendeur_a'),
                      _ => context.t('vendeurs_ont', {'n': resultats.length}),
                    }, style: const TextStyle(fontSize: 16, color: Couleurs.gris)),
                    const SizedBox(height: 12),
                    for (final r in resultats) ...[
                      _CarteResultat(r, demandeId: _demandeId),
                      const SizedBox(height: 12),
                    ],
                  ],
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
              child: Column(
                children: [
                  _BlocPhoto(photo: _photo, onPrendre: _prendrePhoto),
                  const SizedBox(height: 12),
                  GrosBoutonAction(
                    icone: Ic.campaignOutlined,
                    texte: context.t('prevenir_reseau'),
                    onPressed: _occupe ? null : _prevenir,
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _CarteResultat extends StatelessWidget {
  const _CarteResultat(this.resultat, {this.demandeId});
  final Map<String, dynamic> resultat;
  final String? demandeId;

  @override
  Widget build(BuildContext context) {
    final vendeur = resultat['vendeur'] as Map<String, dynamic>;
    return Carte(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              // La photo de l'article chez ce collègue, s'il en a pris une.
              if (resultat['photo'] != null) ...[
                PhotoArticle(chemin: resultat['photo'] as String),
                const SizedBox(width: 12),
              ],
              Expanded(
                child: Text(
                  vendeur['nom'] as String? ?? '',
                  style: const TextStyle(fontSize: 21, fontWeight: FontWeight.w700),
                ),
              ),
              PastilleEtat(EtatStock.depuis(resultat['etat'] as String)),
            ],
          ),
          const SizedBox(height: 6),
          Text(
            [
              vendeur['emplacement'] ?? '',
              (resultat['produit'] as Map<String, dynamic>)['nom'],
              if (resultat['peuFiable'] == true) context.t('peu_fiable'),
            ].join(' · '),
            style: const TextStyle(fontSize: 16, color: Couleurs.gris),
          ),
          LigneReputation(vendeur),
          const SizedBox(height: 12),
          BoutonsContact.pour(vendeur),
          BoutonEnvoyerClient(collegue: vendeur, demandeId: demandeId),
          Align(
            alignment: Alignment.centerRight,
            child: BoutonSignaler(CibleSignalement.vendeur(vendeur['id'] as String)),
          ),
        ],
      ),
    );
  }
}

class _BlocPhoto extends StatelessWidget {
  const _BlocPhoto({required this.photo, required this.onPrendre});
  final Uint8List? photo;
  final VoidCallback onPrendre;

  @override
  Widget build(BuildContext context) {
    return Carte(
      bordure: Couleurs.bordureChamp,
      child: Row(
        children: [
          PhotoArticle(octets: photo, taille: 56),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(context.t('photo_article'), style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
                Text(context.t('facultatif'), style: const TextStyle(fontSize: 14, color: Couleurs.gris)),
              ],
            ),
          ),
          FilledButton.icon(
            style: FilledButton.styleFrom(
              backgroundColor: Couleurs.orange,
              foregroundColor: Couleurs.texte,
              minimumSize: const Size(0, 48),
            ),
            onPressed: onPrendre,
            icon: const Icone(Ic.photoCameraOutlined),
            label: Text(context.t(photo == null ? 'prendre' : 'reprendre'), style: const TextStyle(fontSize: 16)),
          ),
        ],
      ),
    );
  }
}
