import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../api/api_client.dart';
import '../etat/session.dart';
import '../etat/stock_etat.dart';
import '../i18n/textes.dart';
import '../theme.dart';
import '../widgets/elements.dart';
import '../widgets/voix.dart';
import '../widgets/icone_categorie.dart';
import '../widgets/icones.dart';

/// Écran « Mon stock » : produits avec état coloré et texte, ajout de produit, rappel de mise à jour.
class MonStockEcran extends StatelessWidget {
  const MonStockEcran({super.key});

  @override
  Widget build(BuildContext context) {
    final stock = context.watch<StockEtat>();

    return Scaffold(
      appBar: AppBar(title: Text(context.t('mon_stock')), actions: const [EcouterEcran('aide_mon_stock')]),
      body: SafeArea(
        child: Column(
          children: [
            Expanded(
              child: RefreshIndicator(
                onRefresh: stock.rafraichir,
                child: ListView(
                  padding: const EdgeInsets.fromLTRB(20, 18, 20, 20),
                  children: [
                    Text(
                      context.t(stock.articles.isEmpty ? 'stock_vide' : 'toucher_produit'),
                      style: const TextStyle(fontSize: 17, color: Couleurs.gris),
                    ),
                    const SizedBox(height: 14),
                    for (final groupe in _parCategorie(stock.articles)) ...[
                      // Un seul groupe : pas de titre, la liste reste comme avant.
                      if (_parCategorie(stock.articles).length > 1)
                        TitreSection(groupe.$1 ?? context.t('autres_articles'), icone: iconeCategorie(groupe.$1)),
                      for (final article in groupe.$2) ...[
                        Carte(
                          onTap: () => _choisirEtat(context, article),
                          child: Row(
                            children: [
                              PhotoArticle(
                                chemin: article.photo,
                                octets: article.photoOctets,
                                taille: 56,
                                signalable: false,
                              ),
                              const SizedBox(width: 12),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      article.nom,
                                      style: const TextStyle(fontSize: 21, fontWeight: FontWeight.w700),
                                    ),
                                    if (article.peuFiable)
                                      Text(
                                        context.t('peu_fiable'),
                                        style: const TextStyle(fontSize: 14, color: Couleurs.gris),
                                      ),
                                  ],
                                ),
                              ),
                              PastilleEtat(article.etat),
                            ],
                          ),
                        ),
                        const SizedBox(height: 12),
                      ],
                    ],
                    if (stock.articles.isNotEmpty && !stock.confirmationDuJour)
                      Carte(
                        couleur: Couleurs.orangeClair,
                        bordure: Couleurs.orange,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Text(context.t('stock_a_jour'), style: const TextStyle(fontSize: 17)),
                            const SizedBox(height: 12),
                            FilledButton(onPressed: stock.confirmerStock, child: Text(context.t('confirmer_stock'))),
                          ],
                        ),
                      ),
                  ],
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
              child: FilledButton(onPressed: () => _ajouterProduit(context), child: Text(context.t('ajouter_produit'))),
            ),
          ],
        ),
      ),
    );
  }

  /// Articles groupés par catégorie (ordre alphabétique, « sans catégorie » à la fin) ; la liste
  /// d'entrée est déjà triée par nom.
  List<(String?, List<ArticleStock>)> _parCategorie(List<ArticleStock> articles) {
    final groupes = <String?, List<ArticleStock>>{};
    for (final a in articles) {
      final c = a.categorie?.trim();
      (groupes[c == null || c.isEmpty ? null : c] ??= []).add(a);
    }
    final noms = groupes.keys.whereType<String>().toList()..sort((a, b) => a.toLowerCase().compareTo(b.toLowerCase()));
    return [for (final n in noms) (n, groupes[n]!), if (groupes.containsKey(null)) (null, groupes[null]!)];
  }

  /// Trois grands boutons, couleur et mot : J'en ai, Peu, Fini.
  Future<void> _choisirEtat(BuildContext context, ArticleStock article) async {
    final stock = context.read<StockEtat>();
    final etat = await showModalBottomSheet<EtatStock>(
      context: context,
      backgroundColor: Couleurs.creme,
      // Trois états et le bouton photo : sur un petit téléphone, la fenêtre monte plus haut et défile.
      isScrollControlled: true,
      builder: (contexte) => SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(article.nom, style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w700)),
              const SizedBox(height: 16),
              for (final etat in EtatStock.values) ...[
                FilledButton(
                  style: FilledButton.styleFrom(
                    backgroundColor: couleurEtat(etat),
                    foregroundColor: etat == EtatStock.peu ? Couleurs.texte : Colors.white,
                    minimumSize: const Size.fromHeight(64),
                  ),
                  onPressed: () => Navigator.pop(contexte, etat),
                  child: Text(contexte.t(cleEtat(etat)), style: const TextStyle(fontSize: 22)),
                ),
                const SizedBox(height: 12),
              ],
              // Photo de l'article : les collègues la voient quand un client cherche ce produit.
              OutlinedButton.icon(
                style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(64)),
                onPressed: () {
                  Navigator.pop(contexte);
                  _photographier(context, article);
                },
                icon: const Icone(Ic.photoCameraOutlined, size: 30),
                label: Text(
                  contexte.t(article.photo == null && article.photoOctets == null ? 'changer_photo' : 'reprendre'),
                  style: const TextStyle(fontSize: 20),
                ),
              ),
            ],
          ),
        ),
      ),
    );
    if (etat != null) await stock.changerEtat(article, etat);
  }

  Future<void> _photographier(BuildContext context, ArticleStock article) async {
    final stock = context.read<StockEtat>();
    // Petite photo compressée : la data coûte cher (architecture, section 3).
    final image = await ImagePicker().pickImage(source: ImageSource.camera, maxWidth: 1024, imageQuality: 60);
    if (image == null) return;
    await stock.changerPhoto(article, await image.readAsBytes());
    if (context.mounted) annoncer(context, context.tHorsBuild('enregistre'));
  }

  Future<void> _ajouterProduit(BuildContext context) async {
    final api = context.read<ApiClient>();
    final session = context.read<Session>();
    final stock = context.read<StockEtat>();
    // Le champ appartient à _DialogueAjouterProduit (son propre State la crée et la détruit) :
    // l'animation de fermeture du dialogue continue de redessiner le TextField un instant après
    // que showDialog a rendu la main, et un contrôleur détruit ici même aurait fini par y replanter.
    final nom = await showDialog<String>(
      context: context,
      builder: (contexte) => _DialogueAjouterProduit(api: api),
    );
    if (nom == null || nom.trim().isEmpty) return;

    try {
      await stock.ajouterProduit(nom, categorie: session.profil?['categoriePrincipale'] as String?);
    } on HorsLigneException {
      if (context.mounted) annoncer(context, texte(session.langue, 'ajout_en_ligne'));
    } on ApiException catch (e) {
      if (context.mounted) annoncer(context, e.message);
    }
  }
}

/// Le contenu du dialogue « Ajouter un produit » : son propre contrôleur, pour que Flutter le
/// détruise lui-même au bon moment (plutôt qu'à la main, juste après la fermeture — trop tôt,
/// l'animation de sortie redessine encore le champ).
class _DialogueAjouterProduit extends StatefulWidget {
  const _DialogueAjouterProduit({required this.api});
  final ApiClient api;

  @override
  State<_DialogueAjouterProduit> createState() => _DialogueAjouterProduitState();
}

class _DialogueAjouterProduitState extends State<_DialogueAjouterProduit> {
  final _champ = TextEditingController();
  var _suggestions = <String>[];

  @override
  void dispose() {
    _champ.dispose();
    super.dispose();
  }

  Future<void> _chercher(String saisie) async {
    final q = saisie.trim();
    if (q.length < 2) return setState(() => _suggestions = []);
    try {
      final produits = await widget.api.get('/produits', {'q': q}) as List<dynamic>;
      if (mounted && _champ.text.trim() == q) {
        setState(() => _suggestions = produits.map((p) => p['nom'] as String).take(4).toList());
      }
    } on HorsLigneException {
      if (mounted) setState(() => _suggestions = []);
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      backgroundColor: Couleurs.creme,
      title: Text(context.t('ajouter_produit').replaceFirst('+ ', '')),
      // Suggestions du catalogue commun sous le champ (pas par-dessus les boutons).
      content: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          TextField(
            controller: _champ,
            autofocus: true,
            textCapitalization: TextCapitalization.sentences,
            style: const TextStyle(fontSize: 20),
            decoration: InputDecoration(hintText: context.t('nom_produit')),
            onChanged: _chercher,
          ),
          const SizedBox(height: 10),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final s in _suggestions)
                ActionChip(
                  label: Text(s, style: const TextStyle(fontSize: 16)),
                  onPressed: () => setState(() {
                    _champ.text = s;
                    _suggestions = [];
                  }),
                ),
            ],
          ),
        ],
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context), child: Text(context.t('annuler'))),
        FilledButton(
          style: FilledButton.styleFrom(minimumSize: const Size(120, 48)),
          onPressed: () => Navigator.pop(context, _champ.text),
          child: Text(context.t('ajouter')),
        ),
      ],
    );
  }
}
