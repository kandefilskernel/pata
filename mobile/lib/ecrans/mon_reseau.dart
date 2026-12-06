import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../api/api_client.dart';
import '../etat/session.dart';
import '../i18n/textes.dart';
import '../theme.dart';
import '../widgets/elements.dart';
import '../widgets/signaler.dart';
import 'historique.dart';
import '../widgets/icones.dart';

/// Écran « Mon réseau » de la maquette : badge de confiance, dépannages, vendeurs proches, primes à recevoir.
class MonReseauEcran extends StatefulWidget {
  const MonReseauEcran({super.key});

  @override
  State<MonReseauEcran> createState() => _MonReseauEcranState();
}

class _MonReseauEcranState extends State<MonReseauEcran> {
  late Future<(Map<String, dynamic>, List<Map<String, dynamic>>)> _donnees = _charger();

  Future<(Map<String, dynamic>, List<Map<String, dynamic>>)> _charger() async {
    final api = context.read<ApiClient>();
    final resultats = await Future.wait([api.get('/moi/reseau'), api.get('/vendeurs/proches')]);
    return (resultats[0] as Map<String, dynamic>, (resultats[1] as List<dynamic>).cast<Map<String, dynamic>>());
  }

  Future<void> _historique() async {
    await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const HistoriqueEcran()));
    if (!mounted) return;
    setState(() {
      _donnees = _charger();
    });
  }

  @override
  Widget build(BuildContext context) {
    final reseauActif = context.watch<Session>().reseauActif;

    return Scaffold(
      appBar: AppBar(title: Text(context.t('mon_reseau'))),
      body: SafeArea(
        child: RefreshIndicator(
          onRefresh: () async {
            setState(() {
              _donnees = _charger();
            });
            await _donnees;
          },
          child: FutureBuilder(
            future: _donnees,
            builder: (context, instantane) {
              if (instantane.hasError) {
                return ListView(
                  padding: const EdgeInsets.all(20),
                  children: [
                    Text(
                      context.t(instantane.error is HorsLigneException ? 'hors_ligne' : 'erreur'),
                      style: const TextStyle(fontSize: 18, color: Couleurs.gris),
                    ),
                  ],
                );
              }
              final donnees = instantane.data;
              if (donnees == null) return const Center(child: CircularProgressIndicator());
              final (stats, proches) = donnees;
              final primes = stats['primesARecevoir'] as num? ?? 0;

              return ListView(
                padding: const EdgeInsets.fromLTRB(20, 18, 20, 20),
                children: [
                  _CarteBadge(stats),
                  const SizedBox(height: 14),
                  IntrinsicHeight(
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Expanded(
                          child: _Compteur(
                            valeur: stats['depannagesDonnes'] as int? ?? 0,
                            libelle: context.t('depannages_donnes'),
                            couleur: Couleurs.vert,
                            onTap: _historique,
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: _Compteur(
                            valeur: stats['depannagesRecus'] as int? ?? 0,
                            libelle: context.t('depannages_recus'),
                            couleur: Couleurs.bleu,
                            onTap: _historique,
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 18),
                  TitreSection(context.t('vendeurs_proches'), icone: Ic.storefrontOutlined),
                  if (!reseauActif)
                    Text(context.t('activer_reseau'), style: const TextStyle(fontSize: 17))
                  else if (proches.isEmpty)
                    Text(context.t('aucun_proche'), style: const TextStyle(fontSize: 17)),
                  for (final v in proches) ...[
                    Carte(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Expanded(
                                child: Text(
                                  v['nom'] as String? ?? '',
                                  style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700),
                                ),
                              ),
                              Text(
                                '${v['categoriePrincipale'] ?? ''} · ${v['emplacement'] ?? ''}',
                                style: const TextStyle(fontSize: 15, color: Couleurs.gris),
                              ),
                            ],
                          ),
                          LigneReputation(v),
                          const SizedBox(height: 10),
                          BoutonsContact.pour(v),
                          Align(
                            alignment: Alignment.centerRight,
                            child: BoutonSignaler(CibleSignalement.vendeur(v['id'] as String)),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 12),
                  ],
                  const SizedBox(height: 8),
                  Carte(
                    couleur: Couleurs.orangeClair,
                    bordure: Couleurs.orange,
                    onTap: _historique,
                    child: LigneCarte(
                      icone: Ic.savingsOutlined,
                      couleur: Couleurs.orange,
                      titre: context.t('a_recevoir', {'montant': primes}),
                      sousTitre: context.t('primes_redirection'),
                    ),
                  ),
                ],
              );
            },
          ),
        ),
      ),
    );
  }
}

class _CarteBadge extends StatelessWidget {
  const _CarteBadge(this.stats);
  final Map<String, dynamic> stats;

  @override
  Widget build(BuildContext context) {
    final fiable = stats['vendeurFiable'] == true;
    final moyenne = stats['moyenne'] as num?;
    return Carte(
      couleur: fiable ? Couleurs.vertClair : Colors.white,
      bordure: fiable ? Couleurs.vert : Couleurs.bordure,
      child: Row(
        children: [
          IconeRonde(
            fiable ? Ic.verifiedUserOutlined : Ic.shieldOutlined,
            couleur: fiable ? Couleurs.vert : Couleurs.gris,
            taille: 58,
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  fiable
                      ? context.t('vendeur_fiable')
                      : (moyenne != null
                            ? context.t('note_sur_5', {'note': moyenne.toString().replaceAll('.', ',')})
                            : context.t('pas_de_note')),
                  style: const TextStyle(fontSize: 21, fontWeight: FontWeight.w700),
                ),
                Text(
                  context.t(fiable ? 'merci_aider' : 'badge_pas_encore'),
                  style: const TextStyle(fontSize: 15, color: Couleurs.gris),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _Compteur extends StatelessWidget {
  const _Compteur({required this.valeur, required this.libelle, required this.couleur, required this.onTap});
  final int valeur;
  final String libelle;
  final Color couleur;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Carte(
      onTap: onTap,
      child: Column(
        children: [
          Text(
            '$valeur',
            style: TextStyle(fontSize: 40, fontWeight: FontWeight.w700, color: couleur),
          ),
          Text(
            libelle,
            textAlign: TextAlign.center,
            style: const TextStyle(fontSize: 15, color: Couleurs.gris),
          ),
        ],
      ),
    );
  }
}
