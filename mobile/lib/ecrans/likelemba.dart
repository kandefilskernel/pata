import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:uuid/uuid.dart';

import '../api/api_client.dart';
import '../donnees/coffre_likelemba.dart';
import '../donnees/synchro.dart';
import '../etat/session.dart';
import '../i18n/textes.dart';
import '../theme.dart';
import '../widgets/elements.dart';
import '../widgets/voix.dart';
import 'carnet.dart';
import 'likelemba_plus.dart';
import 'objectif_tontine.dart';
import 'paiement_likelemba.dart';
import 'remise_pot.dart';
import '../widgets/icones.dart';

/// La tontine en plein écran, ouverte depuis l'accueil (elle est aussi un onglet du carnet).
class TontineEcran extends StatelessWidget {
  const TontineEcran({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text(context.t('tontine')),
        actions: const [EcouterEcran('aide_tontine')],
      ),
      body: const SafeArea(child: OngletLikelemba()),
    );
  }
}

/// La likelemba (tontine) du marché : qui a cotisé, à qui c'est le tour.
/// Pata ne détient jamais l'argent (espèces ou Mobile Money, directement au receveur) :
/// il garde les preuves, la double validation et l'historique de chacun.
class OngletLikelemba extends StatefulWidget {
  const OngletLikelemba({super.key});

  @override
  State<OngletLikelemba> createState() => _OngletLikelembaState();
}

class _OngletLikelembaState extends State<OngletLikelemba> {
  late Future<List<Map<String, dynamic>>> _liste = _charger();

  bool _horsLigne = false;

  /// Mon score de tontine (null tant qu'il n'est pas chargé, ou sans internet).
  Map<String, dynamic>? _score;

  /// Avec internet : la liste du serveur, gardée dans le coffre chiffré.
  /// Sans : la dernière liste gardée (pour payer ou montrer le code espèces quand même).
  Future<List<Map<String, dynamic>>> _charger() async {
    final api = context.read<ApiClient>();
    await context.read<Synchro>().envoyer(); // déclarations notées hors-ligne d'abord
    try {
      final liste = await api.get('/likelembas') as List<dynamic>;
      await CoffreLikelemba.garderListe(liste);
      _horsLigne = false;
      try {
        _score = await api.get('/likelembas/score') as Map<String, dynamic>;
      } catch (_) {
        // Le score est un plus : sans lui, la liste s'affiche quand même.
      }
      return liste.cast<Map<String, dynamic>>();
    } on HorsLigneException {
      final gardee = await CoffreLikelemba.liste();
      if (gardee == null) rethrow;
      _horsLigne = true;
      return gardee;
    }
  }

  Future<void> _recharger() async {
    setState(() {
      _liste = _charger();
    });
    await _liste.catchError((_) => <Map<String, dynamic>>[]);
  }

  Future<void> _ouvrir(Widget ecran) async {
    await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => ecran));
    await _recharger();
  }

  @override
  Widget build(BuildContext context) {
    return ListeRechargeable(
      future: _liste,
      recharger: _recharger,
      construire: (liste) => [
        Text(context.t('likelemba_intro'), style: const TextStyle(fontSize: 16, color: Couleurs.gris)),
        if (_horsLigne)
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Text(context.t('liste_hors_ligne'), style: const TextStyle(fontSize: 15, color: Couleurs.orange)),
          ),
        if (_score != null) ...[
          const SizedBox(height: 12),
          CarteScoreTontine(score: _score!),
        ],
        const SizedBox(height: 12),
        FilledButton(
          onPressed: () => _ouvrir(const NouvelleLikelembaEcran()),
          child: Text(context.t('nouvelle_likelemba')),
        ),
        const SizedBox(height: 16),
        if (liste.isEmpty)
          Text(context.t('aucune_likelemba'), style: const TextStyle(fontSize: 18, color: Couleurs.gris)),
        for (final l in liste) ...[
          _CarteLikelemba(likelemba: l, onTap: () => _ouvrir(LikelembaEcran(likelemba: l))),
          const SizedBox(height: 12),
        ],
      ],
    );
  }
}

String _parFrequence(BuildContext context, String frequence) => context.t('par_$frequence');

List<Map<String, dynamic>> _paiements(Map<String, dynamic> l) =>
    ((l['paiements'] as List<dynamic>?) ?? const []).cast<Map<String, dynamic>>();

/// Paiements à mon nom à confirmer après avoir vérifié mon SMS (ou les billets),
/// y compris ceux que j'ai contestés et que je peux encore accepter.
List<Map<String, dynamic>> aConfirmerPar(Map<String, dynamic> l, String? moiId) => _paiements(l)
    .where((p) => (p['statut'] == 'declare' || p['statut'] == 'conteste') && p['receveurId'] == moiId)
    .toList();

/// Mon paiement du tour en cours, déclaré ou contesté, en attente du receveur.
Map<String, dynamic>? monPaiementEnAttente(Map<String, dynamic> l, String? moiId) {
  final tour = (l['tour'] as int) < 1 ? 1 : l['tour'] as int;
  return _paiements(l)
      .where((p) =>
          p['payeurId'] == moiId && p['tour'] == tour && (p['statut'] == 'declare' || p['statut'] == 'conteste'))
      .firstOrNull;
}

/// Qui reçoit ce tour : une personne, ou deux qui partagent (demi-part).
List<Map<String, dynamic>> _beneficiaires(Map<String, dynamic> l) =>
    ((l['beneficiaires'] as List<dynamic>?) ?? [?l['beneficiaire']]).cast<Map<String, dynamic>>();

/// « Mama Julie », ou « Mama Julie et Mama Rose » pour un tour partagé.
/// Combien doivent cotiser ce tour : tout le monde, sauf qui reçoit.
int _cotisantes(Map<String, dynamic> l, List<dynamic> membres) {
  final recoivent = _beneficiaires(l).map((b) => b['id']).toSet();
  return membres.where((m) => !recoivent.contains((m as Map<String, dynamic>)['id'])).length;
}

String _nomsBeneficiaires(Map<String, dynamic> l) => etListe(_beneficiaires(l).map((b) => b['nom']));

bool _jeRecoisCeTour(Map<String, dynamic> l, String? moiId) => _beneficiaires(l).any((b) => b['id'] == moiId);

/// Ma part de caisse sociale à chaque tour (moitié avec une demi-part, double avec deux parts).
int _caisseDe(Map<String, dynamic> l, Map<String, dynamic>? m) =>
    ((l['caisseSociale'] as Map<String, dynamic>)['parTour'] as int) * ((m?['demiParts'] as int?) ?? 2) ~/ 2;

/// « 5 000 FC », plus la caisse sociale s'il y en a une : ce que ce membre donne à chaque tour.
String _aDonner(BuildContext context, Map<String, dynamic> l, Map<String, dynamic>? m) {
  final devise = l['devise'] as String?;
  return argent(cotisationDe(l, m), devise) +
      (l['caisseSociale'] != null ? ' ${context.t('je_dois_caisse', {'montant': argent(_caisseDe(l, m), devise)})}' : '');
}

/// « Tour 2 sur 6 — reçoit : Mama Julie (30 000 FC) », ou « Commence le 08/12 », ou « Terminée ».
String _situation(BuildContext context, Map<String, dynamic> l) {
  if (l['terminee'] == true) return context.t('likelemba_terminee');
  final tours = l['nombreTours'] ?? (l['membres'] as List<dynamic>).length;
  if (l['tour'] == 0) return context.t('commence_le', {'date': jourCourt(l['debut'] as String)});
  return context.t('tour_de',
      {'tour': l['tour'], 'n': tours, 'nom': _nomsBeneficiaires(l), 'montant': argent(l['cagnotte'] as int, l['devise'] as String?)});
}

class _CarteLikelemba extends StatelessWidget {
  const _CarteLikelemba({required this.likelemba, required this.onTap});
  final Map<String, dynamic> likelemba;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final l = likelemba;
    final membres = (l['membres'] as List<dynamic>).cast<Map<String, dynamic>>();
    final moi = membres.where((m) => m['moi'] == true).firstOrNull;
    final terminee = l['terminee'] == true;
    final enCours = !terminee && (l['tour'] as int) > 0;
    final monTour = enCours && _jeRecoisCeTour(l, moi?['id'] as String?);
    final jeDois = enCours && moi != null && moi['aCotise'] != true && !monTour;
    final aConfirmer = aConfirmerPar(l, moi?['id'] as String?).where((p) => p['statut'] == 'declare').length;
    final enAttente = jeDois ? monPaiementEnAttente(l, moi['id'] as String?) : null;

    return Carte(
      couleur: monTour ? Couleurs.vertClair : (jeDois && enAttente == null ? Couleurs.orangeClair : Colors.white),
      bordure: monTour ? Couleurs.vert : (jeDois && enAttente == null ? Couleurs.orange : Couleurs.bordure),
      onTap: onTap,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              const Icone(Ic.groupsOutlined, size: 28, color: Couleurs.marque),
              const SizedBox(width: 10),
              Expanded(
                child: Text(l['nom'] as String, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700)),
              ),
              const Icone(Ic.chevronRight, color: Couleurs.gris),
            ],
          ),
          const SizedBox(height: 4),
          Text(
            '${argent(l['montant'] as int, l['devise'] as String?)} ${_parFrequence(context, l['frequence'] as String)} · '
            '${context.t('n_membres', {'n': membres.length})}',
            style: const TextStyle(fontSize: 16, color: Couleurs.gris),
          ),
          const SizedBox(height: 4),
          Text(_situation(context, l),
              style: TextStyle(fontSize: 17, fontWeight: FontWeight.w700, color: terminee ? Couleurs.gris : Couleurs.texte)),
          if (enCours)
            Text(context.t('ont_cotise', {'k': l['cotisesCeTour'], 'n': _cotisantes(l, membres)}),
                style: const TextStyle(fontSize: 16, color: Couleurs.gris)),
          if (monTour)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(context.t('c_est_mon_tour'),
                  style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: Couleurs.vert)),
            )
          else if (enAttente != null)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(context.t(enAttente['statut'] == 'conteste' ? 'mon_paiement_conteste' : 'mon_paiement_declare'),
                  style: TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w700,
                      color: enAttente['statut'] == 'conteste' ? Couleurs.rouge : Couleurs.bleu)),
            )
          else if (jeDois)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(context.t('je_dois_cotiser', {'montant': _aDonner(context, l, moi)}),
                  style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: Couleurs.orange)),
            ),
          // Mon but et mes jetons, d'un coup d'œil, sans ouvrir la tontine.
          if (l['monObjectif'] != null) MiniObjectif(objectif: l['monObjectif'] as Map<String, dynamic>),
          if (aConfirmer > 0)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(context.t('a_confirmer_n', {'n': aConfirmer}),
                  style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: Couleurs.bleu)),
            ),
        ],
      ),
    );
  }
}

/// Le détail : les membres dans l'ordre des tours. L'organisatrice touche un nom pour noter qu'il a cotisé.
class LikelembaEcran extends StatefulWidget {
  const LikelembaEcran({super.key, required this.likelemba});
  final Map<String, dynamic> likelemba;

  @override
  State<LikelembaEcran> createState() => _LikelembaEcranState();
}

class _LikelembaEcranState extends State<LikelembaEcran> {
  late Map<String, dynamic> _l = widget.likelemba;
  bool _occupe = false;
  /// Mes déclarations pas encore acceptées par le serveur (en attente du réseau, ou refusées).
  List<Map<String, dynamic>> _locales = const [];

  @override
  void initState() {
    super.initState();
    _lireLocales();
  }

  Future<void> _lireLocales() async {
    final locales = await CoffreLikelemba.declarations(_l['id'] as String);
    if (mounted) setState(() => _locales = locales);
  }

  /// Relit cette likelemba sur le serveur après un paiement.
  Future<void> _relire() async {
    try {
      final liste = (await context.read<ApiClient>().get('/likelembas') as List<dynamic>).cast<Map<String, dynamic>>();
      final l = liste.where((x) => x['id'] == _l['id']).firstOrNull;
      if (l != null && mounted) setState(() => _l = l);
    } on HorsLigneException {
      // On garde ce qu'on a.
    } on ApiException {
      // Idem.
    }
    await _lireLocales();
  }

  /// Appel au serveur qui renvoie la likelemba à jour.
  Future<void> _appeler(Future<dynamic> Function(ApiClient api) appel, {String? succes}) async {
    final langue = context.read<Session>().langue;
    setState(() => _occupe = true);
    try {
      final r = await appel(context.read<ApiClient>());
      if (mounted) {
        setState(() {
          _l = r as Map<String, dynamic>;
        });
        if (succes != null) annoncer(context, texte(langue, succes));
      }
    } on HorsLigneException {
      if (mounted) annoncer(context, texte(langue, 'hors_ligne'));
    } on ApiException catch (e) {
      if (mounted) annoncer(context, e.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  Future<void> _noter(String vendeurId, int tour, bool paye) => _appeler(
        (api) => api.put('/likelembas/${_l['id']}/cotisations', {'vendeurId': vendeurId, 'tour': tour, 'paye': paye}),
      );

  Future<void> _supprimer() async {
    final langue = context.read<Session>().langue;
    final oui = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        content: Text(context.t('supprimer_likelemba'), style: const TextStyle(fontSize: 18)),
        actions: [
          TextButton(onPressed: () => Navigator.of(context).pop(false), child: Text(context.t('annuler'))),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: Couleurs.rouge),
            onPressed: () => Navigator.of(context).pop(true),
            child: Text(context.t('supprimer')),
          ),
        ],
      ),
    );
    if (oui != true || !mounted) return;
    try {
      await context.read<ApiClient>().delete('/likelembas/${_l['id']}');
      if (mounted) Navigator.of(context).pop();
    } on HorsLigneException {
      if (mounted) annoncer(context, texte(langue, 'hors_ligne'));
    } on ApiException catch (e) {
      if (mounted) annoncer(context, e.message);
    }
  }

  Future<void> _lireRegles({required bool accepter}) async {
    // Les règles sont lues à voix haute dès l'ouverture : on peut les accepter sans savoir lire.
    // tHorsBuild : on est dans un onTap, pas dans un build (context.t y plante l'écran).
    Voix.dire('${context.tHorsBuild('regles_groupe')}. ${_l['regles']}');
    final oui = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Row(
          children: [
            const Icone(Ic.gavel, color: Couleurs.orange),
            const SizedBox(width: 10),
            Expanded(child: Text(context.t('regles_groupe'))),
            BoutonEcouter('${context.t('regles_groupe')}. ${_l['regles']}'),
          ],
        ),
        content: SingleChildScrollView(child: Text('${_l['regles']}', style: const TextStyle(fontSize: 18))),
        actionsOverflowDirection: VerticalDirection.up,
        actionsOverflowButtonSpacing: 10,
        actions: [
          if (accepter)
            GrosBoutonAction(icone: Ic.check, texte: context.t('j_accepte'), onPressed: () => Navigator.of(context).pop(true)),
          TextButton(onPressed: () => Navigator.of(context).pop(false), child: Text(context.t(accepter ? 'annuler' : 'fermer'))),
        ],
      ),
    );
    Voix.arreter();
    if (oui == true && mounted) {
      await _appeler((api) => api.put('/likelembas/${_l['id']}/moi', {'accepteRegles': true}));
    }
  }

  Future<void> _modifierNumero(Map<String, dynamic> moi) async {
    final numero = TextEditingController(text: moi['numeroMobile'] as String? ?? '');
    var operateur = moi['operateur'] as String?;
    final ok = await showDialog<bool>(
      context: context,
      builder: (context) => StatefulBuilder(
        builder: (context, majDialogue) => AlertDialog(
          title: Text(context.t('mon_numero_recevoir')),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(context.t('operateur'), style: const TextStyle(color: Couleurs.gris)),
              Wrap(
                spacing: 6,
                children: [
                  for (final op in ['mpesa', 'airtel', 'orange'])
                    ChoiceChip(
                      label: Text(context.t('op_$op')),
                      selected: operateur == op,
                      onSelected: (_) => majDialogue(() => operateur = op),
                    ),
                ],
              ),
              const SizedBox(height: 10),
              TextField(
                controller: numero,
                keyboardType: TextInputType.phone,
                inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[0-9+]'))],
                style: const TextStyle(fontSize: 20),
                decoration: InputDecoration(labelText: context.t('numero_mobile')),
              ),
            ],
          ),
          actions: [
            TextButton(onPressed: () => Navigator.of(context).pop(false), child: Text(context.t('annuler'))),
            FilledButton(onPressed: () => Navigator.of(context).pop(true), child: Text(context.t('enregistrer'))),
          ],
        ),
      ),
    );
    final valeur = numero.text.trim();
    numero.dispose();
    if (ok != true || !mounted) return;
    await _appeler(
      (api) => api.put('/likelembas/${_l['id']}/moi', {'operateur': operateur, if (valeur.isNotEmpty) 'numeroMobile': valeur}),
      succes: 'enregistre',
    );
  }

  /// Le receveur a vérifié son SMS : « Oui, j'ai reçu » ou « Je n'ai pas reçu » (litige).
  Future<void> _confirmer(Map<String, dynamic> p, bool recu) async {
    final langue = context.read<Session>().langue;
    if (!recu) {
      // Pas de motif à écrire : une question oui / non, dite à voix haute.
      final sur = await questionOuiNon(
        context,
        context.tHorsBuild('vraiment_pas_recu', {
          'nom': nomDe(_l, p['payeurId'] as String?, p['payeur'] as String?),
          'montant': argentParle(p['montant'] as int, p['devise'] as String?),
        }),
        ouiCouleur: Couleurs.rouge,
      );
      if (!sur) return;
    }
    if (!mounted) return;
    final synchro = context.read<Synchro>();
    final corps = {'recu': recu};
    setState(() => _occupe = true);
    try {
      final r = await context.read<ApiClient>().post('/likelembas/paiements/${p['id']}/confirmation', corps);
      if (mounted) setState(() => _l = r as Map<String, dynamic>);
    } on HorsLigneException {
      // Confirmé sans réseau : la réponse partira plus tard.
      await synchro.ajouter(TypeEnvoi.confirmationLikelemba, {'paiementId': p['id'], ...corps});
      if (mounted) annoncer(context, texte(langue, 'confirmation_en_attente'));
    } on ApiException catch (e) {
      if (mounted) annoncer(context, e.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  Future<void> _arbitrer(Map<String, dynamic> p, bool valider) async {
    final sur = await questionOuiNon(
      context,
      context.tHorsBuild(valider ? 'vraiment_valider' : 'vraiment_refuser', {
        'nom': nomDe(_l, p['payeurId'] as String?, p['payeur'] as String?),
        'montant': argentParle(p['montant'] as int, p['devise'] as String?),
      }),
      ouiCouleur: valider ? Couleurs.vert : Couleurs.rouge,
    );
    if (!sur || !mounted) return;
    await _appeler((api) => api.post('/likelembas/paiements/${p['id']}/arbitrage', {'valider': valider}));
  }

  Future<void> _ouvrir(Widget ecran) async {
    await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => ecran));
    await _relire();
  }

  @override
  Widget build(BuildContext context) {
    final l = _l;
    final membres = (l['membres'] as List<dynamic>).cast<Map<String, dynamic>>();
    final organisatrice = l['jeSuisOrganisatrice'] == true;
    final tour = l['tour'] as int;
    final enCours = l['terminee'] != true && tour > 0;
    final moi = membres.where((m) => m['moi'] == true).firstOrNull;
    final moiId = moi?['id'] as String?;
    final devise = l['devise'] as String?;
    final reglesAAccepter = l['regles'] != null && moi?['reglesAcceptees'] != true;
    final monTour = enCours && _jeRecoisCeTour(l, moiId);
    final idsBeneficiaires = _beneficiaires(l).map((b) => b['id']).toSet();
    final jeDois = l['terminee'] != true && moi != null && moi['aCotise'] != true && !monTour;
    final dejaDeclare = _paiements(l).any((p) =>
            p['payeurId'] == moiId && p['tour'] == tourAPayer(l) && (p['statut'] == 'declare' || p['statut'] == 'conteste')) ||
        _locales.any((d) => d['tour'] == tourAPayer(l) && d['erreur'] == null);
    final jeRecois = l['terminee'] != true && (monTour || organisatrice);
    final aConfirmer = aConfirmerPar(l, moiId);
    final litiges = organisatrice
        ? _paiements(l).where((p) => p['statut'] == 'conteste' && p['payeurId'] != moiId).toList()
        : const <Map<String, dynamic>>[];
    final historique = _paiements(l);

    return Scaffold(
      appBar: AppBar(title: Text(l['nom'] as String)),
      body: SafeArea(
        child: RefreshIndicator(
          onRefresh: _relire,
          child: ListView(
            padding: const EdgeInsets.fromLTRB(20, 18, 20, 20),
            children: [
              Text(
                '${argent(l['montant'] as int, devise)} ${_parFrequence(context, l['frequence'] as String)} · '
                '${context.t('n_membres', {'n': membres.length})}',
                style: const TextStyle(fontSize: 17, color: Couleurs.gris),
              ),
              if (l['organisatrice'] != null)
                Text(context.t('organisee_par', {'nom': l['organisatrice']}),
                    style: const TextStyle(fontSize: 16, color: Couleurs.gris)),
              if (l['ordreTire'] == true || ((l['cycle'] as int?) ?? 1) > 1)
                Padding(
                  padding: const EdgeInsets.only(top: 2),
                  child: Row(
                    children: [
                      if (l['ordreTire'] == true) ...[
                        const Icone(Ic.tirage, size: 20, color: Couleurs.gris),
                        const SizedBox(width: 6),
                        Text(context.t('ordre_tire'), style: const TextStyle(fontSize: 16, color: Couleurs.gris)),
                        const SizedBox(width: 14),
                      ],
                      if (((l['cycle'] as int?) ?? 1) > 1) ...[
                        const Icone(Ic.nouveauCycle, size: 20, color: Couleurs.gris),
                        const SizedBox(width: 6),
                        Text(context.t('cycle_n', {'n': l['cycle']}), style: const TextStyle(fontSize: 16, color: Couleurs.gris)),
                      ],
                    ],
                  ),
                ),
              const SizedBox(height: 10),
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    child: Text(_situation(context, l), style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w700)),
                  ),
                  // Tout l'essentiel de l'écran, dit à voix haute.
                  BoutonEcouter(_resumeParle(context, l, moiId, jeDois: jeDois, monTour: monTour, aConfirmer: aConfirmer.length),
                      taille: 36),
                ],
              ),
              if (enCours) ...[
                Text(context.t('ont_cotise', {'k': l['cotisesCeTour'], 'n': _cotisantes(l, membres)}),
                    style: const TextStyle(fontSize: 17)),
                if (l['jourSuivant'] != null)
                  Text(context.t('prochain_tour', {'date': jourCourt(l['jourSuivant'] as String)}),
                      style: const TextStyle(fontSize: 16, color: Couleurs.gris)),
                // Tour partagé (deux demi-parts) : tout le monde paie l'organisatrice.
                if (l['tourPartage'] == true)
                  Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: Row(
                      children: [
                        const Icone(Ic.groupsOutlined, color: Couleurs.bleu),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                              organisatrice
                                  ? context.t('tour_partage_organisatrice', {'noms': _nomsBeneficiaires(l)})
                                  : context.t('tour_partage_payer', {'nom': l['organisatrice'] ?? ''}),
                              style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: Couleurs.bleu)),
                        ),
                      ],
                    ),
                  ),
              ],
              // C'est mon tour de recevoir : on fête.
              if (monTour && !potRecuCeTour(l, moiId))
                Padding(
                  padding: const EdgeInsets.only(top: 12),
                  child: CarteFelicitations(
                    key: ValueKey('fel-${l['id']}-${l['tour']}'),
                    likelemba: l,
                    nom: '${moi?['nom'] ?? ''}',
                  ),
                ),
              // Règles du groupe : acceptées par chacun avant de payer.
              if (l['regles'] != null) ...[
                const SizedBox(height: 12),
                if (reglesAAccepter)
                  GrandeTuile(
                    icone: Ic.gavel,
                    texte: context.t('accepter_regles'),
                    sousTexte: context.t('regles_a_accepter'),
                    couleur: Couleurs.orange,
                    choisie: true,
                    onTap: _occupe ? null : () => _lireRegles(accepter: true),
                  )
                else
                  TextButton.icon(
                    style: TextButton.styleFrom(alignment: Alignment.centerLeft),
                    onPressed: () => _lireRegles(accepter: false),
                    icon: const Icone(Ic.gavel),
                    label: Text(
                      '${context.t('regles_groupe')} · '
                      '${context.t('regles_acceptees_par', {'k': l['reglesAcceptees'] ?? 0, 'n': membres.length})}',
                    ),
                  ),
              ],
              const SizedBox(height: 12),
              // Mes actions : payer, recevoir des espèces.
              if (jeDois && monPaiementEnAttente(l, moiId) != null)
                Text(
                  context.t(monPaiementEnAttente(l, moiId)!['statut'] == 'conteste' ? 'mon_paiement_conteste' : 'mon_paiement_declare'),
                  style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700, color: Couleurs.bleu),
                ),
              if (jeDois && !dejaDeclare)
                GrandeTuile(
                  icone: Ic.payments,
                  texte: context.t('payer_ma_cotisation'),
                  sousTexte: _aDonner(context, l, moi),
                  couleur: Couleurs.orange,
                  choisie: !reglesAAccepter,
                  onTap: reglesAAccepter || _occupe ? null : () => _ouvrir(PayerCotisationEcran(likelemba: l)),
                ),
              if (jeRecois) ...[
                const SizedBox(height: 10),
                GrandeTuile(
                  icone: Ic.qrCode2,
                  texte: context.t('recevoir_especes'),
                  couleur: Couleurs.vert,
                  onTap: () => _ouvrir(RecevoirEspecesEcran(likelemba: l)),
                ),
              ],
              // Remise du pot : preuve et confirmation du bénéficiaire, puis le groupe continue.
              BlocRemisePot(likelemba: l, moiId: moiId, occupe: _occupe, appeler: _appeler, ouvrir: _ouvrir),
              // Échange de tour à accepter ou en attente, et ce qui a changé dans le groupe.
              BlocEchanges(likelemba: l, moiId: moiId, occupe: _occupe, appeler: _appeler),
              if (organisatrice && l['terminee'] == true) ...[
                const SizedBox(height: 10),
                GrandeTuile(
                  icone: Ic.nouveauCycle,
                  texte: context.t('nouveau_cycle'),
                  sousTexte: context.t('nouveau_cycle_sous'),
                  couleur: Couleurs.marque,
                  choisie: true,
                  onTap: () async {
                    await Navigator.of(context).push(
                      MaterialPageRoute<void>(builder: (_) => NouvelleLikelembaEcran(precedente: l)),
                    );
                    if (context.mounted) Navigator.of(context).pop();
                  },
                ),
              ],
              // Mon but dans cette tontine (loyer, école…) : privé.
              BlocObjectif(likelemba: l, occupe: _occupe, appeler: _appeler),
              if (l['caisseSociale'] != null) ...[
                const SizedBox(height: 10),
                CarteCaisseSociale(likelemba: l, occupe: _occupe, appeler: _appeler),
              ],
              if (moi != null) ...[
                const SizedBox(height: 8),
                Carte(
                  onTap: _occupe ? null : () => _modifierNumero(moi),
                  child: Row(
                    children: [
                      const Icone(Ic.phoneAndroid, color: Couleurs.marque),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(context.t('mon_numero_recevoir'), style: const TextStyle(fontSize: 15, color: Couleurs.gris)),
                            Text(
                              moi['operateur'] == null
                                  ? context.t('numero_pas_renseigne')
                                  : '${context.t('op_${moi['operateur']}')} · ${moi['numeroMobile'] ?? ''}',
                              style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700),
                            ),
                          ],
                        ),
                      ),
                      const Icone(Ic.editOutlined, color: Couleurs.gris),
                    ],
                  ),
                ),
              ],
              // Paiements à confirmer : je vérifie mon propre SMS avant de dire « reçu ».
              if (aConfirmer.isNotEmpty) ...[
                const Etiquette('a_confirmer'),
                Text(context.t('verifier_sms'), style: const TextStyle(fontSize: 15, color: Couleurs.gris)),
                const SizedBox(height: 6),
                for (final p in aConfirmer)
                  _CartePaiement(
                    likelemba: l,
                    paiement: p,
                    titre: context.t('declare_par', {'nom': nomDe(l, p['payeurId'] as String?, p['payeur'] as String?), 'montant': argent(p['montant'] as int, devise)}),
                    ecouter: context.t('voix_a_confirmer', {
                      'nom': nomDe(l, p['payeurId'] as String?, p['payeur'] as String?),
                      'montant': argentParle(p['montant'] as int, devise),
                      'moyen': p['mode'] == 'mobile_money'
                          ? (p['operateur'] != null ? context.t('op_${p['operateur']}') : context.t('mode_mobile_money'))
                          : context.t('mode_especes'),
                    }),
                    actions: [
                      GrosBoutonAction(
                        icone: Ic.check,
                        texte: context.t(p['statut'] == 'conteste' ? 'finalement_recu' : 'oui_recu'),
                        onPressed: _occupe ? null : () => _confirmer(p, true),
                      ),
                      if (p['statut'] == 'declare')
                        GrosBoutonAction(
                          icone: Ic.close,
                          texte: context.t('pas_recu'),
                          couleur: Couleurs.rouge,
                          onPressed: _occupe ? null : () => _confirmer(p, false),
                        ),
                    ],
                  ),
              ],
              // Litiges : l'organisatrice tranche.
              if (litiges.isNotEmpty) ...[
                const Etiquette('litiges'),
                for (final p in litiges)
                  _CartePaiement(
                    likelemba: l,
                    paiement: p,
                    titre: context.t('litige_entre', {
                      'receveur': nomDe(l, p['receveurId'] as String?, p['receveur'] as String?),
                      'payeur': nomDe(l, p['payeurId'] as String?, p['payeur'] as String?),
                      'montant': argent(p['montant'] as int, devise),
                    }),
                    ecouter: context.t('litige_entre', {
                      'receveur': nomDe(l, p['receveurId'] as String?, p['receveur'] as String?),
                      'payeur': nomDe(l, p['payeurId'] as String?, p['payeur'] as String?),
                      'montant': argentParle(p['montant'] as int, devise),
                    }),
                    actions: [
                      GrosBoutonAction(
                        icone: Ic.check,
                        texte: context.t('valider_paiement'),
                        onPressed: _occupe ? null : () => _arbitrer(p, true),
                      ),
                      GrosBoutonAction(
                        icone: Ic.close,
                        texte: context.t('refuser'),
                        couleur: Couleurs.rouge,
                        onPressed: _occupe ? null : () => _arbitrer(p, false),
                      ),
                    ],
                  ),
              ],
              // Déclarations gardées sur le téléphone (chiffrées), pas encore acceptées.
              if (_locales.isNotEmpty) ...[
                const Etiquette('mes_envois'),
                for (final d in _locales)
                  _CartePaiement(
                    likelemba: l,
                    paiement: {...d, 'statut': null},
                    titre: d['erreur'] != null
                        ? context.t('refuse_motif', {'motif': d['erreur']})
                        : '${argent(d['montant'] as int, devise)} → ${nomDe(l, d['receveurId'] as String?)}',
                    actions: [
                      if (d['erreur'] != null)
                        TextButton(
                          onPressed: () async {
                            await CoffreLikelemba.oublierDeclaration(d['id'] as String);
                            await _lireLocales();
                          },
                          child: Text(context.t('effacer')),
                        ),
                    ],
                  ),
              ],
              const SizedBox(height: 14),
              if (enCours)
                Text(context.t(organisatrice ? 'toucher_pour_noter' : 'seule_organisatrice'),
                    style: const TextStyle(fontSize: 15, color: Couleurs.gris)),
              const SizedBox(height: 8),
              for (final m in membres) ...[
                _LigneMembre(
                  membre: m,
                  devise: devise,
                  avecRegles: l['regles'] != null,
                  tourActuel: enCours,
                  beneficiaire: idsBeneficiaires.contains(m['id']) && enCours,
                  modifiable: organisatrice && enCours && !_occupe,
                  surCotisation: () => _noter(m['id'] as String, tour, m['aCotise'] != true),
                  surRetard: organisatrice && !_occupe ? (t) => _noter(m['id'] as String, t, true) : null,
                ),
                const SizedBox(height: 8),
              ],
              if (peutEchanger(l, moiId))
                OutlinedButton.icon(
                  onPressed: _occupe ? null : () => demanderEchange(context, l, moiId, _appeler),
                  icon: const Icone(Ic.echanger),
                  label: Text(context.t('echanger_mon_tour')),
                ),
              if (organisatrice && l['terminee'] != true) ...[
                const SizedBox(height: 8),
                OutlinedButton.icon(
                  onPressed: _occupe ? null : () => remplacerMembre(context, l, moiId, _appeler),
                  icon: const Icone(Ic.remplacer),
                  label: Text(context.t('remplacer_membre')),
                ),
              ],
              if (historique.isNotEmpty) ...[
                const Etiquette('historique_paiements'),
                for (final p in historique)
                  _CartePaiement(
                    likelemba: l,
                    paiement: p,
                    titre: '${nomDe(l, p['payeurId'] as String?, p['payeur'] as String?)} → ${nomDe(l, p['receveurId'] as String?, p['receveur'] as String?)} · '
                        '${argent(p['montant'] as int, devise)}',
                  ),
              ],
              if (organisatrice) ...[
                const SizedBox(height: 12),
                Align(
                  alignment: Alignment.centerRight,
                  child: TextButton(
                    style: TextButton.styleFrom(foregroundColor: Couleurs.gris),
                    onPressed: _supprimer,
                    child: Text(context.t('supprimer')),
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

/// Un paiement : qui, combien, comment, quand, statut. Touchez pour le reçu.
class _CartePaiement extends StatelessWidget {
  const _CartePaiement({
    required this.likelemba,
    required this.paiement,
    required this.titre,
    this.actions = const [],
    this.ecouter,
  });
  final Map<String, dynamic> likelemba;
  final Map<String, dynamic> paiement;
  final String titre;
  final List<Widget> actions;
  /// Texte dit par le haut-parleur (sinon le titre).
  final String? ecouter;

  @override
  Widget build(BuildContext context) {
    final p = paiement;
    final details = [
      context.t('tour_n', {'n': p['tour']}),
      p['mode'] == 'mobile_money'
          ? (p['operateur'] != null ? context.t('op_${p['operateur']}') : context.t('mode_mobile_money'))
          : context.t('mode_especes'),
      if (p['referenceTransaction'] != null) '${p['referenceTransaction']}',
      dateHeure(p['dateDeclarationLocal'] as String?),
    ].join(' · ');
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Carte(
        onTap: () => Navigator.of(context).push(
          MaterialPageRoute<void>(builder: (_) => RecuEcran(likelemba: likelemba, paiement: p)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Initiale(nomDe(likelemba, p['payeurId'] as String? ?? '', p['payeur'] as String?)),
                const SizedBox(width: 10),
                Expanded(child: Text(titre, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800))),
                BoutonEcouter(ecouter ?? titre),
              ],
            ),
            Text(details, style: const TextStyle(fontSize: 15, color: Couleurs.gris)),
            const SizedBox(height: 4),
            StatutPaiement(statut: p['statut'] as String?),
            if (actions.isNotEmpty) ...[
              const SizedBox(height: 8),
              for (final a in actions) Padding(padding: const EdgeInsets.only(bottom: 8), child: a),
            ],
          ],
        ),
      ),
    );
  }
}

class _LigneMembre extends StatelessWidget {
  const _LigneMembre({
    required this.membre,
    required this.devise,
    required this.avecRegles,
    required this.tourActuel,
    required this.beneficiaire,
    required this.modifiable,
    required this.surCotisation,
    this.surRetard,
  });
  final Map<String, dynamic> membre;
  final String? devise;
  final bool avecRegles;
  final bool tourActuel;
  final bool beneficiaire;
  final bool modifiable;
  final VoidCallback surCotisation;
  final ValueChanged<int>? surRetard;

  @override
  Widget build(BuildContext context) {
    final aCotise = membre['aCotise'] == true;
    final retards = (membre['toursEnRetard'] as List<dynamic>).cast<int>();
    final nom = membre['moi'] == true ? context.t('moi_nom', {'nom': membre['nom']}) : membre['nom'] as String;

    return Carte(
      couleur: beneficiaire ? Couleurs.vertClair : Colors.white,
      bordure: beneficiaire ? Couleurs.vert : Couleurs.bordure,
      onTap: modifiable ? surCotisation : null,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              CircleAvatar(
                radius: 16,
                backgroundColor: beneficiaire ? Couleurs.vert : Couleurs.bordure,
                child: Text('${membre['ordre']}',
                    style: TextStyle(fontWeight: FontWeight.w700, color: beneficiaire ? Colors.white : Couleurs.texte)),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(nom, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                    if (beneficiaire)
                      Text(context.t('recoit_ce_tour'), style: const TextStyle(fontSize: 15, color: Couleurs.vert)),
                    // Deux parts : ses deux tours ; demi-part : avec qui elle partage.
                    if (membre['demiParts'] == 4)
                      Text(context.t('deux_parts_tours', {'tours': etListe(toursDe(membre))}),
                          style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: Couleurs.bleu)),
                    if (membre['demiParts'] == 1)
                      Text(context.t('demi_part_avec', {'nom': membre['partageAvec'] ?? ''}),
                          style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: Couleurs.bleu)),
                    // Score et historique de fiabilité, toutes likelembas confondues.
                    // La médaille dès le premier niveau ; avant, le texte « Nouveau » suffit.
                    if ((membre['fiabilite'] as Map<String, dynamic>?)?['niveau'] case final String n when n != 'nouveau')
                      Padding(
                        padding: const EdgeInsets.symmetric(vertical: 3),
                        child: BadgeScore(fiabilite: membre['fiabilite'] as Map<String, dynamic>),
                      ),
                    Text(_fiabilite(context, membre['fiabilite'] as Map<String, dynamic>?),
                        style: const TextStyle(fontSize: 14, color: Couleurs.gris)),
                    if (avecRegles && membre['reglesAcceptees'] != true)
                      Text(context.t('regles_pas_acceptees'), style: const TextStyle(fontSize: 14, color: Couleurs.orange)),
                    LigneAmende(membre: membre, devise: devise),
                  ],
                ),
              ),
              if (tourActuel)
                Icone(
                  aCotise ? Ic.checkCircle : Ic.radioButtonUnchecked,
                  color: aCotise ? Couleurs.vert : Couleurs.gris,
                  size: 30,
                  semanticLabel: context.t(aCotise ? 'a_cotise' : 'pas_cotise'),
                ),
            ],
          ),
          if (retards.isNotEmpty) ...[
            const SizedBox(height: 6),
            Wrap(
              spacing: 8,
              runSpacing: 4,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                Text(context.t('tours_en_retard'), style: const TextStyle(fontSize: 15, color: Couleurs.rouge)),
                for (final t in retards)
                  ActionChip(
                    label: Text(context.t('tour_n', {'n': t})),
                    tooltip: surRetard == null ? null : context.t('noter_paye'),
                    onPressed: surRetard == null ? null : () => surRetard!(t),
                  ),
              ],
            ),
          ],
          if (membre['moi'] != true && membre['telephone'] != null) ...[
            const SizedBox(height: 6),
            BoutonsContact.pour(membre),
          ],
        ],
      ),
    );
  }
}

/// Ce que dit le haut-parleur en haut d'une likelemba : où on en est, et ce que je dois faire.
String _resumeParle(BuildContext context, Map<String, dynamic> l, String? moiId,
    {required bool jeDois, required bool monTour, required int aConfirmer}) {
  final devise = l['devise'] as String?;
  final phrases = <String>[context.t('likelemba_message', {'nom': l['nom']})];
  if (l['terminee'] == true) {
    phrases.add(context.t('likelemba_terminee'));
  } else {
    phrases.add(context.t('voix_tour', {'nom': _nomsBeneficiaires(l), 'montant': argentParle(l['cagnotte'] as int, devise)}));
    if (monTour) phrases.add(context.t('c_est_mon_tour'));
    final attente = monPaiementEnAttente(l, moiId);
    if (attente != null) {
      phrases.add(context.t(attente['statut'] == 'conteste' ? 'mon_paiement_conteste' : 'mon_paiement_declare'));
    } else if (jeDois) {
      final moi = (l['membres'] as List<dynamic>).cast<Map<String, dynamic>>().where((m) => m['id'] == moiId).firstOrNull;
      phrases.add(context.t('voix_je_dois', {'montant': argentParle(cotisationDe(l, moi), devise)}));
    }
    if (aConfirmer > 0) phrases.add(context.t('voix_n_a_confirmer', {'n': aConfirmer}));
  }
  return phrases.join('. ');
}

/// Question oui / non dite à voix haute, avec deux gros boutons (rien à écrire).
Future<bool> questionOuiNon(BuildContext context, String question, {Color ouiCouleur = Couleurs.vert}) async {
  Voix.dire(question);
  final oui = await showDialog<bool>(
    context: context,
    builder: (context) => AlertDialog(
      content: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(child: Text(question, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700))),
          BoutonEcouter(question),
        ],
      ),
      actionsOverflowDirection: VerticalDirection.up,
      actionsOverflowButtonSpacing: 10,
      actions: [
        GrosBoutonAction(icone: Ic.check, texte: context.t('oui'), couleur: ouiCouleur, onPressed: () => Navigator.of(context).pop(true)),
        GrosBoutonAction(
          icone: Ic.close,
          texte: context.t('non'),
          couleur: Couleurs.gris,
          onPressed: () => Navigator.of(context).pop(false),
        ),
      ],
    ),
  );
  Voix.arreter();
  return oui == true;
}

/// Couleur du niveau de score : la médaille se reconnaît sans lire.
Color couleurNiveau(String? niveau) => switch (niveau) {
      'or' => const Color(0xFFD29A00),
      'argent' => const Color(0xFF6F7A84),
      'bronze' => const Color(0xFFA8602A),
      _ => Couleurs.gris,
    };

/// Petite médaille : « Argent · 64 ».
class BadgeScore extends StatelessWidget {
  const BadgeScore({super.key, required this.fiabilite});
  final Map<String, dynamic> fiabilite;

  @override
  Widget build(BuildContext context) {
    final niveau = fiabilite['niveau'] as String? ?? 'nouveau';
    final c = couleurNiveau(niveau);
    final mot = context.t('niveau_$niveau');
    return Semantics(
      label: '$mot, ${context.t('score_sur', {'score': fiabilite['score'] ?? 0})}',
      excludeSemantics: true,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
        decoration: BoxDecoration(color: c.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(20)),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icone(Ic.medaille, size: 18, color: c),
            const SizedBox(width: 6),
            Text(niveau == 'nouveau' ? mot : '$mot · ${fiabilite['score']}',
                style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: c)),
          ],
        ),
      ),
    );
  }
}

/// « Mon score de tontine » : la médaille, le score sur 100, une barre et le conseil pour monter.
class CarteScoreTontine extends StatelessWidget {
  const CarteScoreTontine({super.key, required this.score});
  final Map<String, dynamic> score;

  @override
  Widget build(BuildContext context) {
    final niveau = score['niveau'] as String? ?? 'nouveau';
    final points = score['score'] as int? ?? 0;
    final c = couleurNiveau(niveau);
    final mot = context.t('niveau_$niveau');
    final conseil = context.t(niveau == 'nouveau' ? 'score_nouveau' : 'score_conseil');
    return Carte(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                width: 56,
                height: 56,
                decoration: BoxDecoration(color: c.withValues(alpha: 0.14), shape: BoxShape.circle),
                alignment: Alignment.center,
                child: Icone(Ic.medaille, size: 32, color: c),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(context.t('score_titre'), style: const TextStyle(fontSize: 15, color: Couleurs.gris)),
                    Text(mot, style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: c)),
                    Text(context.t('score_sur', {'score': points}),
                        style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
                  ],
                ),
              ),
              BoutonEcouter('${context.t('score_dire', {'score': points, 'niveau': mot})} $conseil'),
            ],
          ),
          const SizedBox(height: 12),
          ClipRRect(
            borderRadius: BorderRadius.circular(6),
            child: LinearProgressIndicator(
              value: points / 100,
              minHeight: 10,
              color: c,
              backgroundColor: c.withValues(alpha: 0.15),
            ),
          ),
          const SizedBox(height: 10),
          Text(_fiabilite(context, score), style: const TextStyle(fontSize: 14, color: Couleurs.gris)),
          const SizedBox(height: 4),
          Text(conseil, style: const TextStyle(fontSize: 15)),
        ],
      ),
    );
  }
}

String _fiabilite(BuildContext context, Map<String, dynamic>? f) {
  final n = f?['cotisations'] as int? ?? 0;
  if (n == 0) return context.t('fiabilite_nouveau');
  final rejetes = f?['rejetes'] as int? ?? 0;
  return context.t('fiabilite', {'n': n, 'retard': f?['enRetard'] ?? 0}) +
      (rejetes > 0 ? context.t('fiabilite_rejetes', {'n': rejetes}) : '');
}

/// « Nouvelle likelemba » : nom, cotisation, rythme, premier jour, et les membres dans l'ordre des tours.
class NouvelleLikelembaEcran extends StatefulWidget {
  const NouvelleLikelembaEcran({super.key, this.precedente});

  /// Nouveau cycle : la likelemba terminée dont on reprend le nom, la cotisation et les membres.
  final Map<String, dynamic>? precedente;

  @override
  State<NouvelleLikelembaEcran> createState() => _NouvelleLikelembaEcranState();
}

class _NouvelleLikelembaEcranState extends State<NouvelleLikelembaEcran> {
  late final Map<String, dynamic>? _avant = widget.precedente;
  late final _nom = TextEditingController(text: _avant?['nom'] as String?);
  late final _montant = TextEditingController(text: _avant == null ? null : '${_avant['montant']}');
  late final _regles = TextEditingController(
      text: _avant?['regles'] as String? ?? texte(context.read<Session>().langue, 'regles_defaut'));
  late final _amende = TextEditingController(
      text: _avant?['amendeParJour'] == null ? null : '${_avant!['amendeParJour']}');
  late final _caisse = TextEditingController(
      text: _avant?['caisseSociale'] == null ? null : '${(_avant!['caisseSociale'] as Map<String, dynamic>)['parTour']}');
  late String _devise = _avant?['devise'] as String? ?? 'CDF';
  late String _frequence = _avant?['frequence'] as String? ?? 'semaine';
  late bool _tirage = _avant?['ordreTire'] == true;
  DateTime? _debut;
  List<Map<String, dynamic>>? _collegues;
  /// Les membres choisis, dans l'ordre des tours (l'ordre des touches).
  late final _ordre = <String>[
    // Nouveau cycle : les mêmes membres, dans l'ordre du cycle d'avant.
    for (final m in ((_avant?['membres'] as List<dynamic>?) ?? const []).cast<Map<String, dynamic>>()) m['id'] as String,
  ];

  /// La part de chacun en demi-parts : 1 = demi-part, 2 = une part (par défaut), 4 = deux parts.
  late final _parts = <String, int>{
    for (final m in ((_avant?['membres'] as List<dynamic>?) ?? const []).cast<Map<String, dynamic>>())
      m['id'] as String: (m['demiParts'] as int?) ?? 2,
  };

  /// Qui reçoit à chaque tour, dans l'ordre choisi : une part = un tour ; deux parts = un tour à sa place
  /// et un deuxième à la fin ; deux demi-parts qui se suivent dans l'ordre partagent un tour.
  List<List<String>> get _tours {
    final tours = <List<String>>[];
    final aLaFin = <List<String>>[];
    List<String>? demiOuvert;
    for (final id in _ordre) {
      switch (_parts[id] ?? 2) {
        case 1:
          if (demiOuvert == null) {
            demiOuvert = [id];
            tours.add(demiOuvert);
          } else {
            demiOuvert.add(id);
            demiOuvert = null;
          }
        case 4:
          tours.add([id]);
          aLaFin.add([id]);
        default:
          tours.add([id]);
      }
    }
    return [...tours, ...aLaFin];
  }

  /// Le numéro montré dans le rond : son premier tour (deux demi-parts ont le même), 0 si pas choisie.
  int _premierTour(String id) {
    final tours = _tours;
    for (var i = 0; i < tours.length; i++) {
      if (tours[i].contains(id)) return i + 1;
    }
    return 0;
  }

  bool get _avecDemi => _ordre.any((id) => _parts[id] == 1);
  bool get _demiImpair => _ordre.where((id) => _parts[id] == 1).length.isOdd;
  bool get _montantImpair => _avecDemi && ((int.tryParse(_montant.text) ?? 0).isOdd || (int.tryParse(_caisse.text) ?? 0).isOdd);
  bool _occupe = false;

  @override
  void initState() {
    super.initState();
    _chargerCollegues();
  }

  Future<void> _chargerCollegues() async {
    final session = context.read<Session>();
    final moi = {'id': session.profil?['id'], 'nom': session.nom, 'moi': true};
    var liste = <Map<String, dynamic>>[];
    try {
      liste = (await context.read<ApiClient>().get('/vendeurs/proches') as List<dynamic>).cast<Map<String, dynamic>>();
    } on HorsLigneException {
      // La liste restera avec moi seulement.
    } on ApiException {
      // Idem.
    }
    if (!mounted) return;
    setState(() {
      _collegues = [moi, ...liste];
    });
  }

  void _basculer(String id) {
    setState(() {
      if (!_ordre.remove(id)) _ordre.add(id);
    });
  }

  bool get _valide =>
      _nom.text.trim().isNotEmpty &&
      (int.tryParse(_montant.text) ?? 0) > 0 &&
      _debut != null &&
      _ordre.length >= 2 &&
      !_demiImpair &&
      !_montantImpair;

  Future<void> _enregistrer() async {
    final session = context.read<Session>();
    if (!_ordre.contains(session.profil?['id'])) {
      annoncer(context, texte(session.langue, 'vous_devez_en_faire_partie'));
      return;
    }
    setState(() => _occupe = true);
    try {
      await context.read<ApiClient>().post('/likelembas', {
        'id': const Uuid().v4(),
        'nom': _nom.text.trim(),
        'montant': int.parse(_montant.text),
        'devise': _devise,
        if (_regles.text.trim().isNotEmpty) 'regles': _regles.text.trim(),
        'frequence': _frequence,
        'debut': versJour(_debut!),
        'tours': _tours,
        'tirage': _tirage,
        if ((int.tryParse(_amende.text) ?? 0) > 0) 'amendeParJour': int.parse(_amende.text),
        if ((int.tryParse(_caisse.text) ?? 0) > 0) 'caisseSociale': int.parse(_caisse.text),
        if (_avant != null) 'precedenteId': _avant['id'],
      });
      if (!mounted) return;
      annoncer(context, texte(session.langue, 'likelemba_creee'));
      Navigator.of(context).pop();
    } on HorsLigneException {
      if (mounted) annoncer(context, texte(session.langue, 'hors_ligne'));
    } on ApiException catch (e) {
      if (mounted) annoncer(context, e.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  @override
  void dispose() {
    _nom.dispose();
    _montant.dispose();
    _regles.dispose();
    _amende.dispose();
    _caisse.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final collegues = _collegues;
    final montant = int.tryParse(_montant.text) ?? 0;
    return Scaffold(
      appBar: AppBar(
        title: Text(_avant == null
            ? context.t('nouvelle_likelemba').replaceFirst('+ ', '')
            : '${context.t('nouveau_cycle')} · ${context.t('cycle_n', {'n': ((_avant['cycle'] as int?) ?? 1) + 1})}'),
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(20, 18, 20, 20),
          children: [
            const Etiquette('nom_likelemba'),
            TextField(
              controller: _nom,
              textCapitalization: TextCapitalization.sentences,
              style: const TextStyle(fontSize: 20),
              decoration: InputDecoration(hintText: context.t('ex_likelemba')),
              onChanged: (_) => setState(() {}),
            ),
            const Etiquette('devise'),
            Wrap(
              spacing: 10,
              children: [
                for (final d in ['CDF', 'USD'])
                  ChoiceChip(
                    label: Text(context.t('devise_$d'), style: const TextStyle(fontSize: 17)),
                    selected: _devise == d,
                    onSelected: (_) => setState(() => _devise = d),
                  ),
              ],
            ),
            const Etiquette('cotisation_chacun'),
            TextField(
              controller: _montant,
              keyboardType: TextInputType.number,
              inputFormatters: [FilteringTextInputFormatter.digitsOnly],
              style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w700),
              decoration: InputDecoration(suffixText: _devise == 'USD' ? r'$' : 'FC'),
              onChanged: (_) => setState(() {}),
            ),
            const Etiquette('rythme'),
            Wrap(
              spacing: 10,
              children: [
                for (final f in ['jour', 'semaine', 'mois'])
                  ChoiceChip(
                    label: Text(context.t('chaque_$f'), style: const TextStyle(fontSize: 17)),
                    selected: _frequence == f,
                    onSelected: (_) => setState(() => _frequence = f),
                  ),
              ],
            ),
            const Etiquette('premier_tour'),
            ChoixJour(valeur: _debut, onChange: (d) => setState(() => _debut = d), facultatif: false),
            const Etiquette('membres_ordre'),
            if (collegues == null)
              const LinearProgressIndicator()
            else
              for (final c in collegues)
                Padding(
                  padding: const EdgeInsets.only(bottom: 6),
                  child: _ChoixMembre(
                    nom: c['moi'] == true ? context.t('moi_nom', {'nom': c['nom']}) : '${c['nom']}',
                    sousTitre: c['emplacement'] as String?,
                    rang: _premierTour(c['id'] as String? ?? ''),
                    onTap: () => _basculer(c['id'] as String),
                    parts: _parts[c['id']] ?? 2,
                    surParts: (p) => setState(() => _parts[c['id'] as String] = p),
                  ),
                ),
            if (_tirage && _ordre.length >= 2)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Text(context.t('ordre_sera_tire'), style: const TextStyle(fontSize: 16, color: Couleurs.marque)),
              ),
            if (collegues != null && collegues.length < 2)
              Text(context.t('aucun_collegue'), style: const TextStyle(fontSize: 16, color: Couleurs.gris)),
            if (_ordre.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Text(context.t('parts_aide'), style: const TextStyle(fontSize: 15, color: Couleurs.gris)),
              ),
            if (_demiImpair)
              Text(context.t('demi_parts_paires'),
                  style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: Couleurs.rouge)),
            if (_montantImpair)
              Text(context.t('montant_pair'),
                  style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: Couleurs.rouge)),
            // Les tours tels qu'ils seront (sauf si l'ordre est tiré au sort) : qui reçoit, et quand.
            if (_ordre.length >= 2 && !_demiImpair) ...[
              const Etiquette('tours_prevus'),
              for (final (i, qui) in _tours.indexed)
                Text(
                  context.t('tour_liste', {
                    'n': i + 1,
                    'noms': qui.map((id) => collegues?.where((c) => c['id'] == id).firstOrNull?['nom'] ?? '?').join(' + '),
                  }),
                  style: const TextStyle(fontSize: 17),
                ),
            ],
            if (_ordre.length >= 2 && montant > 0 && !_demiImpair) ...[
              const SizedBox(height: 12),
              Text(context.t('chaque_tour_recoit', {'montant': argent(montant * _tours.length, _devise)}),
                  style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
            ],
            const Etiquette('options_likelemba'),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              value: _tirage,
              onChanged: (v) => setState(() => _tirage = v),
              secondary: const Icone(Ic.tirage, size: 30, color: Couleurs.marque),
              title: Text(context.t('tirage_au_sort'), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
              subtitle: Text(context.t('tirage_aide')),
            ),
            const SizedBox(height: 8),
            TextField(
              controller: _amende,
              keyboardType: TextInputType.number,
              inputFormatters: [FilteringTextInputFormatter.digitsOnly],
              style: const TextStyle(fontSize: 20),
              decoration: InputDecoration(
                labelText: context.t('amende_par_jour'),
                prefixIcon: const Padding(padding: EdgeInsets.all(12), child: Icone(Ic.amende, color: Couleurs.rouge)),
                suffixText: _devise == 'USD' ? r'$' : 'FC',
              ),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _caisse,
              keyboardType: TextInputType.number,
              inputFormatters: [FilteringTextInputFormatter.digitsOnly],
              onChanged: (_) => setState(() {}),
              style: const TextStyle(fontSize: 20),
              decoration: InputDecoration(
                labelText: context.t('caisse_par_tour'),
                helperText: context.t('caisse_aide'),
                prefixIcon: const Padding(padding: EdgeInsets.all(12), child: Icone(Ic.caisseSociale, color: Couleurs.rouge)),
                suffixText: _devise == 'USD' ? r'$' : 'FC',
              ),
            ),
            const Etiquette('regles_groupe'),
            TextField(
              controller: _regles,
              minLines: 4,
              maxLines: 10,
              maxLength: 2000,
              style: const TextStyle(fontSize: 16),
              decoration: InputDecoration(helperText: context.t('regles_aide')),
            ),
            const SizedBox(height: 24),
            FilledButton(onPressed: _valide && !_occupe ? _enregistrer : null, child: Text(context.t('enregistrer'))),
          ],
        ),
      ),
    );
  }
}

class _ChoixMembre extends StatelessWidget {
  const _ChoixMembre({
    required this.nom,
    required this.rang,
    required this.onTap,
    required this.parts,
    required this.surParts,
    this.sousTitre,
  });
  final String nom;
  final String? sousTitre;
  final int rang; // 0 : pas choisi
  final VoidCallback onTap;
  /// Sa part en demi-parts (1, 2 ou 4), choisie une fois le membre pris.
  final int parts;
  final ValueChanged<int> surParts;

  @override
  Widget build(BuildContext context) {
    final choisi = rang > 0;
    return Carte(
      couleur: choisi ? Couleurs.vertClair : Colors.white,
      bordure: choisi ? Couleurs.vert : Couleurs.bordure,
      onTap: onTap,
      child: Row(
        children: [
          CircleAvatar(
            radius: 16,
            backgroundColor: choisi ? Couleurs.vert : Couleurs.bordure,
            child: choisi
                ? Text('$rang', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700))
                : const Icone(Ic.add, size: 18, color: Couleurs.gris),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(nom, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                if (sousTitre != null && sousTitre!.isNotEmpty)
                  Text(sousTitre!, style: const TextStyle(fontSize: 15, color: Couleurs.gris)),
                if (choisi) ...[
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 8,
                    children: [
                      for (final (p, cle) in [(1, 'part_demi'), (2, 'part_une'), (4, 'part_deux')])
                        ChoiceChip(
                          label: Text(context.t(cle), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                          selected: parts == p,
                          onSelected: (_) => surParts(p),
                        ),
                    ],
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}
