import 'dart:convert';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:pata/api/api_client.dart';
import 'package:pata/donnees/synchro.dart';
import 'package:pata/etat/session.dart';
import 'package:sqflite/sqflite.dart';

/// Base locale vide : la session y lit le profil et y efface ses tables.
class _FausseBase implements Database {
  final tablesEffacees = <String>[];

  @override
  Future<int> delete(String table, {String? where, List<Object?>? whereArgs}) async {
    tablesEffacees.add(table);
    return 0;
  }

  @override
  dynamic noSuchMethod(Invocation invocation) =>
      invocation.memberName == #query ? Future.value(<Map<String, Object?>>[]) : Future.value(0);
}

/// File d'envoi sans réseau ni minuterie : on compte seulement ce que la session lui demande.
class _FausseSynchro implements Synchro {
  _FausseSynchro(this._api);
  final ApiClient _api;
  int vidages = 0;
  int envois = 0;

  /// Le jeton présent au moment du vidage : il doit être absent (pas de fuite vers un autre compte).
  String? jetonAuVidage;

  @override
  Future<void> vider() async {
    vidages++;
    jetonAuVidage = _api.jeton;
  }

  @override
  Future<void> envoyer() async => envois++;

  @override
  dynamic noSuchMethod(Invocation invocation) => Future<void>.value();
}

const _telephone = '+243970000001';
const _autreTelephone = '+243990000002';

/// Le serveur refuse tout jeton (expiré, ou « déconnecter tous les appareils »).
final _refuse = MockClient((_) async => http.Response('{"message":"Unauthorized"}', 401));

/// Le serveur accepte le code SMS de [telephone].
MockClient _serveurPour(String telephone) => MockClient((requete) async {
      if (requete.url.path == '/auth/verifier' || requete.url.path == '/auth/connexion') {
        return http.Response(
          jsonEncode({
            'accessToken': 'nouveau',
            'expiresIn': 2592000,
            'vendeur': {'telephone': telephone, 'profilComplet': true},
          }),
          200,
        );
      }
      return http.Response('{"message":"Unauthorized"}', 401);
    });

class _Montage {
  _Montage(http.Client client) : api = ApiClient(client: client) {
    synchro = _FausseSynchro(api);
    session = Session(api, base, synchro);
  }
  final ApiClient api;
  final base = _FausseBase();
  late final _FausseSynchro synchro;
  late final Session session;
}

void main() {
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  test('un 401 n’est pas un refus définitif : la note reste dans la file', () {
    expect(ApiException(401, '').definitive, isFalse);
    expect(ApiException(400, '').definitive, isTrue);
  });

  test('jeton refusé : session expirée, numéro gardé, stock et notes en attente gardés', () async {
    final m = _Montage(_refuse);
    m.api.jeton = 'ancien';
    m.session.profil = {'telephone': _telephone};

    await expectLater(m.api.get('/moi'), throwsA(isA<ApiException>()));
    await pumpEventQueue(); // la déconnexion part sans être attendue par la requête

    expect(m.session.connecte, isFalse);
    expect(m.session.sessionExpiree, isTrue);
    expect(m.session.dernierTelephone, _telephone);
    expect(m.synchro.vidages, 0);
    expect(m.base.tablesEffacees, isNot(contains('stock')));

    // Après un redémarrage de l'application, l'écran de connexion le sait toujours.
    final apresRedemarrage = _Montage(_refuse).session;
    await apresRedemarrage.charger();
    expect(apresRedemarrage.sessionExpiree, isTrue);
    expect(apresRedemarrage.dernierTelephone, _telephone);
  });

  test('départ choisi par la vendeuse : tout est effacé, numéro compris', () async {
    final m = _Montage(_refuse);
    m.session.profil = {'telephone': _telephone};
    await m.session.deconnecter(expiree: true);
    await m.session.deconnecter();

    expect(m.session.sessionExpiree, isFalse);
    expect(m.session.dernierTelephone, isNull);
    expect(m.synchro.vidages, 1);
    expect(m.base.tablesEffacees, contains('stock'));

    final apresRedemarrage = _Montage(_refuse).session;
    await apresRedemarrage.charger();
    expect(apresRedemarrage.sessionExpiree, isFalse);
    expect(apresRedemarrage.dernierTelephone, isNull);
  });

  test('la même vendeuse se reconnecte : ses notes gardées partent', () async {
    final m = _Montage(_serveurPour(_telephone));
    m.session.profil = {'telephone': _telephone};
    await m.session.deconnecter(expiree: true);

    await m.session.verifierCode(_telephone, '123456', '1234');

    expect(m.session.connecte, isTrue);
    expect(m.session.sessionExpiree, isFalse);
    expect(m.session.profilComplet, isTrue);
    expect(m.synchro.vidages, 0);
    expect(m.base.tablesEffacees, isNot(contains('stock')));
    expect(m.synchro.envois, 1);

    final apresRedemarrage = _Montage(_refuse).session;
    await apresRedemarrage.charger();
    expect(apresRedemarrage.sessionExpiree, isFalse);
  });

  test('la connexion par PIN ouvre la session sans code SMS', () async {
    final m = _Montage(_serveurPour(_telephone));

    await m.session.connexionPin(_telephone, '1234');

    expect(m.session.connecte, isTrue);
    expect(m.session.profilComplet, isTrue);
  });

  test('un autre numéro se connecte : les notes de la précédente sont effacées avant le jeton', () async {
    final m = _Montage(_serveurPour(_autreTelephone));
    m.session.profil = {'telephone': _telephone};
    await m.session.deconnecter(expiree: true);

    await m.session.verifierCode(_autreTelephone, '123456', '1234');

    expect(m.synchro.vidages, 1);
    expect(m.synchro.jetonAuVidage, isNull); // effacées avant que la file puisse envoyer
    expect(m.base.tablesEffacees, contains('stock'));
    expect(m.session.connecte, isTrue);
  });
}
