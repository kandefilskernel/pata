import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../api/api_client.dart';
import '../etat/session.dart';
import '../etat/stock_etat.dart';
import '../i18n/textes.dart';
import '../theme.dart';
import '../widgets/elements.dart';

/// Écran « Mon stock » : produits avec état coloré et texte, ajout de produit, rappel de mise à jour.
class MonStockEcran extends StatelessWidget {
  const MonStockEcran({super.key});

  @override
  Widget build(BuildContext context) {
    final stock = context.watch<StockEtat>();

    return Scaffold(
      appBar: AppBar(title: Text(context.t('mon_stock'))),
      body: SafeArea(
        child: Column(
          children: [
            Expanded(
              child: RefreshIndicator(
                onRefresh: stock.rafraichir,
                child: ListView(
                  padding: const EdgeInsets.fromLTRB(20, 4, 20, 20),
                  children: [
                    Text(
                      context.t(stock.articles.isEmpty ? 'stock_vide' : 'toucher_produit'),
                      style: const TextStyle(fontSize: 17, color: Couleurs.gris),
                    ),
                    const SizedBox(height: 14),
                    for (final article in stock.articles) ...[
                      Carte(
                        onTap: () => _choisirEtat(context, article),
                        child: Row(
                          children: [
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(article.nom, style: const TextStyle(fontSize: 21, fontWeight: FontWeight.w700)),
                                  if (article.peuFiable)
                                    Text(context.t('peu_fiable'),
                                        style: const TextStyle(fontSize: 14, color: Couleurs.gris)),
                                ],
                              ),
                            ),
                            PastilleEtat(article.etat),
                          ],
                        ),
                      ),
                      const SizedBox(height: 12),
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
              child: FilledButton(
                onPressed: () => _ajouterProduit(context),
                child: Text(context.t('ajouter_produit')),
              ),
            ),
          ],
        ),
      ),
    );
  }

  /// Trois grands boutons, couleur et mot : J'en ai, Peu, Fini.
  Future<void> _choisirEtat(BuildContext context, ArticleStock article) async {
    final stock = context.read<StockEtat>();
    final etat = await showModalBottomSheet<EtatStock>(
      context: context,
      backgroundColor: Couleurs.creme,
      builder: (contexte) => SafeArea(
        child: Padding(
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
            ],
          ),
        ),
      ),
    );
    if (etat != null) await stock.changerEtat(article, etat);
  }

  Future<void> _ajouterProduit(BuildContext context) async {
    final api = context.read<ApiClient>();
    final session = context.read<Session>();
    final stock = context.read<StockEtat>();
    final champ = TextEditingController();
    var suggestions = <String>[];

    final confirme = await showDialog<bool>(
      context: context,
      builder: (contexte) => AlertDialog(
        backgroundColor: Couleurs.creme,
        title: Text(contexte.t('ajouter_produit').replaceFirst('+ ', '')),
        // Suggestions du catalogue commun sous le champ (pas par-dessus les boutons).
        content: StatefulBuilder(
          builder: (contexte, rafraichir) => Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              TextField(
                controller: champ,
                autofocus: true,
                textCapitalization: TextCapitalization.sentences,
                style: const TextStyle(fontSize: 20),
                decoration: InputDecoration(hintText: contexte.t('nom_produit')),
                onChanged: (saisie) async {
                  final q = saisie.trim();
                  if (q.length < 2) return rafraichir(() => suggestions = []);
                  try {
                    final produits = await api.get('/produits', {'q': q}) as List<dynamic>;
                    if (champ.text.trim() == q) {
                      rafraichir(() => suggestions = produits.map((p) => p['nom'] as String).take(4).toList());
                    }
                  } on HorsLigneException {
                    rafraichir(() => suggestions = []);
                  }
                },
              ),
              const SizedBox(height: 10),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  for (final s in suggestions)
                    ActionChip(
                      label: Text(s, style: const TextStyle(fontSize: 16)),
                      onPressed: () => rafraichir(() {
                        champ.text = s;
                        suggestions = [];
                      }),
                    ),
                ],
              ),
            ],
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(contexte, false), child: Text(contexte.t('annuler'))),
          FilledButton(
            style: FilledButton.styleFrom(minimumSize: const Size(120, 48)),
            onPressed: () => Navigator.pop(contexte, true),
            child: Text(contexte.t('ajouter')),
          ),
        ],
      ),
    );
    final nom = champ.text;
    champ.dispose();
    if (confirme != true || nom.trim().isEmpty) return;

    try {
      await stock.ajouterProduit(nom, categorie: session.profil?['categoriePrincipale'] as String?);
    } on HorsLigneException {
      if (context.mounted) annoncer(context, texte(session.langue, 'ajout_en_ligne'));
    } on ApiException catch (e) {
      if (context.mounted) annoncer(context, e.message);
    }
  }
}
