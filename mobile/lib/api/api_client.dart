import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:http/http.dart' as http;
import 'package:http_parser/http_parser.dart';

import '../config.dart';

/// Le serveur a répondu par une erreur (400, 403, 404…).
class ApiException implements Exception {
  ApiException(this.statut, this.message);
  final int statut;
  final String message;

  /// Erreur définitive : renvoyer la même requête ne changera rien.
  /// Pas 401 : la session est à renouveler, la même requête passera après la reconnexion.
  bool get definitive => statut >= 400 && statut < 500 && statut != 401 && statut != 408 && statut != 429;

  @override
  String toString() => 'ApiException($statut, $message)';
}

/// Pas de réseau, ou serveur injoignable : on réessaiera plus tard.
class HorsLigneException implements Exception {}

class ApiClient {
  ApiClient({http.Client? client}) : _http = client ?? http.Client();

  final http.Client _http;
  String? jeton;

  /// Appelé quand le serveur refuse le jeton (compte supprimé, jeton expiré).
  void Function()? surNonAutorise;

  Future<dynamic> get(String chemin, [Map<String, String>? query]) =>
      _envoyer(() => _http.get(_uri(chemin, query), headers: _entetes));

  Future<dynamic> post(String chemin, [Object? corps]) =>
      _envoyer(() => _http.post(_uri(chemin), headers: _entetes, body: jsonEncode(corps ?? {})));

  Future<dynamic> put(String chemin, Object corps) =>
      _envoyer(() => _http.put(_uri(chemin), headers: _entetes, body: jsonEncode(corps)));

  Future<dynamic> delete(String chemin) => _envoyer(() => _http.delete(_uri(chemin), headers: _entetes));

  Future<dynamic> patch(String chemin, Object corps) =>
      _envoyer(() => _http.patch(_uri(chemin), headers: _entetes, body: jsonEncode(corps)));

  /// Envoie une photo (déjà compressée par le téléphone) dans le champ « photo ».
  Future<dynamic> envoyerPhoto(String chemin, Uint8List octets) {
    return _envoyer(() async {
      final requete = http.MultipartRequest('POST', _uri(chemin))
        ..headers.addAll({if (jeton != null) 'authorization': 'Bearer $jeton'})
        ..files.add(http.MultipartFile.fromBytes('photo', octets,
            filename: 'photo', contentType: _typeImage(octets)));
      return http.Response.fromStream(await _http.send(requete));
    });
  }

  /// Le serveur vérifie que le contenu correspond au type annoncé : on le lit dans les premiers octets.
  static MediaType _typeImage(Uint8List o) {
    if (o.length > 3 && o[0] == 0x89 && o[1] == 0x50 && o[2] == 0x4e && o[3] == 0x47) return MediaType('image', 'png');
    if (o.length > 11 && String.fromCharCodes(o.sublist(8, 12)) == 'WEBP') return MediaType('image', 'webp');
    return MediaType('image', 'jpeg');
  }

  Uri _uri(String chemin, [Map<String, String>? query]) =>
      Uri.parse('${Config.apiUrl}$chemin').replace(queryParameters: query);

  Map<String, String> get _entetes => {
        'content-type': 'application/json; charset=utf-8',
        if (jeton != null) 'authorization': 'Bearer $jeton',
      };

  Future<dynamic> _envoyer(Future<http.Response> Function() requete) async {
    final http.Response reponse;
    try {
      reponse = await requete().timeout(const Duration(seconds: 20));
    } on TimeoutException {
      throw HorsLigneException();
    } on http.ClientException {
      throw HorsLigneException();
    }

    if (reponse.statusCode >= 500) throw HorsLigneException(); // serveur en difficulté : réessayer plus tard
    final corps = reponse.body.isEmpty ? null : jsonDecode(utf8.decode(reponse.bodyBytes));
    if (reponse.statusCode >= 400) {
      if (reponse.statusCode == 401 && jeton != null) surNonAutorise?.call();
      final message = corps is Map ? corps['message'] : null;
      throw ApiException(reponse.statusCode, message is List ? message.join(', ') : '${message ?? ''}');
    }
    return corps;
  }
}
