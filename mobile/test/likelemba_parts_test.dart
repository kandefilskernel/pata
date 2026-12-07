import 'package:flutter_test/flutter_test.dart';
import 'package:pata/ecrans/paiement_likelemba.dart';

/// Likelemba avec deux parts et demi-parts : à qui payer, combien.
void main() {
  // Rose organise et a deux parts (tours 1 et 4) ; Neema et Furaha partagent le tour 2 ; Esther a le tour 3.
  Map<String, dynamic> likelemba(int tour) => {
        'tour': tour,
        'montant': 4000,
        'organisatriceId': 'rose',
        'membres': [
          {'id': 'rose', 'nom': 'Rose', 'ordre': 1, 'tours': [1, 4], 'demiParts': 4, 'cotisation': 8000},
          {'id': 'neema', 'nom': 'Neema', 'ordre': 2, 'tours': [2], 'demiParts': 1, 'cotisation': 2000},
          {'id': 'furaha', 'nom': 'Furaha', 'ordre': 2, 'tours': [2], 'demiParts': 1, 'cotisation': 2000},
          {'id': 'esther', 'nom': 'Esther', 'ordre': 3, 'tours': [3], 'demiParts': 2, 'cotisation': 4000},
        ],
      };
  List<String> ids(List<Map<String, dynamic>> m) => m.map((x) => x['id'] as String).toList();

  test('tour partagé : les autres paient l’organisatrice', () {
    expect(ids(beneficiairesDu(likelemba(2), 2)), ['neema', 'furaha']);
    expect(ids(receveursPossibles(likelemba(2), 'esther')), ['rose']);
  });

  test('tour partagé : l’organisatrice paie l’une des deux', () {
    expect(ids(receveursPossibles(likelemba(2), 'rose')), ['neema', 'furaha']);
  });

  test('deux parts : Rose reçoit au tour 4 aussi', () {
    expect(ids(receveursPossibles(likelemba(4), 'esther')), ['rose']);
    expect(ids(receveursPossibles(likelemba(3), 'neema')), ['esther', 'rose']);
  });

  test('chacun paie sa cotisation', () {
    final l = likelemba(3);
    final membres = membresDe(l);
    expect(membres.map((m) => cotisationDe(l, m)), [8000, 2000, 2000, 4000]);
    // Liste gardée d'avant les parts : la cotisation du groupe et un seul tour.
    expect(cotisationDe(l, {'id': 'x', 'ordre': 5}), 4000);
    expect(toursDe({'ordre': 5}), [5]);
  });
}
