import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:uuid/uuid.dart';

import '../api/api_client.dart';
import '../etat/session.dart';
import '../i18n/textes.dart';
import '../theme.dart';
import '../widgets/elements.dart';
import '../widgets/voix.dart';
import '../widgets/icones.dart';

/// Commandes groupées auprès des grossistes (section 5.3).
/// Le vendeur lance une commande ou s'y joint ; le grossiste voit celles qui lui sont adressées.
/// Le paiement se fait directement avec le grossiste, hors de Pata.
class CommandesEcran extends StatefulWidget {
  const CommandesEcran({super.key});

  @override
  State<CommandesEcran> createState() => _CommandesEcranState();
}

class _CommandesEcranState extends State<CommandesEcran> {
  late Future<List<Map<String, dynamic>>> _commandes = _charger();

  Future<List<Map<String, dynamic>>> _charger() async =>
      (await context.read<ApiClient>().get('/commandes') as List<dynamic>).cast<Map<String, dynamic>>();

  Future<void> _ouvrir(Widget ecran) async {
    await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => ecran));
    if (!mounted) return;
    // Un bloc, pas une flèche : `() => _commandes = _charger()` renvoie le Future créé par
    // l'affectation, et setState refuse un callback qui renvoie un Future.
    setState(() {
      _commandes = _charger();
    });
  }

  @override
  Widget build(BuildContext context) {
    final grossiste = context.watch<Session>().estGrossiste;
    return Scaffold(
      appBar: AppBar(title: Text(context.t(grossiste ? 'commandes_recues' : 'commandes')), actions: const [EcouterEcran('aide_commandes')]),
      body: SafeArea(
        child: Column(
          children: [
            Expanded(
              child: RefreshIndicator(
                onRefresh: () async {
                  setState(() {
                    _commandes = _charger();
                  });
                  await _commandes;
                },
                child: FutureBuilder(
                  future: _commandes,
                  builder: (context, instantane) {
                    if (instantane.hasError) {
                      return ListView(padding: const EdgeInsets.all(20), children: [
                        Text(context.t(instantane.error is HorsLigneException ? 'hors_ligne' : 'erreur'),
                            style: const TextStyle(fontSize: 18, color: Couleurs.gris)),
                      ]);
                    }
                    final commandes = instantane.data;
                    if (commandes == null) return const Center(child: CircularProgressIndicator());
                    return ListView(
                      padding: const EdgeInsets.fromLTRB(20, 18, 20, 20),
                      children: [
                        Text(context.t(grossiste ? 'commandes_grossiste_intro' : 'commandes_intro'),
                            style: const TextStyle(fontSize: 16, color: Couleurs.gris)),
                        const SizedBox(height: 14),
                        if (commandes.isEmpty)
                          Text(context.t('aucune_commande'), style: const TextStyle(fontSize: 18, color: Couleurs.gris)),
                        for (final c in commandes) ...[
                          _CarteCommande(c, onTap: () => _ouvrir(CommandeDetailEcran(commande: c))),
                          const SizedBox(height: 12),
                        ],
                      ],
                    );
                  },
                ),
              ),
            ),
            if (!grossiste)
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
                child: FilledButton(
                  onPressed: () => _ouvrir(const NouvelleCommandeEcran()),
                  child: Text(context.t('lancer_commande')),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

String _enUnites(Map<String, dynamic> commande, int n) {
  final unite = (commande['produit'] as Map<String, dynamic>)['unite'] as String?;
  return unite == null ? '$n' : '$n $unite';
}

String _date(String iso) {
  final d = DateTime.parse(iso).toLocal();
  String deux(int n) => n.toString().padLeft(2, '0');
  return '${deux(d.day)}/${deux(d.month)} à ${deux(d.hour)}h${deux(d.minute)}';
}

String statutCommande(BuildContext context, Map<String, dynamic> c) => switch (c['statut']) {
      'ouverte' => context.t('statut_ouverte', {'date': _date(c['dateLimite'] as String)}),
      'envoyee' => context.t('statut_envoyee'),
      'livree' => context.t('statut_livree'),
      _ => context.t('statut_annulee'),
    };

class _CarteCommande extends StatelessWidget {
  const _CarteCommande(this.commande, {required this.onTap});
  final Map<String, dynamic> commande;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = commande;
    final ouverte = c['statut'] == 'ouverte';
    final grossiste = context.read<Session>().estGrossiste;
    return Carte(
      onTap: onTap,
      bordure: ouverte ? Couleurs.orange : Couleurs.bordure,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text((c['produit'] as Map<String, dynamic>)['nom'] as String,
              style: const TextStyle(fontSize: 21, fontWeight: FontWeight.w700)),
          Text(
            grossiste ? c['marche'] as String : (c['grossiste'] as Map<String, dynamic>)['nom'] as String? ?? '',
            style: const TextStyle(fontSize: 16, color: Couleurs.gris),
          ),
          const SizedBox(height: 6),
          Text(statutCommande(context, c), style: TextStyle(fontSize: 16, color: ouverte ? Couleurs.orange : Couleurs.gris)),
          const SizedBox(height: 6),
          Text(
            [
              context.t('total', {'quantite': _enUnites(c, c['totalQuantite'] as int)}),
              context.t('participants', {'n': c['participants']}),
              if ((c['maQuantite'] as int) > 0) context.t('je_commande', {'quantite': _enUnites(c, c['maQuantite'] as int)}),
            ].join(' · '),
            style: const TextStyle(fontSize: 15),
          ),
          if (c['prixUnitaire'] != null)
            Text(context.t('prix_unitaire', {'prix': c['prixUnitaire']}),
                style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
        ],
      ),
    );
  }
}

/// Détail d'une commande : ma quantité, et les actions de celui qui l'a lancée ou du grossiste.
class CommandeDetailEcran extends StatefulWidget {
  const CommandeDetailEcran({super.key, required this.commande});
  final Map<String, dynamic> commande;

  @override
  State<CommandeDetailEcran> createState() => _CommandeDetailEcranState();
}

class _CommandeDetailEcranState extends State<CommandeDetailEcran> {
  late Map<String, dynamic> _c = widget.commande;
  late int _quantite = (_c['maQuantite'] as int) > 0 ? _c['maQuantite'] as int : 1;
  final _prix = TextEditingController();
  bool _occupe = false;

  Future<void> _action(Future<dynamic> Function(ApiClient api) appel) async {
    final api = context.read<ApiClient>();
    final langue = context.read<Session>().langue;
    setState(() => _occupe = true);
    try {
      final reponse = await appel(api);
      if (mounted && reponse is Map<String, dynamic>) setState(() => _c = reponse);
      if (mounted) annoncer(context, texte(langue, 'enregistre'));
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
    _prix.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = _c;
    final id = c['id'] as String;
    final ouverte = c['statut'] == 'ouverte';
    final suisCreateur = c['suisCreateur'] == true;
    final suisGrossiste = c['suisGrossiste'] == true;
    final detail = (c['detail'] as List<dynamic>?)?.cast<Map<String, dynamic>>();
    final grossiste = c['grossiste'] as Map<String, dynamic>;

    return Scaffold(
      appBar: AppBar(title: Text((c['produit'] as Map<String, dynamic>)['nom'] as String)),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(20, 18, 20, 20),
          children: [
            _CarteCommande(c, onTap: () {}),
            const SizedBox(height: 8),
            Text(context.t('paiement_hors_pata'), style: const TextStyle(fontSize: 15, color: Couleurs.gris)),

            // Le vendeur règle sa quantité tant que la commande est ouverte.
            if (!suisGrossiste && ouverte) ...[
              const SizedBox(height: 18),
              Text(context.t('ma_quantite'), style: const TextStyle(fontSize: 16, color: Couleurs.gris)),
              const SizedBox(height: 8),
              Compteur(valeur: _quantite, onChange: (v) => setState(() => _quantite = v)),
              const SizedBox(height: 12),
              FilledButton(
                onPressed: _occupe ? null : () => _action((api) => api.put('/commandes/$id/participation', {'quantite': _quantite})),
                child: Text(context.t('valider_quantite')),
              ),
              if (!suisCreateur && (c['maQuantite'] as int) > 0)
                TextButton(
                  onPressed: _occupe ? null : () => _action((api) => api.put('/commandes/$id/participation', {'quantite': 0})),
                  child: Text(context.t('me_retirer')),
                ),
            ],

            if (suisCreateur && ouverte) ...[
              const SizedBox(height: 12),
              OutlinedButton(
                onPressed: _occupe ? null : () => _action((api) => api.post('/commandes/$id/envoyer')),
                child: Text(context.t('envoyer_grossiste')),
              ),
              TextButton(
                style: TextButton.styleFrom(foregroundColor: Couleurs.rouge),
                onPressed: _occupe ? null : () => _action((api) => api.post('/commandes/$id/annuler')),
                child: Text(context.t('annuler_commande')),
              ),
            ],

            // Le grossiste annonce son prix, puis marque la livraison.
            if (suisGrossiste && (ouverte || c['statut'] == 'envoyee')) ...[
              const SizedBox(height: 18),
              TextField(
                controller: _prix,
                keyboardType: TextInputType.number,
                style: const TextStyle(fontSize: 20),
                decoration: InputDecoration(hintText: context.t('annoncer_prix')),
              ),
              const SizedBox(height: 10),
              OutlinedButton(
                onPressed: _occupe
                    ? null
                    : () {
                        final prix = int.tryParse(_prix.text.trim());
                        if (prix != null && prix > 0) _action((api) => api.post('/commandes/$id/prix', {'prixUnitaire': prix}));
                      },
                child: Text(context.t('annoncer')),
              ),
            ],
            if (suisGrossiste && c['statut'] == 'envoyee') ...[
              const SizedBox(height: 10),
              FilledButton(
                onPressed: _occupe ? null : () => _action((api) => api.post('/commandes/$id/livree')),
                child: Text(context.t('marquer_livree')),
              ),
            ],

            if (!suisGrossiste) ...[
              const SizedBox(height: 18),
              Text(context.t('grossiste'), style: const TextStyle(fontSize: 16, color: Couleurs.gris)),
              const SizedBox(height: 8),
              Carte(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(grossiste['nom'] as String? ?? '', style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w700)),
                    const SizedBox(height: 10),
                    BoutonsContact.pour(grossiste),
                  ],
                ),
              ),
            ],

            // Qui commande quoi : pour le grossiste (livraison) et pour celui qui organise.
            if (detail != null) ...[
              const SizedBox(height: 18),
              Text(context.t('qui_commande'), style: const TextStyle(fontSize: 16, color: Couleurs.gris)),
              const SizedBox(height: 8),
              for (final p in detail) ...[
                Carte(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: Text(p['nom'] as String? ?? '',
                                style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                          ),
                          Text(_enUnites(c, p['quantite'] as int), style: const TextStyle(fontSize: 18)),
                        ],
                      ),
                      Text(p['emplacement'] as String? ?? '', style: const TextStyle(fontSize: 15, color: Couleurs.gris)),
                      const SizedBox(height: 8),
                      BoutonsContact(telephone: p['telephone'] as String),
                    ],
                  ),
                ),
                const SizedBox(height: 10),
              ],
            ],
          ],
        ),
      ),
    );
  }
}

/// Lancer une commande groupée : produit, grossiste de ma ville, date limite, ma quantité.
class NouvelleCommandeEcran extends StatefulWidget {
  const NouvelleCommandeEcran({super.key});

  @override
  State<NouvelleCommandeEcran> createState() => _NouvelleCommandeEcranState();
}

class _NouvelleCommandeEcranState extends State<NouvelleCommandeEcran> {
  final _produit = TextEditingController();
  List<Map<String, dynamic>> _suggestions = [];
  Map<String, dynamic>? _produitChoisi;
  List<Map<String, dynamic>>? _grossistes;
  String? _grossisteId;
  DateTime _dateLimite = DateTime.now().add(const Duration(days: 1)).copyWith(hour: 18, minute: 0);
  int _quantite = 1;
  bool _occupe = false;

  @override
  void initState() {
    super.initState();
    _chargerGrossistes();
  }

  Future<void> _chargerGrossistes() async {
    try {
      final liste = (await context.read<ApiClient>().get('/grossistes') as List<dynamic>).cast<Map<String, dynamic>>();
      if (!mounted) return;
      setState(() {
        _grossistes = liste;
        if (liste.length == 1) _grossisteId = liste.first['id'] as String;
      });
    } on HorsLigneException {
      if (mounted) setState(() => _grossistes = []);
    } on ApiException {
      if (mounted) setState(() => _grossistes = []);
    }
  }

  Future<void> _chercherProduit(String saisie) async {
    _produitChoisi = null;
    final q = saisie.trim();
    if (q.length < 2) return setState(() => _suggestions = []);
    try {
      final produits = (await context.read<ApiClient>().get('/produits', {'q': q}) as List<dynamic>)
          .cast<Map<String, dynamic>>();
      // L'écran peut avoir été quitté pendant la requête : _produit serait déjà détruit.
      if (mounted && _produit.text.trim() == q) {
        setState(() => _suggestions = produits.take(4).toList());
      }
    } on HorsLigneException {
      if (mounted) setState(() => _suggestions = []);
    }
  }

  Future<void> _choisirDate() async {
    final jour = await showDatePicker(
      context: context,
      initialDate: _dateLimite,
      firstDate: DateTime.now(),
      lastDate: DateTime.now().add(const Duration(days: 30)),
    );
    if (jour == null || !mounted) return;
    final heure = await showTimePicker(context: context, initialTime: TimeOfDay.fromDateTime(_dateLimite));
    if (!mounted) return;
    setState(() => _dateLimite = jour.copyWith(hour: heure?.hour ?? 18, minute: heure?.minute ?? 0));
  }

  Future<void> _lancer() async {
    final nom = _produit.text.trim();
    if (nom.isEmpty || _grossisteId == null) return;
    final api = context.read<ApiClient>();
    final session = context.read<Session>();
    setState(() => _occupe = true);
    try {
      // Produit choisi dans les suggestions, sinon trouvé ou ajouté au catalogue commun.
      final produit = _produitChoisi ??
          await api.post('/produits', {'nom': nom, 'categorie': session.profil?['categoriePrincipale']})
              as Map<String, dynamic>;
      await api.post('/commandes', {
        'id': const Uuid().v4(),
        'produitId': produit['id'],
        'grossisteId': _grossisteId,
        'dateLimite': _dateLimite.toUtc().toIso8601String(),
        'quantite': _quantite,
      });
      if (!mounted) return;
      annoncer(context, texte(session.langue, 'commande_lancee'));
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
    _produit.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final grossistes = _grossistes;
    Widget etiquette(String cle) => Padding(
          padding: const EdgeInsets.only(top: 18, bottom: 8),
          child: Text(context.t(cle), style: const TextStyle(fontSize: 16, color: Couleurs.gris)),
        );

    return Scaffold(
      appBar: AppBar(title: Text(context.t('nouvelle_commande'))),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(20, 18, 20, 20),
          children: [
            etiquette('produit'),
            TextField(
              controller: _produit,
              textCapitalization: TextCapitalization.sentences,
              style: const TextStyle(fontSize: 20),
              decoration: InputDecoration(hintText: context.t('nom_produit')),
              onChanged: _chercherProduit,
            ),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final p in _suggestions)
                  ChoiceChip(
                    label: Text(p['nom'] as String, style: const TextStyle(fontSize: 16)),
                    selected: _produitChoisi?['id'] == p['id'],
                    onSelected: (_) => setState(() {
                      _produitChoisi = p;
                      _produit.text = p['nom'] as String;
                      _suggestions = [p];
                    }),
                  ),
              ],
            ),
            etiquette('grossiste'),
            if (grossistes == null)
              const LinearProgressIndicator()
            else if (grossistes.isEmpty)
              Text(context.t('aucun_grossiste'), style: const TextStyle(fontSize: 17))
            else
              DropdownButtonFormField<String>(
                initialValue: _grossisteId,
                isExpanded: true,
                hint: Text(context.t('choisir_grossiste'), style: const TextStyle(fontSize: 18)),
                items: [
                  for (final g in grossistes)
                    DropdownMenuItem(
                      value: g['id'] as String,
                      child: Text('${g['nom']} · ${g['emplacement'] ?? ''}', style: const TextStyle(fontSize: 18)),
                    ),
                ],
                onChanged: (v) => setState(() => _grossisteId = v),
              ),
            etiquette('date_limite'),
            OutlinedButton.icon(
              onPressed: _choisirDate,
              icon: const Icone(Ic.eventOutlined),
              label: Text(_date(_dateLimite.toIso8601String())),
            ),
            etiquette('ma_quantite'),
            Compteur(valeur: _quantite, onChange: (v) => setState(() => _quantite = v)),
            const SizedBox(height: 28),
            FilledButton(
              onPressed: _occupe || _grossisteId == null ? null : _lancer,
              child: Text(context.t('lancer')),
            ),
            const SizedBox(height: 8),
            Text(context.t('paiement_hors_pata'), style: const TextStyle(fontSize: 15, color: Couleurs.gris)),
          ],
        ),
      ),
    );
  }
}

/// Grand compteur « − 3 + » pour une quantité.
class Compteur extends StatelessWidget {
  const Compteur({super.key, required this.valeur, required this.onChange, this.minimum = 1});
  final int valeur;
  final int minimum;
  final ValueChanged<int> onChange;

  @override
  Widget build(BuildContext context) {
    Widget bouton(Ico icone, int nouvelle, String libelle) => SizedBox(
          width: 64,
          height: 64,
          child: OutlinedButton(
            style: OutlinedButton.styleFrom(padding: EdgeInsets.zero, minimumSize: const Size(64, 64)),
            onPressed: nouvelle >= minimum ? () => onChange(nouvelle) : null,
            child: Icone(icone, size: 30, semanticLabel: libelle),
          ),
        );
    return Row(
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        bouton(Ic.remove, valeur - 1, '−1'),
        SizedBox(
          width: 100,
          child: Text('$valeur', textAlign: TextAlign.center, style: const TextStyle(fontSize: 32, fontWeight: FontWeight.w700)),
        ),
        bouton(Ic.add, valeur + 1, '+1'),
      ],
    );
  }
}
