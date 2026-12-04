/// Ce que le vendeur a dicté pour son cahier de caisse :
/// « vendu 3 tas de tomates 1500 », « acheté un sac d'oignons 25 000 francs », « transport 1000 ».
class OperationDictee {
  const OperationDictee({required this.type, this.montant, this.libelle});

  /// vente, achat ou depense (mêmes codes que le serveur).
  final String type;
  final int? montant;
  final String? libelle;
}

const _motsAchat = ['achet', 'achat', 'approvision', 'nunua', 'kosomba', 'sombi'];
const _motsDepense = [
  'dépens', 'depens', 'transport', 'taxe', 'loyer', 'repas', 'manger', 'payé', 'paye', 'ticket', 'nauli', 'lipa',
];
const _motsVente = ['vendu', 'vente', 'vend', 'uza', 'kuuza', 'teki', 'koteka'];
// Mots qu'on retire du libellé : le verbe, la monnaie, les liaisons.
final _aRetirer = RegExp(
  // Pas de \b : il ne connaît pas les lettres accentuées (« acheté »).
  r"(?<![\p{L}\d'’])(j'ai|j’ai|ai|vendu|vendue|vendus|vente|vends|vend|achat|acheté|achete|achetée|dépense|depense|dépensé|payé|paye|pour|de|à|a|franc congolais|francs?|fc|mille)(?![\p{L}\d'’])",
  caseSensitive: false,
  unicode: true,
);

/// Lit une phrase dictée. Le type vient des mots (vendu, acheté, transport…), vente par défaut ;
/// le montant est le plus grand nombre de la phrase (« 3 tas … 1500 » → 1500) ; « 2 mille » → 2000.
OperationDictee lireDictee(String phrase) {
  final texte = phrase.toLowerCase().trim();
  final type = _motsAchat.any(texte.contains)
      ? 'achat'
      : (_motsDepense.any(texte.contains) && !_motsVente.any(texte.contains) ? 'depense' : 'vente');

  // « 25 000 », « 25.000 » ou « 25000 », puis « 2 mille » et « mille » seul.
  final montants = <int>[];
  var reste = texte;
  for (final m in RegExp(r'(\d{1,3}(?:[  .]\d{3})+|\d+)(\s*mille)?').allMatches(texte)) {
    var valeur = int.parse(m.group(1)!.replaceAll(RegExp(r'[  .]'), ''));
    if (m.group(2) != null) valeur *= 1000;
    montants.add(valeur);
  }
  if (montants.isEmpty && RegExp(r'\bmille\b').hasMatch(texte)) montants.add(1000);
  final montant = montants.isEmpty ? null : montants.reduce((a, b) => a > b ? a : b);

  // Le libellé : la phrase sans le verbe, la monnaie ni le montant retenu.
  if (montant != null) {
    for (final m in RegExp(r'(\d{1,3}(?:[  .]\d{3})+|\d+)(\s*mille)?').allMatches(texte)) {
      var valeur = int.parse(m.group(1)!.replaceAll(RegExp(r'[  .]'), ''));
      if (m.group(2) != null) valeur *= 1000;
      if (valeur == montant) {
        reste = reste.replaceFirst(m.group(0)!, ' ');
        break;
      }
    }
  }
  final libelle = reste.replaceAll(_aRetirer, ' ').replaceAll(RegExp(r'\s+'), ' ').trim();
  return OperationDictee(
    type: type,
    montant: montant == 0 ? null : montant,
    libelle: libelle.isEmpty ? null : libelle[0].toUpperCase() + libelle.substring(1),
  );
}
