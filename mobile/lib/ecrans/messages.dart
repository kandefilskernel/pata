import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../api/api_client.dart';
import '../config.dart';
import '../etat/session.dart';
import '../i18n/textes.dart';
import '../theme.dart';
import '../widgets/elements.dart';
import '../widgets/voix.dart';
import 'carnet.dart';
import 'client_cherche.dart';
import 'commandes.dart';
import 'demandes_reseau.dart';
import 'historique.dart';
import 'logement.dart';
import '../widgets/icones.dart';

/// Types de messages des fonctions absentes de la version MVP (carnet, likelemba, commandes).
const _horsMvp = {'commande', 'pret', 'credit', 'likelemba'};

/// Messages reçus : demandes des collègues, réponses « J'en ai », clients envoyés à confirmer,
/// alertes de pénurie et rappels.
class MessagesEcran extends StatefulWidget {
  const MessagesEcran({super.key});

  @override
  State<MessagesEcran> createState() => _MessagesEcranState();
}

class _MessagesEcranState extends State<MessagesEcran> {
  late Future<List<Map<String, dynamic>>> _messages = _charger();

  Future<List<Map<String, dynamic>>> _charger() async {
    final api = context.read<ApiClient>();
    final messages = (await api.get('/notifications') as List<dynamic>).cast<Map<String, dynamic>>();
    for (final m in messages.where((m) => m['lue'] != true)) {
      unawaited(api.post('/notifications/${m['id']}/lue').catchError((_) => null));
    }
    return messages;
  }

  void _recharger() => setState(() {
        _messages = _charger();
      });

  Future<void> _ouvrir(Widget ecran) async {
    await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => ecran));
    _recharger();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(context.t('messages'))),
      body: SafeArea(
        child: RefreshIndicator(
          onRefresh: () async {
            _recharger();
            await _messages;
          },
          child: FutureBuilder(
            future: _messages,
            builder: (context, instantane) {
              if (instantane.hasError) {
                return ListView(padding: const EdgeInsets.all(20), children: [
                  Text(context.t(instantane.error is HorsLigneException ? 'hors_ligne' : 'erreur'),
                      style: const TextStyle(fontSize: 18, color: Couleurs.gris)),
                ]);
              }
              final tous = instantane.data;
              if (tous == null) return const Center(child: CircularProgressIndicator());
              // Une commande groupée envoie un message à chaque étape : on n'en garde qu'un, le plus récent.
              final vues = <String>{};
              final messages = tous.where((m) {
                if (Config.mvp && _horsMvp.contains(m['type'])) return false;
                final commandeId = (m['commande'] as Map<String, dynamic>?)?['id'] as String?;
                return commandeId == null || vues.add(commandeId);
              }).toList();
              return ListView(
                padding: const EdgeInsets.fromLTRB(20, 18, 20, 20),
                children: [
                  if (messages.isEmpty)
                    Text(context.t('aucun_message'), style: const TextStyle(fontSize: 18, color: Couleurs.gris)),
                  for (final m in messages) ...[
                    _CarteMessage(m, ouvrir: _ouvrir, recharger: _recharger),
                    const SizedBox(height: 12),
                  ],
                ],
              );
            },
          ),
        ),
      ),
    );
  }
}

class _CarteMessage extends StatelessWidget {
  const _CarteMessage(this.message, {required this.ouvrir, required this.recharger});
  final Map<String, dynamic> message;
  final Future<void> Function(Widget) ouvrir;
  final VoidCallback recharger;

  @override
  Widget build(BuildContext context) {
    final nonLu = message['lue'] != true;
    final bordure = nonLu ? Couleurs.orange : Couleurs.bordure;
    final demande = message['demande'] as Map<String, dynamic>?;
    final produitDemande = demande?['produit'] as Map<String, dynamic>?;

    switch (message['type']) {
      // Un collègue cherche : on répond sur l'écran « Demandes du réseau ».
      case 'demande' when demande != null:
        final auteur = demande['auteur'] as Map<String, dynamic>;
        return Carte(
          bordure: bordure,
          onTap: () => ouvrir(const DemandesReseauEcran()),
          child: _Ligne(
            photo: demande['photoArticle'] as String?,
            titre: context.nomProduit(produitDemande),
            sousTitre: context.t('cherche', {'nom': auteur['nom'] ?? '', 'produit': context.nomProduit(produitDemande)}),
            suite: const Icone(Ic.chevronRight, color: Couleurs.gris),
          ),
        );

      // Un collègue a le produit que je cherchais : je l'appelle, puis j'envoie le client.
      case 'reponse':
        final reponse = message['reponse'] as Map<String, dynamic>?;
        final vendeur = reponse?['vendeur'] as Map<String, dynamic>?;
        if (vendeur == null) return const SizedBox.shrink();
        return Carte(
          bordure: bordure,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(context.t('a_le_produit', {'nom': vendeur['nom'] ?? '', 'produit': context.nomProduit(produitDemande)}),
                  style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700)),
              Text(vendeur['emplacement'] as String? ?? '', style: const TextStyle(fontSize: 15, color: Couleurs.gris)),
              LigneReputation(vendeur),
              const SizedBox(height: 10),
              BoutonsContact.pour(vendeur),
              BoutonEnvoyerClient(collegue: vendeur, demandeId: demande?['id'] as String?),
            ],
          ),
        );

      case 'recommandation':
        final reco = message['recommandation'] as Map<String, dynamic>?;
        if (reco == null) return const SizedBox.shrink();
        return _CarteRecommandation(reco: reco, produit: produitDemande, bordure: bordure, ouvrir: ouvrir, recharger: recharger);

      // « Il vous reste peu de… » : des collègues en ont.
      case 'alerte':
        final produit = message['produit'] as Map<String, dynamic>?;
        return Carte(
          bordure: bordure,
          onTap: () => ouvrir(ClientChercheEcran(rechercheInitiale: produit?['nom'] as String?)),
          child: _Ligne(
            titre: context.t('alerte_penurie', {'produit': produit?['nom'] ?? ''}),
            sousTitre: context.t('collegues_en_ont'),
            suite: const Icone(Ic.search, color: Couleurs.orange),
          ),
        );

      // Commande groupée : son état du moment.
      case 'commande':
        final commande = message['commande'] as Map<String, dynamic>?;
        if (commande == null) return const SizedBox.shrink();
        return Carte(
          bordure: bordure,
          onTap: () => ouvrir(const CommandesEcran()),
          child: _Ligne(
            titre: context.t('commande_message', {'produit': (commande['produit'] as Map<String, dynamic>)['nom']}),
            sousTitre: [
              commande['grossiste'] as String? ?? '',
              statutCommande(context, commande),
              if (commande['prixUnitaire'] != null) context.t('prix_unitaire', {'prix': commande['prixUnitaire']}),
            ].join(' · '),
            suite: const Icone(Ic.chevronRight, color: Couleurs.gris),
          ),
        );

      // Prêt de marchandise : à confirmer, confirmé, rendu ou à rendre aujourd'hui.
      case 'pret':
        final pret = message['pret'] as Map<String, dynamic>?;
        if (pret == null) return const SizedBox.shrink();
        return InkWell(
          onTap: () => ouvrir(const CarnetEcran(ongletPrets: true)),
          child: CartePret(pret: pret, bordure: bordure),
        );

      // Des clients doivent payer aujourd'hui.
      case 'credit':
        return Carte(
          bordure: bordure,
          onTap: () => ouvrir(const CarnetEcran()),
          child: _Ligne(
            titre: context.t('credit_message'),
            sousTitre: context.t('credit_message_sous'),
            suite: const Icone(Ic.chevronRight, color: Couleurs.gris),
          ),
        );

      // Likelemba : on m'a ajouté, c'est mon tour, ou il faut cotiser.
      case 'likelemba':
        final likelemba = message['likelemba'] as Map<String, dynamic>?;
        if (likelemba == null) return const SizedBox.shrink();
        return Carte(
          bordure: bordure,
          onTap: () => ouvrir(const CarnetEcran(ongletLikelemba: true)),
          child: _Ligne(
            titre: context.t('likelemba_message', {'nom': likelemba['nom']}),
            // Le texte précis quand il y en a un (« Demain : 5 000 FC pour Mama Rose », échange de tour…).
            sousTitre: message['detail'] as String? ??
                '${fc(likelemba['montant'] as int)} ${context.t('par_${likelemba['frequence']}')} · '
                    '${context.t('likelemba_message_sous')}',
            suite: const Icone(Ic.chevronRight, color: Couleurs.gris),
          ),
        );

      // Quelqu'un cherche une maison dans un quartier que je couvre : je réponds sur « Demandes de logement ».
      case 'logement':
        final logement = message['demandeLogement'] as Map<String, dynamic>?;
        if (logement == null) return const SizedBox.shrink();
        final auteurLogement = logement['auteur'] as Map<String, dynamic>;
        return Carte(
          bordure: bordure,
          onTap: () => ouvrir(const DemandesLogementEcran()),
          child: _Ligne(
            titre: context.t('logement_message', {'nom': auteurLogement['nom'] ?? '', 'quartier': logement['quartier'] ?? ''}),
            sousTitre: context.t('budget_max_par_mois', {'prix': argent(logement['budgetMax'] as int, logement['devise'] as String?)}),
            suite: const Icone(Ic.chevronRight, color: Couleurs.gris),
          ),
        );

      // Message de l'équipe Pata (mégaphone) ou avertissement (panneau orange) : à écouter d'un toucher.
      case 'annonce':
        final annonce = message['annonce'] as Map<String, dynamic>?;
        if (annonce == null) return const SizedBox.shrink();
        final avertissement = annonce['genre'] == 'avertissement';
        final titre = context.t(avertissement ? 'avertissement_equipe' : 'annonce_equipe');
        final texteAnnonce = annonce['message'] as String? ?? '';
        return Carte(
          bordure: avertissement ? Couleurs.orange : bordure,
          couleur: avertissement ? Couleurs.orangeClair : Colors.white,
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Icone(avertissement ? Ic.warningAmberRounded : Ic.campaignOutlined,
                  size: 40, color: avertissement ? Couleurs.orange : Couleurs.marque),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(titre, style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w700)),
                    const SizedBox(height: 4),
                    Text(texteAnnonce, style: const TextStyle(fontSize: 18)),
                  ],
                ),
              ),
              BoutonEcouter('$titre. $texteAnnonce'),
            ],
          ),
        );

      default:
        return Carte(bordure: bordure, child: Text(context.t('rappel_stock'), style: const TextStyle(fontSize: 18)));
    }
  }
}

/// Un collègue m'envoie un client (je confirme la vente), ou le collègue a confirmé celui que j'ai envoyé.
class _CarteRecommandation extends StatefulWidget {
  const _CarteRecommandation({
    required this.reco,
    required this.produit,
    required this.bordure,
    required this.ouvrir,
    required this.recharger,
  });

  final Map<String, dynamic> reco;
  final Map<String, dynamic>? produit;
  final Color bordure;
  final Future<void> Function(Widget) ouvrir;
  final VoidCallback recharger;

  @override
  State<_CarteRecommandation> createState() => _CarteRecommandationState();
}

class _CarteRecommandationState extends State<_CarteRecommandation> {
  final _prime = TextEditingController();
  bool _occupe = false;

  Future<void> _confirmer(bool confirmee) async {
    final api = context.read<ApiClient>();
    final langue = context.read<Session>().langue;
    setState(() => _occupe = true);
    try {
      await api.post('/recommandations/${widget.reco['id']}/confirmation', {
        'confirmee': confirmee,
        if (confirmee && int.tryParse(_prime.text.trim()) != null) 'prime': int.parse(_prime.text.trim()),
      });
      if (mounted) annoncer(context, texte(langue, 'merci_confirme'));
      widget.recharger();
    } on HorsLigneException {
      if (mounted) annoncer(context, texte(langue, 'hors_ligne'));
    } on ApiException catch (e) {
      if (mounted) annoncer(context, e.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  @override
  void dispose() {
    _prime.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final reco = widget.reco;
    final collegue = reco['collegue'] as Map<String, dynamic>? ?? {};
    final nom = collegue['nom'] ?? '';
    final confirmee = reco['confirmee'] as bool?;
    final produit = widget.produit;

    // Je suis celui qui a envoyé le client : le collègue a répondu.
    if (reco['role'] == 'donne') {
      return Carte(
        bordure: widget.bordure,
        onTap: () => widget.ouvrir(const HistoriqueEcran()),
        child: _Ligne(
          titre: context.t(confirmee == true ? 'a_confirme' : 'n_a_pas_confirme', {'nom': nom}),
          sousTitre: [
            if (reco['prime'] != null) context.t('prime', {'montant': reco['prime']}),
            if (confirmee == true) context.t('noter'),
          ].join(' · '),
          suite: const Icone(Ic.chevronRight, color: Couleurs.gris),
        ),
      );
    }

    // Je suis celui qui a reçu le client.
    return Carte(
      bordure: widget.bordure,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(context.t('vous_envoie_client', {'nom': nom}),
              style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700)),
          if (produit != null)
            Text(context.t('pour_produit', {'produit': context.nomProduit(produit)}),
                style: const TextStyle(fontSize: 16, color: Couleurs.gris)),
          const SizedBox(height: 10),
          if (confirmee == null) ...[
            Text(context.t('vente_faite'), style: const TextStyle(fontSize: 18)),
            const SizedBox(height: 8),
            TextField(
              controller: _prime,
              keyboardType: TextInputType.number,
              style: const TextStyle(fontSize: 18),
              decoration: InputDecoration(hintText: context.t('prime_convenue')),
            ),
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(
                  child: FilledButton(
                    onPressed: _occupe ? null : () => _confirmer(true),
                    child: Text(context.t('oui')),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: OutlinedButton(
                    onPressed: _occupe ? null : () => _confirmer(false),
                    child: Text(context.t('non')),
                  ),
                ),
              ],
            ),
          ] else
            TextButton(
              onPressed: () => widget.ouvrir(const HistoriqueEcran()),
              child: Text(context.t(confirmee ? 'confirme' : 'non_confirme')),
            ),
        ],
      ),
    );
  }
}

class _Ligne extends StatelessWidget {
  const _Ligne({required this.titre, required this.sousTitre, this.photo, this.suite});
  final String titre;
  final String sousTitre;
  final String? photo;
  final Widget? suite;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        if (photo != null) ...[
          PhotoArticle(chemin: photo, taille: 64),
          const SizedBox(width: 12),
        ],
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(titre, style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w700)),
              if (sousTitre.isNotEmpty) Text(sousTitre, style: const TextStyle(fontSize: 15, color: Couleurs.gris)),
            ],
          ),
        ),
        ?suite,
      ],
    );
  }
}
