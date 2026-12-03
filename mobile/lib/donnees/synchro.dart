import 'dart:async';
import 'dart:convert';

import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:flutter/foundation.dart';
import 'package:sqflite/sqflite.dart';

import '../api/api_client.dart';

/// Types d'opérations mises en file d'attente.
class TypeEnvoi {
  static const stock = 'stock';
  static const demande = 'demande';
  static const photoDemande = 'photo_demande';
  static const profil = 'profil';
  // Étape 2 : répondre et envoyer un client doivent marcher même sans réseau.
  static const reponse = 'reponse';
  static const recommandation = 'recommandation';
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

  /// Vrai s'il reste des changements de stock pas encore envoyés.
  Future<bool> stockEnAttente() async {
    final lignes = await _db.query('file_envoi', where: 'type = ?', whereArgs: [TypeEnvoi.stock], limit: 1);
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
  Future<void> envoyer() async {
    if (_enCours || _api.jeton == null) return;
    _enCours = true;
    try {
      for (;;) {
        final lignes = await _db.query('file_envoi', orderBy: 'id', limit: 1);
        if (lignes.isEmpty) break;
        final ligne = lignes.first;
        try {
          await _executer(ligne['type'] as String,
              jsonDecode(ligne['donnees'] as String) as Map<String, dynamic>, ligne['octets'] as Uint8List?);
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
        await _api.post('/demandes', {'id': d['id'], 'produitId': d['produitId'], 'diffuseeAuReseau': true});
      case TypeEnvoi.photoDemande:
        await _api.envoyerPhoto('/demandes/${d['demandeId']}/photo', octets!);
      case TypeEnvoi.profil:
        await _api.patch('/moi', d);
      case TypeEnvoi.reponse:
        await _api.put('/demandes/${d['demandeId']}/reponse', {'disponible': d['disponible']});
      case TypeEnvoi.recommandation:
        await _api.post('/recommandations', d);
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
