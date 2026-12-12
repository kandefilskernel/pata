import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../api/api_client.dart';
import '../config.dart';
import '../donnees/synchro.dart';
import '../etat/session.dart';
import '../etat/stock_etat.dart';
import '../i18n/textes.dart';
import '../theme.dart';
import '../widgets/alerte_client.dart';
import '../widgets/elements.dart';
import '../widgets/voix.dart';
import 'caisse.dart';
import 'carnet.dart';
import 'biens.dart';
import 'client_cherche.dart';
import 'commandes.dart';
import 'demandes_reseau.dart';
import 'likelemba.dart' show TontineEcran;
import 'messages.dart';
import 'mon_reseau.dart';
import 'mon_stock.dart';
import 'profil.dart';
import '../widgets/icones.dart';

/// Écran « Accueil » de la maquette : interrupteur du réseau, trois grands boutons, résumé du jour.
class AccueilEcran extends StatefulWidget {
  const AccueilEcran({super.key});

  @override
  State<AccueilEcran> createState() => _AccueilEcranState();
}

class _AccueilEcranState extends State<AccueilEcran> {
  int _nonLus = 0;
  int _demandesEnAttente = 0;
  int _commandesOuvertes = 0;
  int _onMeDoit = 0;
  int _pretsAConfirmer = 0;
  int? _resteDuJour; // « Ma caisse » : null tant que rien n'est noté aujourd'hui
  int? _redirigesAujourdhui; // résumé du jour de la maquette : null tant qu'il n'est pas arrivé

  @override
  void initState() {
    super.initState();
    unawaited(context.read<Session>().rafraichir());
    unawaited(context.read<StockEtat>().charger());
    unawaited(context.read<Synchro>().envoyer());
    _compterMessages();
  }

  /// Les compteurs partent tous en même temps, et chacun s'affiche dès qu'il arrive : sur un réseau
  /// lent, la vendeuse n'attend pas le plus lent, et un appel raté n'efface pas les autres.
  Future<void> _compterMessages() async {
    final api = context.read<ApiClient>();
    Future<void> compter(String chemin, void Function(dynamic reponse) appliquer) async {
      try {
        final reponse = await api.get(chemin);
        if (mounted) setState(() => appliquer(reponse));
      } on HorsLigneException {
        // Ce compteur attendra le réseau.
      } on ApiException {
        // Rien à afficher pour ce compteur.
      }
    }

    await Future.wait([
      compter('/moi/reseau', (r) => _redirigesAujourdhui = r['clientsRedirigesAujourdhui'] as int?),
      compter('/notifications', (r) => _nonLus = (r as List<dynamic>).where((n) => n['lue'] != true).length),
      compter('/demandes/recues', (r) {
        _demandesEnAttente = (r as List<dynamic>)
            .where((d) => d['statut'] == 'ouverte' && d['maReponse'] == null)
            .length;
      }),
      // Version MVP : ni carnet, ni caisse, ni commandes groupées, donc rien à compter pour eux.
      if (!Config.mvp) ...[
        compter(
          '/commandes',
          (r) => _commandesOuvertes = (r as List<dynamic>).where((c) => c['statut'] == 'ouverte').length,
        ),
        compter(
          '/credits',
          (r) => _onMeDoit = (r as List<dynamic>).fold<int>(0, (total, c) => total + (c['reste'] as int)),
        ),
        compter('/prets', (r) {
          _pretsAConfirmer = (r as List<dynamic>)
              .where((p) => p['role'] == 'emprunte' && p['statut'] == 'en_attente')
              .length;
        }),
        compter('/caisse', (r) {
          _resteDuJour = (r['operations'] as List<dynamic>).isEmpty ? null : r['reste'] as int;
        }),
      ],
    ]);
  }

  Future<void> _ouvrir(Widget ecran) async {
    await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => ecran));
    _compterMessages();
  }

  @override
  Widget build(BuildContext context) {
    final session = context.watch<Session>();
    final enAttente = context.watch<Synchro>().enAttente;

    // Stock, demandes et commandes groupées : pour les vendeurs du marché. Les autres métiers
    // (commissionnaire, transporteur, artisan…) gardent le réseau, les messages, le carnet et la caisse.
    final vendeur = session.estVendeur;
    final tuiles = <Widget>[
      _Tuile(
        icone: Ic.maison,
        couleur: Couleurs.bleu,
        titre: context.t('maisons_terrains'),
        sousTitre: context.t('maisons_terrains_intro'),
        onTap: () => _ouvrir(const BiensEcran()),
      ),
      if (vendeur) _Tuile(
        icone: Ic.campaignOutlined,
        couleur: Couleurs.orange,
        titre: context.t('demandes_reseau'),
        sousTitre: _demandesEnAttente > 0
            ? context.t('demandes_en_attente', {'n': _demandesEnAttente})
            : context.t('aucune_demande'),
        bulle: _demandesEnAttente,
        enAvant: _demandesEnAttente > 0,
        onTap: () => _ouvrir(const DemandesReseauEcran()),
      ),
      _Tuile(
        icone: Ic.notificationsOutlined,
        couleur: Couleurs.rouge,
        titre: context.t('messages'),
        sousTitre: _nonLus > 0 ? context.t('messages_non_lus', {'n': _nonLus}) : context.t('aucun_non_lu'),
        bulle: _nonLus,
        onTap: () => _ouvrir(const MessagesEcran()),
      ),
      if (!Config.mvp) ...[
        _Tuile(
          icone: Ic.menuBookOutlined,
          couleur: Couleurs.marque,
          titre: context.t('carnet'),
          sousTitre: _pretsAConfirmer > 0
              ? context.t('pret_a_confirmer')
              : (_onMeDoit > 0 ? context.t('on_me_doit', {'montant': fc(_onMeDoit)}) : context.t('carnet_intro')),
          enAvant: _pretsAConfirmer > 0,
          onTap: () => _ouvrir(CarnetEcran(ongletPrets: _pretsAConfirmer > 0)),
        ),
        _Tuile(
          icone: Ic.paymentsOutlined,
          couleur: Couleurs.vertFonce,
          titre: context.t('ma_caisse'),
          sousTitre: _resteDuJour == null
              ? context.t('caisse_intro')
              : context.t('gagne_aujourdhui_court', {
                  'montant': _resteDuJour! < 0 ? '− ${fc(-_resteDuJour!)}' : fc(_resteDuJour!),
                }),
          onTap: () => _ouvrir(const CaisseEcran()),
        ),
        if (vendeur) _Tuile(
          icone: Ic.localShippingOutlined,
          couleur: Couleurs.bleu,
          titre: context.t(session.estGrossiste ? 'commandes_recues' : 'commandes'),
          sousTitre: _commandesOuvertes > 0
              ? context.t('commandes_ouvertes', {'n': _commandesOuvertes})
              : context.t('commandes_intro'),
          bulle: _commandesOuvertes,
          onTap: () => _ouvrir(const CommandesEcran()),
        ),
      ],
    ];

    // Un collègue m'envoie un client : le téléphone vibre (voir AlerteClientEnvoye).
    return AlerteClientEnvoye(
      voir: () => _ouvrir(const MessagesEcran()),
      child: Scaffold(
        body: ListView(
          padding: EdgeInsets.zero,
          children: [
            _EnTete(
              nom: session.nom,
              reseauActif: session.reseauActif,
              changerReseau: session.changerReseau,
              ouvrirProfil: () => _ouvrir(const ProfilEcran()),
              partageStock: vendeur,
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(18, 20, 18, 24),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (vendeur) ...[
                    GrosBouton(
                      couleur: Couleurs.marque,
                      icone: Ic.inventory2Outlined,
                      texte: context.t('mon_stock'),
                      onTap: () => _ouvrir(const MonStockEcran()),
                    ),
                    const SizedBox(height: 16),
                    GrosBouton(
                      couleur: Couleurs.orange,
                      couleurTexte: Couleurs.texte,
                      icone: Ic.search,
                      texte: context.t('client_cherche'),
                      onTap: () => _ouvrir(const ClientChercheEcran()),
                    ),
                    const SizedBox(height: 16),
                  ],
                  if (session.metier == 'commissionnaire' || session.metier == 'terrains') ...[
                    GrosBouton(
                      couleur: Couleurs.vertFonce,
                      icone: Ic.maison,
                      texte: context.t('mes_annonces'),
                      onTap: () => _ouvrir(const MesAnnoncesEcran()),
                    ),
                    const SizedBox(height: 16),
                  ],
                  // La tontine fait partie du cœur de l'app : un grand bouton pour tous les métiers.
                  GrosBouton(
                    couleur: Couleurs.vertFonce,
                    icone: Ic.groupsOutlined,
                    texte: context.t('tontine'),
                    onTap: () => _ouvrir(const TontineEcran()),
                  ),
                  const SizedBox(height: 16),
                  GrosBouton(
                    couleur: Couleurs.bleu,
                    icone: Ic.shareOutlined,
                    texte: context.t('mon_reseau'),
                    onTap: () => _ouvrir(const MonReseauEcran()),
                  ),
                  if (vendeur && _redirigesAujourdhui != null) ...[
                    const SizedBox(height: 16),
                    _ResumeDuJour(nombre: _redirigesAujourdhui!),
                  ],
                  const SizedBox(height: 22),
                  // Deux tuiles par ligne, de même hauteur.
                  for (var i = 0; i < tuiles.length; i += 2) ...[
                    IntrinsicHeight(
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Expanded(child: tuiles[i]),
                          const SizedBox(width: 14),
                          Expanded(child: i + 1 < tuiles.length ? tuiles[i + 1] : const SizedBox()),
                        ],
                      ),
                    ),
                    const SizedBox(height: 14),
                  ],
                  if (enAttente > 0)
                    Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        const Icone(Ic.cloudUploadOutlined, color: Couleurs.gris),
                        const SizedBox(width: 8),
                        Text(context.t('en_attente', {'n': enAttente}), style: const TextStyle(color: Couleurs.gris)),
                      ],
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

/// Haut de l'accueil, sur fond vert : bonjour, profil et l'interrupteur du réseau.
class _EnTete extends StatelessWidget {
  const _EnTete({
    required this.nom,
    required this.reseauActif,
    required this.changerReseau,
    required this.ouvrirProfil,
    required this.partageStock,
  });

  final String nom;
  final bool reseauActif;
  final ValueChanged<bool> changerReseau;
  final VoidCallback ouvrirProfil;

  /// L'interrupteur « partager mon stock » : seulement pour les vendeurs du marché.
  final bool partageStock;

  @override
  Widget build(BuildContext context) {
    return Container(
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
          padding: const EdgeInsets.fromLTRB(20, 14, 14, 20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      context.t('bonjour', {'nom': nom}),
                      style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w800, color: Colors.white),
                    ),
                  ),
                  BoutonEcouter(context.t('aide_accueil'), taille: 30),
                  const SizedBox(width: 8),
                  Material(
                    color: Colors.white.withValues(alpha: 0.16),
                    shape: const StadiumBorder(),
                    child: InkWell(
                      customBorder: const StadiumBorder(),
                      onTap: ouvrirProfil,
                      child: Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            const Icone(Ic.personOutline, size: 24, color: Colors.white),
                            const SizedBox(width: 6),
                            Text(
                              context.t('profil'),
                              style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: Colors.white),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ],
              ),
              if (partageStock) ...[
                const SizedBox(height: 16),
                _CarteReseau(actif: reseauActif, onChange: changerReseau),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

/// Tuile de la grille de l'accueil : icône ronde, mot, petite ligne d'état et bulle de compte.
class _Tuile extends StatelessWidget {
  const _Tuile({
    required this.icone,
    required this.couleur,
    required this.titre,
    required this.sousTitre,
    required this.onTap,
    this.bulle = 0,
    this.enAvant = false,
  });

  final Ico icone;
  final Color couleur;
  final String titre;
  final String sousTitre;
  final VoidCallback onTap;
  final int bulle;
  final bool enAvant;

  @override
  Widget build(BuildContext context) {
    return Carte(
      couleur: enAvant ? Couleurs.orangeClair : Colors.white,
      bordure: enAvant ? Couleurs.orange : Couleurs.bordure,
      onTap: onTap,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              IconeRonde(icone, couleur: couleur, taille: 54),
              const Spacer(),
              if (bulle > 0) Bulle(bulle),
            ],
          ),
          const SizedBox(height: 12),
          Text(titre, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800, height: 1.15)),
          const SizedBox(height: 4),
          Text(sousTitre, style: const TextStyle(fontSize: 14, color: Couleurs.gris, height: 1.25)),
        ],
      ),
    );
  }
}

/// Résumé du jour de la maquette, sous les trois grands boutons : « 3 clients redirigés aujourd'hui ».
class _ResumeDuJour extends StatelessWidget {
  const _ResumeDuJour({required this.nombre});
  final int nombre;

  @override
  Widget build(BuildContext context) {
    final texteResume = switch (nombre) {
      0 => context.t('aucun_redirige'),
      1 => context.t('un_redirige'),
      _ => context.t('clients_rediriges', {'n': nombre}),
    };
    final couleur = nombre > 0 ? Couleurs.vert : Couleurs.gris;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      decoration: BoxDecoration(color: couleur.withValues(alpha: 0.1), borderRadius: BorderRadius.circular(18)),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Icone(Ic.directionsWalk, size: 28, color: couleur),
          const SizedBox(width: 10),
          Flexible(
            child: Text(
              texteResume,
              style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: couleur),
            ),
          ),
        ],
      ),
    );
  }
}

class _CarteReseau extends StatelessWidget {
  const _CarteReseau({required this.actif, required this.onChange});
  final bool actif;
  final ValueChanged<bool> onChange;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: actif ? Colors.white.withValues(alpha: 0.16) : Colors.white,
      borderRadius: BorderRadius.circular(20),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: () => onChange(!actif),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 10, 12),
          child: Row(
            children: [
              Icone(
                actif ? Ic.wifiTethering : Ic.wifiTetheringOff,
                size: 30,
                color: actif ? Colors.white : Couleurs.gris,
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      context.t(actif ? 'reseau_active' : 'reseau_desactive'),
                      style: TextStyle(
                        fontSize: 19,
                        fontWeight: FontWeight.w800,
                        color: actif ? Colors.white : Couleurs.texte,
                      ),
                    ),
                    Text(
                      context.t(actif ? 'reseau_on' : 'reseau_off'),
                      style: TextStyle(fontSize: 15, color: actif ? Colors.white70 : Couleurs.gris),
                    ),
                  ],
                ),
              ),
              Switch(
                value: actif,
                onChanged: onChange,
                activeTrackColor: Colors.white,
                thumbColor: WidgetStatePropertyAll(actif ? Couleurs.marque : Colors.white),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
