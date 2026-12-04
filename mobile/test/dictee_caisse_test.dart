import 'package:flutter_test/flutter_test.dart';
import 'package:pata/donnees/dictee_caisse.dart';

void main() {
  group('lireDictee', () {
    test('une vente avec quantité et montant', () {
      final o = lireDictee('vendu 3 tas de tomates 1500');
      expect(o.type, 'vente');
      expect(o.montant, 1500);
      expect(o.libelle, '3 tas tomates');
    });

    test('un achat avec des milliers séparés et « francs »', () {
      final o = lireDictee("J'ai acheté un sac d'oignons 25 000 francs");
      expect(o.type, 'achat');
      expect(o.montant, 25000);
      expect(o.libelle, "Un sac d'oignons");
    });

    test('une dépense', () {
      final o = lireDictee('transport 1000');
      expect(o.type, 'depense');
      expect(o.montant, 1000);
      expect(o.libelle, 'Transport');
    });

    test('« 2 mille » et « mille »', () {
      expect(lireDictee('vendu huile 2 mille').montant, 2000);
      expect(lireDictee('taxe mille francs').montant, 1000);
    });

    test('vente par défaut, sans montant si rien n’est dit', () {
      final o = lireDictee('chaussures');
      expect(o.type, 'vente');
      expect(o.montant, isNull);
      expect(o.libelle, 'Chaussures');
    });
  });
}
