import 'dart:convert';

import 'package:crypto/crypto.dart';

/// Ce qu'on a pu lire dans un SMS de M-Pesa, Airtel Money ou Orange Money collé par le cotisant.
/// Chaque champ peut manquer : la personne vérifie et corrige avant de déclarer.
class SmsLu {
  const SmsLu({this.operateur, this.reference, this.montant, this.devise, this.numero});
  final String? operateur; // mpesa, airtel, orange
  final String? reference; // ID de transaction
  final int? montant; // unités entières (francs ou dollars)
  final String? devise; // CDF, USD
  final String? numero; // numéro du destinataire, s'il apparaît
}

final _reference = RegExp(
  r'(?:trans(?:action)?\.?\s*id|txn\s*id|id\s*(?:de\s*(?:la\s*)?)?transaction|r[ée]f(?:[ée]rence)?\.?|tid)\s*[:#.]?\s*([A-Z0-9][A-Z0-9.\-]{5,39})',
  caseSensitive: false,
);
// Code en tête de message (« RL45TYH2K3 Confirmé… ») ou isolé : lettres et chiffres mêlés.
final _codeIsole = RegExp(r'\b(?=[A-Z0-9.]*\d)(?=[A-Z0-9.]*[A-Z])[A-Z0-9][A-Z0-9.]{7,29}\b');
final _somme = RegExp(
  r'(?:(USD|CDF|FC|\$)\s*(\d[\d\s.,]*\d|\d))|(?:(\d[\d\s.,]*\d|\d)\s*(USD|CDF|FC|\$))',
  caseSensitive: false,
);
final _numero = RegExp(r'(\+?243\s?\d{9}|\b0\d{9}\b)');

SmsLu lireSmsOperateur(String sms) {
  final texte = sms.replaceAll(RegExp(r'\s+'), ' ').trim();
  final bas = texte.toLowerCase();
  final operateur = bas.contains('m-pesa') || bas.contains('mpesa') || bas.contains('vodacom')
      ? 'mpesa'
      : bas.contains('airtel')
          ? 'airtel'
          : bas.contains('orange')
              ? 'orange'
              : null;

  String? reference = _reference.firstMatch(texte)?.group(1);
  if (reference != null && !RegExp(r'\d').hasMatch(reference)) reference = null;
  reference ??= _codeIsole.firstMatch(texte)?.group(0);
  reference = reference?.replaceAll(RegExp(r'[.\-]+$'), '').toUpperCase();

  int? montant;
  String? devise;
  final somme = _somme.firstMatch(texte);
  if (somme != null) {
    final unite = (somme.group(1) ?? somme.group(4))!.toUpperCase();
    devise = unite == 'USD' || unite == r'$' ? 'USD' : 'CDF';
    montant = _entier(somme.group(2) ?? somme.group(3)!);
  }

  final numero = _numero.firstMatch(texte)?.group(1)?.replaceAll(' ', '');
  return SmsLu(operateur: operateur, reference: reference, montant: montant, devise: devise, numero: numero);
}

/// « 5 000 », « 5.000,00 », « 5,000.00 », « 20.00 » → partie entière.
int? _entier(String brut) {
  var s = brut.replaceAll(' ', '');
  final dernierPoint = s.lastIndexOf('.');
  final derniereVirgule = s.lastIndexOf(',');
  final sep = dernierPoint > derniereVirgule ? dernierPoint : derniereVirgule;
  // Séparateur décimal : suivi d'exactement 1 ou 2 chiffres à la fin.
  if (sep >= 0 && s.length - sep - 1 <= 2) s = s.substring(0, sep);
  return int.tryParse(s.replaceAll(RegExp(r'[.,]'), ''));
}

/// Empreinte du SMS (le texte reste sur le téléphone) : la même preuve ne peut pas servir deux fois.
String empreinteSms(String sms) =>
    sha256.convert(utf8.encode(sms.replaceAll(RegExp(r'\s+'), ' ').trim().toLowerCase())).toString();
