import 'dart:async' show unawaited;

import 'package:cupertino_ui/cupertino_ui.dart' show GlobalCupertinoLocalizations;
// material_ui exporte déjà sa propre GlobalMaterialLocalizations (reprise de Flutter) : on ne
// garde de flutter_localizations que GlobalWidgetsLocalizations, pour éviter le conflit de noms.
import 'package:flutter_localizations/flutter_localizations.dart' show GlobalWidgetsLocalizations;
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
  // Profil gardé incomplet : il a peut-être été fini ailleurs, on demande au serveur sans bloquer l'ouverture.
  if (session.connecte && !session.profilComplet) unawaited(session.rafraichir());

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
      title: 'Pata Leo',
      debugShowCheckedModeBanner: false,
      theme: themePata(),
      // Sans ça, les sélecteurs natifs de Flutter (date, heure, « OK »/« Cancel ») s'affichent
      // en anglais même quand l'app est en français. Le kiswahili et le lingála n'ont pas encore
      // leurs textes (section 5.1, textes.dart) : le français reste le repli, comme pour context.t().
      localizationsDelegates: const [
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
      supportedLocales: const [Locale('fr')],
      locale: const Locale('fr'),
      home: session.connecte && session.profilComplet ? const AccueilEcran() : const InscriptionEcran(),
    );
  }
}
