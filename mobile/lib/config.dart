import 'package:flutter/foundation.dart';

/// Adresse du serveur Pata.
/// En production : flutter build apk --dart-define=API_URL=https://…
class Config {
  static const String _apiUrl = String.fromEnvironment('API_URL');

  static String get apiUrl {
    if (_apiUrl.isNotEmpty) return _apiUrl;
    if (kIsWeb) return 'http://localhost:3100';
    return 'http://10.0.2.2:3100'; // l'ordinateur, vu depuis l'émulateur Android
  }

  /// Adresse complète d'une photo renvoyée par le serveur (/fichiers/…).
  static String fichier(String chemin) => '$apiUrl$chemin';
}
