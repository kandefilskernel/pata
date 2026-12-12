import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:speech_to_text/speech_to_text.dart';
import 'package:uuid/uuid.dart';

import '../api/api_client.dart';
import '../donnees/dictee_caisse.dart';
import '../donnees/synchro.dart';
import '../etat/session.dart';
import '../i18n/textes.dart';
import '../theme.dart';
import '../widgets/elements.dart';
import '../widgets/voix.dart';
import 'carnet.dart';
import '../widgets/icones.dart';

/// « Ma caisse » : ce qui est entré et sorti aujourd'hui, pour savoir combien j'ai gagné.
/// On dicte (« vendu 3 tas de tomates 1500 ») ou on touche « + Vente ». Noté même hors-ligne.
class CaisseEcran extends StatefulWidget {
  const CaisseEcran({super.key});

  @override
  State<CaisseEcran> createState() => _CaisseEcranState();
}

class _CaisseEcranState extends State<CaisseEcran> {
  final _voix = SpeechToText();
  late Future<Map<String, dynamic>> _jour = _charger();
  late Future<List<Map<String, dynamic>>> _semaine = _chargerSemaine();
  bool _ecoute = false;
  String _entendu = '';

  String get _langue => context.read<Session>().langue;

  @override
  void dispose() {
    _voix.cancel(); // sinon le micro continue d'écouter après la sortie de l'écran
    super.dispose();
  }

  Future<Map<String, dynamic>> _charger() async {
    await context.read<Synchro>().envoyer(); // ce qui a été noté hors-ligne d'abord
    if (!mounted) return {};
    return await context.read<ApiClient>().get('/caisse') as Map<String, dynamic>;
  }

  Future<List<Map<String, dynamic>>> _chargerSemaine() async {
    await _jour.catchError((_) => <String, dynamic>{});
    if (!mounted) return [];
    return (await context.read<ApiClient>().get('/caisse/semaine') as List<dynamic>).cast<Map<String, dynamic>>();
  }

  Future<void> _recharger() async {
    setState(() {
      _jour = _charger();
      _semaine = _chargerSemaine();
    });
    await _semaine.catchError((_) => <Map<String, dynamic>>[]);
  }

  /// Ouvre la fiche (préremplie par la dictée), puis note l'opération dans la file d'envoi.
  Future<void> _saisir(OperationDictee depart) async {
    final operation = await showModalBottomSheet<OperationDictee>(
      context: context,
      isScrollControlled: true,
      builder: (_) => _FicheOperation(depart: depart),
    );
    if (operation == null || !mounted) return;
    await context.read<Synchro>().ajouter(TypeEnvoi.caisse, {
      'id': const Uuid().v4(),
      'type': operation.type,
      'montant': operation.montant,
      if (operation.libelle != null) 'libelle': operation.libelle,
      'jour': versJour(DateTime.now()),
    });
    if (!mounted) return;
    annoncer(context, texte(_langue, 'note_dans_caisse'));
    await _recharger();
  }

  Future<void> _dicter() async {
    if (_ecoute) {
      await _voix.stop();
      if (mounted) setState(() => _ecoute = false);
      return;
    }
    final disponible = await _voix.initialize(onStatus: (statut) {
      if (mounted && (statut == 'done' || statut == 'notListening')) setState(() => _ecoute = false);
    });
    if (!mounted) return;
    if (!disponible) {
      annoncer(context, texte(_langue, 'voix_indisponible'));
      return;
    }
    setState(() {
      _ecoute = true;
      _entendu = '';
    });
    await _voix.listen(
      listenOptions: SpeechListenOptions(localeId: switch (_langue) { 'sw' => 'sw', 'ln' => 'ln', _ => 'fr_FR' }),
      onResult: (resultat) {
        // Le micro peut encore répondre après la sortie de l'écran.
        if (!mounted) return;
        setState(() => _entendu = resultat.recognizedWords);
        if (resultat.finalResult && resultat.recognizedWords.trim().isNotEmpty) {
          _saisir(lireDictee(resultat.recognizedWords));
        }
      },
    );
  }

  Future<void> _effacer(Map<String, dynamic> operation) async {
    try {
      await context.read<ApiClient>().delete('/caisse/${operation['id']}');
      await _recharger();
    } on HorsLigneException {
      if (mounted) annoncer(context, texte(_langue, 'hors_ligne'));
    } on ApiException catch (e) {
      if (mounted) annoncer(context, e.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(context.t('ma_caisse')), actions: const [EcouterEcran('aide_caisse')]),
      body: SafeArea(
        child: RefreshIndicator(
          onRefresh: _recharger,
          child: ListView(
            padding: const EdgeInsets.fromLTRB(20, 18, 20, 24),
            children: [
              FutureBuilder(
                future: _jour,
                builder: (context, instantane) {
                  if (instantane.hasError) {
                    return Text(context.t(instantane.error is HorsLigneException ? 'hors_ligne' : 'erreur'),
                        style: const TextStyle(fontSize: 18, color: Couleurs.gris));
                  }
                  final jour = instantane.data;
                  if (jour == null) return const LinearProgressIndicator();
                  return _Bilan(jour: jour);
                },
              ),
              const SizedBox(height: 16),
              FilledButton.icon(
                style: FilledButton.styleFrom(
                  backgroundColor: _ecoute ? Couleurs.rouge : Couleurs.orange,
                  foregroundColor: Couleurs.texte,
                  minimumSize: const Size.fromHeight(64),
                ),
                onPressed: _dicter,
                icon: Icone(_ecoute ? Ic.stop : Ic.micNone, size: 30),
                label: Text(context.t(_ecoute ? 'parlez' : 'dicter'), style: const TextStyle(fontSize: 20)),
              ),
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: Text(
                  _ecoute && _entendu.isNotEmpty ? '« $_entendu »' : context.t('ex_dictee'),
                  style: const TextStyle(fontSize: 15, color: Couleurs.gris),
                ),
              ),
              const SizedBox(height: 12),
              Row(
                children: [
                  for (final (type, couleur) in [
                    ('vente', Couleurs.vert),
                    ('achat', Couleurs.bleu),
                    ('depense', Couleurs.rouge),
                  ]) ...[
                    if (type != 'vente') const SizedBox(width: 8),
                    Expanded(
                      child: OutlinedButton(
                        style: OutlinedButton.styleFrom(
                          foregroundColor: couleur,
                          side: BorderSide(color: couleur, width: 2),
                          minimumSize: const Size.fromHeight(54),
                          padding: const EdgeInsets.symmetric(horizontal: 4),
                        ),
                        onPressed: () => _saisir(OperationDictee(type: type)),
                        child: Text(context.t('plus_$type'), style: const TextStyle(fontSize: 16)),
                      ),
                    ),
                  ],
                ],
              ),
              const SizedBox(height: 20),
              FutureBuilder(
                future: _jour,
                builder: (context, instantane) {
                  final operations =
                      ((instantane.data?['operations'] as List<dynamic>?) ?? []).cast<Map<String, dynamic>>();
                  if (instantane.data == null) return const SizedBox.shrink();
                  return Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      TitreSection(context.t('aujourdhui'), icone: Ic.todayOutlined),
                      const SizedBox(height: 8),
                      if (operations.isEmpty)
                        Text(context.t('caisse_vide'), style: const TextStyle(fontSize: 17, color: Couleurs.gris)),
                      for (final o in operations) _LigneOperation(operation: o, surEffacer: () => _effacer(o)),
                    ],
                  );
                },
              ),
              const SizedBox(height: 20),
              FutureBuilder(
                future: _semaine,
                builder: (context, instantane) {
                  final jours = instantane.data ?? [];
                  if (jours.isEmpty) return const SizedBox.shrink();
                  final total = jours.fold<int>(0, (t, j) => t + (j['reste'] as int));
                  return Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      TitreSection(context.t('sept_jours'), icone: Ic.dateRangeOutlined),
                      const SizedBox(height: 8),
                      for (final j in jours.reversed)
                        Padding(
                          padding: const EdgeInsets.symmetric(vertical: 4),
                          child: Row(
                            children: [
                              Expanded(child: Text(jourCourt(j['jour'] as String), style: const TextStyle(fontSize: 17))),
                              Text(_signe(j['reste'] as int),
                                  style: TextStyle(fontSize: 17, fontWeight: FontWeight.w700, color: _couleur(j['reste'] as int))),
                            ],
                          ),
                        ),
                      const Divider(),
                      Row(
                        children: [
                          Expanded(
                              child: Text(context.t('total_semaine'),
                                  style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700))),
                          Text(_signe(total),
                              style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700, color: _couleur(total))),
                        ],
                      ),
                    ],
                  );
                },
              ),
            ],
          ),
        ),
      ),
    );
  }
}

String _signe(int montant) => montant < 0 ? '− ${fc(-montant)}' : fc(montant);
Color _couleur(int montant) => montant < 0 ? Couleurs.rouge : Couleurs.vert;

/// « Il me reste aujourd'hui : 5 500 FC », avec le détail ventes / achats / dépenses.
class _Bilan extends StatelessWidget {
  const _Bilan({required this.jour});
  final Map<String, dynamic> jour;

  @override
  Widget build(BuildContext context) {
    final reste = jour['reste'] as int;
    return Carte(
      couleur: reste < 0 ? Couleurs.orangeClair : Couleurs.vertClair,
      bordure: reste < 0 ? Couleurs.rouge : Couleurs.vert,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(context.t('gagne_aujourdhui'), style: const TextStyle(fontSize: 17, color: Couleurs.gris)),
          Text(_signe(reste), style: TextStyle(fontSize: 34, fontWeight: FontWeight.w700, color: _couleur(reste))),
          const SizedBox(height: 8),
          for (final (cle, type) in [('ventes', 'vente'), ('achats', 'achat'), ('depenses', 'depense')])
            Row(
              children: [
                Icone(_icone(type), size: 20, color: _teinte(type)),
                const SizedBox(width: 8),
                Expanded(child: Text(context.t('total_$cle'), style: const TextStyle(fontSize: 17))),
                Text(fc(jour[cle] as int), style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
              ],
            ),
        ],
      ),
    );
  }
}

Ico _icone(String type) => switch (type) {
      'vente' => Ic.southWest, // l'argent entre
      'achat' => Ic.shoppingBagOutlined,
      _ => Ic.northEast,
    };
Color _teinte(String type) => switch (type) {
      'vente' => Couleurs.vert,
      'achat' => Couleurs.bleu,
      _ => Couleurs.rouge,
    };

class _LigneOperation extends StatelessWidget {
  const _LigneOperation({required this.operation, required this.surEffacer});
  final Map<String, dynamic> operation;
  final VoidCallback surEffacer;

  @override
  Widget build(BuildContext context) {
    final type = operation['type'] as String;
    final libelle = operation['libelle'] as String?;
    final montant = operation['montant'] as int;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 2),
      child: Row(
        children: [
          Icone(_icone(type), color: _teinte(type)),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              libelle == null || libelle.isEmpty ? context.t('type_$type') : '${context.t('type_$type')} · $libelle',
              style: const TextStyle(fontSize: 17),
            ),
          ),
          Text(type == 'vente' ? '+ ${fc(montant)}' : '− ${fc(montant)}',
              style: TextStyle(fontSize: 17, fontWeight: FontWeight.w700, color: _teinte(type))),
          IconButton(
            onPressed: surEffacer,
            icon: const Icone(Ic.close, color: Couleurs.gris),
            tooltip: context.t('effacer'),
          ),
        ],
      ),
    );
  }
}

/// La fiche d'une opération : type, montant, ce que c'était. Préremplie par la dictée.
class _FicheOperation extends StatefulWidget {
  const _FicheOperation({required this.depart});
  final OperationDictee depart;

  @override
  State<_FicheOperation> createState() => _FicheOperationState();
}

class _FicheOperationState extends State<_FicheOperation> {
  late String _type = widget.depart.type;
  late final _montant = TextEditingController(text: widget.depart.montant?.toString() ?? '');
  late final _libelle = TextEditingController(text: widget.depart.libelle ?? '');

  @override
  void dispose() {
    _montant.dispose();
    _libelle.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final montant = int.tryParse(_montant.text) ?? 0;
    return Padding(
      padding: EdgeInsets.fromLTRB(20, 20, 20, 20 + MediaQuery.of(context).viewInsets.bottom),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Wrap(
            spacing: 8,
            children: [
              for (final t in ['vente', 'achat', 'depense'])
                ChoiceChip(
                  label: Text(context.t('type_$t'), style: const TextStyle(fontSize: 17)),
                  selected: _type == t,
                  onSelected: (_) => setState(() => _type = t),
                ),
            ],
          ),
          const Etiquette('montant_fc'),
          TextField(
            controller: _montant,
            autofocus: widget.depart.montant == null,
            keyboardType: TextInputType.number,
            inputFormatters: [FilteringTextInputFormatter.digitsOnly],
            style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w700),
            decoration: const InputDecoration(suffixText: 'FC'),
            onChanged: (_) => setState(() {}),
          ),
          const Etiquette('quoi_caisse'),
          TextField(
            controller: _libelle,
            textCapitalization: TextCapitalization.sentences,
            style: const TextStyle(fontSize: 20),
            decoration: InputDecoration(hintText: context.t('ex_quoi_caisse')),
          ),
          const SizedBox(height: 20),
          FilledButton(
            onPressed: montant > 0
                ? () => Navigator.of(context).pop(OperationDictee(
                      type: _type,
                      montant: montant,
                      libelle: _libelle.text.trim().isEmpty ? null : _libelle.text.trim(),
                    ))
                : null,
            child: Text(context.t('enregistrer')),
          ),
        ],
      ),
    );
  }
}
