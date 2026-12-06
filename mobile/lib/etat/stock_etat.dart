import 'package:flutter/foundation.dart';
import 'package:sqflite/sqflite.dart';

import '../api/api_client.dart';
import '../donnees/synchro.dart';

/// Les trois états d'un produit (section 5.1).
enum EtatStock {
  jEnAi('j_en_ai'),
  peu('peu'),
  fini('fini');

  const EtatStock(this.code);
  final String code;

  static EtatStock depuis(String code) => values.firstWhere((e) => e.code == code, orElse: () => fini);
}

class ArticleStock {
  ArticleStock({
    required this.produitId,
    required this.nom,
    required this.etat,
    required this.misAJourLe,
    this.categorie,
    this.photo,
    this.photoOctets,
  });

  final String produitId;
  final String nom;
  final String? categorie;
  EtatStock etat;
  DateTime misAJourLe;

  /// Photo de l'article, vue par les collègues : chemin sur le serveur…
  String? photo;

  /// … ou photo prise sur le téléphone, pas encore envoyée (hors-ligne).
  Uint8List? photoOctets;

  /// Section 9.4 : plus d'une journée sans mise à jour.
  bool get peuFiable => DateTime.now().difference(misAJourLe) > const Duration(hours: 24);
}

/// « Mon stock » : lu et modifié sur le téléphone, envoyé au serveur par la file d'envoi.
class StockEtat extends ChangeNotifier {
  StockEtat(this._db, this._api, this._synchro);

  final Database _db;
  final ApiClient _api;
  final Synchro _synchro;

  List<ArticleStock> articles = [];
  DateTime? _derniereConfirmation;

  /// Le bandeau « Votre stock est-il à jour ? » s'affiche une fois par jour.
  bool get confirmationDuJour {
    final d = _derniereConfirmation;
    final maintenant = DateTime.now();
    return d != null && d.year == maintenant.year && d.month == maintenant.month && d.day == maintenant.day;
  }

  Future<void> charger() async {
    await _lireLocal();
    final confirmation = await _db.query('kv', where: 'cle = ?', whereArgs: ['confirmation_stock']);
    if (confirmation.isNotEmpty) _derniereConfirmation = DateTime.tryParse(confirmation.first['valeur'] as String);
    notifyListeners();
    await rafraichir();
  }

  /// Reprend le stock du serveur, sauf si des changements du téléphone attendent encore d'être envoyés.
  Future<void> rafraichir() async {
    if (await _synchro.stockEnAttente()) return;
    try {
      final lignes = await _api.get('/moi/stock') as List<dynamic>;
      await _db.transaction((txn) async {
        await txn.delete('stock');
        for (final l in lignes.cast<Map<String, dynamic>>()) {
          final produit = l['produit'] as Map<String, dynamic>;
          await txn.insert('stock', {
            'produit_id': produit['id'],
            'nom': produit['nom'],
            'categorie': produit['categorie'],
            'unite': produit['unite'],
            'etat': l['etat'],
            'mis_a_jour_le': l['misAJourLe'],
            'photo': l['photo'],
          });
        }
      });
      await _lireLocal();
      notifyListeners();
    } on HorsLigneException {
      // On garde ce que le téléphone connaît.
    } on ApiException {
      // Session tombée (401, la session s'en occupe) ou autre refus : on garde aussi ce que
      // le téléphone connaît, sans laisser l'erreur remonter jusqu'à l'écran.
    }
  }

  Future<void> changerEtat(ArticleStock article, EtatStock etat) async {
    final maintenant = DateTime.now().toUtc();
    article
      ..etat = etat
      ..misAJourLe = maintenant;
    notifyListeners();
    await _db.update('stock', {'etat': etat.code, 'mis_a_jour_le': maintenant.toIso8601String()},
        where: 'produit_id = ?', whereArgs: [article.produitId]);
    await _synchro.ajouter(TypeEnvoi.stock,
        {'produitId': article.produitId, 'etat': etat.code, 'misAJourLe': maintenant.toIso8601String()});
  }

  /// Photo de l'article : affichée tout de suite, envoyée par la file (même plus tard, hors-ligne).
  Future<void> changerPhoto(ArticleStock article, Uint8List octets) async {
    article.photoOctets = octets;
    notifyListeners();
    await _db.update('stock', {'photo_octets': octets}, where: 'produit_id = ?', whereArgs: [article.produitId]);
    await _synchro.ajouter(TypeEnvoi.photoStock, {'produitId': article.produitId}, octets: octets);
  }

  /// « + Ajouter un produit » : trouve ou crée le produit dans le catalogue commun (connexion nécessaire).
  Future<void> ajouterProduit(String nom, {String? categorie}) async {
    final produit = await _api.post('/produits', {'nom': nom.trim(), 'categorie': categorie}) as Map<String, dynamic>;
    final maintenant = DateTime.now().toUtc().toIso8601String();
    await _db.insert(
      'stock',
      {
        'produit_id': produit['id'],
        'nom': produit['nom'],
        'categorie': produit['categorie'],
        'unite': produit['unite'],
        'etat': EtatStock.jEnAi.code,
        'mis_a_jour_le': maintenant,
      },
      conflictAlgorithm: ConflictAlgorithm.replace,
    );
    await _synchro.ajouter(TypeEnvoi.stock,
        {'produitId': produit['id'], 'etat': EtatStock.jEnAi.code, 'misAJourLe': maintenant});
    await _lireLocal();
    notifyListeners();
  }

  /// « Oui, mon stock est à jour » : chaque produit est re-daté, il redevient fiable pour les collègues.
  Future<void> confirmerStock() async {
    for (final article in articles) {
      await changerEtat(article, article.etat);
    }
    _derniereConfirmation = DateTime.now();
    await _db.insert('kv', {'cle': 'confirmation_stock', 'valeur': _derniereConfirmation!.toIso8601String()},
        conflictAlgorithm: ConflictAlgorithm.replace);
    notifyListeners();
  }

  Future<void> _lireLocal() async {
    final lignes = await _db.query('stock', orderBy: 'nom COLLATE NOCASE');
    articles = [
      for (final l in lignes)
        ArticleStock(
          produitId: l['produit_id'] as String,
          nom: l['nom'] as String,
          categorie: l['categorie'] as String?,
          etat: EtatStock.depuis(l['etat'] as String),
          misAJourLe: DateTime.parse(l['mis_a_jour_le'] as String),
          photo: l['photo'] as String?,
          photoOctets: l['photo_octets'] as Uint8List?,
        ),
    ];
  }
}
