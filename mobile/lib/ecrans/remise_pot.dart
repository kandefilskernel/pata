import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../api/api_client.dart';
import '../etat/session.dart';
import '../i18n/textes.dart';
import '../theme.dart';
import '../widgets/elements.dart';
import '../widgets/icones.dart';
import '../widgets/voix.dart';
import 'carnet.dart';
import 'likelemba.dart' show questionOuiNon;
import 'likelemba_plus.dart' show AppelLikelemba;
import 'paiement_likelemba.dart' show PastilleOperateur, couleurOperateur;

/// Remise du pot : à chaque tour, ce que l'organisatrice a collecté est remis au bénéficiaire, avec une preuve.
/// Le bénéficiaire confirme « J'ai reçu mon pot » : alors le tour est clos et le groupe continue.
/// Pata ne touche jamais l'argent : il garde la preuve et l'accord des deux.
class BlocRemisePot extends StatelessWidget {
  const BlocRemisePot({
    super.key,
    required this.likelemba,
    required this.moiId,
    required this.occupe,
    required this.appeler,
    required this.ouvrir,
  });
  final Map<String, dynamic> likelemba;
  final String? moiId;
  final bool occupe;
  final AppelLikelemba appeler;
  final Future<void> Function(Widget ecran) ouvrir;

  List<Map<String, dynamic>> _liste(String cle) => ((likelemba[cle] as List<dynamic>?) ?? const []).cast<Map<String, dynamic>>();

  Future<void> _confirmer(BuildContext context, Map<String, dynamic> r, bool recu) async {
    if (!recu) {
      final sur = await questionOuiNon(
        context,
        context.tHorsBuild('vraiment_pot_pas_recu', {'montant': argentParle(r['montant'] as int, r['devise'] as String?)}),
        ouiCouleur: Couleurs.rouge,
      );
      if (!sur) return;
    }
    await appeler((api) => api.post('/likelembas/remises/${r['id']}/confirmation', {'recu': recu}));
  }

  @override
  Widget build(BuildContext context) {
    final devise = likelemba['devise'] as String?;
    final organisatrice = likelemba['jeSuisOrganisatrice'] == true;
    final remises = _liste('remises');
    final aRemettre = _liste('potsARemettre');

    // Ce que j'ai à confirmer : on dit avoir remis mon pot.
    final aConfirmer = remises.where((r) => r['beneficiaireId'] == moiId && r['statut'] != 'recue').toList();
    // Ce que l'organisatrice doit encore remettre (pas encore déclaré, ou refusé).
    final mesPots = organisatrice ? aRemettre.where((p) => p['statut'] == 'a_remettre' || p['statut'] == 'contestee').toList() : const <Map<String, dynamic>>[];
    final enAttente = organisatrice ? aRemettre.where((p) => p['statut'] == 'declaree').toList() : const <Map<String, dynamic>>[];
    final clos = remises.where((r) => r['statut'] == 'recue').toList();
    // Le groupe attend : tant que le pot d'un tour d'avant n'est pas confirmé, on ne cotise pas pour la suite.
    final tourActuel = (likelemba['tour'] as int?) ?? 0;
    final bloquant = aRemettre.where((p) => (p['tour'] as int) < tourActuel).firstOrNull;
    if (bloquant == null && aConfirmer.isEmpty && mesPots.isEmpty && enAttente.isEmpty && clos.isEmpty) return const SizedBox.shrink();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (bloquant != null || aConfirmer.isNotEmpty || mesPots.isNotEmpty || enAttente.isNotEmpty) const Etiquette('pots'),
        if (bloquant != null)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Icone(Ic.hourglassTop, color: Couleurs.orange),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(context.t('pot_bloque', {'tour': bloquant['tour'] as int, 'nom': bloquant['beneficiaire'] ?? ''}),
                      style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700, color: Couleurs.orange)),
                ),
              ],
            ),
          ),
        for (final r in aConfirmer)
          Carte(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        context.t(r['mode'] == 'mobile_money' ? 'pot_declare_mm' : 'pot_declare_especes', {
                          'nom': likelemba['organisatrice'] ?? '',
                          'montant': argent(r['montant'] as int, devise),
                        }),
                        style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700),
                      ),
                    ),
                    BoutonEcouter(
                      context.t('pot_declare_voix', {
                        'nom': likelemba['organisatrice'] ?? '',
                        'montant': argentParle(r['montant'] as int, devise),
                      }),
                    ),
                  ],
                ),
                if (r['operateur'] != null) ...[const SizedBox(height: 6), PastilleOperateur(r['operateur'] as String)],
                if (r['referenceTransaction'] != null)
                  Text('${r['referenceTransaction']}', style: const TextStyle(fontSize: 17, letterSpacing: 1, fontWeight: FontWeight.w700)),
                const SizedBox(height: 4),
                Text(context.t('verifier_sms'), style: const TextStyle(fontSize: 15, color: Couleurs.gris)),
                const SizedBox(height: 10),
                GrosBoutonAction(
                  icone: Ic.check,
                  texte: context.t(r['statut'] == 'contestee' ? 'pot_finalement_recu' : 'pot_oui_recu'),
                  onPressed: occupe ? null : () => _confirmer(context, r, true),
                ),
                if (r['statut'] == 'declaree') ...[
                  const SizedBox(height: 8),
                  GrosBoutonAction(
                    icone: Ic.close,
                    texte: context.t('pot_pas_recu'),
                    couleur: Couleurs.rouge,
                    onPressed: occupe ? null : () => _confirmer(context, r, false),
                  ),
                ],
              ],
            ),
          ),
        for (final p in mesPots) ...[
          const SizedBox(height: 8),
          if (p['statut'] == 'contestee')
            Padding(
              padding: const EdgeInsets.only(bottom: 4),
              child: Text(context.t('pot_conteste', {'tour': p['tour'] as int, 'nom': p['beneficiaire'] ?? ''}),
                  style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: Couleurs.rouge)),
            ),
          GrandeTuile(
            icone: Ic.payments,
            texte: context.t('remettre_pot', {'nom': p['beneficiaire'] ?? ''}),
            sousTexte: context.t('remettre_pot_sous', {'tour': p['tour'] as int, 'montant': argent(p['montant'] as int, devise)}),
            couleur: Couleurs.orange,
            choisie: true,
            onTap: occupe ? null : () => ouvrir(RemettrePotEcran(likelemba: likelemba, pot: p)),
          ),
        ],
        for (final p in enAttente)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Text(context.t('pot_en_attente', {'tour': p['tour'] as int, 'nom': p['beneficiaire'] ?? ''}),
                style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: Couleurs.bleu)),
          ),
        if (clos.isNotEmpty) ...[
          const Etiquette('pots_remis'),
          for (final r in clos)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Row(
                children: [
                  const Icone(Ic.check, color: Couleurs.vert),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      context.t(r['trancheParEquipe'] == true ? 'pot_remis_equipe' : 'pot_remis', {
                        'tour': r['tour'] as int,
                        'nom': r['beneficiaire'] ?? '',
                        'montant': argent(r['montant'] as int, devise),
                      }),
                      style: const TextStyle(fontSize: 16),
                    ),
                  ),
                ],
              ),
            ),
        ],
      ],
    );
  }
}

/// L'organisatrice dit comment elle a remis le pot : Mobile Money (avec la référence) ou espèces.
class RemettrePotEcran extends StatefulWidget {
  const RemettrePotEcran({super.key, required this.likelemba, required this.pot});
  final Map<String, dynamic> likelemba;
  final Map<String, dynamic> pot;

  @override
  State<RemettrePotEcran> createState() => _RemettrePotEcranState();
}

class _RemettrePotEcranState extends State<RemettrePotEcran> {
  String _mode = 'mobile_money';
  String? _operateur;
  final _reference = TextEditingController();
  bool _occupe = false;

  @override
  void dispose() {
    _reference.dispose();
    super.dispose();
  }

  bool get _valide =>
      _mode == 'especes' || (_operateur != null && RegExp(r'^[A-Za-z0-9][A-Za-z0-9.\-]{3,39}$').hasMatch(_reference.text.trim()));

  Future<void> _envoyer() async {
    final langue = context.read<Session>().langue;
    setState(() => _occupe = true);
    try {
      await context.read<ApiClient>().post('/likelembas/${widget.likelemba['id']}/remises', {
        'tour': widget.pot['tour'],
        'beneficiaireId': widget.pot['beneficiaireId'],
        'mode': _mode,
        if (_mode == 'mobile_money') ...{'operateur': _operateur, 'referenceTransaction': _reference.text.trim().toUpperCase()},
      });
      if (!mounted) return;
      annoncer(context, texte(langue, 'pot_envoye'));
      Navigator.of(context).pop();
    } on HorsLigneException {
      if (mounted) annoncer(context, texte(langue, 'hors_ligne'));
    } on ApiException catch (e) {
      if (mounted) annoncer(context, e.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final devise = widget.likelemba['devise'] as String?;
    final montant = widget.pot['montant'] as int;
    final nom = widget.pot['beneficiaire'] as String? ?? '';
    return Scaffold(
      appBar: AppBar(title: Text(context.t('remettre_pot_titre'))),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          Row(
            children: [
              Expanded(
                child: Text(context.t('pot_donnez', {'montant': argent(montant, devise), 'nom': nom}),
                    style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w800)),
              ),
              BoutonEcouter(context.t('pot_donnez', {'montant': argentParle(montant, devise), 'nom': nom})),
            ],
          ),
          const SizedBox(height: 20),
          GrandeTuile(
            icone: Ic.phoneAndroid,
            texte: context.t('mode_mobile_money'),
            couleur: Couleurs.bleu,
            choisie: _mode == 'mobile_money',
            onTap: () => setState(() => _mode = 'mobile_money'),
          ),
          const SizedBox(height: 10),
          GrandeTuile(
            icone: Ic.payments,
            texte: context.t('mode_especes'),
            couleur: Couleurs.vert,
            choisie: _mode == 'especes',
            onTap: () => setState(() => _mode = 'especes'),
          ),
          if (_mode == 'mobile_money') ...[
            const Etiquette('operateur'),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final op in ['mpesa', 'airtel', 'orange'])
                  ChoiceChip(
                    avatar: CircleAvatar(backgroundColor: couleurOperateur(op), radius: 9),
                    label: Text(context.t('op_$op'), style: const TextStyle(fontSize: 18)),
                    selected: _operateur == op,
                    onSelected: (_) => setState(() => _operateur = op),
                  ),
              ],
            ),
            const Etiquette('reference_transaction'),
            TextField(
              controller: _reference,
              textCapitalization: TextCapitalization.characters,
              style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800, letterSpacing: 1),
              onChanged: (_) => setState(() {}),
            ),
          ] else ...[
            const SizedBox(height: 12),
            Text(context.t('pot_especes_aide', {'nom': nom}), style: const TextStyle(fontSize: 16, color: Couleurs.gris)),
          ],
          const SizedBox(height: 24),
          GrosBoutonAction(
            icone: Ic.send,
            texte: context.t('pot_envoyer'),
            onPressed: _valide && !_occupe ? _envoyer : null,
          ),
        ],
      ),
    );
  }
}
