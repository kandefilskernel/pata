import 'dart:async';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import 'package:provider/provider.dart';
import 'package:qr_flutter/qr_flutter.dart';
import 'package:uuid/uuid.dart';

import '../api/api_client.dart';
import '../donnees/code_especes.dart';
import '../donnees/coffre_likelemba.dart';
import '../donnees/sms_operateur.dart';
import '../donnees/synchro.dart';
import '../etat/session.dart';
import '../i18n/textes.dart';
import '../theme.dart';
import '../widgets/elements.dart';
import 'carnet.dart';

/// Paiements de likelemba en double validation. Pata ne détient jamais l'argent :
/// il va directement du cotisant au receveur ; Pata garde la preuve et l'accord des deux.

/// Le tour pour lequel on paie aujourd'hui (le premier si la likelemba n'a pas commencé).
int tourAPayer(Map<String, dynamic> l) => (l['tour'] as int) < 1 ? 1 : l['tour'] as int;

List<Map<String, dynamic>> membresDe(Map<String, dynamic> l) => (l['membres'] as List<dynamic>).cast<Map<String, dynamic>>();

String nomDe(Map<String, dynamic> l, String? id) =>
    membresDe(l).where((m) => m['id'] == id).map((m) => m['nom'] as String).firstOrNull ?? '?';

/// « 2026-12-05T09:12:00Z » → « 05/12/2026 10:12 » (heure du téléphone).
String dateHeure(String? iso) {
  if (iso == null) return '—';
  final d = DateTime.tryParse(iso)?.toLocal();
  if (d == null) return iso;
  String deux(int n) => n.toString().padLeft(2, '0');
  return '${deux(d.day)}/${deux(d.month)}/${d.year} ${deux(d.hour)}:${deux(d.minute)}';
}

/// Le bénéficiaire du tour, et l'organisatrice si elle sert de trésorière (si ce n'est pas moi).
List<Map<String, dynamic>> receveursPossibles(Map<String, dynamic> l, String? moiId) {
  final tour = tourAPayer(l);
  final membres = membresDe(l);
  final beneficiaire = membres.where((m) => m['ordre'] == tour).firstOrNull;
  final organisatrice = membres.where((m) => m['id'] == l['organisatriceId']).firstOrNull;
  return [
    if (beneficiaire != null && beneficiaire['id'] != moiId) beneficiaire,
    if (organisatrice != null && organisatrice['id'] != moiId && organisatrice['id'] != beneficiaire?['id']) organisatrice,
  ];
}

// ───────────────────────── Payer ma cotisation ─────────────────────────

class PayerCotisationEcran extends StatefulWidget {
  const PayerCotisationEcran({super.key, required this.likelemba});
  final Map<String, dynamic> likelemba;

  @override
  State<PayerCotisationEcran> createState() => _PayerCotisationEcranState();
}

class _PayerCotisationEcranState extends State<PayerCotisationEcran> {
  late final Map<String, dynamic> _l = widget.likelemba;
  late final String? _moiId = context.read<Session>().profil?['id'] as String?;
  late final List<Map<String, dynamic>> _receveurs = receveursPossibles(_l, _moiId);
  late String? _receveurId = _receveurs.firstOrNull?['id'] as String?;
  String _mode = 'mobile_money';
  final _sms = TextEditingController();
  final _reference = TextEditingController();
  final _code = TextEditingController();
  String? _operateur;
  SmsLu? _lu;
  bool _occupe = false;

  Map<String, dynamic>? get _receveur => _receveurs.where((r) => r['id'] == _receveurId).firstOrNull;

  @override
  void initState() {
    super.initState();
    _operateur = _receveur?['operateur'] as String?;
  }

  @override
  void dispose() {
    _sms.dispose();
    _reference.dispose();
    _code.dispose();
    super.dispose();
  }

  void _lireSms(String texteSms) {
    final lu = texteSms.trim().isEmpty ? null : lireSmsOperateur(texteSms);
    setState(() {
      _lu = lu;
      if (lu?.reference != null) _reference.text = lu!.reference!;
      if (lu?.operateur != null) _operateur = lu!.operateur;
    });
  }

  Future<void> _coller() async {
    final presse = await Clipboard.getData(Clipboard.kTextPlain);
    final contenu = presse?.text ?? '';
    if (contenu.isEmpty) return;
    _sms.text = contenu;
    _lireSms(contenu);
  }

  Future<void> _copier(String valeur) async {
    final langue = context.read<Session>().langue;
    await Clipboard.setData(ClipboardData(text: valeur));
    if (mounted) annoncer(context, texte(langue, 'copie'));
  }

  Future<void> _scanner() async {
    final code = await Navigator.of(context).push<String>(MaterialPageRoute(
      builder: (_) => ScannerCodeEcran(likelembaId: _l['id'] as String, tour: tourAPayer(_l), payeurId: _moiId ?? ''),
    ));
    if (code != null && mounted) setState(() => _code.text = code);
  }

  bool get _valide {
    if (_receveur == null || _occupe) return false;
    if (_mode == 'mobile_money') {
      return _operateur != null && RegExp(r'^[A-Za-z0-9][A-Za-z0-9.\-]{3,39}$').hasMatch(_reference.text.trim());
    }
    return _code.text.isEmpty || RegExp(r'^(\d{4}|\d{8})$').hasMatch(_code.text);
  }

  Future<void> _declarer() async {
    final langue = context.read<Session>().langue;
    final synchro = context.read<Synchro>();
    final api = context.read<ApiClient>();
    final nom = _receveur!['nom'] as String;
    final id = const Uuid().v4();
    final smsBrut = _sms.text.trim();
    setState(() => _occupe = true);
    // Enregistré d'abord sur le téléphone (chiffré, avec l'heure réelle), puis envoyé dès que possible.
    await CoffreLikelemba.garderDeclaration({
      'id': id,
      'likelembaId': _l['id'],
      'tour': tourAPayer(_l),
      'receveurId': _receveurId,
      'mode': _mode,
      'montant': _l['montant'],
      'devise': _l['devise'],
      if (_mode == 'mobile_money') ...{
        'operateur': _operateur,
        'referenceTransaction': _reference.text.trim().toUpperCase(),
        if (smsBrut.isNotEmpty) 'smsBrutHash': empreinteSms(smsBrut),
        if (smsBrut.isNotEmpty) 'smsBrut': smsBrut,
      },
      if (_mode == 'especes' && _code.text.isNotEmpty) 'code': _code.text,
      'dateDeclarationLocal': DateTime.now().toUtc().toIso8601String(),
    });
    await synchro.ajouter(TypeEnvoi.paiementLikelemba, {'id': id});
    await synchro.envoyer();

    final reste = await CoffreLikelemba.declaration(id);
    String message;
    if (reste == null) {
      // Accepté par le serveur : validé tout de suite si le code espèces concordait.
      var statut = 'declare';
      try {
        final liste = (await api.get('/likelembas') as List<dynamic>).cast<Map<String, dynamic>>();
        final l = liste.where((x) => x['id'] == _l['id']).firstOrNull;
        final p = (l?['paiements'] as List<dynamic>?)?.cast<Map<String, dynamic>>().where((p) => p['id'] == id).firstOrNull;
        statut = p?['statut'] as String? ?? statut;
      } on HorsLigneException {
        // On garde « déclaré ».
      } on ApiException {
        // Idem.
      }
      message = _mode == 'mobile_money'
          ? texte(langue, 'paiement_declare', {'nom': nom})
          : texte(langue, statut == 'valide' ? 'remise_validee' : 'remise_declaree', {'nom': nom});
    } else if (reste['erreur'] != null) {
      message = '${reste['erreur']}';
    } else {
      message = texte(langue, 'paiement_en_attente_reseau');
    }
    if (!mounted) return;
    setState(() => _occupe = false);
    annoncer(context, message);
    if (reste?['erreur'] == null) Navigator.of(context).pop(true);
  }

  @override
  Widget build(BuildContext context) {
    final montant = argent(_l['montant'] as int, _l['devise'] as String?);
    final receveur = _receveur;
    final lu = _lu;
    return Scaffold(
      appBar: AppBar(title: Text(context.t('payer_ma_cotisation'))),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(20, 8, 20, 24),
          children: [
            Text('${_l['nom']} · ${context.t('tour_n', {'n': tourAPayer(_l)})}',
                style: const TextStyle(fontSize: 17, color: Couleurs.gris)),
            Text(montant, style: const TextStyle(fontSize: 32, fontWeight: FontWeight.w800)),
            const Etiquette('payer_a'),
            Wrap(
              spacing: 8,
              runSpacing: 6,
              children: [
                for (final r in _receveurs)
                  ChoiceChip(
                    label: Text(
                      r['id'] == _l['organisatriceId'] && r['ordre'] != tourAPayer(_l)
                          ? context.t('organisatrice_tresoriere', {'nom': r['nom']})
                          : '${r['nom']}',
                      style: const TextStyle(fontSize: 17),
                    ),
                    selected: _receveurId == r['id'],
                    onSelected: (_) => setState(() {
                      _receveurId = r['id'] as String;
                      _operateur = r['operateur'] as String? ?? _operateur;
                    }),
                  ),
              ],
            ),
            const SizedBox(height: 14),
            SegmentedButton<String>(
              segments: [
                ButtonSegment(value: 'mobile_money', icon: const Icon(Icons.phone_android), label: Text(context.t('mode_mobile_money'))),
                ButtonSegment(value: 'especes', icon: const Icon(Icons.payments_outlined), label: Text(context.t('mode_especes'))),
              ],
              selected: {_mode},
              onSelectionChanged: (s) => setState(() => _mode = s.first),
            ),
            const SizedBox(height: 16),
            if (receveur == null)
              const SizedBox.shrink()
            else if (_mode == 'mobile_money') ...[
              // Étape 1 : numéro, montant exact et devise, copiables d'une touche.
              Text(context.t('etape_1_envoyer'), style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
              const SizedBox(height: 8),
              Carte(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    _LigneCopiable(
                      titre: receveur['operateur'] != null
                          ? '${receveur['nom']} · ${context.t('op_${receveur['operateur']}')}'
                          : '${receveur['nom']}',
                      valeur: '${receveur['numeroMobile'] ?? ''}',
                      onCopier: () => _copier('${receveur['numeroMobile'] ?? ''}'),
                    ),
                    const Divider(),
                    _LigneCopiable(
                      titre: context.t('recu_montant'),
                      valeur: montant,
                      onCopier: () => _copier('${_l['montant']}'),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 12),
              Text(context.t('etape_2_canal'), style: const TextStyle(fontSize: 16)),
              const SizedBox(height: 16),
              Text(context.t('etape_3_declarer'), style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
              const SizedBox(height: 8),
              TextField(
                controller: _sms,
                minLines: 3,
                maxLines: 6,
                decoration: InputDecoration(hintText: context.t('sms_ici')),
                onChanged: _lireSms,
              ),
              Align(
                alignment: Alignment.centerLeft,
                child: TextButton.icon(onPressed: _coller, icon: const Icon(Icons.content_paste), label: Text(context.t('coller_sms'))),
              ),
              if (lu != null)
                Text(
                  context.t('sms_lu', {
                    'details': [
                      if (lu.operateur != null) context.t('op_${lu.operateur}'),
                      if (lu.montant != null) argent(lu.montant!, lu.devise),
                      if (lu.reference != null) lu.reference!,
                    ].join(' · '),
                  }),
                  style: const TextStyle(fontSize: 15, color: Couleurs.gris),
                ),
              if (lu?.montant != null && (lu!.montant != _l['montant'] || (lu.devise ?? _l['devise']) != _l['devise']))
                Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: Text(
                    context.t('montant_different', {'lu': argent(lu.montant!, lu.devise), 'attendu': montant}),
                    style: const TextStyle(fontSize: 16, color: Couleurs.rouge, fontWeight: FontWeight.w700),
                  ),
                ),
              const Etiquette('operateur'),
              Wrap(
                spacing: 8,
                children: [
                  for (final op in ['mpesa', 'airtel', 'orange'])
                    ChoiceChip(
                      label: Text(context.t('op_$op')),
                      selected: _operateur == op,
                      onSelected: (_) => setState(() => _operateur = op),
                    ),
                ],
              ),
              const Etiquette('reference_transaction'),
              TextField(
                controller: _reference,
                textCapitalization: TextCapitalization.characters,
                style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700, letterSpacing: 1),
                onChanged: (_) => setState(() {}),
              ),
              const SizedBox(height: 24),
              FilledButton(onPressed: _valide ? _declarer : null, child: Text(context.t('declarer_paiement'))),
            ] else ...[
              Text(context.t('especes_etape_1', {'montant': montant, 'nom': receveur['nom']}),
                  style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
              const SizedBox(height: 8),
              Text(context.t('especes_etape_2'), style: const TextStyle(fontSize: 16)),
              const SizedBox(height: 8),
              Text(context.t('especes_etape_3'), style: const TextStyle(fontSize: 16)),
              const SizedBox(height: 14),
              OutlinedButton.icon(onPressed: _scanner, icon: const Icon(Icons.qr_code_scanner), label: Text(context.t('scanner_qr'))),
              const Etiquette('code_4_chiffres'),
              TextField(
                controller: _code,
                keyboardType: TextInputType.number,
                inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(8)],
                style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w800, letterSpacing: 8),
                decoration: InputDecoration(helperText: _code.text.length == 8 ? context.t('code_qr_lu') : null),
                onChanged: (_) => setState(() {}),
              ),
              if (_code.text.isEmpty)
                Padding(
                  padding: const EdgeInsets.only(top: 6),
                  child: Text(context.t('sans_code', {'nom': receveur['nom']}),
                      style: const TextStyle(fontSize: 15, color: Couleurs.gris)),
                ),
              const SizedBox(height: 24),
              FilledButton(onPressed: _valide ? _declarer : null, child: Text(context.t('declarer_remise'))),
            ],
          ],
        ),
      ),
    );
  }
}

class _LigneCopiable extends StatelessWidget {
  const _LigneCopiable({required this.titre, required this.valeur, required this.onCopier});
  final String titre;
  final String valeur;
  final VoidCallback onCopier;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(titre, style: const TextStyle(fontSize: 15, color: Couleurs.gris)),
              SelectableText(valeur, style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800)),
            ],
          ),
        ),
        IconButton.filledTonal(
          onPressed: onCopier,
          icon: const Icon(Icons.copy),
          tooltip: context.t('copier'),
        ),
      ],
    );
  }
}

/// Le cotisant scanne le QR du receveur : on n'accepte que le QR de ce paiement.
class ScannerCodeEcran extends StatefulWidget {
  const ScannerCodeEcran({super.key, required this.likelembaId, required this.tour, required this.payeurId});
  final String likelembaId;
  final int tour;
  final String payeurId;

  @override
  State<ScannerCodeEcran> createState() => _ScannerCodeEcranState();
}

class _ScannerCodeEcranState extends State<ScannerCodeEcran> {
  bool _fini = false;
  String? _avertissement;

  void _lu(BarcodeCapture capture) {
    if (_fini) return;
    for (final b in capture.barcodes) {
      final brut = b.rawValue;
      if (brut == null) continue;
      final code = lireQr(brut, widget.likelembaId, widget.tour, widget.payeurId);
      if (code != null) {
        _fini = true;
        Navigator.of(context).pop(code);
        return;
      }
      if (_avertissement == null) setState(() => _avertissement = context.t('qr_pas_bon'));
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(context.t('scanner_qr'))),
      body: Stack(
        children: [
          MobileScanner(onDetect: _lu),
          if (_avertissement != null)
            Positioned(
              left: 16,
              right: 16,
              bottom: 32,
              child: Carte(
                couleur: Couleurs.orangeClair,
                bordure: Couleurs.orange,
                child: Text(_avertissement!, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
              ),
            ),
        ],
      ),
    );
  }
}

// ───────────────────────── Recevoir des espèces (côté receveur) ─────────────────────────

/// Le receveur choisit qui lui remet l'argent, puis montre un QR et un code à 4 chiffres,
/// calculés sur son téléphone même sans internet.
class RecevoirEspecesEcran extends StatefulWidget {
  const RecevoirEspecesEcran({super.key, required this.likelemba});
  final Map<String, dynamic> likelemba;

  @override
  State<RecevoirEspecesEcran> createState() => _RecevoirEspecesEcranState();
}

class _RecevoirEspecesEcranState extends State<RecevoirEspecesEcran> {
  Map<String, dynamic>? _payeur;
  Timer? _minuterie;

  @override
  void initState() {
    super.initState();
    // Le code change toutes les 10 minutes : on redessine régulièrement.
    _minuterie = Timer.periodic(const Duration(seconds: 20), (_) {
      if (mounted) setState(() {});
    });
  }

  @override
  void dispose() {
    _minuterie?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l = widget.likelemba;
    final tour = tourAPayer(l);
    final cle = l['maCle'] as String?;
    final beneficiaireOrdre = tour;
    final doivent = membresDe(l)
        .where((m) => m['moi'] != true && m['aCotise'] != true && m['ordre'] != beneficiaireOrdre)
        .toList();
    final payeur = _payeur;

    return Scaffold(
      appBar: AppBar(title: Text(context.t('recevoir_especes'))),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(20, 8, 20, 24),
          children: [
            Text('${l['nom']} · ${context.t('tour_n', {'n': tour})} · ${argent(l['montant'] as int, l['devise'] as String?)}',
                style: const TextStyle(fontSize: 17, color: Couleurs.gris)),
            const SizedBox(height: 12),
            if (cle == null)
              Text(context.t('pas_de_cle'), style: const TextStyle(fontSize: 18, color: Couleurs.rouge))
            else if (payeur == null) ...[
              Text(context.t('qui_vous_paie'), style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700)),
              const SizedBox(height: 10),
              if (doivent.isEmpty) Text(context.t('personne_doit'), style: const TextStyle(fontSize: 17, color: Couleurs.gris)),
              for (final m in doivent)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Carte(
                    onTap: () => setState(() => _payeur = m),
                    child: Row(
                      children: [
                        const Icon(Icons.person_outline, size: 28),
                        const SizedBox(width: 12),
                        Expanded(child: Text('${m['nom']}', style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w700))),
                        const Icon(Icons.chevron_right, color: Couleurs.gris),
                      ],
                    ),
                  ),
                ),
            ] else
              ..._code(context, l, tour, cle, payeur),
          ],
        ),
      ),
    );
  }

  List<Widget> _code(BuildContext context, Map<String, dynamic> l, int tour, String cle, Map<String, dynamic> payeur) {
    final f = fenetre(DateTime.now());
    final payeurId = payeur['id'] as String;
    final pin = codeEspeces(cle, l['id'] as String, tour, payeurId, f, 4);
    final code8 = codeEspeces(cle, l['id'] as String, tour, payeurId, f, 8);
    return [
      Text(context.t('montrer_code', {'nom': payeur['nom']}), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
      const SizedBox(height: 12),
      Center(
        child: Container(
          color: Colors.white,
          padding: const EdgeInsets.all(12),
          child: QrImageView(data: contenuQr(l['id'] as String, tour, payeurId, code8), size: 240),
        ),
      ),
      const SizedBox(height: 12),
      Center(
        child: Text(pin, style: const TextStyle(fontSize: 56, fontWeight: FontWeight.w900, letterSpacing: 14)),
      ),
      Text(context.t('code_change'), textAlign: TextAlign.center, style: const TextStyle(fontSize: 15, color: Couleurs.gris)),
      const SizedBox(height: 16),
      TextButton(onPressed: () => setState(() => _payeur = null), child: Text(context.t('qui_vous_paie'))),
    ];
  }
}

// ───────────────────────── Reçu ─────────────────────────

/// Reçu horodaté d'un paiement (ou d'une déclaration pas encore envoyée).
class RecuEcran extends StatelessWidget {
  const RecuEcran({super.key, required this.likelemba, required this.paiement});
  final Map<String, dynamic> likelemba;
  final Map<String, dynamic> paiement;

  @override
  Widget build(BuildContext context) {
    final l = likelemba;
    final p = paiement;
    final statut = p['statut'] as String?;
    final payeur = nomDe(l, p['payeurId'] as String? ?? context.read<Session>().profil?['id'] as String?);
    final receveur = nomDe(l, p['receveurId'] as String?);
    final mode = p['mode'] == 'mobile_money'
        ? '${context.t('mode_mobile_money')}${p['operateur'] != null ? ' · ${context.t('op_${p['operateur']}')}' : ''}'
        : context.t('mode_especes');
    Widget ligne(String cle, String valeur) => Padding(
          padding: const EdgeInsets.symmetric(vertical: 6),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              SizedBox(width: 130, child: Text(context.t(cle), style: const TextStyle(fontSize: 15, color: Couleurs.gris))),
              Expanded(child: SelectableText(valeur, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600))),
            ],
          ),
        );

    return Scaffold(
      appBar: AppBar(title: Text(context.t('recu_titre'))),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(20, 8, 20, 24),
          children: [
            Carte(
              couleur: statut == 'valide' ? Couleurs.vertClair : Colors.white,
              bordure: statut == 'valide' ? Couleurs.vert : Couleurs.bordure,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(context.t('recu_numero', {'n': '${p['id']}'.substring(0, 8).toUpperCase()}),
                      style: const TextStyle(fontSize: 15, color: Couleurs.gris)),
                  Text(argent(p['montant'] as int, p['devise'] as String?),
                      style: const TextStyle(fontSize: 32, fontWeight: FontWeight.w800)),
                  StatutPaiement(statut: statut),
                  const Divider(),
                  ligne('recu_paye_par', payeur),
                  ligne('recu_a', receveur),
                  ligne('recu_tour', '${l['nom']} · ${context.t('tour_n', {'n': p['tour']})}'),
                  ligne('recu_mode', mode),
                  if (p['referenceTransaction'] != null) ligne('recu_reference', '${p['referenceTransaction']}'),
                  ligne('recu_declare_le', dateHeure(p['dateDeclarationLocal'] as String?)),
                  if (p['valideLe'] != null) ligne('recu_valide_le', dateHeure(p['valideLe'] as String?)),
                  if (p['motifLitige'] != null) ligne('recu_motif', '${p['motifLitige']}'),
                  if (p['erreur'] != null) ligne('recu_motif', '${p['erreur']}'),
                  if (p['smsBrut'] != null) ligne('recu_sms', '${p['smsBrut']}'),
                ],
              ),
            ),
            const SizedBox(height: 12),
            Text(context.t('recu_non_custodial', {'payeur': payeur, 'receveur': receveur}),
                style: const TextStyle(fontSize: 15, color: Couleurs.gris)),
          ],
        ),
      ),
    );
  }
}

/// Pastille de statut : Déclaré, Validé, Contesté, Refusé, ou « En attente du réseau ».
class StatutPaiement extends StatelessWidget {
  const StatutPaiement({super.key, required this.statut});
  final String? statut; // null : déclaration locale pas encore envoyée

  @override
  Widget build(BuildContext context) {
    final (couleur, cle, icone) = switch (statut) {
      'valide' => (Couleurs.vert, 'statut_valide', Icons.verified),
      'conteste' => (Couleurs.orange, 'statut_conteste', Icons.report_outlined),
      'rejete' => (Couleurs.rouge, 'statut_rejete', Icons.block),
      'declare' => (Couleurs.bleu, 'statut_declare', Icons.hourglass_top),
      _ => (Couleurs.gris, 'en_attente_envoi', Icons.cloud_off),
    };
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(icone, color: couleur, size: 20),
        const SizedBox(width: 6),
        Text(context.t(cle), style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: couleur)),
      ],
    );
  }
}
