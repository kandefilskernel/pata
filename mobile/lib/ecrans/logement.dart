import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../api/api_client.dart';
import '../i18n/textes.dart';
import '../theme.dart';
import '../widgets/elements.dart';
import '../widgets/icones.dart';
import '../widgets/voix.dart';
import 'biens.dart';
import 'carnet.dart' show argent;
import 'likelemba.dart' show questionOuiNon;

/// « 2 chambres à Matete, 100 $ par mois au maximum », pour l'œil et pour la voix.
String _demandeDite(BuildContext context, Map<String, dynamic> d, {bool voix = false}) {
  final budget = voix
      ? argentParle(d['budgetMax'] as int, d['devise'] as String?)
      : argent(d['budgetMax'] as int, d['devise'] as String?);
  return [
    d['quartier'] as String? ?? '',
    if (d['chambres'] != null) chambresDit(context, d['chambres'] as int),
    context.t('budget_max_par_mois', {'prix': budget}),
  ].join(voix ? '. ' : ' · ');
}

Future<void> _agir(BuildContext context, Future<void> Function() action, VoidCallback apres) async {
  try {
    await action();
    apres();
  } on HorsLigneException {
    if (context.mounted) annoncer(context, context.tHorsBuild('hors_ligne'));
  } on ApiException catch (e) {
    if (context.mounted) annoncer(context, e.message.isNotEmpty ? e.message : context.tHorsBuild('erreur'));
  }
}

/// « Je cherche une maison » : je dis le quartier et le budget, les commissionnaires du quartier sont prévenus,
/// et leurs réponses arrivent ici avec un bouton pour les appeler.
class CherchePourMaisonEcran extends StatefulWidget {
  const CherchePourMaisonEcran({super.key});

  @override
  State<CherchePourMaisonEcran> createState() => _CherchePourMaisonEcranState();
}

class _CherchePourMaisonEcranState extends State<CherchePourMaisonEcran> {
  final _formulaire = GlobalKey<FormState>();
  final _quartier = TextEditingController();
  final _budget = TextEditingController();
  final _chambres = TextEditingController();
  final _note = TextEditingController();
  String _devise = 'USD';
  bool _occupe = false;
  late Future<List<Map<String, dynamic>>> _demandes = _charger();

  @override
  void dispose() {
    for (final c in [_quartier, _budget, _chambres, _note]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<List<Map<String, dynamic>>> _charger() async =>
      (await context.read<ApiClient>().get('/logement/miennes') as List<dynamic>).cast<Map<String, dynamic>>();

  void _recharger() => setState(() => _demandes = _charger());

  Future<void> _prevenir() async {
    if (!_formulaire.currentState!.validate()) return;
    final api = context.read<ApiClient>();
    setState(() => _occupe = true);
    await _agir(
      context,
      () async {
        await api.post('/logement', {
          'quartier': _quartier.text.trim(),
          'budgetMax': int.parse(_budget.text.trim()),
          'devise': _devise,
          if (int.tryParse(_chambres.text.trim()) != null) 'chambres': int.parse(_chambres.text.trim()),
          if (_note.text.trim().isNotEmpty) 'note': _note.text.trim(),
        });
      },
      () {
        for (final c in [_quartier, _budget, _chambres, _note]) {
          c.clear();
        }
        if (mounted) annoncer(context, context.tHorsBuild('commissionnaires_prevenus'));
        _recharger();
      },
    );
    if (mounted) setState(() => _occupe = false);
  }

  Widget _etiquette(String texte) => Padding(
    padding: const EdgeInsets.only(top: 16, bottom: 8),
    child: Text(texte, style: const TextStyle(fontSize: 16, color: Couleurs.gris)),
  );

  @override
  Widget build(BuildContext context) {
    String? requis(String? v) => (v == null || v.trim().isEmpty) ? context.tHorsBuild('champ_requis') : null;
    String? nombreRequis(String? v) =>
        (int.tryParse((v ?? '').trim()) ?? 0) <= 0 ? context.tHorsBuild('champ_requis') : null;

    return Scaffold(
      appBar: AppBar(
        title: Text(context.t('je_cherche_maison')),
        actions: const [EcouterEcran('aide_je_cherche_maison')],
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(20, 4, 20, 24),
          children: [
            Form(
              key: _formulaire,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  _etiquette(context.t('quartier')),
                  TextFormField(
                    controller: _quartier,
                    textCapitalization: TextCapitalization.words,
                    decoration: InputDecoration(hintText: context.t('ex_quartier_bien')),
                    style: const TextStyle(fontSize: 20),
                    validator: requis,
                  ),
                  _etiquette(context.t('budget_par_mois')),
                  Row(
                    children: [
                      Expanded(
                        child: TextFormField(
                          controller: _budget,
                          keyboardType: TextInputType.number,
                          inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                          style: const TextStyle(fontSize: 20),
                          validator: nombreRequis,
                        ),
                      ),
                      const SizedBox(width: 10),
                      for (final d in ['USD', 'CDF']) ...[
                        ChoiceChip(
                          label: Text(
                            d == 'USD' ? r'$' : 'FC',
                            style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700),
                          ),
                          selected: _devise == d,
                          onSelected: (_) => setState(() => _devise = d),
                        ),
                        const SizedBox(width: 6),
                      ],
                    ],
                  ),
                  _etiquette(context.t('chambres_souhaitees')),
                  TextFormField(
                    controller: _chambres,
                    keyboardType: TextInputType.number,
                    inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                    style: const TextStyle(fontSize: 20),
                  ),
                  _etiquette(context.t('note_facultative')),
                  TextFormField(
                    controller: _note,
                    maxLength: 300,
                    textCapitalization: TextCapitalization.sentences,
                    style: const TextStyle(fontSize: 18),
                  ),
                  const SizedBox(height: 8),
                  FilledButton.icon(
                    onPressed: _occupe ? null : _prevenir,
                    icon: const Icone(Ic.campaignOutlined),
                    label: Text(context.t('prevenir_commissionnaires')),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 22),
            TitreSection(context.t('mes_demandes_maison'), icone: Ic.maison),
            FutureBuilder(
              future: _demandes,
              builder: (context, instantane) {
                if (instantane.hasError) {
                  return Text(
                    context.t(instantane.error is HorsLigneException ? 'hors_ligne' : 'erreur'),
                    style: const TextStyle(fontSize: 18, color: Couleurs.gris),
                  );
                }
                final demandes = instantane.data;
                if (demandes == null) return const Center(child: CircularProgressIndicator());
                if (demandes.isEmpty) {
                  return Text(context.t('aucune_demande_maison'), style: const TextStyle(fontSize: 17));
                }
                return Column(
                  children: [for (final d in demandes) _CarteMaDemande(demande: d, recharger: _recharger)],
                );
              },
            ),
          ],
        ),
      ),
    );
  }
}

class _CarteMaDemande extends StatelessWidget {
  const _CarteMaDemande({required this.demande, required this.recharger});
  final Map<String, dynamic> demande;
  final VoidCallback recharger;

  @override
  Widget build(BuildContext context) {
    final reponses = (demande['reponses'] as List<dynamic>).cast<Map<String, dynamic>>();
    final ouverte = demande['statut'] == 'ouverte';
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Carte(
        bordure: reponses.isNotEmpty && ouverte ? Couleurs.vert : Couleurs.bordure,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    _demandeDite(context, demande),
                    style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w700),
                  ),
                ),
                BoutonEcouter(_demandeDite(context, demande, voix: true), taille: 40),
              ],
            ),
            if ((demande['note'] as String?)?.isNotEmpty ?? false)
              Text(demande['note'] as String, style: const TextStyle(fontSize: 15, color: Couleurs.gris)),
            const SizedBox(height: 8),
            if (!ouverte)
              Text(
                context.t('jai_trouve_ok'),
                style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700, color: Couleurs.vert),
              )
            else if (reponses.isEmpty)
              Text(context.t('pas_encore_de_reponse'), style: const TextStyle(fontSize: 16, color: Couleurs.gris))
            else
              Text(
                context.t('n_reponses', {'n': reponses.length}),
                style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700, color: Couleurs.vert),
              ),
            for (final r in reponses) ...[
              const Divider(height: 22),
              Text(
                (r['commissionnaire'] as Map<String, dynamic>)['nom'] as String? ?? '',
                style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700),
              ),
              LigneReputation(r['commissionnaire'] as Map<String, dynamic>),
              if (r['bien'] != null) ...[
                const SizedBox(height: 6),
                CarteBien(bien: {...(r['bien'] as Map<String, dynamic>), 'type': 'location'}),
              ],
              const SizedBox(height: 8),
              BoutonsContact.pour(r['commissionnaire'] as Map<String, dynamic>),
            ],
            const SizedBox(height: 10),
            Row(
              children: [
                if (ouverte)
                  Expanded(
                    child: FilledButton(
                      onPressed: () => _agir(
                        context,
                        () async =>
                            context.read<ApiClient>().patch('/logement/${demande['id']}', {'statut': 'trouvee'}),
                        recharger,
                      ),
                      child: Text(context.t('jai_trouve')),
                    ),
                  )
                else
                  const Spacer(),
                const SizedBox(width: 10),
                OutlinedButton(
                  style: OutlinedButton.styleFrom(minimumSize: const Size(56, 50)),
                  onPressed: () async {
                    final oui = await questionOuiNon(
                      context,
                      context.tHorsBuild('retirer_demande_question'),
                      ouiCouleur: Couleurs.rouge,
                    );
                    if (!oui) return;
                    if (!context.mounted) return;
                    await _agir(
                      context,
                      () async => context.read<ApiClient>().delete('/logement/${demande['id']}'),
                      recharger,
                    );
                  },
                  child: const Icone(Ic.close, color: Couleurs.rouge),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

/// « Demandes de logement » du commissionnaire : qui cherche une maison dans ma ville, mes quartiers d'abord.
class DemandesLogementEcran extends StatefulWidget {
  const DemandesLogementEcran({super.key});

  @override
  State<DemandesLogementEcran> createState() => _DemandesLogementEcranState();
}

class _DemandesLogementEcranState extends State<DemandesLogementEcran> {
  late Future<List<Map<String, dynamic>>> _demandes = _charger();

  Future<List<Map<String, dynamic>>> _charger() async =>
      (await context.read<ApiClient>().get('/logement/recues') as List<dynamic>).cast<Map<String, dynamic>>();

  void _recharger() => setState(() => _demandes = _charger());

  /// Je réponds avec une de mes maisons à louer disponibles, ou sans maison (« je peux vous aider »).
  Future<void> _repondre(Map<String, dynamic> demande) async {
    final api = context.read<ApiClient>();
    final mes = (await api.get('/biens/miens') as List<dynamic>)
        .cast<Map<String, dynamic>>()
        .where((b) => b['type'] == 'location' && b['statut'] == 'disponible')
        .toList();
    if (!mounted) return;
    final choix = await showModalBottomSheet<_Choix>(
      context: context,
      showDragHandle: true,
      builder: (context) => SafeArea(
        child: ListView(
          shrinkWrap: true,
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
          children: [
            Text(context.t('quelle_maison'), style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
            const SizedBox(height: 12),
            for (final b in mes) ...[
              CarteBien(bien: b),
              const SizedBox(height: 6),
              FilledButton(
                onPressed: () => Navigator.of(context).pop(_Choix(b['id'] as String)),
                child: Text(context.t('proposer_celle_ci')),
              ),
              const SizedBox(height: 14),
            ],
            OutlinedButton(
              onPressed: () => Navigator.of(context).pop(const _Choix(null)),
              child: Text(context.t('je_peux_aider')),
            ),
          ],
        ),
      ),
    );
    if (choix == null || !mounted) return;
    await _agir(
      context,
      () async => api.post('/logement/${demande['id']}/reponses', {if (choix.bienId != null) 'bienId': choix.bienId}),
      () {
        if (mounted) annoncer(context, context.tHorsBuild('reponse_envoyee'));
        _recharger();
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text(context.t('demandes_logement')),
        actions: const [EcouterEcran('aide_demandes_logement')],
      ),
      body: SafeArea(
        child: RefreshIndicator(
          onRefresh: () async {
            _recharger();
            await _demandes;
          },
          child: FutureBuilder(
            future: _demandes,
            builder: (context, instantane) {
              if (instantane.hasError) {
                return ListView(
                  padding: const EdgeInsets.all(20),
                  children: [
                    Text(
                      context.t(instantane.error is HorsLigneException ? 'hors_ligne' : 'erreur'),
                      style: const TextStyle(fontSize: 18, color: Couleurs.gris),
                    ),
                  ],
                );
              }
              final demandes = instantane.data;
              if (demandes == null) return const Center(child: CircularProgressIndicator());
              return ListView(
                padding: const EdgeInsets.fromLTRB(20, 18, 20, 20),
                children: [
                  if (demandes.isEmpty)
                    Text(context.t('aucune_demande_logement'), style: const TextStyle(fontSize: 17)),
                  for (final d in demandes) ...[
                    Carte(
                      bordure: d['dansMesQuartiers'] == true ? Couleurs.orange : Couleurs.bordure,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Row(
                            children: [
                              Expanded(
                                child: Text(
                                  _demandeDite(context, d),
                                  style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w700),
                                ),
                              ),
                              BoutonEcouter(_demandeDite(context, d, voix: true), taille: 40),
                            ],
                          ),
                          if (d['dansMesQuartiers'] == true)
                            Text(
                              context.t('dans_mes_quartiers'),
                              style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: Couleurs.orange),
                            ),
                          if ((d['note'] as String?)?.isNotEmpty ?? false)
                            Text(d['note'] as String, style: const TextStyle(fontSize: 15, color: Couleurs.gris)),
                          const SizedBox(height: 6),
                          Text(
                            (d['auteur'] as Map<String, dynamic>)['nom'] as String? ?? '',
                            style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
                          ),
                          const SizedBox(height: 8),
                          BoutonsContact.pour(d['auteur'] as Map<String, dynamic>),
                          const SizedBox(height: 8),
                          d['dejaRepondu'] == true
                              ? Row(
                                  children: [
                                    const Icone(Ic.checkCircle, color: Couleurs.vert),
                                    const SizedBox(width: 8),
                                    Expanded(
                                      child: Text(
                                        context.t('deja_repondu'),
                                        style: const TextStyle(fontSize: 17, color: Couleurs.vert),
                                      ),
                                    ),
                                    TextButton(
                                      onPressed: () => _repondre(d),
                                      child: Text(context.t('changer_reponse')),
                                    ),
                                  ],
                                )
                              : FilledButton.icon(
                                  onPressed: () => _repondre(d),
                                  icon: const Icone(Ic.maison),
                                  label: Text(context.t('jai_une_maison')),
                                ),
                        ],
                      ),
                    ),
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

class _Choix {
  const _Choix(this.bienId);
  final String? bienId;
}
