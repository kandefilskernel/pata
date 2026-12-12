import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:sqflite/sqflite.dart';

import '../api/api_client.dart';
import '../donnees/coffre_likelemba.dart';
import '../donnees/synchro.dart';
import '../i18n/textes.dart';

/// Le vendeur connecté, son profil et sa langue.
class Session extends ChangeNotifier {
  Session(this._api, this._db, this._synchro) {
    // Jeton refusé par le serveur (expiré, ou « déconnecter tous les appareils ») : ce n'est pas
    // la vendeuse qui a choisi de partir, on le lui dira sur l'écran de connexion.
    _api.surNonAutorise = () => unawaited(deconnecter(expiree: true));
  }

  final ApiClient _api;
  final Database _db;
  final Synchro _synchro;
  static const _coffre = FlutterSecureStorage();
  static const _cleExpiree = 'session_expiree';
  static const _cleTelephone = 'dernier_telephone';

  Map<String, dynamic>? profil;

  /// La session est tombée sans que la vendeuse se déconnecte : on lui explique, et on ne lui
  /// redemande que son numéro (son profil est gardé sur le serveur).
  bool sessionExpiree = false;

  /// Numéro de la dernière vendeuse connectée, pour qu'elle n'ait pas à le retaper.
  String? dernierTelephone;

  /// Langue choisie avant même l'inscription (boutons Français / Kiswahili / Lingála).
  String _langue = 'fr';
  String get langue => (profil?['langue'] as String?) ?? _langue;

  /// Chaque changement garde [langueCourante] (voix, listes) en accord avec le profil.
  @override
  void notifyListeners() {
    langueCourante = langue;
    super.notifyListeners();
  }

  bool get connecte => _api.jeton != null;
  bool get profilComplet => profil?['profilComplet'] == true;
  bool get reseauActif => profil?['reseauActif'] == true;
  String get nom => (profil?['nom'] as String?) ?? '';
  /// vendeur, grossiste, comite ou admin (section 4) ; le grossiste voit les commandes qui lui sont adressées.
  String get role => (profil?['role'] as String?) ?? 'vendeur';
  bool get estGrossiste => role == 'grossiste';
  /// vendeur, commissionnaire, terrains, transporteur ou artisan (« Je suis… » à l'inscription).
  String get metier => (profil?['metier'] as String?) ?? 'vendeur';
  /// Le stock, les demandes et les commandes groupées sont pour les vendeurs du marché.
  bool get estVendeur => metier == 'vendeur';

  /// Au démarrage : jeton et profil du téléphone, sans attendre le réseau.
  Future<void> charger() async {
    _api.jeton = await _coffre.read(key: 'jeton');
    sessionExpiree = await _coffre.read(key: _cleExpiree) == '1';
    dernierTelephone = await _coffre.read(key: _cleTelephone);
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

  /// Ce numéro a-t-il déjà un PIN ? Si oui, on lui demande son PIN ; sinon on envoie le code SMS.
  Future<bool> aUnPin(String telephone) async {
    final r = await _api.post('/auth/statut', {'telephone': telephone}) as Map<String, dynamic>;
    return r['aPin'] == true;
  }

  Future<void> demanderCode(String telephone) => _api.post('/auth/code', {'telephone': telephone});

  /// Le code SMS certifie le numéro ; le [pin] choisi sert ensuite à se connecter (créé ou remplacé).
  Future<void> verifierCode(String telephone, String code, String pin) async {
    await _ouvrir(await _api.post('/auth/verifier', {'telephone': telephone, 'code': code, 'pin': pin}));
  }

  /// Connexion de tous les jours : numéro + PIN, sans SMS.
  Future<void> connexionPin(String telephone, String pin) async {
    await _ouvrir(await _api.post('/auth/connexion', {'telephone': telephone, 'pin': pin}));
  }

  Future<void> _ouvrir(dynamic corps) async {
    final reponse = corps as Map<String, dynamic>;
    final vendeur = reponse['vendeur'] as Map<String, dynamic>;
    // Après une session tombée, le stock et les notes en attente ont été gardés pour la même
    // vendeuse. Un autre numéro qui se connecte sur ce téléphone ne doit pas les recevoir :
    // on les efface AVANT de donner le jeton, sinon la file pourrait les envoyer sur son compte.
    final memeVendeuse = vendeur['telephone'] == dernierTelephone;
    if (sessionExpiree && !memeVendeuse) await _effacerDonneesLocales();
    _api.jeton = reponse['accessToken'] as String;
    await _coffre.write(key: 'jeton', value: _api.jeton);
    sessionExpiree = false;
    await _coffre.delete(key: _cleExpiree);
    await _enregistrerProfil(vendeur);
    unawaited(_synchro.envoyer()); // les notes gardées partent dès la reconnexion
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

  /// [expiree] : la session est tombée d'elle-même (jeton refusé), pas un choix de la vendeuse.
  Future<void> deconnecter({bool expiree = false}) async {
    final telephone = profil?['telephone'] as String?;
    _api.jeton = null;
    profil = null;
    sessionExpiree = expiree;
    if (expiree) {
      await _coffre.write(key: _cleExpiree, value: '1');
      if (telephone != null) {
        dernierTelephone = telephone;
        await _coffre.write(key: _cleTelephone, value: telephone);
      }
    } else {
      await _coffre.delete(key: _cleExpiree);
      // Départ choisi : le téléphone peut passer à quelqu'un d'autre, on n'y garde pas son numéro.
      dernierTelephone = null;
      await _coffre.delete(key: _cleTelephone);
    }
    await _coffre.delete(key: 'jeton');
    await _db.delete('kv');
    // Session tombée d'elle-même : le stock et les notes pas encore envoyées (ventes, crédits…
    // notés sans réseau) sont gardés ; ils partiront quand la même vendeuse se reconnectera.
    if (!expiree) await _effacerDonneesLocales();
    notifyListeners();
  }

  /// Le stock du téléphone et la file des envois pas encore partis.
  Future<void> _effacerDonneesLocales() async {
    await _db.delete('stock');
    await _synchro.vider();
    await CoffreLikelemba.toutEffacer();
  }

  Future<void> _enregistrerProfil(Map<String, dynamic> nouveau) async {
    profil = nouveau;
    await _db.insert('kv', {'cle': 'profil', 'valeur': jsonEncode(nouveau)},
        conflictAlgorithm: ConflictAlgorithm.replace);
    notifyListeners();
  }
}
