import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:sqflite/sqflite.dart';

import '../api/api_client.dart';
import '../donnees/synchro.dart';

/// Le vendeur connecté, son profil et sa langue.
class Session extends ChangeNotifier {
  Session(this._api, this._db, this._synchro) {
    _api.surNonAutorise = deconnecter;
  }

  final ApiClient _api;
  final Database _db;
  final Synchro _synchro;
  static const _coffre = FlutterSecureStorage();

  Map<String, dynamic>? profil;

  /// Langue choisie avant même l'inscription (boutons Français / Kiswahili / Lingála).
  String _langue = 'fr';
  String get langue => (profil?['langue'] as String?) ?? _langue;

  bool get connecte => _api.jeton != null;
  bool get profilComplet => profil?['profilComplet'] == true;
  bool get reseauActif => profil?['reseauActif'] == true;
  String get nom => (profil?['nom'] as String?) ?? '';
  /// vendeur, grossiste, comite ou admin (section 4) ; le grossiste voit les commandes qui lui sont adressées.
  String get role => (profil?['role'] as String?) ?? 'vendeur';
  bool get estGrossiste => role == 'grossiste';

  /// Au démarrage : jeton et profil du téléphone, sans attendre le réseau.
  Future<void> charger() async {
    _api.jeton = await _coffre.read(key: 'jeton');
    final lignes = await _db.query('kv', where: 'cle = ?', whereArgs: ['profil']);
    if (lignes.isNotEmpty) profil = jsonDecode(lignes.first['valeur'] as String) as Map<String, dynamic>;
    notifyListeners();
  }

  /// Profil à jour depuis le serveur, si le réseau est là.
  Future<void> rafraichir() async {
    if (!connecte) return;
    try {
      await _enregistrerProfil(await _api.get('/moi') as Map<String, dynamic>);
    } on HorsLigneException {
      // On garde le profil du téléphone.
    } on ApiException {
      // 401 : surNonAutorise a déjà déconnecté.
    }
  }

  void choisirLangue(String langue) {
    _langue = langue;
    if (profil != null) profil = {...profil!, 'langue': langue};
    notifyListeners();
  }

  Future<void> demanderCode(String telephone) => _api.post('/auth/code', {'telephone': telephone});

  Future<void> verifierCode(String telephone, String code) async {
    final reponse = await _api.post('/auth/verifier', {'telephone': telephone, 'code': code}) as Map<String, dynamic>;
    _api.jeton = reponse['accessToken'] as String;
    await _coffre.write(key: 'jeton', value: _api.jeton);
    await _enregistrerProfil(reponse['vendeur'] as Map<String, dynamic>);
  }

  /// Inscription et écran Profil : le serveur doit valider (marché existant, etc.).
  Future<void> modifierProfil(Map<String, Object?> changements) async {
    await _enregistrerProfil(await _api.patch('/moi', changements) as Map<String, dynamic>);
  }

  /// Interrupteur du réseau : marche aussi hors-ligne, envoyé plus tard.
  Future<void> changerReseau(bool actif) async {
    await _enregistrerProfil({...?profil, 'reseauActif': actif});
    await _synchro.ajouter(TypeEnvoi.profil, {'reseauActif': actif});
  }

  Future<void> envoyerPhotoEtal(Uint8List octets) async {
    await _enregistrerProfil(await _api.envoyerPhoto('/moi/photo-etal', octets) as Map<String, dynamic>);
  }

  Future<void> deconnecter() async {
    _api.jeton = null;
    profil = null;
    await _coffre.delete(key: 'jeton');
    await _db.delete('kv');
    await _db.delete('stock');
    await _synchro.vider();
    notifyListeners();
  }

  Future<void> _enregistrerProfil(Map<String, dynamic> nouveau) async {
    profil = nouveau;
    await _db.insert('kv', {'cle': 'profil', 'valeur': jsonEncode(nouveau)},
        conflictAlgorithm: ConflictAlgorithm.replace);
    notifyListeners();
  }
}
