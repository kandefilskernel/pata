import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../api/api_client.dart';
import '../etat/session.dart';
import '../i18n/textes.dart';
import '../theme.dart';
import '../widgets/elements.dart';
import '../widgets/voix.dart';
import '../widgets/icones.dart';

/// Historique des dépannages donnés et reçus (section 5.2), avec notes et primes.
class HistoriqueEcran extends StatefulWidget {
  const HistoriqueEcran({super.key});

  @override
  State<HistoriqueEcran> createState() => _HistoriqueEcranState();
}

class _HistoriqueEcranState extends State<HistoriqueEcran> {
  late Future<List<Map<String, dynamic>>> _liste = _charger();

  Future<List<Map<String, dynamic>>> _charger() async =>
      (await context.read<ApiClient>().get('/recommandations') as List<dynamic>).cast<Map<String, dynamic>>();

  Future<void> _action(Future<void> Function() appel, String succes) async {
    final langue = context.read<Session>().langue;
    try {
      await appel();
      if (mounted) annoncer(context, texte(langue, succes));
      if (mounted) {
        setState(() {
          _liste = _charger();
        });
      }
    } on HorsLigneException {
      if (mounted) annoncer(context, texte(langue, 'hors_ligne'));
    } on ApiException catch (e) {
      if (mounted) annoncer(context, e.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    final api = context.read<ApiClient>();
    return Scaffold(
      appBar: AppBar(title: Text(context.t('historique')), actions: const [EcouterEcran('aide_historique')]),
      body: SafeArea(
        child: FutureBuilder(
          future: _liste,
          builder: (context, instantane) {
            if (instantane.hasError) {
              return ListView(padding: const EdgeInsets.all(20), children: [
                Text(context.t(instantane.error is HorsLigneException ? 'hors_ligne' : 'erreur'),
                    style: const TextStyle(fontSize: 18, color: Couleurs.gris)),
              ]);
            }
            final liste = instantane.data;
            if (liste == null) return const Center(child: CircularProgressIndicator());
            return ListView(
              padding: const EdgeInsets.fromLTRB(20, 18, 20, 20),
              children: [
                if (liste.isEmpty)
                  Text(context.t('aucun_depannage'), style: const TextStyle(fontSize: 18, color: Couleurs.gris)),
                for (final r in liste) ...[
                  _CarteDepannage(
                    depannage: r,
                    surNote: (valeur) => _action(
                      () => api.post('/recommandations/${r['id']}/note', {'valeur': valeur}),
                      'note_merci',
                    ),
                    surPrimeRecue: () => _action(
                      () => api.post('/recommandations/${r['id']}/prime-recue'),
                      'enregistre',
                    ),
                  ),
                  const SizedBox(height: 12),
                ],
              ],
            );
          },
        ),
      ),
    );
  }
}

class _CarteDepannage extends StatelessWidget {
  const _CarteDepannage({required this.depannage, required this.surNote, required this.surPrimeRecue});

  final Map<String, dynamic> depannage;
  final ValueChanged<int> surNote;
  final VoidCallback surPrimeRecue;

  @override
  Widget build(BuildContext context) {
    final collegue = depannage['collegue'] as Map<String, dynamic>;
    final produit = depannage['produit'] as Map<String, dynamic>?;
    final donne = depannage['role'] == 'donne';
    final confirmee = depannage['confirmee'] as bool?;
    final prime = depannage['prime'] as int?;
    final maNote = depannage['maNote'] as int?;

    return Carte(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icone(donne ? Ic.callMade : Ic.callReceived,
                  color: donne ? Couleurs.vert : Couleurs.bleu, size: 26),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  context.t(donne ? 'donne_a' : 'recu_de', {'nom': collegue['nom'] ?? ''}),
                  style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w700),
                ),
              ),
            ],
          ),
          const SizedBox(height: 4),
          Text(
            [
              if (produit != null) context.nomProduit(produit),
              context.t(switch (confirmee) {
                null => 'en_attente_confirmation',
                true => 'confirme',
                false => 'non_confirme',
              }),
            ].join(' · '),
            style: const TextStyle(fontSize: 15, color: Couleurs.gris),
          ),
          if (prime != null) ...[
            const SizedBox(height: 4),
            Text(context.t('prime', {'montant': prime}), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
            if (donne)
              depannage['primeRecue'] == true
                  ? Text(context.t('prime_deja_recue'), style: const TextStyle(color: Couleurs.vert))
                  : TextButton(onPressed: surPrimeRecue, child: Text(context.t('prime_recue'))),
          ],
          if (confirmee == true) ...[
            const SizedBox(height: 8),
            Text(context.t('noter'), style: const TextStyle(fontSize: 15, color: Couleurs.gris)),
            Etoiles(valeur: maNote, surChoix: surNote),
          ],
        ],
      ),
    );
  }
}

/// Cinq grandes étoiles à toucher (note de 1 à 5).
class Etoiles extends StatelessWidget {
  const Etoiles({super.key, required this.valeur, required this.surChoix});
  final int? valeur;
  final ValueChanged<int> surChoix;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        for (var i = 1; i <= 5; i++)
          IconButton(
            iconSize: 36,
            tooltip: '$i / 5',
            onPressed: () => surChoix(i),
            // papicons n'a que des étoiles au trait : la couleur et l'épaisseur montrent celles choisies.
            icon: Icone(
              Ic.starRounded,
              color: (valeur ?? 0) >= i ? Couleurs.orange : Couleurs.bordureChamp,
              epaisseur: (valeur ?? 0) >= i ? 3 : 1.8,
            ),
          ),
      ],
    );
  }
}
