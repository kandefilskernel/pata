import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../api/api_client.dart';
import '../donnees/synchro.dart';
import '../etat/session.dart';
import '../etat/stock_etat.dart';
import '../i18n/textes.dart';
import '../theme.dart';
import '../widgets/elements.dart';
import 'caisse.dart';
import 'carnet.dart';
import 'client_cherche.dart';
import 'commandes.dart';
import 'demandes_reseau.dart';
import 'messages.dart';
import 'mon_reseau.dart';
import 'mon_stock.dart';
import 'profil.dart';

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

    return Scaffold(
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(context.t('bonjour', {'nom': session.nom}),
                      style: const TextStyle(fontSize: 32, fontWeight: FontWeight.w700)),
                ),
                TextButton.icon(
                  onPressed: () => _ouvrir(const ProfilEcran()),
                  icon: const Icon(Icons.settings_outlined, size: 26),
                  label: Text(context.t('profil'), style: const TextStyle(fontSize: 16)),
                ),
              ],
            ),
            const SizedBox(height: 16),
            _CarteReseau(actif: session.reseauActif, onChange: session.changerReseau),
            const SizedBox(height: 20),
            GrosBouton(
              couleur: Couleurs.vert,
              icone: Icons.inventory_2_outlined,
              texte: context.t('mon_stock'),
              onTap: () => _ouvrir(const MonStockEcran()),
            ),
            const SizedBox(height: 20),
            GrosBouton(
              couleur: Couleurs.orange,
              couleurTexte: Couleurs.texte,
              icone: Icons.search,
              texte: context.t('client_cherche'),
              onTap: () => _ouvrir(const ClientChercheEcran()),
            ),
            const SizedBox(height: 20),
            GrosBouton(
              couleur: Couleurs.bleu,
              icone: Icons.share_outlined,
              texte: context.t('mon_reseau'),
              onTap: () => _ouvrir(const MonReseauEcran()),
            ),
            if (_redirigesAujourdhui != null) ...[
              const SizedBox(height: 16),
              _ResumeDuJour(nombre: _redirigesAujourdhui!),
            ],
            const SizedBox(height: 28),
            Carte(
              couleur: _demandesEnAttente > 0 ? Couleurs.orangeClair : Colors.white,
              bordure: _demandesEnAttente > 0 ? Couleurs.orange : Couleurs.bordure,
              onTap: () => _ouvrir(const DemandesReseauEcran()),
              child: Row(
                children: [
                  Icon(Icons.campaign_outlined, size: 30, color: _demandesEnAttente > 0 ? Couleurs.orange : Couleurs.gris),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(context.t('demandes_reseau'),
                            style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                        Text(
                          _demandesEnAttente > 0
                              ? context.t('demandes_en_attente', {'n': _demandesEnAttente})
                              : context.t('aucune_demande'),
                          style: const TextStyle(fontSize: 16, color: Couleurs.gris),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),
            Carte(
              onTap: () => _ouvrir(const CommandesEcran()),
              child: Row(
                children: [
                  const Icon(Icons.local_shipping_outlined, size: 30, color: Couleurs.bleu),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(context.t(session.estGrossiste ? 'commandes_recues' : 'commandes'),
                            style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                        Text(
                          _commandesOuvertes > 0
                              ? context.t('commandes_ouvertes', {'n': _commandesOuvertes})
                              : context.t('commandes_intro'),
                          style: const TextStyle(fontSize: 16, color: Couleurs.gris),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),
            Carte(
              couleur: _pretsAConfirmer > 0 ? Couleurs.orangeClair : Colors.white,
              bordure: _pretsAConfirmer > 0 ? Couleurs.orange : Couleurs.bordure,
              onTap: () => _ouvrir(CarnetEcran(ongletPrets: _pretsAConfirmer > 0)),
              child: Row(
                children: [
                  const Icon(Icons.menu_book_outlined, size: 30, color: Couleurs.vert),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(context.t('carnet'), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                        Text(
                          _pretsAConfirmer > 0
                              ? context.t('pret_a_confirmer')
                              : (_onMeDoit > 0 ? context.t('on_me_doit', {'montant': fc(_onMeDoit)}) : context.t('carnet_intro')),
                          style: const TextStyle(fontSize: 16, color: Couleurs.gris),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),
            Carte(
              onTap: () => _ouvrir(const CaisseEcran()),
              child: Row(
                children: [
                  const Icon(Icons.payments_outlined, size: 30, color: Couleurs.vert),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(context.t('ma_caisse'), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                        Text(
                          _resteDuJour == null
                              ? context.t('caisse_intro')
                              : context.t('gagne_aujourdhui_court', {
                                  'montant': _resteDuJour! < 0 ? '− ${fc(-_resteDuJour!)}' : fc(_resteDuJour!),
                                }),
                          style: const TextStyle(fontSize: 16, color: Couleurs.gris),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),
            Carte(
              onTap: () => _ouvrir(const MessagesEcran()),
              child: Row(
                children: [
                  Icon(Icons.notifications_outlined, size: 30, color: _nonLus > 0 ? Couleurs.orange : Couleurs.gris),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(context.t('messages'), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                        Text(
                          _nonLus > 0 ? context.t('messages_non_lus', {'n': _nonLus}) : context.t('aucun_non_lu'),
                          style: const TextStyle(fontSize: 16, color: Couleurs.gris),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            if (enAttente > 0) ...[
              const SizedBox(height: 12),
              Row(
                children: [
                  const Icon(Icons.cloud_upload_outlined, color: Couleurs.gris),
                  const SizedBox(width: 8),
                  Text(context.t('en_attente', {'n': enAttente}), style: const TextStyle(color: Couleurs.gris)),
                ],
              ),
            ],
          ],
        ),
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
    return Row(
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        Icon(Icons.directions_walk, size: 28, color: nombre > 0 ? Couleurs.vert : Couleurs.gris),
        const SizedBox(width: 10),
        Flexible(
          child: Text(
            texteResume,
            style: TextStyle(
              fontSize: 19,
              fontWeight: FontWeight.w700,
              color: nombre > 0 ? Couleurs.vert : Couleurs.gris,
            ),
          ),
        ),
      ],
    );
  }
}

class _CarteReseau extends StatelessWidget {
  const _CarteReseau({required this.actif, required this.onChange});
  final bool actif;
  final ValueChanged<bool> onChange;

  @override
  Widget build(BuildContext context) {
    return Carte(
      couleur: actif ? Couleurs.vertClair : Colors.white,
      bordure: actif ? Couleurs.vert : Couleurs.bordure,
      onTap: () => onChange(!actif),
      child: Row(
        children: [
          Container(
            width: 16,
            height: 16,
            decoration: BoxDecoration(color: actif ? Couleurs.vert : Couleurs.gris, shape: BoxShape.circle),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(context.t(actif ? 'reseau_active' : 'reseau_desactive'),
                    style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700)),
                Text(context.t(actif ? 'reseau_on' : 'reseau_off'),
                    style: const TextStyle(fontSize: 16, color: Couleurs.gris)),
              ],
            ),
          ),
          Switch(value: actif, activeTrackColor: Couleurs.vert, onChanged: onChange),
        ],
      ),
    );
  }
}
