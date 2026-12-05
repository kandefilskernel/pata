import 'package:flutter_test/flutter_test.dart';
import 'package:pata/donnees/code_especes.dart';
import 'package:pata/donnees/sms_operateur.dart';

const cle = '0123456789abcdef0123456789abcdef';
const lk = '11111111-1111-4111-8111-111111111111';
const payeur = '22222222-2222-4222-8222-222222222222';

void main() {
  group('codeEspeces', () {
    test('même valeur que le serveur (code-especes.spec.ts)', () {
      expect(codeEspeces(cle, lk, 2, payeur, 2941000, 8), '53379859');
      expect(codeEspeces(cle, lk, 2, payeur, 2941000, 4), '9859');
    });

    test('QR : accepté seulement pour ce paiement', () {
      final qr = contenuQr(lk, 2, payeur, '53379859');
      expect(lireQr(qr, lk, 2, payeur), '53379859');
      expect(lireQr(qr, lk, 3, payeur), isNull);
      expect(lireQr('autre chose', lk, 2, payeur), isNull);
    });
  });

  group('lireSmsOperateur', () {
    test('M-Pesa : code en tête, montant en CDF', () {
      final lu = lireSmsOperateur(
          'RL45TYH2K3 Confirme. Vous avez envoye 5 000 CDF a MAMA JULIE 0812345678 le 05/12/26. Solde M-PESA : 12 000 CDF');
      expect(lu.operateur, 'mpesa');
      expect(lu.reference, 'RL45TYH2K3');
      expect(lu.montant, 5000);
      expect(lu.devise, 'CDF');
      expect(lu.numero, '0812345678');
    });

    test('Airtel : « Trans ID » et dollars', () {
      final lu = lireSmsOperateur('Airtel Money: Transfert de USD 20.00 vers 243991234567 reussi. Trans ID: PP231205.1234.A12345');
      expect(lu.operateur, 'airtel');
      expect(lu.reference, 'PP231205.1234.A12345');
      expect(lu.montant, 20);
      expect(lu.devise, 'USD');
    });

    test('Orange : « Réf » et séparateurs', () {
      final lu = lireSmsOperateur('Orange Money. Paiement de 10.000,00 FC effectue. Ref: CI231205.0915.B00042');
      expect(lu.operateur, 'orange');
      expect(lu.reference, 'CI231205.0915.B00042');
      expect(lu.montant, 10000);
    });

    test('rien de reconnaissable', () {
      final lu = lireSmsOperateur('bonjour');
      expect(lu.reference, isNull);
      expect(lu.montant, isNull);
    });
  });

  test('empreinteSms ignore les espaces et la casse', () {
    expect(empreinteSms('Ref: AB12  cd'), empreinteSms(' ref: ab12 CD '));
    expect(empreinteSms('a'), hasLength(64));
  });
}
