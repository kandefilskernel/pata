import 'package:flutter/foundation.dart';

/// Adresse du serveur Pata.
/// En production : flutter build apk --dart-define=API_URL=https://…
class Config {
  static const String _apiUrl = String.fromEnvironment('API_URL');

  /// Version MVP (section 5.1 du cahier des charges) : --dart-define=MVP=true.
  /// Garde le réseau du marché (stock, client cherche, mon réseau, demandes, messages, profil)
  /// et cache le carnet, la likelemba, la caisse et les commandes groupées.
  static const bool mvp = bool.fromEnvironment('MVP');

  static String get apiUrl {
    if (_apiUrl.isNotEmpty) return _apiUrl;
    // Une version publiée sans adresse chercherait l'ordinateur de développement : mieux vaut
    // s'arrêter net (Android est aussi bloqué à la compilation, voir android/app/build.gradle.kts).
    if (kReleaseMode) throw StateError('API_URL manquant : --dart-define=API_URL=https://<serveur>');
    if (kIsWeb) return 'http://localhost:3100';
    return 'http://10.0.2.2:3100'; // l'ordinateur, vu depuis l'émulateur Android
  }

  /// Adresse complète d'une photo renvoyée par le serveur (/fichiers/…).
  static String fichier(String chemin) => '$apiUrl$chemin';
}
