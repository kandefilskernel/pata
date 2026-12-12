import 'dart:async';
import 'dart:convert';

import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:flutter/foundation.dart';
import 'package:sqflite/sqflite.dart';

import '../api/api_client.dart';
import 'coffre_likelemba.dart';

/// Types d'opérations mises en file d'attente.
class TypeEnvoi {
  static const stock = 'stock';
  static const demande = 'demande';
  static const photoDemande = 'photo_demande';
  static const photoStock = 'photo_stock';
  static const profil = 'profil';
  // Étape 2 : répondre et envoyer un client doivent marcher même sans réseau.
  static const reponse = 'reponse';
  static const recommandation = 'recommandation';
  // Carnet de crédit client : noté à l'étal, même sans réseau.
  static const credit = 'credit';
  static const paiementCredit = 'paiement_credit';
  static const caisse = 'caisse';
  // Likelemba : la déclaration attend dans le coffre chiffré, la file ne garde que son id.
  static const paiementLikelemba = 'paiement_likelemba';
  static const confirmationLikelemba = 'confirmation_likelemba';
}

/// File d'envoi hors-ligne (architecture, section 4) :
/// chaque changement est d'abord écrit sur le téléphone, puis envoyé dans l'ordre
/// quand le réseau est là. Le serveur accepte qu'une opération arrive deux fois.
class Synchro extends ChangeNotifier {
  Synchro(this._db, this._api) {
    _abonnement = Connectivity().onConnectivityChanged.listen((etats) {
      if (!etats.contains(ConnectivityResult.none)) envoyer();
    });
    _minuterie = Timer.periodic(const Duration(minutes: 1), (_) => envoyer());
    _compter();
  }

  final Database _db;
  final ApiClient _api;
  late final StreamSubscription<List<ConnectivityResult>> _abonnement;
  late final Timer _minuterie;
  bool _enCours = false;
  int enAttente = 0;

  /// Vrai s'il reste des changements de stock (état ou photo) pas encore envoyés.
  Future<bool> stockEnAttente() async {
    final lignes = await _db.query(
      'file_envoi',
      where: 'type IN (?, ?)',
      whereArgs: [TypeEnvoi.stock, TypeEnvoi.photoStock],
      limit: 1,
    );
    return lignes.isNotEmpty;
  }

  Future<void> ajouter(String type, Map<String, Object?> donnees, {Uint8List? octets}) async {
    await _db.insert('file_envoi', {
      'type': type,
      'donnees': jsonEncode(donnees),
      'octets': octets,
      'cree_le': DateTime.now().toUtc().toIso8601String(),
    });
    await _compter();
    unawaited(envoyer());
  }

  /// Envoie la file dans l'ordre ; s'arrête au premier problème de réseau.
  /// Si un envoi est déjà en cours, attend qu'il finisse (un écran peut alors relire le serveur à jour).
  Future<void> envoyer() {
    if (_api.jeton == null) return Future.value();
    return _envoi ??= _envoyerFile().whenComplete(() => _envoi = null);
  }

  Future<void>? _envoi;

  Future<void> _envoyerFile() async {
    if (_enCours) return;
    _enCours = true;
    try {
      for (;;) {
        // Session tombée en cours de route : on garde le reste pour après la reconnexion.
        if (_api.jeton == null) break;
        final lignes = await _db.query('file_envoi', orderBy: 'id', limit: 1);
        if (lignes.isEmpty) break;
        final ligne = lignes.first;
        try {
          await _executer(
            ligne['type'] as String,
            jsonDecode(ligne['donnees'] as String) as Map<String, dynamic>,
            ligne['octets'] as Uint8List?,
          );
        } on HorsLigneException {
          break;
        } on ApiException catch (e) {
          // Refus définitif (produit inconnu, réseau désactivé…) : on l'abandonne
          // pour ne pas bloquer le reste de la file.
          if (!e.definitive) break;
          debugPrint('Envoi abandonné (${ligne['type']}) : $e');
        }
        await _db.delete('file_envoi', where: 'id = ?', whereArgs: [ligne['id']]);
        await _compter();
      }
    } finally {
      _enCours = false;
    }
  }

  Future<void> vider() async {
    await _db.delete('file_envoi');
    await _compter();
  }

  Future<void> _executer(String type, Map<String, dynamic> d, Uint8List? octets) async {
    switch (type) {
      case TypeEnvoi.stock:
        await _api.put('/moi/stock/${d['produitId']}', {'etat': d['etat'], 'misAJourLe': d['misAJourLe']});
      case TypeEnvoi.demande:
        await _api.post('/demandes', {
          'id': d['id'],
          if (d['produitId'] != null) 'produitId': d['produitId'], // sinon : demande « photo seule »
          'diffuseeAuReseau': true,
          'avecPhoto': d['avecPhoto'] == true,
        });
      case TypeEnvoi.photoDemande:
        await _api.envoyerPhoto('/demandes/${d['demandeId']}/photo', octets!);
      case TypeEnvoi.photoStock:
        await _api.envoyerPhoto('/moi/stock/${d['produitId']}/photo', octets!);
      case TypeEnvoi.profil:
        await _api.patch('/moi', d);
      case TypeEnvoi.reponse:
        await _api.put('/demandes/${d['demandeId']}/reponse', {'disponible': d['disponible']});
      case TypeEnvoi.recommandation:
        await _api.post('/recommandations', d);
      case TypeEnvoi.credit:
        await _api.post('/credits', d);
      case TypeEnvoi.paiementCredit:
        await _api.post('/credits/${d['creditId']}/paiements', {'id': d['id'], 'montant': d['montant']});
      case TypeEnvoi.caisse:
        await _api.post('/caisse', d);
      case TypeEnvoi.paiementLikelemba:
        final declaration = await CoffreLikelemba.declaration(d['id'] as String);
        if (declaration == null) return; // effacée entre-temps
        final corps = Map<String, dynamic>.of(declaration)
          ..remove('likelembaId')
          ..remove('smsBrut')
          ..remove('erreur');
        try {
          await _api.post('/likelembas/${declaration['likelembaId']}/paiements', corps);
        } on ApiException catch (e) {
          if (e.definitive) await CoffreLikelemba.marquerRefusee(d['id'] as String, e.message);
          rethrow;
        }
        await CoffreLikelemba.oublierDeclaration(d['id'] as String);
      case TypeEnvoi.confirmationLikelemba:
        await _api.post('/likelembas/paiements/${d['paiementId']}/confirmation', {
          'recu': d['recu'],
          'motif': ?d['motif'],
        });
    }
  }

  Future<void> _compter() async {
    final total = Sqflite.firstIntValue(await _db.rawQuery('SELECT COUNT(*) FROM file_envoi')) ?? 0;
    if (total != enAttente) {
      enAttente = total;
      notifyListeners();
    }
  }

  @override
  void dispose() {
    _abonnement.cancel();
    _minuterie.cancel();
    super.dispose();
  }
}
