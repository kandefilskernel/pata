import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../api/api_client.dart';
import '../etat/session.dart';
import '../i18n/textes.dart';
import '../theme.dart';
import '../widgets/elements.dart';
import '../widgets/signaler.dart';
import 'annuaire.dart';
import 'historique.dart';
import '../widgets/icone_categorie.dart';
import '../widgets/icones.dart';
import '../widgets/metiers.dart';
import '../widgets/voix.dart';

/// Écran « Mon réseau » de la maquette : badge de confiance, dépannages, vendeurs proches, primes à recevoir.
class MonReseauEcran extends StatefulWidget {
  const MonReseauEcran({super.key});

  @override
  State<MonReseauEcran> createState() => _MonReseauEcranState();
}

class _MonReseauEcranState extends State<MonReseauEcran> {
  late Future<(Map<String, dynamic>, List<Map<String, dynamic>>)> _donnees = _charger();
  String? _categorie; // null = tous

  void _ouvrirAnnuaire(Metier metier) =>
      Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => AnnuaireEcran(metier: metier)));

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
    final session = context.watch<Session>();
    final reseauActif = session.reseauActif;
    // Commissionnaires, transporteurs, artisans… : pas de stock ni de dépannages, mais l'annuaire.
    final vendeur = session.estVendeur;

    return Scaffold(
      appBar: AppBar(title: Text(context.t('mon_reseau')), actions: const [EcouterEcran('aide_mon_reseau')]),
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
              final categories = <String>{
                for (final v in proches)
                  if (((v['categoriePrincipale'] as String?) ?? '').trim().isNotEmpty)
                    (v['categoriePrincipale'] as String).trim(),
              }.toList()..sort();
              final categorieActive = categories.contains(_categorie) ? _categorie : null;
              final affiches = categorieActive == null
                  ? proches
                  : proches.where((v) => (v['categoriePrincipale'] as String?)?.trim() == categorieActive).toList();

              return ListView(
                padding: const EdgeInsets.fromLTRB(20, 18, 20, 20),
                children: [
                  _CarteBadge(stats),
                  const SizedBox(height: 14),
                  if (!vendeur) _AutresMetiers(ouvrir: _ouvrirAnnuaire),
                  if (vendeur)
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
                  if (vendeur) ...[
                    const SizedBox(height: 18),
                    TitreSection(context.t('vendeurs_proches'), icone: Ic.storefrontOutlined),
                    if (!reseauActif)
                      Text(context.t('activer_reseau'), style: const TextStyle(fontSize: 17))
                    else if (proches.isEmpty)
                      Text(context.t('aucun_proche'), style: const TextStyle(fontSize: 17))
                    else ...[
                      if (categories.length > 1)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 12),
                          child: Wrap(
                            spacing: 8,
                            runSpacing: 8,
                            children: [
                              PuceCategorie(
                                nom: context.t('toutes_categories'),
                                icone: Ic.storefrontOutlined,
                                choisie: categorieActive == null,
                                onTap: () => setState(() => _categorie = null),
                              ),
                              for (final c in categories)
                                PuceCategorie(
                                  nom: c,
                                  icone: iconeCategorie(c),
                                  choisie: categorieActive == c,
                                  onTap: () => setState(() => _categorie = c),
                                ),
                            ],
                          ),
                        ),
                      if (affiches.isEmpty)
                        Text(context.t('aucun_dans_categorie'), style: const TextStyle(fontSize: 17)),
                    ],
                    for (final v in affiches) ...[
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
                            _LignePresence(v),
                            const SizedBox(height: 10),
                            BoutonsContact.pour(v),
                            Row(
                              children: [
                                BoutonEcouter(_resumeParle(context, v), taille: 44),
                                const Spacer(),
                                BoutonSignaler(CibleSignalement.vendeur(v['id'] as String)),
                              ],
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 12),
                    ],
                    const SizedBox(height: 8),
                    _AutresMetiers(ouvrir: _ouvrirAnnuaire),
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
                ],
              );
            },
          ),
        ),
      ),
    );
  }
}

/// « Autres métiers du réseau » : une grande carte par métier, qui ouvre son annuaire.
class _AutresMetiers extends StatelessWidget {
  const _AutresMetiers({required this.ouvrir});
  final ValueChanged<Metier> ouvrir;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SizedBox(height: 10),
        TitreSection(context.t('autres_metiers'), icone: Ic.peopleOutline),
        for (final m in Metier.services) ...[
          CarteMetier(metier: m, onTap: () => ouvrir(m)),
          const SizedBox(height: 10),
        ],
      ],
    );
  }
}

/// Un point vert + des mots : qui est vraiment là cette semaine, et qui aide les autres.
class _LignePresence extends StatelessWidget {
  const _LignePresence(this.vendeur);
  final Map<String, dynamic> vendeur;

  @override
  Widget build(BuildContext context) {
    final actif = vendeur['actif'] == true;
    final depannages = vendeur['depannagesDonnes'] as int? ?? 0;
    if (!actif && depannages == 0) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: 4),
      child: Wrap(
        spacing: 14,
        runSpacing: 2,
        children: [
          if (actif)
            Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Container(
                  width: 12,
                  height: 12,
                  decoration: const BoxDecoration(color: Couleurs.vert, shape: BoxShape.circle),
                ),
                const SizedBox(width: 6),
                Text(context.t('actif_recemment'), style: const TextStyle(fontSize: 15, color: Couleurs.vert)),
              ],
            ),
          if (depannages > 0)
            Text(
              context.t('aide_les_autres', {'n': depannages}),
              style: const TextStyle(fontSize: 15, color: Couleurs.gris),
            ),
        ],
      ),
    );
  }
}

/// Ce que dit la voix pour une carte : nom, catégorie, emplacement, puis ce qui compte (fiable, présent, dépanné).
String _resumeParle(BuildContext context, Map<String, dynamic> v) {
  final morceaux = <String>[
    v['nom'] as String? ?? '',
    if ((v['categoriePrincipale'] as String?)?.isNotEmpty ?? false) v['categoriePrincipale'] as String,
    if ((v['emplacement'] as String?)?.isNotEmpty ?? false) v['emplacement'] as String,
    if (v['vendeurFiable'] == true) context.t('vendeur_fiable'),
    if (v['actif'] == true) context.t('actif_recemment'),
    if ((v['depannagesDonnes'] as int? ?? 0) > 0) context.t('aide_les_autres', {'n': v['depannagesDonnes']}),
  ];
  return morceaux.join('. ');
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
