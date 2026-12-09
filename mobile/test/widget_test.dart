import 'package:flutter_test/flutter_test.dart';
import 'package:pata/etat/stock_etat.dart';
import 'package:pata/i18n/textes.dart';

void main() {
  group('textes', () {
    test('remplace les variables', () {
      expect(texte('fr', 'bonjour', {'nom': 'Mama Rose'}), 'Bonjour, Mama Rose');
    });

    test('kiswahili et lingála sont traduits, avec leurs variables', () {
      expect(texte('sw', 'mon_stock'), 'Bidhaa zangu');
      expect(texte('ln', 'mon_stock'), 'Biloko na ngai');
      expect(texte('sw', 'bonjour', {'nom': 'Mama Rose'}), 'Jambo, Mama Rose');
      expect(texte('ln', 'bonjour', {'nom': 'Mama Rose'}), 'Mbote, Mama Rose');
    });

    test('une clé absente retombe sur le français', () {
      expect(texte('sw', 'cle_inconnue'), 'cle_inconnue');
      expect(texte('xx', 'mon_stock'), 'Mon stock');
    });

    test('les listes se disent dans la langue de la vendeuse', () {
      langueCourante = 'sw';
      expect(etListe([1, 3]), '1 na 3');
      langueCourante = 'fr';
      expect(etListe([1, 3]), '1 et 3');
    });
  });

  group('ArticleStock', () {
    ArticleStock article(Duration age) => ArticleStock(
          produitId: 'p',
          nom: 'Oignons',
          etat: EtatStock.peu,
          misAJourLe: DateTime.now().subtract(age),
        );

    test('un stock mis à jour ce matin est fiable', () {
      expect(article(const Duration(hours: 3)).peuFiable, isFalse);
    });

    test('un stock de plus d’une journée est peu fiable (section 9.4)', () {
      expect(article(const Duration(hours: 25)).peuFiable, isTrue);
    });
  });

  test('les codes d’état correspondent à ceux du serveur', () {
    expect(EtatStock.values.map((e) => e.code), ['j_en_ai', 'peu', 'fini']);
    expect(EtatStock.depuis('peu'), EtatStock.peu);
  });
}
