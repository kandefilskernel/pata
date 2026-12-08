import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:pata/api/api_client.dart';
import 'package:pata/config.dart';
import 'package:pata/donnees/synchro.dart';
import 'package:pata/ecrans/accueil.dart';
import 'package:pata/etat/session.dart';
import 'package:pata/etat/stock_etat.dart';
import 'package:provider/provider.dart';
import 'package:sqflite/sqflite.dart';

class _FausseBase implements Database {
  @override
  dynamic noSuchMethod(Invocation invocation) => Future.value(<Map<String, Object?>>[]);
}

class _FausseSynchro extends ChangeNotifier implements Synchro {
  @override
  int enAttente = 0;

  @override
  dynamic noSuchMethod(Invocation invocation) => Future<void>.value();
}

class _FauxStock extends ChangeNotifier implements StockEtat {
  @override
  dynamic noSuchMethod(Invocation invocation) => Future<void>.value();
}

/// Lancer aussi avec --dart-define=MVP=true : l'accueil MVP n'a plus que le réseau du marché.
void main() {
  testWidgets('accueil : carnet, caisse et commandes seulement hors version MVP', (tester) async {
    final api = ApiClient(client: MockClient((_) async => http.Response('{}', 503)));
    final synchro = _FausseSynchro();
    final session = Session(api, _FausseBase(), synchro)
      ..profil = {'nom': 'Mama Rose', 'profilComplet': true, 'reseauActif': true};

    await tester.pumpWidget(
      MultiProvider(
        providers: [
          Provider.value(value: api),
          ChangeNotifierProvider<Synchro>.value(value: synchro),
          ChangeNotifierProvider.value(value: session),
          ChangeNotifierProvider<StockEtat>.value(value: _FauxStock()),
        ],
        child: const MaterialApp(home: AccueilEcran()),
      ),
    );
    await tester.pump();

    // Le réseau du marché (section 5.1) est toujours là.
    expect(find.text('Mon stock'), findsOneWidget);
    expect(find.text('Demandes du réseau'), findsOneWidget);

    final horsMvp = Config.mvp ? findsNothing : findsOneWidget;
    expect(find.text('Mon carnet'), horsMvp);
    expect(find.text('Ma caisse'), horsMvp);
    expect(find.text('Commandes groupées'), horsMvp);
  });
}
