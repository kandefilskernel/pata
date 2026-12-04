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

  @override
  void initState() {
    super.initState();
    unawaited(context.read<Session>().rafraichir());
    unawaited(context.read<StockEtat>().charger());
    unawaited(context.read<Synchro>().envoyer());
    _compterMessages();
  }

  Future<void> _compterMessages() async {
    try {
      final api = context.read<ApiClient>();
      final liste = await api.get('/notifications') as List<dynamic>;
      final demandes = await api.get('/demandes/recues') as List<dynamic>;
      final commandes = await api.get('/commandes') as List<dynamic>;
      final credits = await api.get('/credits') as List<dynamic>;
      final prets = await api.get('/prets') as List<dynamic>;
      final caisse = await api.get('/caisse') as Map<String, dynamic>;
      if (mounted) {
        setState(() {
          _resteDuJour = (caisse['operations'] as List<dynamic>).isEmpty ? null : caisse['reste'] as int;
          _onMeDoit = credits.fold<int>(0, (total, c) => total + (c['reste'] as int));
          _pretsAConfirmer = prets.where((p) => p['role'] == 'emprunte' && p['statut'] == 'en_attente').length;
          _nonLus = liste.where((n) => n['lue'] != true).length;
          _demandesEnAttente = demandes.where((d) => d['statut'] == 'ouverte' && d['maReponse'] == null).length;
          _commandesOuvertes = commandes.where((c) => c['statut'] == 'ouverte').length;
        });
      }
    } on HorsLigneException {
      // Le compteur attendra le réseau.
    } on ApiException {
      // Rien à afficher.
    }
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
