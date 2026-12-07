import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../api/api_client.dart';
import '../i18n/textes.dart';
import '../theme.dart';
import '../widgets/elements.dart';
import '../widgets/icones.dart';
import '../widgets/voix.dart';
import 'carnet.dart';
import 'likelemba.dart' show questionOuiNon;
import 'paiement_likelemba.dart' show toursDe;

/// Appel au serveur qui renvoie la likelemba à jour (celui de l'écran de la likelemba).
typedef AppelLikelemba = Future<void> Function(Future<dynamic> Function(ApiClient api) appel, {String? succes});

List<Map<String, dynamic>> _membres(Map<String, dynamic> l) =>
    (l['membres'] as List<dynamic>).cast<Map<String, dynamic>>();

List<Map<String, dynamic>> _liste(Map<String, dynamic> l, String cle) =>
    ((l[cle] as List<dynamic>?) ?? const []).cast<Map<String, dynamic>>();

/// A encore un tour pas passé (avec deux parts, le deuxième peut l'être) : on peut l'échanger.
bool _tourAVenir(Map<String, dynamic> l, Map<String, dynamic> m) =>
    l['terminee'] != true && toursDe(m).any((t) => t > (l['tour'] as int));

/// N'a encore rien reçu : on peut le remplacer.
bool _rienRecu(Map<String, dynamic> l, Map<String, dynamic> m) =>
    l['terminee'] != true && toursDe(m).every((t) => t > (l['tour'] as int));

/// Un tour partagé (demi-part) ne s'échange pas.
bool _demiPart(Map<String, dynamic> m) => m['demiParts'] == 1;

/// Son prochain tour pas encore passé.
int? _prochainTour(Map<String, dynamic> l, Map<String, dynamic> m) =>
    toursDe(m).where((t) => t > (l['tour'] as int)).firstOrNull;

/// L'échange en attente où je suis (demandé par moi ou à moi), s'il y en a un.
Map<String, dynamic>? _echangeEnAttente(Map<String, dynamic> l, String? moiId) => _liste(l, 'echanges')
    .where((e) => e['statut'] == 'en_attente' && (e['demandeurId'] == moiId || e['autreId'] == moiId))
    .firstOrNull;

/// Je peux demander un échange : mon tour n'est pas passé et je n'ai pas déjà un échange en attente.
bool peutEchanger(Map<String, dynamic> l, String? moiId) {
  final moi = _membres(l).where((m) => m['id'] == moiId).firstOrNull;
  return moi != null && !_demiPart(moi) && _tourAVenir(l, moi) && _echangeEnAttente(l, moiId) == null;
}

/// Petite fenêtre : une liste de gros choix, chacun avec un numéro de tour ou une initiale.
Future<Map<String, dynamic>?> _choisir(
  BuildContext context, {
  required String titre,
  required List<Map<String, dynamic>> choix,
  required String Function(Map<String, dynamic>) libelle,
  String Function(Map<String, dynamic>)? pastille,
}) {
  Voix.dire(titre);
  return showDialog<Map<String, dynamic>>(
    context: context,
    builder: (context) => SimpleDialog(
      title: Row(
        children: [
          Expanded(child: Text(titre)),
          BoutonEcouter(titre),
        ],
      ),
      contentPadding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
      children: [
        for (final c in choix)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Carte(
              onTap: () => Navigator.of(context).pop(c),
              child: Row(
                children: [
                  if (pastille != null)
                    CircleAvatar(
                      radius: 16,
                      backgroundColor: Couleurs.bordure,
                      child: Text(pastille(c), style: const TextStyle(fontWeight: FontWeight.w700, color: Couleurs.texte)),
                    )
                  else
                    Initiale('${c['nom']}'),
                  const SizedBox(width: 12),
                  Expanded(child: Text(libelle(c), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700))),
                ],
              ),
            ),
          ),
        TextButton(onPressed: () => Navigator.of(context).pop(), child: Text(context.t('annuler'))),
      ],
    ),
  ).whenComplete(Voix.arreter);
}

/// « Échanger mon tour » : je choisis avec qui (son tour pas encore passé), et je peux dire pourquoi.
Future<void> demanderEchange(BuildContext context, Map<String, dynamic> l, String? moiId, AppelLikelemba appeler) async {
  final possibles = _membres(l).where((m) => m['id'] != moiId && !_demiPart(m) && _tourAVenir(l, m)).toList();
  if (possibles.isEmpty) {
    annoncer(context, context.tHorsBuild('aucun_echange_possible'));
    return;
  }
  final avec = await _choisir(
    context,
    titre: context.tHorsBuild('echanger_avec'),
    choix: possibles,
    libelle: (m) => '${m['nom']}',
    pastille: (m) => '${_prochainTour(l, m)}',
  );
  if (avec == null || !context.mounted) return;
  final motif = TextEditingController();
  final ok = await showDialog<bool>(
    context: context,
    builder: (context) => AlertDialog(
      title: Text(context.t('echange_tour_nom', {'tour': _prochainTour(l, avec) ?? '', 'nom': avec['nom']})),
      content: TextField(
        controller: motif,
        maxLength: 200,
        textCapitalization: TextCapitalization.sentences,
        style: const TextStyle(fontSize: 18),
        decoration: InputDecoration(labelText: context.t('pourquoi_facultatif')),
      ),
      actionsOverflowDirection: VerticalDirection.up,
      actionsOverflowButtonSpacing: 10,
      actions: [
        GrosBoutonAction(
          icone: Ic.echanger,
          texte: context.t('echanger_mon_tour'),
          onPressed: () => Navigator.of(context).pop(true),
        ),
        TextButton(onPressed: () => Navigator.of(context).pop(false), child: Text(context.t('annuler'))),
      ],
    ),
  );
  final pourquoi = motif.text.trim();
  motif.dispose();
  if (ok != true) return;
  await appeler(
    (api) => api.post('/likelembas/${l['id']}/echanges', {'avecId': avec['id'], if (pourquoi.isNotEmpty) 'motif': pourquoi}),
    succes: 'demande_echange_envoyee',
  );
}

/// L'échange en attente qui me concerne : à moi de répondre, ou j'attends (et je peux annuler).
/// Puis ce qui a changé dans le groupe : échanges acceptés et remplacements.
class BlocEchanges extends StatelessWidget {
  const BlocEchanges({super.key, required this.likelemba, required this.moiId, required this.occupe, required this.appeler});
  final Map<String, dynamic> likelemba;
  final String? moiId;
  final bool occupe;
  final AppelLikelemba appeler;

  @override
  Widget build(BuildContext context) {
    final l = likelemba;
    final enAttente = _echangeEnAttente(l, moiId);
    final changements = [
      for (final e in _liste(l, 'echanges').where((e) => e['statut'] == 'accepte'))
        context.t('echange_fait', {'a': e['demandeur'] ?? '', 'b': e['autre'] ?? ''}),
      for (final r in _liste(l, 'remplacements'))
        context.t('a_remplace', {'nouvelle': r['remplacante'] ?? '', 'ancienne': r['sortante'] ?? '', 'tour': r['ordre'] ?? ''}),
    ];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (enAttente != null && enAttente['autreId'] == moiId) ...[
          const SizedBox(height: 10),
          _demandeRecue(context, enAttente),
        ] else if (enAttente != null) ...[
          const SizedBox(height: 10),
          Carte(
            couleur: Couleurs.orangeClair,
            bordure: Couleurs.orange,
            child: Row(
              children: [
                const Icone(Ic.echanger, color: Couleurs.orange),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(context.t('j_attends_echange', {'nom': enAttente['autre'] ?? ''}),
                      style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
                ),
                TextButton(
                  onPressed: occupe
                      ? null
                      : () => appeler((api) => api.post('/likelembas/${l['id']}/echanges/${enAttente['id']}/annuler', {})),
                  child: Text(context.t('annuler')),
                ),
              ],
            ),
          ),
        ],
        for (final c in changements)
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Row(
              children: [
                const Icone(Ic.echanger, size: 20, color: Couleurs.gris),
                const SizedBox(width: 8),
                Expanded(child: Text(c, style: const TextStyle(fontSize: 15, color: Couleurs.gris))),
              ],
            ),
          ),
      ],
    );
  }

  Widget _demandeRecue(BuildContext context, Map<String, dynamic> e) {
    final question = context.t('veut_echanger', {
      'nom': e['demandeur'] ?? '',
      'sien': e['tourDemandeur'] ?? '',
      'votre': e['tourAutre'] ?? '',
    });
    final motif = e['motif'] as String?;
    final url = '/likelembas/${likelemba['id']}/echanges/${e['id']}/reponse';
    return Carte(
      couleur: Couleurs.orangeClair,
      bordure: Couleurs.orange,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Icone(Ic.echanger, size: 30, color: Couleurs.orange),
              const SizedBox(width: 10),
              Expanded(child: Text(question, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800))),
              BoutonEcouter(motif == null ? question : '$question. $motif'),
            ],
          ),
          if (motif != null) Text('« $motif »', style: const TextStyle(fontSize: 16, color: Couleurs.gris)),
          const SizedBox(height: 10),
          GrosBoutonAction(
            icone: Ic.check,
            texte: context.t('accepter'),
            onPressed: occupe ? null : () => appeler((api) => api.post(url, {'accepte': true})),
          ),
          const SizedBox(height: 8),
          GrosBoutonAction(
            icone: Ic.close,
            texte: context.t('refuser'),
            couleur: Couleurs.rouge,
            onPressed: occupe ? null : () => appeler((api) => api.post(url, {'accepte': false})),
          ),
        ],
      ),
    );
  }
}

/// L'organisatrice remplace un membre qui part : qui part, puis qui prend sa place (même marché).
Future<void> remplacerMembre(BuildContext context, Map<String, dynamic> l, String? moiId, AppelLikelemba appeler) async {
  final partants = _membres(l).where((m) => m['id'] != moiId && _rienRecu(l, m)).toList();
  if (partants.isEmpty) {
    annoncer(context, context.tHorsBuild('aucun_echange_possible'));
    return;
  }
  final titrePart = context.tHorsBuild('qui_part');
  final titreRemplace = context.tHorsBuild('qui_le_remplace');
  final aucune = context.tHorsBuild('aucune_remplacante');
  final api = context.read<ApiClient>();
  final sortant = await _choisir(
    context,
    titre: titrePart,
    choix: partants,
    libelle: (m) => '${m['nom']}',
    pastille: (m) => '${m['ordre']}',
  );
  if (sortant == null || !context.mounted) return;

  List<Map<String, dynamic>> collegues;
  try {
    collegues = (await api.get('/vendeurs/proches') as List<dynamic>).cast<Map<String, dynamic>>();
  } on HorsLigneException {
    if (context.mounted) annoncer(context, context.tHorsBuild('hors_ligne'));
    return;
  } on ApiException catch (e) {
    if (context.mounted) annoncer(context, e.message);
    return;
  }
  final dejaMembres = _membres(l).map((m) => m['id']).toSet();
  collegues = collegues.where((c) => !dejaMembres.contains(c['id'])).toList();
  if (!context.mounted) return;
  if (collegues.isEmpty) {
    annoncer(context, aucune);
    return;
  }
  final nouvelle = await _choisir(context, titre: titreRemplace, choix: collegues, libelle: (c) => '${c['nom']}');
  if (nouvelle == null || !context.mounted) return;
  final sur = await questionOuiNon(
    context,
    context.tHorsBuild(
        'vraiment_remplacer', {'nouvelle': nouvelle['nom'], 'ancienne': sortant['nom'], 'tour': toursDe(sortant).join(' et ')}),
  );
  if (!sur) return;
  await appeler(
    (api) => api.post('/likelembas/${l['id']}/remplacer', {'sortantId': sortant['id'], 'remplacanteId': nouvelle['id']}),
    succes: 'enregistre',
  );
}

/// La caisse sociale : combien il y a dedans, les aides données ; l'organisatrice note une aide.
class CarteCaisseSociale extends StatelessWidget {
  const CarteCaisseSociale({super.key, required this.likelemba, required this.occupe, required this.appeler});
  final Map<String, dynamic> likelemba;
  final bool occupe;
  final AppelLikelemba appeler;

  @override
  Widget build(BuildContext context) {
    final l = likelemba;
    final caisse = l['caisseSociale'] as Map<String, dynamic>;
    final devise = l['devise'] as String?;
    final sorties = ((caisse['sorties'] as List<dynamic>?) ?? const []).cast<Map<String, dynamic>>();
    final solde = context.t('caisse_solde', {'montant': argent(caisse['solde'] as int, devise)});
    final parTour = context.t('caisse_par_tour_court', {'montant': argent(caisse['parTour'] as int, devise)});

    return Carte(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              const Icone(Ic.caisseSociale, size: 30, color: Couleurs.rouge),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(context.t('caisse_sociale'), style: const TextStyle(fontSize: 15, color: Couleurs.gris)),
                    Text(solde, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
                  ],
                ),
              ),
              BoutonEcouter('${context.t('caisse_sociale')}. $solde. $parTour'),
            ],
          ),
          Text(parTour, style: const TextStyle(fontSize: 15, color: Couleurs.gris)),
          for (final s in sorties)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(
                context.t('aide_donnee', {'montant': argent(s['montant'] as int, devise), 'nom': s['beneficiaire'] ?? '', 'motif': s['motif'] ?? ''}),
                style: const TextStyle(fontSize: 15),
              ),
            ),
          if (l['jeSuisOrganisatrice'] == true) ...[
            const SizedBox(height: 8),
            GrosBoutonAction(
              icone: Ic.caisseSociale,
              texte: context.t('donner_aide'),
              couleur: Couleurs.rouge,
              onPressed: occupe || (caisse['solde'] as int) <= 0 ? null : () => _donner(context),
            ),
          ],
        ],
      ),
    );
  }

  Future<void> _donner(BuildContext context) async {
    final l = likelemba;
    final beneficiaire = await _choisir(
      context,
      titre: context.tHorsBuild('aide_a'),
      choix: _membres(l),
      libelle: (m) => '${m['nom']}',
    );
    if (beneficiaire == null || !context.mounted) return;
    final montant = TextEditingController();
    final motif = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (context) => StatefulBuilder(
        builder: (context, maj) => AlertDialog(
          title: Text('${context.t('donner_aide')} · ${beneficiaire['nom']}'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: montant,
                keyboardType: TextInputType.number,
                inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w700),
                decoration: InputDecoration(
                  labelText: context.t('montant'),
                  suffixText: l['devise'] == 'USD' ? r'$' : 'FC',
                ),
                onChanged: (_) => maj(() {}),
              ),
              TextField(
                controller: motif,
                maxLength: 200,
                textCapitalization: TextCapitalization.sentences,
                style: const TextStyle(fontSize: 18),
                decoration: InputDecoration(labelText: context.t('motif_aide')),
                onChanged: (_) => maj(() {}),
              ),
            ],
          ),
          actions: [
            TextButton(onPressed: () => Navigator.of(context).pop(false), child: Text(context.t('annuler'))),
            FilledButton(
              onPressed: (int.tryParse(montant.text) ?? 0) > 0 && motif.text.trim().isNotEmpty
                  ? () => Navigator.of(context).pop(true)
                  : null,
              child: Text(context.t('enregistrer')),
            ),
          ],
        ),
      ),
    );
    final valeur = int.tryParse(montant.text) ?? 0;
    final pourquoi = motif.text.trim();
    montant.dispose();
    motif.dispose();
    if (ok != true) return;
    await appeler(
      (api) => api.post('/likelembas/${l['id']}/caisse-sociale/sorties',
          {'beneficiaireId': beneficiaire['id'], 'montant': valeur, 'motif': pourquoi}),
      succes: 'enregistre',
    );
  }
}

/// Sous le nom d'un membre : son amende de retard, en rouge (calculée par le serveur pour tout le groupe).
class LigneAmende extends StatelessWidget {
  const LigneAmende({super.key, required this.membre, required this.devise});
  final Map<String, dynamic> membre;
  final String? devise;

  @override
  Widget build(BuildContext context) {
    final amende = membre['amende'] as Map<String, dynamic>?;
    if (amende == null || (amende['montant'] as int) <= 0) return const SizedBox.shrink();
    return Row(
      children: [
        const Icone(Ic.amende, size: 18, color: Couleurs.rouge),
        const SizedBox(width: 6),
        Expanded(
          child: Text(
            context.t('amende_membre', {'montant': argent(amende['montant'] as int, devise), 'n': amende['jours']}),
            style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: Couleurs.rouge),
          ),
        ),
      ],
    );
  }
}
