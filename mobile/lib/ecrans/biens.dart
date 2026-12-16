import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../api/api_client.dart';
import '../etat/session.dart';
import '../i18n/textes.dart';
import '../theme.dart';
import '../widgets/elements.dart';
import '../widgets/icones.dart';
import '../widgets/voix.dart';
import 'carnet.dart' show argent;
import 'likelemba.dart' show questionOuiNon;
import 'logement.dart';

/// Ce que contient une annonce : maison à louer, maison à vendre ou terrain à vendre.
const _types = ['location', 'vente_maison', 'vente_terrain'];

Ico _iconeType(String type) => type == 'vente_terrain' ? Ic.terrain : Ic.maison;

/// « 100 $ par mois » pour une location, « 5 000 $ » pour une vente.
String prixDit(BuildContext context, Map<String, dynamic> b) {
  final prix = argent(b['prix'] as int, b['devise'] as String?);
  return b['type'] == 'location' ? context.t('prix_par_mois', {'prix': prix}) : prix;
}

/// Ce que dit la voix pour une annonce : type, quartier, prix, chambres, garantie, commission.
String annonceParlee(BuildContext context, Map<String, dynamic> b) {
  final prix = argentParle(b['prix'] as int, b['devise'] as String?);
  return [
    context.t('type_${b['type']}'),
    b['quartier'] as String? ?? '',
    b['type'] == 'location' ? context.t('prix_par_mois', {'prix': prix}) : prix,
    if (b['chambres'] != null) chambresDit(context, b['chambres'] as int),
    if (b['garantieMois'] != null) context.t('garantie_mois', {'n': b['garantieMois'] as Object}),
    if ((b['commission'] as String?)?.isNotEmpty ?? false) '${context.t('commission')} ${b['commission']}',
  ].join('. ');
}

/// Les lignes sous le prix : chambres, garantie, commission.
List<String> detailsBien(BuildContext context, Map<String, dynamic> b) => [
  if (b['chambres'] != null) chambresDit(context, b['chambres'] as int),
  if (b['garantieMois'] != null) context.t('garantie_mois', {'n': b['garantieMois'] as Object}),
  if ((b['commission'] as String?)?.isNotEmpty ?? false) '${context.t('commission')} : ${b['commission']}',
];

/// « 1 chambre », « 3 chambres ».
String chambresDit(BuildContext context, int n) => n == 1 ? context.t('une_chambre') : context.t('n_chambres', {'n': n});

class CarteBien extends StatelessWidget {
  const CarteBien({super.key, required this.bien, this.pied});
  final Map<String, dynamic> bien;
  final Widget? pied;

  @override
  Widget build(BuildContext context) {
    final details = detailsBien(context, bien);
    final description = (bien['description'] as String?) ?? '';
    return Carte(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              PhotoArticle(chemin: bien['photo'] as String?, taille: 84, signalable: false),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Icone(_iconeType(bien['type'] as String), size: 22, color: Couleurs.bleu),
                        const SizedBox(width: 6),
                        Expanded(
                          child: Text(
                            context.t('type_${bien['type']}'),
                            style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: Couleurs.bleu),
                          ),
                        ),
                      ],
                    ),
                    Text(
                      bien['quartier'] as String? ?? '',
                      style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700),
                    ),
                    Text(
                      prixDit(context, bien),
                      style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: Couleurs.vertFonce),
                    ),
                  ],
                ),
              ),
            ],
          ),
          for (final d in details) Text(d, style: const TextStyle(fontSize: 16)),
          if (description.isNotEmpty) Text(description, style: const TextStyle(fontSize: 15, color: Couleurs.gris)),
          if (pied != null) ...[const SizedBox(height: 10), pied!],
        ],
      ),
    );
  }
}

/// « Maisons et terrains » : tout le réseau de ma ville cherche, puis appelle le commissionnaire.
class BiensEcran extends StatefulWidget {
  const BiensEcran({super.key});

  @override
  State<BiensEcran> createState() => _BiensEcranState();
}

class _BiensEcranState extends State<BiensEcran> {
  String? _type; // null = tous
  final _quartier = TextEditingController();
  final _prixMax = TextEditingController();
  late Future<List<Map<String, dynamic>>> _biens = _charger();

  @override
  void dispose() {
    _quartier.dispose();
    _prixMax.dispose();
    super.dispose();
  }

  Future<List<Map<String, dynamic>>> _charger() async {
    final prix = int.tryParse(_prixMax.text.trim());
    final liste =
        await context.read<ApiClient>().get('/biens', {
              'type': ?_type,
              if (_quartier.text.trim().isNotEmpty) 'quartier': _quartier.text.trim(),
              if (prix != null && prix > 0) 'prixMax': '$prix',
            })
            as List<dynamic>;
    return liste.cast<Map<String, dynamic>>();
  }

  void _chercher() => setState(() => _biens = _charger());

  @override
  Widget build(BuildContext context) {
    final session = context.watch<Session>();
    return Scaffold(
      appBar: AppBar(title: Text(context.t('maisons_terrains')), actions: const [EcouterEcran('aide_biens')]),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(20, 14, 20, 20),
          children: [
            GrosBouton(
              couleur: Couleurs.marque,
              icone: Ic.add,
              texte: context.t('publier_maison'),
              onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const MesAnnoncesEcran())),
            ),
            const SizedBox(height: 14),
            GrosBouton(
              couleur: Couleurs.orange,
              couleurTexte: Couleurs.texte,
              icone: Ic.search,
              texte: context.t('je_cherche_maison'),
              onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const CherchePourMaisonEcran())),
            ),
            if (session.metier == 'commissionnaire') ...[
              const SizedBox(height: 14),
              GrosBouton(
                couleur: Couleurs.bleu,
                icone: Ic.campaignOutlined,
                texte: context.t('demandes_logement'),
                onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const DemandesLogementEcran())),
              ),
            ],
            const SizedBox(height: 14),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                ChoiceChip(
                  label: Text(context.t('tous'), style: const TextStyle(fontSize: 16)),
                  selected: _type == null,
                  onSelected: (_) {
                    _type = null;
                    _chercher();
                  },
                ),
                for (final t in _types)
                  ChoiceChip(
                    avatar: Icone(_iconeType(t), size: 20),
                    label: Text(context.t('type_$t'), style: const TextStyle(fontSize: 16)),
                    selected: _type == t,
                    onSelected: (_) {
                      _type = t;
                      _chercher();
                    },
                  ),
              ],
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  flex: 3,
                  child: TextField(
                    controller: _quartier,
                    textInputAction: TextInputAction.search,
                    onSubmitted: (_) => _chercher(),
                    decoration: InputDecoration(hintText: context.t('quartier')),
                    style: const TextStyle(fontSize: 18),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  flex: 2,
                  child: TextField(
                    controller: _prixMax,
                    keyboardType: TextInputType.number,
                    inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                    textInputAction: TextInputAction.search,
                    onSubmitted: (_) => _chercher(),
                    decoration: InputDecoration(hintText: context.t('prix_max_dollars')),
                    style: const TextStyle(fontSize: 18),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 10),
            OutlinedButton.icon(
              onPressed: _chercher,
              icon: const Icone(Ic.search),
              label: Text(context.t('chercher')),
            ),
            const SizedBox(height: 14),
            FutureBuilder(
              future: _biens,
              builder: (context, instantane) {
                if (instantane.hasError) {
                  return Text(
                    context.t(instantane.error is HorsLigneException ? 'hors_ligne' : 'erreur'),
                    style: const TextStyle(fontSize: 18, color: Couleurs.gris),
                  );
                }
                final biens = instantane.data;
                if (biens == null) return const Center(child: CircularProgressIndicator());
                if (biens.isEmpty) return Text(context.t('aucun_bien'), style: const TextStyle(fontSize: 17));
                return Column(
                  children: [
                    for (final b in biens) ...[
                      CarteBien(
                        bien: b,
                        pied: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Text(
                              (b['auteur'] as Map<String, dynamic>)['nom'] as String? ?? '',
                              style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
                            ),
                            LigneReputation(b['auteur'] as Map<String, dynamic>),
                            const SizedBox(height: 8),
                            BoutonsContact.pour(b['auteur'] as Map<String, dynamic>),
                            Align(alignment: Alignment.centerLeft, child: BoutonEcouter(annonceParlee(context, b), taille: 44)),
                          ],
                        ),
                      ),
                      const SizedBox(height: 12),
                    ],
                  ],
                );
              },
            ),
          ],
        ),
      ),
    );
  }
}

/// « Mes annonces » : ce que j'ai publié ; je marque « loué » ou « vendu », ou je retire.
class MesAnnoncesEcran extends StatefulWidget {
  const MesAnnoncesEcran({super.key});

  @override
  State<MesAnnoncesEcran> createState() => _MesAnnoncesEcranState();
}

class _MesAnnoncesEcranState extends State<MesAnnoncesEcran> {
  late Future<List<Map<String, dynamic>>> _biens = _charger();

  Future<List<Map<String, dynamic>>> _charger() async =>
      (await context.read<ApiClient>().get('/biens/miens') as List<dynamic>).cast<Map<String, dynamic>>();

  void _recharger() => setState(() => _biens = _charger());

  Future<void> _agir(Future<void> Function() action) async {
    try {
      await action();
      _recharger();
    } on HorsLigneException {
      if (mounted) annoncer(context, context.tHorsBuild('hors_ligne'));
    } on ApiException catch (e) {
      if (mounted) annoncer(context, e.message.isNotEmpty ? e.message : context.tHorsBuild('erreur'));
    }
  }

  Future<void> _publier() async {
    final publie = await Navigator.of(context).push<bool>(MaterialPageRoute(builder: (_) => const PublierBienEcran()));
    if (publie == true) _recharger();
  }

  Future<void> _retirer(Map<String, dynamic> b) async {
    if (!await questionOuiNon(context, context.tHorsBuild('retirer_annonce_question'), ouiCouleur: Couleurs.rouge)) return;
    if (!mounted) return;
    await _agir(() async {
      await context.read<ApiClient>().delete('/biens/${b['id']}');
    });
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(context.t('mes_annonces')), actions: const [EcouterEcran('aide_mes_annonces')]),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(20, 14, 20, 20),
          children: [
            GrosBouton(couleur: Couleurs.marque, icone: Ic.add, texte: context.t('publier_annonce'), onTap: _publier),
            const SizedBox(height: 14),
            FutureBuilder(
              future: _biens,
              builder: (context, instantane) {
                if (instantane.hasError) {
                  return Text(
                    context.t(instantane.error is HorsLigneException ? 'hors_ligne' : 'erreur'),
                    style: const TextStyle(fontSize: 18, color: Couleurs.gris),
                  );
                }
                final biens = instantane.data;
                if (biens == null) return const Center(child: CircularProgressIndicator());
                if (biens.isEmpty) return Text(context.t('aucune_annonce'), style: const TextStyle(fontSize: 17));
                return Column(
                  children: [
                    for (final b in biens) ...[
                      CarteBien(
                        bien: b,
                        pied: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Row(
                              children: [
                                _PastilleStatut(b['statut'] as String),
                                const Spacer(),
                                BoutonEcouter(annonceParlee(context, b), taille: 44),
                              ],
                            ),
                            const SizedBox(height: 8),
                            Row(
                              children: [
                                Expanded(
                                  child: b['statut'] == 'disponible'
                                      ? FilledButton(
                                          onPressed: () => _agir(() async {
                                            await context.read<ApiClient>().patch('/biens/${b['id']}', {
                                              'statut': b['type'] == 'location' ? 'loue' : 'vendu',
                                            });
                                          }),
                                          child: Text(context.t(b['type'] == 'location' ? 'marquer_loue' : 'marquer_vendu')),
                                        )
                                      : OutlinedButton(
                                          onPressed: () => _agir(() async {
                                            await context.read<ApiClient>().patch('/biens/${b['id']}', {
                                              'statut': 'disponible',
                                            });
                                          }),
                                          child: Text(context.t('remettre_disponible')),
                                        ),
                                ),
                                const SizedBox(width: 10),
                                OutlinedButton(
                                  style: OutlinedButton.styleFrom(minimumSize: const Size(56, 50)),
                                  onPressed: () => _retirer(b),
                                  child: const Icone(Ic.close, color: Couleurs.rouge),
                                ),
                              ],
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
          ],
        ),
      ),
    );
  }
}

/// Pastille de couleur avec son mot : vert « Disponible », gris « Loué » ou « Vendu ».
class _PastilleStatut extends StatelessWidget {
  const _PastilleStatut(this.statut);
  final String statut;

  @override
  Widget build(BuildContext context) {
    final couleur = statut == 'disponible' ? Couleurs.vert : Couleurs.gris;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
      decoration: BoxDecoration(color: couleur.withValues(alpha: 0.13), borderRadius: BorderRadius.circular(20)),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(width: 14, height: 14, decoration: BoxDecoration(color: couleur, shape: BoxShape.circle)),
          const SizedBox(width: 8),
          Text(
            context.t('statut_$statut'),
            style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: Color.lerp(couleur, Colors.black, 0.25)),
          ),
        ],
      ),
    );
  }
}

/// Publier une maison à louer (commissionnaire) ou une maison ou un terrain à vendre (vendeur de terrains).
class PublierBienEcran extends StatefulWidget {
  const PublierBienEcran({super.key});

  @override
  State<PublierBienEcran> createState() => _PublierBienEcranState();
}

class _PublierBienEcranState extends State<PublierBienEcran> {
  final _formulaire = GlobalKey<FormState>();
  String _type = 'location';
  String _devise = 'USD';
  final _quartier = TextEditingController();
  final _prix = TextEditingController();
  final _chambres = TextEditingController();
  final _garantie = TextEditingController();
  final _commission = TextEditingController();
  final _description = TextEditingController();
  Uint8List? _photo;
  bool _occupe = false;

  @override
  void dispose() {
    for (final c in [_quartier, _prix, _chambres, _garantie, _commission, _description]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _prendrePhoto() async {
    final image = await ImagePicker().pickImage(source: ImageSource.camera, maxWidth: 1024, imageQuality: 60);
    if (image == null) return;
    final octets = await image.readAsBytes();
    if (mounted) setState(() => _photo = octets);
  }

  int? _nombre(TextEditingController c) => int.tryParse(c.text.trim());

  Future<void> _publier() async {
    if (!_formulaire.currentState!.validate()) return;
    final api = context.read<ApiClient>();
    final session = context.read<Session>();
    final langue = session.langue;
    // Sans ville (ni marché), le serveur refuse : on le dit tout de suite, dans la langue de la personne.
    final sansVille = (session.profil?['ville'] as String?)?.trim().isEmpty ?? true;
    if (sansVille && session.profil?['marcheId'] == null) {
      annoncer(context, texte(langue, 'ville_manquante'));
      return;
    }
    setState(() => _occupe = true);
    try {
      final bien =
          await api.post('/biens', {
                'type': _type,
                'quartier': _quartier.text.trim(),
                'prix': _nombre(_prix),
                'devise': _devise,
                if (_type != 'vente_terrain') 'chambres': _nombre(_chambres),
                if (_type == 'location') 'garantieMois': _nombre(_garantie),
                'commission': _commission.text.trim(),
                'description': _description.text.trim(),
              })
              as Map<String, dynamic>;
      if (_photo != null) {
        await api.envoyerPhoto('/biens/${bien['id']}/photo', _photo!);
      }
      if (mounted) Navigator.of(context).pop(true);
    } on HorsLigneException {
      if (mounted) annoncer(context, texte(langue, 'hors_ligne'));
    } on ApiException catch (e) {
      if (mounted) annoncer(context, e.message.isNotEmpty ? e.message : texte(langue, 'erreur'));
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  Widget _etiquette(String texte) => Padding(
    padding: const EdgeInsets.only(top: 18, bottom: 8),
    child: Text(texte, style: const TextStyle(fontSize: 16, color: Couleurs.gris)),
  );

  @override
  Widget build(BuildContext context) {
    const types = ['location', 'vente_maison', 'vente_terrain'];
    String? requis(String? v) => (v == null || v.trim().isEmpty) ? context.tHorsBuild('champ_requis') : null;
    String? nombreRequis(String? v) => (int.tryParse((v ?? '').trim()) ?? 0) <= 0 ? context.tHorsBuild('champ_requis') : null;

    return Scaffold(
      appBar: AppBar(title: Text(context.t('publier_annonce')), actions: const [EcouterEcran('aide_publier')]),
      body: SafeArea(
        child: Form(
          key: _formulaire,
          child: ListView(
            padding: const EdgeInsets.fromLTRB(20, 4, 20, 24),
            children: [
              if (types.length > 1) ...[
                _etiquette(context.t('type_annonce')),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    for (final t in types)
                      ChoiceChip(
                        avatar: Icone(_iconeType(t), size: 20),
                        label: Text(context.t('type_$t'), style: const TextStyle(fontSize: 17)),
                        selected: _type == t,
                        onSelected: (_) => setState(() => _type = t),
                      ),
                  ],
                ),
              ],
              _etiquette(context.t('quartier')),
              TextFormField(
                controller: _quartier,
                textCapitalization: TextCapitalization.words,
                decoration: InputDecoration(hintText: context.t('ex_quartier_bien')),
                style: const TextStyle(fontSize: 20),
                validator: requis,
              ),
              _etiquette(context.t(_type == 'location' ? 'loyer_par_mois' : 'prix_vente')),
              Row(
                children: [
                  Expanded(
                    child: TextFormField(
                      controller: _prix,
                      keyboardType: TextInputType.number,
                      inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                      style: const TextStyle(fontSize: 20),
                      validator: nombreRequis,
                    ),
                  ),
                  const SizedBox(width: 10),
                  for (final d in ['USD', 'CDF']) ...[
                    ChoiceChip(
                      label: Text(d == 'USD' ? r'$' : 'FC', style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700)),
                      selected: _devise == d,
                      onSelected: (_) => setState(() => _devise = d),
                    ),
                    const SizedBox(width: 6),
                  ],
                ],
              ),
              if (_type != 'vente_terrain') ...[
                _etiquette(context.t('chambres')),
                TextFormField(
                  controller: _chambres,
                  keyboardType: TextInputType.number,
                  inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                  style: const TextStyle(fontSize: 20),
                ),
              ],
              if (_type == 'location') ...[
                _etiquette(context.t('garantie_mois_champ')),
                TextFormField(
                  controller: _garantie,
                  keyboardType: TextInputType.number,
                  inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                  style: const TextStyle(fontSize: 20),
                ),
                _etiquette(context.t('commission_champ')),
                TextFormField(
                  controller: _commission,
                  decoration: InputDecoration(hintText: context.t('ex_commission')),
                  style: const TextStyle(fontSize: 20),
                ),
              ],
              _etiquette(context.t('description_facultative')),
              TextFormField(
                controller: _description,
                maxLines: 2,
                maxLength: 300,
                textCapitalization: TextCapitalization.sentences,
                style: const TextStyle(fontSize: 18),
              ),
              Row(
                children: [
                  ClipRRect(
                    borderRadius: BorderRadius.circular(14),
                    child: SizedBox(
                      width: 72,
                      height: 72,
                      child: _photo != null
                          ? Image.memory(_photo!, fit: BoxFit.cover)
                          : const ColoredBox(
                              color: Color(0xFFF1E7D3),
                              child: Icone(Ic.photoCameraOutlined, color: Couleurs.gris),
                            ),
                    ),
                  ),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Text(context.t('photo_bien'), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                  ),
                  OutlinedButton(
                    style: OutlinedButton.styleFrom(minimumSize: const Size(0, 48)),
                    onPressed: _occupe ? null : _prendrePhoto,
                    child: const Icone(Ic.photoCameraOutlined),
                  ),
                ],
              ),
              const SizedBox(height: 22),
              FilledButton(
                onPressed: _occupe ? null : _publier,
                child: _occupe
                    ? const SizedBox(
                        width: 24,
                        height: 24,
                        child: CircularProgressIndicator(strokeWidth: 3, color: Colors.white),
                      )
                    : Text(context.t('publier')),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
