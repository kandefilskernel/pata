import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../api/api_client.dart';
import '../config.dart';
import '../donnees/synchro.dart';
import '../i18n/textes.dart';
import '../theme.dart';
import '../widgets/elements.dart';

/// Écran « Demandes du réseau » (section 7) : demandes reçues avec réponses Oui ou Non (section 5.2),
/// et la photo de l'article (Pata-modifications.md).
class DemandesReseauEcran extends StatefulWidget {
  const DemandesReseauEcran({super.key});

  @override
  State<DemandesReseauEcran> createState() => _DemandesReseauEcranState();
}

class _DemandesReseauEcranState extends State<DemandesReseauEcran> {
  late Future<List<Map<String, dynamic>>> _demandes = _charger();
  /// Réponses données sur cet écran, affichées tout de suite même hors-ligne.
  final Map<String, bool> _reponses = {};

  Future<List<Map<String, dynamic>>> _charger() async =>
      (await context.read<ApiClient>().get('/demandes/recues') as List<dynamic>).cast<Map<String, dynamic>>();

  Future<void> _repondre(String demandeId, bool disponible) async {
    setState(() => _reponses[demandeId] = disponible);
    await context.read<Synchro>().ajouter(TypeEnvoi.reponse, {'demandeId': demandeId, 'disponible': disponible});
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(context.t('demandes_reseau'))),
      body: SafeArea(
        child: RefreshIndicator(
          onRefresh: () async {
            setState(() {
              _demandes = _charger();
            });
            await _demandes;
          },
          child: FutureBuilder(
            future: _demandes,
            builder: (context, instantane) {
              if (instantane.hasError) {
                return ListView(padding: const EdgeInsets.all(20), children: [
                  Text(context.t(instantane.error is HorsLigneException ? 'hors_ligne' : 'erreur'),
                      style: const TextStyle(fontSize: 18, color: Couleurs.gris)),
                ]);
              }
              final demandes = instantane.data;
              if (demandes == null) return const Center(child: CircularProgressIndicator());

              bool? reponse(Map<String, dynamic> d) => _reponses[d['id']] ?? d['maReponse'] as bool?;
              final ouvertes = demandes.where((d) => d['statut'] == 'ouverte' && reponse(d) == null).toList();
              final traitees = demandes.where((d) => !ouvertes.contains(d)).toList();

              return ListView(
                padding: const EdgeInsets.fromLTRB(20, 4, 20, 20),
                children: [
                  Text(context.t('demandes_intro'), style: const TextStyle(fontSize: 16, color: Couleurs.gris)),
                  const SizedBox(height: 14),
                  if (demandes.isEmpty)
                    Text(context.t('aucune_demande'), style: const TextStyle(fontSize: 18, color: Couleurs.gris)),
                  for (final d in ouvertes) ...[
                    _CarteDemande(
                      demande: d,
                      surReponse: (disponible) => _repondre(d['id'] as String, disponible),
                    ),
                    const SizedBox(height: 12),
                  ],
                  if (traitees.isNotEmpty) ...[
                    const SizedBox(height: 6),
                    Text(context.t('deja_repondu'), style: const TextStyle(fontSize: 16, color: Couleurs.gris)),
                    const SizedBox(height: 10),
                    for (final d in traitees) ...[
                      _CarteDemande(demande: d, reponse: reponse(d)),
                      const SizedBox(height: 12),
                    ],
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

class _CarteDemande extends StatelessWidget {
  const _CarteDemande({required this.demande, this.surReponse, this.reponse});

  final Map<String, dynamic> demande;
  final ValueChanged<bool>? surReponse;
  final bool? reponse;

  @override
  Widget build(BuildContext context) {
    final produit = demande['produit'] as Map<String, dynamic>;
    final auteur = demande['auteur'] as Map<String, dynamic>;
    final photo = demande['photoArticle'] as String?;
    final active = surReponse != null;
    final minutes = DateTime.now().difference(DateTime.parse(demande['creeLe'] as String)).inMinutes;
    final quand = minutes < 60 ? 'il y a $minutes min' : 'il y a ${minutes ~/ 60} h';

    final String? etat = switch ((demande['statut'], reponse)) {
      (_, true) => context.t('vous_avez_repondu_oui'),
      (_, false) => context.t('vous_avez_repondu_non'),
      ('satisfaite', _) => context.t('demande_satisfaite'),
      _ => null,
    };

    return Carte(
      couleur: active ? Colors.white : const Color(0xFFF6EFE2),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              ClipRRect(
                borderRadius: BorderRadius.circular(12),
                child: SizedBox(
                  width: active ? 72 : 56,
                  height: active ? 72 : 56,
                  child: photo != null
                      ? Image.network(Config.fichier(photo), fit: BoxFit.cover)
                      : const ColoredBox(color: Color(0xFFF1E7D3), child: Icon(Icons.image_outlined, color: Couleurs.gris)),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(produit['nom'] as String,
                        style: TextStyle(fontSize: active ? 22 : 19, fontWeight: FontWeight.w700)),
                    Text('${auteur['nom'] ?? ''} · ${auteur['emplacement'] ?? ''} · $quand',
                        style: const TextStyle(fontSize: 15, color: Couleurs.gris)),
                    if (etat != null) Text(etat, style: const TextStyle(fontSize: 15, color: Couleurs.gris)),
                  ],
                ),
              ),
            ],
          ),
          if (active) ...[
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: FilledButton(
                    style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(54)),
                    onPressed: () => surReponse!(true),
                    child: Text(context.t('oui_j_en_ai')),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: OutlinedButton(
                    style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(54)),
                    onPressed: () => surReponse!(false),
                    child: Text(context.t('non')),
                  ),
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}
