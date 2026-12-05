import 'dart:convert';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Coffre chiffré du téléphone pour la likelemba (Keystore / Keychain) :
/// - les déclarations de paiement pas encore envoyées, avec l'heure réelle de la déclaration
///   (`dateDeclarationLocal`) et le SMS collé, qui ne quitte jamais le téléphone ;
/// - la dernière liste des likelembas, avec ma clé de code espèces, pour travailler sans réseau.
class CoffreLikelemba {
  static const _coffre = FlutterSecureStorage();
  static const _prefixe = 'lk_decl_';
  static const _cleListe = 'lk_liste';

  static Future<void> garderDeclaration(Map<String, dynamic> declaration) =>
      _coffre.write(key: '$_prefixe${declaration['id']}', value: jsonEncode(declaration));

  static Future<Map<String, dynamic>?> declaration(String id) async {
    final brut = await _coffre.read(key: '$_prefixe$id');
    return brut == null ? null : jsonDecode(brut) as Map<String, dynamic>;
  }

  /// Refus définitif du serveur (preuve déjà utilisée…) : gardé pour l'afficher à la personne.
  static Future<void> marquerRefusee(String id, String message) async {
    final d = await declaration(id);
    if (d != null) await garderDeclaration({...d, 'erreur': message});
  }

  static Future<void> oublierDeclaration(String id) => _coffre.delete(key: '$_prefixe$id');

  /// Mes déclarations pas encore acceptées par le serveur (en attente ou refusées).
  static Future<List<Map<String, dynamic>>> declarations(String likelembaId) async {
    final tout = await _coffre.readAll();
    return [
      for (final e in tout.entries)
        if (e.key.startsWith(_prefixe)) jsonDecode(e.value) as Map<String, dynamic>,
    ].where((d) => d['likelembaId'] == likelembaId).toList()
      ..sort((a, b) => '${b['dateDeclarationLocal']}'.compareTo('${a['dateDeclarationLocal']}'));
  }

  static Future<void> garderListe(List<dynamic> liste) => _coffre.write(key: _cleListe, value: jsonEncode(liste));

  static Future<List<Map<String, dynamic>>?> liste() async {
    final brut = await _coffre.read(key: _cleListe);
    return brut == null ? null : (jsonDecode(brut) as List<dynamic>).cast<Map<String, dynamic>>();
  }

  /// Départ choisi : rien de la likelemba ne reste sur le téléphone.
  static Future<void> toutEffacer() async {
    final tout = await _coffre.readAll();
    for (final cle in tout.keys) {
      if (cle.startsWith(_prefixe) || cle == _cleListe) await _coffre.delete(key: cle);
    }
  }
}
