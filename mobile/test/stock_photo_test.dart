import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:pata/api/api_client.dart';
import 'package:pata/donnees/synchro.dart';
import 'package:pata/etat/stock_etat.dart';
import 'package:sqflite/sqflite.dart';

/// Base locale : une ligne de stock, avec la photo connue du serveur ; on note les mises à jour.
class _FausseBase implements Database {
  final misesAJour = <Map<String, Object?>>[];

  @override
  Future<List<Map<String, Object?>>> query(String table,
          {bool? distinct,
          List<String>? columns,
          String? where,
          List<Object?>? whereArgs,
          String? groupBy,
          String? having,
          String? orderBy,
          int? limit,
          int? offset}) async =>
      table == 'stock'
          ? [
              {
                'produit_id': 'p1',
                'nom': 'Tomate',
                'categorie': 'Légumes',
                'etat': 'j_en_ai',
                'mis_a_jour_le': '2026-12-06T08:00:00Z',
                'photo': '/fichiers/tomate.jpg',
                'photo_octets': null,
              },
            ]
          : [];

  @override
  Future<int> update(String table, Map<String, Object?> values,
      {String? where, List<Object?>? whereArgs, ConflictAlgorithm? conflictAlgorithm}) async {
    misesAJour.add({'table': table, ...values, 'id': whereArgs?.first});
    return 1;
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => Future.value(0);
}

/// File d'envoi : garde ce qu'on lui confie ; un changement de stock attend encore (pas de relecture serveur).
class _FausseSynchro implements Synchro {
  final envois = <(String, Map<String, Object?>, Uint8List?)>[];

  @override
  Future<void> ajouter(String type, Map<String, Object?> donnees, {Uint8List? octets}) async =>
      envois.add((type, donnees, octets));

  @override
  Future<bool> stockEnAttente() async => true;

  @override
  dynamic noSuchMethod(Invocation invocation) => Future<void>.value();
}

void main() {
  late _FausseBase base;
  late _FausseSynchro synchro;
  late StockEtat stock;

  setUp(() {
    base = _FausseBase();
    synchro = _FausseSynchro();
    stock = StockEtat(base, ApiClient(client: MockClient((_) async => http.Response('[]', 200))), synchro);
  });

  test('la photo connue du serveur est relue avec le stock', () async {
    await stock.charger();
    expect(stock.articles.single.photo, '/fichiers/tomate.jpg');
    expect(stock.articles.single.photoOctets, isNull);
  });

  test('une photo prise s’affiche tout de suite et part par la file d’envoi', () async {
    await stock.charger();
    final article = stock.articles.single;
    final octets = Uint8List.fromList([0xff, 0xd8, 0xff, 0xe0]);
    var prevenu = false;
    stock.addListener(() => prevenu = true);

    await stock.changerPhoto(article, octets);

    expect(article.photoOctets, octets);
    expect(prevenu, isTrue);
    expect(base.misesAJour.single, {'table': 'stock', 'photo_octets': octets, 'id': 'p1'});
    expect(synchro.envois.single.$1, TypeEnvoi.photoStock);
    expect(synchro.envois.single.$2, {'produitId': 'p1'});
    expect(synchro.envois.single.$3, octets);
  });
}
