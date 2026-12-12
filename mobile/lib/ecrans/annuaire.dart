import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../api/api_client.dart';
import '../i18n/textes.dart';
import '../theme.dart';
import '../widgets/elements.dart';
import '../widgets/metiers.dart';
import '../widgets/signaler.dart';
import '../widgets/voix.dart';

/// Annuaire du réseau, pour un métier : les commissionnaires (ou transporteurs, artisans…) de ma ville,
/// les plus fiables d'abord, puis par quartier. Appel et WhatsApp en un clic, comme pour les collègues.
class AnnuaireEcran extends StatefulWidget {
  const AnnuaireEcran({super.key, required this.metier});
  final Metier metier;

  @override
  State<AnnuaireEcran> createState() => _AnnuaireEcranState();
}

class _AnnuaireEcranState extends State<AnnuaireEcran> {
  late Future<List<Map<String, dynamic>>> _personnes = _charger();

  Future<List<Map<String, dynamic>>> _charger() async {
    final liste = await context.read<ApiClient>().get('/services?metier=${widget.metier.cle}') as List<dynamic>;
    return liste.cast<Map<String, dynamic>>();
  }

  @override
  Widget build(BuildContext context) {
    final metier = widget.metier;
    return Scaffold(
      appBar: AppBar(title: Text(metier.nom(context)), actions: const [EcouterEcran('aide_annuaire')]),
      body: SafeArea(
        child: RefreshIndicator(
          onRefresh: () async {
            setState(() {
              _personnes = _charger();
            });
            await _personnes;
          },
          child: FutureBuilder(
            future: _personnes,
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
              final personnes = instantane.data;
              if (personnes == null) return const Center(child: CircularProgressIndicator());
              return ListView(
                padding: const EdgeInsets.fromLTRB(20, 18, 20, 20),
                children: [
                  Row(
                    children: [
                      IconeRonde(metier.icone, couleur: metier.couleur, taille: 58),
                      const SizedBox(width: 14),
                      Expanded(child: Text(metier.explication(context), style: const TextStyle(fontSize: 17))),
                    ],
                  ),
                  const SizedBox(height: 18),
                  if (personnes.isEmpty) Text(context.t('aucun_service'), style: const TextStyle(fontSize: 17)),
                  for (final p in personnes) ...[
                    _CartePersonne(personne: p, metier: metier),
                    const SizedBox(height: 12),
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

class _CartePersonne extends StatelessWidget {
  const _CartePersonne({required this.personne, required this.metier});
  final Map<String, dynamic> personne;
  final Metier metier;

  @override
  Widget build(BuildContext context) {
    final specialite = (personne['categoriePrincipale'] as String?)?.trim() ?? '';
    final quartiers = (personne['emplacement'] as String?)?.trim() ?? '';
    return Carte(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(personne['nom'] as String? ?? '', style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700)),
          if (specialite.isNotEmpty)
            Text(
              specialite,
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: metier.couleur),
            ),
          if (quartiers.isNotEmpty) Text(quartiers, style: const TextStyle(fontSize: 15, color: Couleurs.gris)),
          LigneReputation(personne),
          const SizedBox(height: 10),
          BoutonsContact.pour(personne),
          Row(
            children: [
              BoutonEcouter(
                [
                  personne['nom'] as String? ?? '',
                  if (specialite.isNotEmpty) specialite,
                  if (quartiers.isNotEmpty) quartiers,
                  if (personne['vendeurFiable'] == true) context.t('vendeur_fiable'),
                ].join('. '),
                taille: 44,
              ),
              const Spacer(),
              BoutonSignaler(CibleSignalement.vendeur(personne['id'] as String)),
            ],
          ),
        ],
      ),
    );
  }
}
