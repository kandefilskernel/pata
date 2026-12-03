import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import 'api/api_client.dart';
import 'donnees/base_locale.dart';
import 'donnees/synchro.dart';
import 'ecrans/accueil.dart';
import 'ecrans/inscription.dart';
import 'etat/session.dart';
import 'etat/stock_etat.dart';
import 'theme.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();

  final db = await ouvrirBaseLocale();
  final api = ApiClient();
  final synchro = Synchro(db, api);
  final session = Session(api, db, synchro);
  final stock = StockEtat(db, api, synchro);
  await session.charger(); // depuis le téléphone : l'app s'ouvre même sans réseau

  runApp(
    MultiProvider(
      providers: [
        Provider.value(value: api),
        ChangeNotifierProvider.value(value: synchro),
        ChangeNotifierProvider.value(value: session),
        ChangeNotifierProvider.value(value: stock),
      ],
      child: const PataApp(),
    ),
  );
}

class PataApp extends StatelessWidget {
  const PataApp({super.key});

  @override
  Widget build(BuildContext context) {
    final session = context.watch<Session>();
    return MaterialApp(
      title: 'Pata',
      debugShowCheckedModeBanner: false,
      theme: themePata(),
      home: session.connecte && session.profilComplet ? const AccueilEcran() : const InscriptionEcran(),
    );
  }
}
