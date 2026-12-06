import 'package:flutter/foundation.dart';
import 'package:sqflite/sqflite.dart';
import 'package:sqflite_common_ffi_web/sqflite_ffi_web.dart';

/// Base SQLite du téléphone : l'application fonctionne sans réseau (architecture, section 4).
Future<Database> ouvrirBaseLocale() async {
  if (kIsWeb) databaseFactory = databaseFactoryFfiWeb;
  return openDatabase(
    'pata.db',
    version: 2,
    onCreate: (db, version) async {
      // Petites valeurs : profil en cache, date de la dernière confirmation du stock…
      await db.execute('CREATE TABLE kv (cle TEXT PRIMARY KEY, valeur TEXT NOT NULL)');
      // Mon stock, tel que le vendeur le voit (même hors-ligne).
      await db.execute('''
        CREATE TABLE stock (
          produit_id TEXT PRIMARY KEY,
          nom TEXT NOT NULL,
          categorie TEXT,
          unite TEXT,
          etat TEXT NOT NULL,
          mis_a_jour_le TEXT NOT NULL,
          photo TEXT,
          photo_octets BLOB
        )''');
      // File d'envoi : chaque changement attend ici le retour du réseau.
      await db.execute('''
        CREATE TABLE file_envoi (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          type TEXT NOT NULL,
          donnees TEXT NOT NULL,
          octets BLOB,
          cree_le TEXT NOT NULL
        )''');
    },
    onUpgrade: (db, ancienne, nouvelle) async {
      // Version 2 : photo de l'article dans Mon stock (chemin du serveur, ou octets pas encore envoyés).
      if (ancienne < 2) {
        await db.execute('ALTER TABLE stock ADD COLUMN photo TEXT');
        await db.execute('ALTER TABLE stock ADD COLUMN photo_octets BLOB');
      }
    },
  );
}
