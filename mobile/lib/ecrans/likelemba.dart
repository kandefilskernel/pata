import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:uuid/uuid.dart';

import '../api/api_client.dart';
import '../etat/session.dart';
import '../i18n/textes.dart';
import '../theme.dart';
import '../widgets/elements.dart';
import 'carnet.dart';

/// La likelemba (tontine) du marché : qui a cotisé, à qui c'est le tour.
/// Pata note seulement : l'argent passe de main en main, comme toujours.
class OngletLikelemba extends StatefulWidget {
  const OngletLikelemba({super.key});

  @override
  State<OngletLikelemba> createState() => _OngletLikelembaState();
}

class _OngletLikelembaState extends State<OngletLikelemba> {
  late Future<List<Map<String, dynamic>>> _liste = _charger();

  Future<List<Map<String, dynamic>>> _charger() async =>
      (await context.read<ApiClient>().get('/likelembas') as List<dynamic>).cast<Map<String, dynamic>>();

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

/// « Tour 2 sur 6 — reçoit : Mama Julie (30 000 FC) », ou « Commence le 08/12 », ou « Terminée ».
String _situation(BuildContext context, Map<String, dynamic> l) {
  if (l['terminee'] == true) return context.t('likelemba_terminee');
  final membres = (l['membres'] as List<dynamic>).length;
  final beneficiaire = (l['beneficiaire'] as Map<String, dynamic>?)?['nom'] ?? '';
  if (l['tour'] == 0) return context.t('commence_le', {'date': jourCourt(l['debut'] as String)});
  return context.t('tour_de', {'tour': l['tour'], 'n': membres, 'nom': beneficiaire, 'montant': fc(l['cagnotte'] as int)});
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
    final monTour = enCours && (l['beneficiaire'] as Map<String, dynamic>?)?['id'] == moi?['id'];
    final jeDois = enCours && moi != null && moi['aCotise'] != true && !monTour;

    return Carte(
      couleur: monTour ? Couleurs.vertClair : (jeDois ? Couleurs.orangeClair : Colors.white),
      bordure: monTour ? Couleurs.vert : (jeDois ? Couleurs.orange : Couleurs.bordure),
      onTap: onTap,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              const Icon(Icons.groups_outlined, size: 28, color: Couleurs.vert),
              const SizedBox(width: 10),
              Expanded(
                child: Text(l['nom'] as String, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700)),
              ),
              const Icon(Icons.chevron_right, color: Couleurs.gris),
            ],
          ),
          const SizedBox(height: 4),
          Text(
            '${fc(l['montant'] as int)} ${_parFrequence(context, l['frequence'] as String)} · '
            '${context.t('n_membres', {'n': membres.length})}',
            style: const TextStyle(fontSize: 16, color: Couleurs.gris),
          ),
          const SizedBox(height: 4),
          Text(_situation(context, l),
              style: TextStyle(fontSize: 17, fontWeight: FontWeight.w700, color: terminee ? Couleurs.gris : Couleurs.texte)),
          if (enCours)
            Text(context.t('ont_cotise', {'k': l['cotisesCeTour'], 'n': membres.length}),
                style: const TextStyle(fontSize: 16, color: Couleurs.gris)),
          if (monTour)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(context.t('c_est_mon_tour'),
                  style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: Couleurs.vert)),
            )
          else if (jeDois)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(context.t('je_dois_cotiser', {'montant': fc(l['montant'] as int)}),
                  style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: Couleurs.orange)),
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

  Future<void> _noter(String vendeurId, int tour, bool paye) async {
    final langue = context.read<Session>().langue;
    setState(() => _occupe = true);
    try {
      final r = await context.read<ApiClient>().put(
        '/likelembas/${_l['id']}/cotisations',
        {'vendeurId': vendeurId, 'tour': tour, 'paye': paye},
      );
      if (mounted) {
        setState(() {
          _l = r as Map<String, dynamic>;
        });
      }
    } on HorsLigneException {
      if (mounted) annoncer(context, texte(langue, 'hors_ligne'));
    } on ApiException catch (e) {
      if (mounted) annoncer(context, e.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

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

  @override
  Widget build(BuildContext context) {
    final l = _l;
    final membres = (l['membres'] as List<dynamic>).cast<Map<String, dynamic>>();
    final organisatrice = l['jeSuisOrganisatrice'] == true;
    final tour = l['tour'] as int;
    final enCours = l['terminee'] != true && tour > 0;
    final beneficiaireId = (l['beneficiaire'] as Map<String, dynamic>?)?['id'];

    return Scaffold(
      appBar: AppBar(title: Text(l['nom'] as String)),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(20, 8, 20, 20),
          children: [
            Text(
              '${fc(l['montant'] as int)} ${_parFrequence(context, l['frequence'] as String)} · '
              '${context.t('n_membres', {'n': membres.length})}',
              style: const TextStyle(fontSize: 17, color: Couleurs.gris),
            ),
            if (l['organisatrice'] != null)
              Text(context.t('organisee_par', {'nom': l['organisatrice']}),
                  style: const TextStyle(fontSize: 16, color: Couleurs.gris)),
            const SizedBox(height: 10),
            Text(_situation(context, l), style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w700)),
            if (enCours) ...[
              Text(context.t('ont_cotise', {'k': l['cotisesCeTour'], 'n': membres.length}),
                  style: const TextStyle(fontSize: 17)),
              if (l['jourSuivant'] != null)
                Text(context.t('prochain_tour', {'date': jourCourt(l['jourSuivant'] as String)}),
                    style: const TextStyle(fontSize: 16, color: Couleurs.gris)),
            ],
            const SizedBox(height: 14),
            if (enCours)
              Text(context.t(organisatrice ? 'toucher_pour_noter' : 'seule_organisatrice'),
                  style: const TextStyle(fontSize: 15, color: Couleurs.gris)),
            const SizedBox(height: 8),
            for (final m in membres) ...[
              _LigneMembre(
                membre: m,
                tourActuel: enCours,
                beneficiaire: m['id'] == beneficiaireId && enCours,
                modifiable: organisatrice && enCours && !_occupe,
                surCotisation: () => _noter(m['id'] as String, tour, m['aCotise'] != true),
                surRetard: organisatrice && !_occupe ? (t) => _noter(m['id'] as String, t, true) : null,
              ),
              const SizedBox(height: 8),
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
    );
  }
}

class _LigneMembre extends StatelessWidget {
  const _LigneMembre({
    required this.membre,
    required this.tourActuel,
    required this.beneficiaire,
    required this.modifiable,
    required this.surCotisation,
    this.surRetard,
  });
  final Map<String, dynamic> membre;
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
                  ],
                ),
              ),
              if (tourActuel)
                Icon(
                  aCotise ? Icons.check_circle : Icons.radio_button_unchecked,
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

/// « Nouvelle likelemba » : nom, cotisation, rythme, premier jour, et les membres dans l'ordre des tours.
class NouvelleLikelembaEcran extends StatefulWidget {
  const NouvelleLikelembaEcran({super.key});

  @override
  State<NouvelleLikelembaEcran> createState() => _NouvelleLikelembaEcranState();
}

class _NouvelleLikelembaEcranState extends State<NouvelleLikelembaEcran> {
  final _nom = TextEditingController();
  final _montant = TextEditingController();
  String _frequence = 'semaine';
  DateTime? _debut;
  List<Map<String, dynamic>>? _collegues;
  /// Les membres choisis, dans l'ordre des tours (l'ordre des touches).
  final _ordre = <String>[];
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
      _nom.text.trim().isNotEmpty && (int.tryParse(_montant.text) ?? 0) > 0 && _debut != null && _ordre.length >= 2;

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
        'frequence': _frequence,
        'debut': versJour(_debut!),
        'membres': _ordre,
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
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final collegues = _collegues;
    final montant = int.tryParse(_montant.text) ?? 0;
    return Scaffold(
      appBar: AppBar(title: Text(context.t('nouvelle_likelemba').replaceFirst('+ ', ''))),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(20, 4, 20, 20),
          children: [
            const Etiquette('nom_likelemba'),
            TextField(
              controller: _nom,
              textCapitalization: TextCapitalization.sentences,
              style: const TextStyle(fontSize: 20),
              decoration: InputDecoration(hintText: context.t('ex_likelemba')),
              onChanged: (_) => setState(() {}),
            ),
            const Etiquette('cotisation_chacun'),
            TextField(
              controller: _montant,
              keyboardType: TextInputType.number,
              inputFormatters: [FilteringTextInputFormatter.digitsOnly],
              style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w700),
              decoration: const InputDecoration(suffixText: 'FC'),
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
                    rang: _ordre.indexOf(c['id'] as String? ?? '') + 1,
                    onTap: () => _basculer(c['id'] as String),
                  ),
                ),
            if (collegues != null && collegues.length < 2)
              Text(context.t('aucun_collegue'), style: const TextStyle(fontSize: 16, color: Couleurs.gris)),
            if (_ordre.length >= 2 && montant > 0) ...[
              const SizedBox(height: 12),
              Text(context.t('chaque_tour_recoit', {'montant': fc(montant * _ordre.length)}),
                  style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
            ],
            const SizedBox(height: 24),
            FilledButton(onPressed: _valide && !_occupe ? _enregistrer : null, child: Text(context.t('enregistrer'))),
          ],
        ),
      ),
    );
  }
}

class _ChoixMembre extends StatelessWidget {
  const _ChoixMembre({required this.nom, required this.rang, required this.onTap, this.sousTitre});
  final String nom;
  final String? sousTitre;
  final int rang; // 0 : pas choisi
  final VoidCallback onTap;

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
                : const Icon(Icons.add, size: 18, color: Couleurs.gris),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(nom, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                if (sousTitre != null && sousTitre!.isNotEmpty)
                  Text(sousTitre!, style: const TextStyle(fontSize: 15, color: Couleurs.gris)),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
