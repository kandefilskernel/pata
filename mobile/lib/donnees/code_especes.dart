import 'dart:convert';

import 'package:crypto/crypto.dart';

/// Code de remise en espèces (likelemba), calculé sur le téléphone du receveur même sans réseau
/// ni batterie pour la data : QR (8 chiffres) ou code PIN à 4 chiffres à dire au cotisant.
///
/// Même calcul que backend/src/carnet/code-especes.ts : ne changer l'un sans l'autre.

/// Une fenêtre de code dure 10 minutes.
const fenetreSecondes = 600;

int fenetre(DateTime instant) => instant.millisecondsSinceEpoch ~/ 1000 ~/ fenetreSecondes;

String codeEspeces(String cle, String likelembaId, int tour, String payeurId, int f, int chiffres) {
  final mac = Hmac(sha256, utf8.encode(cle)).convert(utf8.encode('$likelembaId|$tour|$payeurId|$f')).bytes;
  final nombre = ((mac[0] << 24) | (mac[1] << 16) | (mac[2] << 8) | mac[3]) % _puissance(chiffres);
  return nombre.toString().padLeft(chiffres, '0');
}

int _puissance(int chiffres) => chiffres == 4 ? 10000 : 100000000;

/// Contenu du QR montré par le receveur : le cotisant le scanne pour remplir le code.
String contenuQr(String likelembaId, int tour, String payeurId, String code8) => 'pata-lk:$likelembaId:$tour:$payeurId:$code8';

/// Le code à 8 chiffres d'un QR scanné, s'il est bien pour cette likelemba, ce tour et ce cotisant.
String? lireQr(String contenu, String likelembaId, int tour, String payeurId) {
  final morceaux = contenu.trim().split(':');
  if (morceaux.length != 5 || morceaux[0] != 'pata-lk') return null;
  if (morceaux[1] != likelembaId || morceaux[2] != '$tour' || morceaux[3] != payeurId) return null;
  return RegExp(r'^\d{8}$').hasMatch(morceaux[4]) ? morceaux[4] : null;
}
