import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:uuid/uuid.dart';

import '../api/api_client.dart';
import '../donnees/synchro.dart';
import '../etat/session.dart';
import '../i18n/textes.dart';
import '../theme.dart';
import '../widgets/elements.dart';
import '../widgets/voix.dart';
import 'likelemba.dart';
import '../widgets/icones.dart';

/// « Mon carnet » (ajout du 4 décembre 2026) : ce que les clients me doivent,
/// les prêts de marchandise entre collègues et la likelemba. Pata note seulement, il ne touche pas à l'argent.
class CarnetEcran extends StatelessWidget {
  const CarnetEcran({super.key, this.ongletPrets = false, this.ongletLikelemba = false});

  /// Ouvrir directement sur l'onglet « Prêts » ou « Likelemba » (depuis un message).
  final bool ongletPrets;
  final bool ongletLikelemba;

  @override
  Widget build(BuildContext context) {
    return DefaultTabController(
      length: 3,
      initialIndex: ongletLikelemba ? 2 : (ongletPrets ? 1 : 0),
      child: Scaffold(
        appBar: AppBar(
          title: Text(context.t('carnet')),
          actions: const [EcouterEcran('aide_carnet')],
          bottom: TabBar(
            labelStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
            tabs: [
              Tab(icon: const Icone(Ic.peopleOutline), text: context.t('onglet_clients')),
              Tab(icon: const Icone(Ic.swapHoriz), text: context.t('onglet_prets')),
              Tab(icon: const Icone(Ic.groupsOutlined), text: context.t('onglet_likelemba')),
            ],
          ),
        ),
        body: const SafeArea(child: TabBarView(children: [_OngletClients(), _OngletPrets(), OngletLikelemba()])),
      ),
    );
  }
}

/// 10000 → « 10 000 FC ».
String fc(num montant) {
  final chiffres = montant.round().toString();
  final groupes = <String>[];
  for (var fin = chiffres.length; fin > 0; fin -= 3) {
    groupes.insert(0, chiffres.substring(fin - 3 < 0 ? 0 : fin - 3, fin));
  }
  return '${groupes.join(' ')} FC';
}

/// Montant dans la devise d'une likelemba : 10000 CDF → « 10 000 FC », 20 USD → « 20 $ ».
String argent(num montant, String? devise) => devise == 'USD' ? '${fc(montant).replaceFirst(' FC', '')} \$' : fc(montant);

/// « 2026-12-05 » → « 05/12 ».
String jourCourt(String jour) {
  final morceaux = jour.split('-');
  return morceaux.length == 3 ? '${morceaux[2]}/${morceaux[1]}' : jour;
}

String versJour(DateTime d) =>
    '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

/// Liste qui se recharge, avec les messages « hors ligne » et « erreur » des autres écrans.
class ListeRechargeable extends StatelessWidget {
  const ListeRechargeable({super.key, required this.future, required this.recharger, required this.construire});
  final Future<List<Map<String, dynamic>>> future;
  final Future<void> Function() recharger;
  final List<Widget> Function(List<Map<String, dynamic>>) construire;

  @override
  Widget build(BuildContext context) {
    return RefreshIndicator(
      onRefresh: recharger,
      child: FutureBuilder(
        future: future,
        builder: (context, instantane) {
          if (instantane.hasError) {
            return ListView(padding: const EdgeInsets.all(20), children: [
              Text(context.t(instantane.error is HorsLigneException ? 'hors_ligne' : 'erreur'),
                  style: const TextStyle(fontSize: 18, color: Couleurs.gris)),
            ]);
          }
          final liste = instantane.data;
          if (liste == null) return const Center(child: CircularProgressIndicator());
          return ListView(padding: const EdgeInsets.fromLTRB(20, 16, 20, 20), children: construire(liste));
        },
      ),
    );
  }
}

// ───────────────────────── Crédits des clients ─────────────────────────

class _OngletClients extends StatefulWidget {
  const _OngletClients();

  @override
  State<_OngletClients> createState() => _OngletClientsState();
}

class _OngletClientsState extends State<_OngletClients> {
  late Future<List<Map<String, dynamic>>> _credits = _charger();

  Future<List<Map<String, dynamic>>> _charger() async {
    await context.read<Synchro>().envoyer(); // ce qui a été noté hors-ligne d'abord
    if (!mounted) return [];
    return (await context.read<ApiClient>().get('/credits') as List<dynamic>).cast<Map<String, dynamic>>();
  }

  Future<void> _recharger() async {
    setState(() {
      _credits = _charger();
    });
    await _credits.catchError((_) => <Map<String, dynamic>>[]);
  }

  Future<void> _nouveau() async {
    await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const NouveauCreditEcran()));
    await _recharger();
  }

  Future<void> _payer(Map<String, dynamic> credit) async {
    final langue = context.read<Session>().langue;
    final reste = credit['reste'] as int;
    final montant = await showDialog<int>(context: context, builder: (_) => _DialoguePaiement(reste: reste));
    if (montant == null || montant <= 0 || !mounted) return;
    if (montant > reste) {
      annoncer(context, texte(langue, 'reste_a_payer', {'reste': fc(reste), 'montant': fc(credit['montant'] as int)}));
      return;
    }
    await context.read<Synchro>().ajouter(TypeEnvoi.paiementCredit, {
      'id': const Uuid().v4(),
      'creditId': credit['id'],
      'montant': montant,
    });
    if (!mounted) return;
    annoncer(context, texte(langue, 'paiement_note'));
    await _recharger();
  }

  Future<void> _supprimer(Map<String, dynamic> credit) async {
    final langue = context.read<Session>().langue;
    final oui = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        content: Text(context.t('supprimer_credit'), style: const TextStyle(fontSize: 18)),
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
      await context.read<ApiClient>().delete('/credits/${credit['id']}');
      await _recharger();
    } on HorsLigneException {
      if (mounted) annoncer(context, texte(langue, 'hors_ligne'));
    } on ApiException catch (e) {
      if (mounted) annoncer(context, e.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    return ListeRechargeable(
      future: _credits,
      recharger: _recharger,
      construire: (credits) {
        final du = credits.fold<int>(0, (total, c) => total + (c['reste'] as int));
        return [
          Text(context.t('clients_intro'), style: const TextStyle(fontSize: 16, color: Couleurs.gris)),
          const SizedBox(height: 12),
          if (du > 0)
            Text(context.t('on_me_doit', {'montant': fc(du)}),
                style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w700)),
          const SizedBox(height: 12),
          FilledButton(onPressed: _nouveau, child: Text(context.t('nouveau_credit'))),
          const SizedBox(height: 16),
          if (credits.isEmpty)
            Text(context.t('aucun_credit'), style: const TextStyle(fontSize: 18, color: Couleurs.gris)),
          for (final c in credits) ...[
            _CarteCredit(credit: c, surPaiement: () => _payer(c), surSuppression: () => _supprimer(c)),
            const SizedBox(height: 12),
          ],
        ];
      },
    );
  }
}

/// « Combien a-t-il payé ? », prérempli avec ce qui reste. Le champ vit et meurt avec le dialogue.
class _DialoguePaiement extends StatefulWidget {
  const _DialoguePaiement({required this.reste});
  final int reste;

  @override
  State<_DialoguePaiement> createState() => _DialoguePaiementState();
}

class _DialoguePaiementState extends State<_DialoguePaiement> {
  late final _saisie = TextEditingController(text: '${widget.reste}');

  @override
  void dispose() {
    _saisie.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: Text(context.t('combien_paye')),
      content: TextField(
        controller: _saisie,
        autofocus: true,
        keyboardType: TextInputType.number,
        inputFormatters: [FilteringTextInputFormatter.digitsOnly],
        style: const TextStyle(fontSize: 24),
        decoration: const InputDecoration(suffixText: 'FC'),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.of(context).pop(), child: Text(context.t('annuler'))),
        FilledButton(
          onPressed: () => Navigator.of(context).pop(int.tryParse(_saisie.text)),
          child: Text(context.t('valider')),
        ),
      ],
    );
  }
}

class _CarteCredit extends StatelessWidget {
  const _CarteCredit({required this.credit, required this.surPaiement, required this.surSuppression});
  final Map<String, dynamic> credit;
  final VoidCallback surPaiement;
  final VoidCallback surSuppression;

  void _relancer(BuildContext context, {required bool whatsapp}) {
    final telephone = credit['clientTelephone'] as String;
    final objet = credit['objet'] as String?;
    final message = context.t('message_relance', {
      'client': credit['clientNom'] as String,
      'vendeur': context.read<Session>().nom,
      'reste': fc(credit['reste'] as int).replaceAll(' FC', ''),
      'objet': objet == null || objet.isEmpty ? '' : context.t('pour_objet', {'objet': objet}),
    });
    final lien = whatsapp
        ? Uri.parse('https://wa.me/${telephone.replaceAll('+', '')}?text=${Uri.encodeComponent(message)}')
        : Uri.parse('sms:$telephone?body=${Uri.encodeComponent(message)}');
    launchUrl(lien, mode: LaunchMode.externalApplication);
  }

  @override
  Widget build(BuildContext context) {
    final etat = credit['etat'] as String;
    final solde = etat == 'solde';
    final echeance = credit['echeance'] as String?;
    final couleurEtat = switch (etat) {
      'en_retard' => Couleurs.rouge,
      'aujourdhui' => Couleurs.orange,
      'solde' => Couleurs.vert,
      _ => Couleurs.gris,
    };
    final libelleEtat = switch (etat) {
      'solde' => context.t('paye_tout'),
      'en_retard' => context.t('en_retard_depuis', {'date': jourCourt(echeance!)}),
      'aujourdhui' => context.t('echeance_aujourdhui'),
      _ => echeance == null ? null : context.t('echeance_le', {'date': jourCourt(echeance)}),
    };
    final telephone = credit['clientTelephone'] as String?;

    return Carte(
      couleur: etat == 'en_retard' || etat == 'aujourdhui' ? Couleurs.orangeClair : Colors.white,
      bordure: etat == 'en_retard' ? Couleurs.rouge : (etat == 'aujourdhui' ? Couleurs.orange : Couleurs.bordure),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(credit['clientNom'] as String,
                    style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700)),
              ),
              Text(fc(solde ? credit['montant'] as int : credit['reste'] as int),
                  style: TextStyle(
                    fontSize: 20,
                    fontWeight: FontWeight.w700,
                    color: solde ? Couleurs.gris : Couleurs.texte,
                    decoration: solde ? TextDecoration.lineThrough : null,
                  )),
            ],
          ),
          if ((credit['objet'] as String?)?.isNotEmpty == true)
            Text(credit['objet'] as String, style: const TextStyle(fontSize: 16, color: Couleurs.gris)),
          if (!solde && (credit['paye'] as int) > 0)
            Text(context.t('reste_a_payer', {'reste': fc(credit['reste'] as int), 'montant': fc(credit['montant'] as int)}),
                style: const TextStyle(fontSize: 15, color: Couleurs.gris)),
          if (libelleEtat != null)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(libelleEtat,
                  style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: couleurEtat)),
            ),
          if (!solde) ...[
            const SizedBox(height: 10),
            FilledButton(
              style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(50)),
              onPressed: surPaiement,
              child: Text(context.t('il_a_paye')),
            ),
            if (telephone != null) ...[
              const SizedBox(height: 8),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: () => _relancer(context, whatsapp: false),
                      icon: const Icone(Ic.smsOutlined),
                      label: Text(context.t('relancer_sms')),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: () => _relancer(context, whatsapp: true),
                      icon: const Icone(Ic.chatOutlined),
                      label: Text(context.t('relancer_whatsapp')),
                    ),
                  ),
                ],
              ),
            ],
          ],
          Align(
            alignment: Alignment.centerRight,
            child: TextButton(
              style: TextButton.styleFrom(foregroundColor: Couleurs.gris),
              onPressed: surSuppression,
              child: Text(context.t('supprimer')),
            ),
          ),
        ],
      ),
    );
  }
}

/// « Un client me doit » : nom, téléphone, objet, montant, jour promis.
class NouveauCreditEcran extends StatefulWidget {
  const NouveauCreditEcran({super.key});

  @override
  State<NouveauCreditEcran> createState() => _NouveauCreditEcranState();
}

class _NouveauCreditEcranState extends State<NouveauCreditEcran> {
  final _nom = TextEditingController();
  final _telephone = TextEditingController();
  final _objet = TextEditingController();
  final _montant = TextEditingController();
  DateTime? _echeance;

  bool get _valide => _nom.text.trim().isNotEmpty && (int.tryParse(_montant.text) ?? 0) > 0;

  Future<void> _enregistrer() async {
    final langue = context.read<Session>().langue;
    await context.read<Synchro>().ajouter(TypeEnvoi.credit, {
      'id': const Uuid().v4(),
      'clientNom': _nom.text.trim(),
      if (_telephone.text.trim().isNotEmpty) 'clientTelephone': _telephone.text.trim(),
      if (_objet.text.trim().isNotEmpty) 'objet': _objet.text.trim(),
      'montant': int.parse(_montant.text),
      if (_echeance != null) 'echeance': versJour(_echeance!),
    });
    if (!mounted) return;
    annoncer(context, texte(langue, 'credit_note'));
    Navigator.of(context).pop();
  }

  @override
  void dispose() {
    for (final c in [_nom, _telephone, _objet, _montant]) {
      c.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(context.t('nouveau_credit').replaceFirst('+ ', ''))),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(20, 18, 20, 20),
          children: [
            Etiquette('nom_client'),
            TextField(
              controller: _nom,
              textCapitalization: TextCapitalization.words,
              style: const TextStyle(fontSize: 20),
              decoration: InputDecoration(hintText: context.t('ex_client')),
              onChanged: (_) => setState(() {}),
            ),
            Etiquette('montant_fc'),
            TextField(
              controller: _montant,
              keyboardType: TextInputType.number,
              inputFormatters: [FilteringTextInputFormatter.digitsOnly],
              style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w700),
              decoration: const InputDecoration(suffixText: 'FC'),
              onChanged: (_) => setState(() {}),
            ),
            Etiquette('objet_credit'),
            TextField(
              controller: _objet,
              textCapitalization: TextCapitalization.sentences,
              style: const TextStyle(fontSize: 20),
              decoration: InputDecoration(hintText: context.t('ex_objet_credit')),
            ),
            Etiquette('telephone_client'),
            TextField(
              controller: _telephone,
              keyboardType: TextInputType.phone,
              style: const TextStyle(fontSize: 20),
              decoration: const InputDecoration(hintText: '+243'),
            ),
            Etiquette('il_paiera_le'),
            ChoixJour(valeur: _echeance, onChange: (d) => setState(() => _echeance = d)),
            const SizedBox(height: 28),
            FilledButton(onPressed: _valide ? _enregistrer : null, child: Text(context.t('enregistrer'))),
          ],
        ),
      ),
    );
  }
}

class Etiquette extends StatelessWidget {
  const Etiquette(this.cle, {super.key});
  final String cle;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(top: 18, bottom: 8),
        child: Text(context.t(cle), style: const TextStyle(fontSize: 16, color: Couleurs.gris)),
      );
}

/// Bouton « Choisir le jour », et « Pas de date » pour l'enlever.
class ChoixJour extends StatelessWidget {
  const ChoixJour({super.key, required this.valeur, required this.onChange, this.facultatif = true});
  final DateTime? valeur;
  final ValueChanged<DateTime?> onChange;
  /// false : pas de bouton « Pas de date » (le jour est obligatoire).
  final bool facultatif;

  @override
  Widget build(BuildContext context) {
    final jour = valeur;
    return Row(
      children: [
        Expanded(
          child: OutlinedButton.icon(
            onPressed: () async {
              final maintenant = DateTime.now();
              final choisi = await showDatePicker(
                context: context,
                initialDate: jour ?? maintenant.add(const Duration(days: 1)),
                firstDate: DateTime(maintenant.year, maintenant.month, maintenant.day),
                lastDate: maintenant.add(const Duration(days: 365)),
              );
              if (choisi != null) onChange(choisi);
            },
            icon: const Icone(Ic.eventOutlined),
            label: Text(jour == null ? context.t('choisir_jour') : jourCourt(versJour(jour))),
          ),
        ),
        if (jour != null && facultatif) ...[
          const SizedBox(width: 10),
          TextButton(onPressed: () => onChange(null), child: Text(context.t('pas_de_date'))),
        ],
      ],
    );
  }
}

// ───────────────────────── Prêts entre vendeurs ─────────────────────────

class _OngletPrets extends StatefulWidget {
  const _OngletPrets();

  @override
  State<_OngletPrets> createState() => _OngletPretsState();
}

class _OngletPretsState extends State<_OngletPrets> {
  late Future<List<Map<String, dynamic>>> _prets = _charger();

  Future<List<Map<String, dynamic>>> _charger() async =>
      (await context.read<ApiClient>().get('/prets') as List<dynamic>).cast<Map<String, dynamic>>();

  Future<void> _recharger() async {
    setState(() {
      _prets = _charger();
    });
    await _prets.catchError((_) => <Map<String, dynamic>>[]);
  }

  Future<void> _nouveau() async {
    await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const NouveauPretEcran()));
    await _recharger();
  }

  Future<void> _action(Future<void> Function() appel) async {
    final langue = context.read<Session>().langue;
    try {
      await appel();
      if (mounted) annoncer(context, texte(langue, 'enregistre'));
      await _recharger();
    } on HorsLigneException {
      if (mounted) annoncer(context, texte(langue, 'hors_ligne'));
    } on ApiException catch (e) {
      if (mounted) annoncer(context, e.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    final api = context.read<ApiClient>();
    return ListeRechargeable(
      future: _prets,
      recharger: _recharger,
      construire: (prets) => [
        Text(context.t('prets_intro'), style: const TextStyle(fontSize: 16, color: Couleurs.gris)),
        const SizedBox(height: 12),
        FilledButton(onPressed: _nouveau, child: Text(context.t('nouveau_pret'))),
        const SizedBox(height: 16),
        if (prets.isEmpty) Text(context.t('aucun_pret'), style: const TextStyle(fontSize: 18, color: Couleurs.gris)),
        for (final p in prets) ...[
          CartePret(
            pret: p,
            surReponse: (accepte) => _action(() => api.post('/prets/${p['id']}/reponse', {'accepte': accepte})),
            surRendu: () => _action(() => api.post('/prets/${p['id']}/rendu')),
          ),
          const SizedBox(height: 12),
        ],
      ],
    );
  }
}

/// Un prêt, vu par le prêteur ou par l'emprunteur, avec l'action qui lui revient.
class CartePret extends StatelessWidget {
  const CartePret({super.key, required this.pret, this.surReponse, this.surRendu, this.bordure});
  final Map<String, dynamic> pret;
  final ValueChanged<bool>? surReponse;
  final VoidCallback? surRendu;
  final Color? bordure;

  @override
  Widget build(BuildContext context) {
    final jePrete = pret['role'] == 'prete';
    final collegue = pret['collegue'] as Map<String, dynamic>?;
    final statut = pret['statut'] as String;
    final echeance = pret['echeance'] as String?;
    final enRetard = pret['enRetard'] == true;
    final aConfirmer = !jePrete && statut == 'en_attente';
    final libelleStatut = switch (statut) {
      'en_attente' => context.t(jePrete ? 'pret_en_attente' : 'pret_a_confirmer'),
      'en_cours' => enRetard
          ? context.t('en_retard')
          : (echeance == null ? context.t('pret_en_cours') : context.t('rendre_le', {'date': jourCourt(echeance)})),
      'refuse' => context.t('pret_refuse'),
      _ => context.t('pret_rendu'),
    };
    final couleurStatut = switch (statut) {
      'en_cours' => enRetard ? Couleurs.rouge : Couleurs.orange,
      'rendu' => Couleurs.vert,
      'refuse' => Couleurs.rouge,
      _ => Couleurs.gris,
    };

    return Carte(
      couleur: aConfirmer ? Couleurs.orangeClair : Colors.white,
      bordure: bordure ?? (aConfirmer ? Couleurs.orange : (enRetard ? Couleurs.rouge : Couleurs.bordure)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Icone(jePrete ? Ic.callMade : Ic.callReceived, color: jePrete ? Couleurs.vert : Couleurs.bleu, size: 26),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  context.t(jePrete ? 'je_prete_a' : 'j_emprunte_a', {'nom': collegue?['nom'] ?? ''}),
                  style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w700),
                ),
              ),
            ],
          ),
          const SizedBox(height: 4),
          Text(pret['objet'] as String, style: const TextStyle(fontSize: 18)),
          if (pret['valeur'] != null)
            Text(context.t('valeur', {'montant': fc(pret['valeur'] as int)}),
                style: const TextStyle(fontSize: 15, color: Couleurs.gris)),
          const SizedBox(height: 4),
          Text(libelleStatut, style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: couleurStatut)),
          if (aConfirmer && surReponse != null) ...[
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(
                  child: FilledButton(
                    style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(50)),
                    onPressed: () => surReponse!(true),
                    child: Text(context.t('oui_recu')),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: OutlinedButton(onPressed: () => surReponse!(false), child: Text(context.t('non_recu'))),
                ),
              ],
            ),
          ],
          if (jePrete && statut == 'en_cours' && surRendu != null) ...[
            const SizedBox(height: 10),
            FilledButton(
              style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(50)),
              onPressed: surRendu,
              child: Text(context.t('il_a_rendu')),
            ),
          ],
          if (collegue != null && (statut == 'en_cours' || statut == 'refuse' || aConfirmer)) ...[
            const SizedBox(height: 8),
            BoutonsContact.pour(collegue),
          ],
        ],
      ),
    );
  }
}

/// « Je prête à un collègue » : collègue du réseau, quoi, valeur, jour de retour.
class NouveauPretEcran extends StatefulWidget {
  const NouveauPretEcran({super.key});

  @override
  State<NouveauPretEcran> createState() => _NouveauPretEcranState();
}

class _NouveauPretEcranState extends State<NouveauPretEcran> {
  final _objet = TextEditingController();
  final _valeur = TextEditingController();
  List<Map<String, dynamic>>? _collegues;
  String? _collegueId;
  DateTime? _echeance;
  bool _occupe = false;

  @override
  void initState() {
    super.initState();
    _chargerCollegues();
  }

  Future<void> _chargerCollegues() async {
    try {
      final liste =
          (await context.read<ApiClient>().get('/vendeurs/proches') as List<dynamic>).cast<Map<String, dynamic>>();
      if (mounted) setState(() => _collegues = liste);
    } on HorsLigneException {
      if (mounted) setState(() => _collegues = []);
    } on ApiException {
      if (mounted) setState(() => _collegues = []);
    }
  }

  Future<void> _enregistrer() async {
    final session = context.read<Session>();
    final collegue = _collegues!.firstWhere((c) => c['id'] == _collegueId);
    setState(() => _occupe = true);
    try {
      await context.read<ApiClient>().post('/prets', {
        'id': const Uuid().v4(),
        'emprunteurId': _collegueId,
        'objet': _objet.text.trim(),
        if (_valeur.text.isNotEmpty) 'valeur': int.parse(_valeur.text),
        if (_echeance != null) 'echeance': versJour(_echeance!),
      });
      if (!mounted) return;
      annoncer(context, texte(session.langue, 'pret_note', {'nom': collegue['nom'] ?? ''}));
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
    _objet.dispose();
    _valeur.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final collegues = _collegues;
    final valide = _collegueId != null && _objet.text.trim().isNotEmpty;
    return Scaffold(
      appBar: AppBar(title: Text(context.t('nouveau_pret').replaceFirst('+ ', ''))),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(20, 18, 20, 20),
          children: [
            Etiquette('a_qui'),
            if (collegues == null)
              const LinearProgressIndicator()
            else if (collegues.isEmpty)
              Text(context.t('aucun_collegue'), style: const TextStyle(fontSize: 17))
            else
              DropdownButtonFormField<String>(
                initialValue: _collegueId,
                isExpanded: true,
                hint: Text(context.t('choisir_collegue'), style: const TextStyle(fontSize: 18)),
                items: [
                  for (final c in collegues)
                    DropdownMenuItem(
                      value: c['id'] as String,
                      child: Text('${c['nom']} · ${c['emplacement'] ?? ''}', style: const TextStyle(fontSize: 18)),
                    ),
                ],
                onChanged: (v) => setState(() => _collegueId = v),
              ),
            Etiquette('quoi_prete'),
            TextField(
              controller: _objet,
              textCapitalization: TextCapitalization.sentences,
              style: const TextStyle(fontSize: 20),
              decoration: InputDecoration(hintText: context.t('ex_pret')),
              onChanged: (_) => setState(() {}),
            ),
            Etiquette('valeur_facultative'),
            TextField(
              controller: _valeur,
              keyboardType: TextInputType.number,
              inputFormatters: [FilteringTextInputFormatter.digitsOnly],
              style: const TextStyle(fontSize: 20),
              decoration: const InputDecoration(suffixText: 'FC'),
            ),
            Etiquette('rendu_le'),
            ChoixJour(valeur: _echeance, onChange: (d) => setState(() => _echeance = d)),
            const SizedBox(height: 28),
            FilledButton(onPressed: valide && !_occupe ? _enregistrer : null, child: Text(context.t('enregistrer'))),
          ],
        ),
      ),
    );
  }
}
