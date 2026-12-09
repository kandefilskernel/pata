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
import '../widgets/voix.dart';
import 'carnet.dart';
import '../widgets/icones.dart';

/// Paiements de likelemba en double validation. Pata ne détient jamais l'argent :
/// il va directement du cotisant au receveur ; Pata garde la preuve et l'accord des deux.

/// Le tour pour lequel on paie aujourd'hui (le premier si la likelemba n'a pas commencé).
int tourAPayer(Map<String, dynamic> l) => (l['tour'] as int) < 1 ? 1 : l['tour'] as int;

List<Map<String, dynamic>> membresDe(Map<String, dynamic> l) => (l['membres'] as List<dynamic>).cast<Map<String, dynamic>>();

/// Le nom d'un membre ; [sinon] pour qui a quitté le groupe (nom envoyé avec le paiement).
String nomDe(Map<String, dynamic> l, String? id, [String? sinon]) =>
    membresDe(l).where((m) => m['id'] == id).map((m) => m['nom'] as String).firstOrNull ?? sinon ?? '?';

/// « 2026-12-05T09:12:00Z » → « 05/12/2026 10:12 » (heure du téléphone).
String dateHeure(String? iso) {
  if (iso == null) return '—';
  final d = DateTime.tryParse(iso)?.toLocal();
  if (d == null) return iso;
  String deux(int n) => n.toString().padLeft(2, '0');
  return '${deux(d.day)}/${deux(d.month)}/${d.year} ${deux(d.hour)}:${deux(d.minute)}';
}

/// Les tours où ce membre reçoit (deux avec deux parts). Liste gardée d'avant : son seul tour, l'ordre.
List<int> toursDe(Map<String, dynamic> m) =>
    ((m['tours'] as List<dynamic>?) ?? [m['ordre']]).cast<int>();

/// Qui reçoit à ce tour : une personne, ou deux qui partagent (demi-part).
List<Map<String, dynamic>> beneficiairesDu(Map<String, dynamic> l, int tour) =>
    membresDe(l).where((m) => toursDe(m).contains(tour)).toList();

/// Ce que ce membre cotise à chaque tour : la cotisation du groupe × sa part.
int cotisationDe(Map<String, dynamic> l, Map<String, dynamic>? m) => (m?['cotisation'] as num?)?.toInt() ?? l['montant'] as int;

/// Le bénéficiaire du tour, et l'organisatrice si elle sert de trésorière (si ce n'est pas moi).
/// Tour partagé (deux demi-parts) : on paie l'organisatrice, qui remet la moitié à chacune ;
/// si c'est l'organisatrice qui paie, elle paie l'une des deux.
List<Map<String, dynamic>> receveursPossibles(Map<String, dynamic> l, String? moiId) {
  final beneficiaires = beneficiairesDu(l, tourAPayer(l));
  final organisatrice = membresDe(l).where((m) => m['id'] == l['organisatriceId']).firstOrNull;
  if (beneficiaires.length > 1) {
    if (moiId == l['organisatriceId']) return beneficiaires;
    return [?organisatrice];
  }
  final beneficiaire = beneficiaires.firstOrNull;
  return [
    if (beneficiaire != null && beneficiaire['id'] != moiId) beneficiaire,
    if (organisatrice != null && organisatrice['id'] != moiId && organisatrice['id'] != beneficiaire?['id']) organisatrice,
  ];
}

// ───────────────────────── Payer ma cotisation ─────────────────────────

/// Payer en étapes courtes, une action par écran, avec icônes, couleurs et voix :
/// une vendeuse qui ne lit pas doit pouvoir le faire seule.
class PayerCotisationEcran extends StatefulWidget {
  const PayerCotisationEcran({super.key, required this.likelemba});
  final Map<String, dynamic> likelemba;

  @override
  State<PayerCotisationEcran> createState() => _PayerCotisationEcranState();
}

enum _Etape { mode, envoyer, preuve, donner, code }

class _PayerCotisationEcranState extends State<PayerCotisationEcran> {
  late final Map<String, dynamic> _l = widget.likelemba;
  late final String? _moiId = context.read<Session>().profil?['id'] as String?;
  late final List<Map<String, dynamic>> _receveurs = receveursPossibles(_l, _moiId);
  late String? _receveurId = _receveurs.firstOrNull?['id'] as String?;
  _Etape _etape = _Etape.mode;
  final _reference = TextEditingController();
  final _code = TextEditingController();
  String _sms = '';
  String? _operateur;
  SmsLu? _lu;
  bool _saisieManuelle = false;
  bool _occupe = false;

  Map<String, dynamic>? get _receveur => _receveurs.where((r) => r['id'] == _receveurId).firstOrNull;
  String get _nom => '${_receveur?['nom'] ?? ''}';
  /// Ma cotisation : celle du groupe × ma part (moitié, une fois, deux fois).
  int get _aPayer => cotisationDe(_l, membresDe(_l).where((m) => m['id'] == _moiId).firstOrNull);
  String get _montant => argent(_aPayer, _l['devise'] as String?);
  String get _montantParle => argentParle(_aPayer, _l['devise'] as String?);
  bool get _bonMontant =>
      _lu?.montant == null || (_lu!.montant == _aPayer && (_lu!.devise ?? _l['devise']) == _l['devise']);

  @override
  void initState() {
    super.initState();
    _operateur = _receveur?['operateur'] as String?;
  }

  @override
  void dispose() {
    Voix.arreter();
    _reference.dispose();
    _code.dispose();
    super.dispose();
  }

  void _aller(_Etape etape) => setState(() => _etape = etape);

  /// Retour à l'étape précédente (ou à la likelemba depuis la première).
  Future<bool> _retour() async {
    switch (_etape) {
      case _Etape.mode:
        return true;
      case _Etape.envoyer || _Etape.donner:
        _aller(_Etape.mode);
      case _Etape.preuve:
        _aller(_Etape.envoyer);
      case _Etape.code:
        _aller(_Etape.donner);
    }
    return false;
  }

  Future<void> _coller() async {
    final presse = await Clipboard.getData(Clipboard.kTextPlain);
    final contenu = presse?.text?.trim() ?? '';
    if (contenu.isEmpty) {
      if (mounted) Voix.dire(context.tHorsBuild('voix_presse_vide'));
      return;
    }
    final lu = lireSmsOperateur(contenu);
    setState(() {
      _sms = contenu;
      _lu = lu;
      if (lu.reference != null) _reference.text = lu.reference!;
      if (lu.operateur != null) _operateur = lu.operateur;
    });
    if (!mounted) return;
    Voix.dire(_bonMontant
        ? context.tHorsBuild('voix_sms_ok', {'montant': argentParle(lu.montant ?? _aPayer, lu.devise ?? _l['devise'] as String?)})
        : context.tHorsBuild('voix_sms_pas_ok', {'lu': argentParle(lu.montant!, lu.devise), 'attendu': _montantParle}));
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
    if (code != null && mounted) {
      setState(() => _code.text = code);
      await _declarer('especes');
    }
  }

  bool get _preuveValide =>
      _operateur != null && RegExp(r'^[A-Za-z0-9][A-Za-z0-9.\-]{3,39}$').hasMatch(_reference.text.trim());

  Future<void> _declarer(String mode) async {
    final langue = context.read<Session>().langue;
    final synchro = context.read<Synchro>();
    final api = context.read<ApiClient>();
    final nom = _nom;
    final id = const Uuid().v4();
    setState(() => _occupe = true);
    // Enregistré d'abord sur le téléphone (chiffré, avec l'heure réelle), puis envoyé dès que possible.
    await CoffreLikelemba.garderDeclaration({
      'id': id,
      'likelembaId': _l['id'],
      'tour': tourAPayer(_l),
      'receveurId': _receveurId,
      'mode': mode,
      'montant': _aPayer,
      'devise': _l['devise'],
      if (mode == 'mobile_money') ...{
        'operateur': _operateur,
        'referenceTransaction': _reference.text.trim().toUpperCase(),
        if (_sms.isNotEmpty) 'smsBrutHash': empreinteSms(_sms),
        if (_sms.isNotEmpty) 'smsBrut': _sms,
      },
      if (mode == 'especes' && _code.text.isNotEmpty) 'code': _code.text,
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
      message = mode == 'mobile_money'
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
    Voix.dire(message); // la réponse est aussi dite à voix haute
    if (reste?['erreur'] == null) Navigator.of(context).pop(true);
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: _etape == _Etape.mode,
      onPopInvokedWithResult: (sorti, _) {
        if (!sorti) _retour();
      },
      child: Scaffold(
        appBar: AppBar(title: Text(context.t('payer_ma_cotisation'))),
        body: SafeArea(
          child: ListView(
            padding: const EdgeInsets.fromLTRB(20, 18, 20, 24),
            children: [
              // En haut de chaque étape : combien, à qui, et le haut-parleur.
              Row(
                children: [
                  if (_receveur != null) Initiale(_nom),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(_montant, style: const TextStyle(fontSize: 34, fontWeight: FontWeight.w900)),
                        Text('→ $_nom', style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700)),
                      ],
                    ),
                  ),
                  BoutonEcouter(_voixEtape(context), taille: 36),
                ],
              ),
              const SizedBox(height: 20),
              ...switch (_etape) {
                _Etape.mode => _etapeMode(context),
                _Etape.envoyer => _etapeEnvoyer(context),
                _Etape.preuve => _etapePreuve(context),
                _Etape.donner => _etapeDonner(context),
                _Etape.code => _etapeCode(context),
              },
            ],
          ),
        ),
      ),
    );
  }

  String _voixEtape(BuildContext context) {
    final v = {'montant': _montantParle, 'nom': _nom};
    return switch (_etape) {
      _Etape.mode => context.t('voix_comment_payer', v),
      _Etape.envoyer => context.t('voix_envoyer', {
          ...v,
          'numero': chiffresParles('${_receveur?['numeroMobile'] ?? ''}'),
        }),
      _Etape.preuve => context.t('voix_coller'),
      _Etape.donner => context.t('voix_donner', v),
      _Etape.code => context.t('voix_code', v),
    };
  }

  List<Widget> _etapeMode(BuildContext context) => [
        if (_receveurs.length > 1) ...[
          Text(context.t('qui_recoit'), style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700)),
          const SizedBox(height: 8),
          for (final r in _receveurs) ...[
            Carte(
              couleur: _receveurId == r['id'] ? Couleurs.vertClair : Colors.white,
              bordure: _receveurId == r['id'] ? Couleurs.vert : Couleurs.bordure,
              onTap: () => setState(() {
                _receveurId = r['id'] as String;
                _operateur = r['operateur'] as String? ?? _operateur;
              }),
              child: Row(
                children: [
                  Initiale('${r['nom']}', taille: 22),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Text(
                      r['id'] == _l['organisatriceId'] && !toursDe(r).contains(tourAPayer(_l))
                          ? context.t('organisatrice_tresoriere', {'nom': r['nom']})
                          : '${r['nom']}',
                      style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w700),
                    ),
                  ),
                  if (_receveurId == r['id']) const Icone(Ic.checkCircle, color: Couleurs.vert, size: 32),
                ],
              ),
            ),
            const SizedBox(height: 8),
          ],
          const SizedBox(height: 10),
        ],
        GrandeTuile(
          icone: Ic.phoneAndroid,
          texte: context.t('mode_mobile_money'),
          sousTexte: context.t('mode_mobile_money_sous'),
          couleur: Couleurs.bleu,
          onTap: _receveur == null ? null : () => _aller(_Etape.envoyer),
        ),
        const SizedBox(height: 14),
        GrandeTuile(
          icone: Ic.payments,
          texte: context.t('mode_especes'),
          sousTexte: context.t('mode_especes_sous'),
          couleur: Couleurs.vert,
          onTap: _receveur == null ? null : () => _aller(_Etape.donner),
        ),
      ];

  List<Widget> _etapeEnvoyer(BuildContext context) {
    final r = _receveur!;
    final numero = '${r['numeroMobile'] ?? ''}';
    return [
      Text(context.t('envoyez_a', {'nom': _nom}), style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800)),
      const SizedBox(height: 10),
      Carte(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (r['operateur'] != null) PastilleOperateur(r['operateur'] as String),
            const SizedBox(height: 6),
            _LigneCopiable(icone: Ic.phone, valeur: numero, onCopier: () => _copier(numero)),
            const Divider(height: 24),
            _LigneCopiable(icone: Ic.paymentsOutlined, valeur: _montant, onCopier: () => _copier('$_aPayer')),
          ],
        ),
      ),
      const SizedBox(height: 24),
      GrosBoutonAction(icone: Ic.check, texte: context.t('j_ai_envoye'), onPressed: () => _aller(_Etape.preuve)),
    ];
  }

  List<Widget> _etapePreuve(BuildContext context) {
    final lu = _lu;
    return [
      Text(context.t('collez_sms_titre'), style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800)),
      const SizedBox(height: 12),
      GrandeTuile(
        icone: Ic.contentPaste,
        texte: context.t('coller_sms'),
        couleur: Couleurs.bleu,
        choisie: lu == null,
        onTap: _coller,
      ),
      if (lu != null) ...[
        const SizedBox(height: 14),
        Carte(
          couleur: _bonMontant ? Couleurs.vertClair : const Color(0xFFFBE3E0),
          bordure: _bonMontant ? Couleurs.vert : Couleurs.rouge,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Icone(_bonMontant ? Ic.checkCircle : Ic.cancel,
                      size: 40, color: _bonMontant ? Couleurs.vert : Couleurs.rouge),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      lu.montant == null ? '—' : argent(lu.montant!, lu.devise ?? _l['devise'] as String?),
                      style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w900),
                    ),
                  ),
                ],
              ),
              Text(context.t(_bonMontant ? 'montant_ok' : 'montant_pas_ok'),
                  style: TextStyle(
                      fontSize: 18, fontWeight: FontWeight.w800, color: _bonMontant ? Couleurs.vert : Couleurs.rouge)),
              if (_operateur != null) ...[const SizedBox(height: 6), PastilleOperateur(_operateur!)],
              if (lu.reference != null)
                Text(lu.reference!, style: const TextStyle(fontSize: 18, letterSpacing: 1, fontWeight: FontWeight.w700)),
            ],
          ),
        ),
      ],
      // Pas de SMS (ou SMS illisible) : taper le code de transaction et choisir l'opérateur.
      if (_saisieManuelle || (lu != null && lu.reference == null) || (lu != null && _operateur == null)) ...[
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
      ] else
        Align(
          alignment: Alignment.centerLeft,
          child: TextButton.icon(
            style: TextButton.styleFrom(
              minimumSize: const Size(0, 56),
              textStyle: const TextStyle(fontSize: 19, fontWeight: FontWeight.w700),
            ),
            onPressed: () => setState(() => _saisieManuelle = true),
            icon: const Icone(Ic.keyboard, size: 30),
            label: Text(context.t('pas_de_sms')),
          ),
        ),
      const SizedBox(height: 24),
      GrosBoutonAction(
        icone: Ic.send,
        texte: context.t('envoyer_preuve'),
        onPressed: _preuveValide && !_occupe ? () => _declarer('mobile_money') : null,
      ),
    ];
  }

  List<Widget> _etapeDonner(BuildContext context) => [
        Center(child: Icone(Ic.payments, size: 96, color: Couleurs.vert)),
        Text(context.t('donnez_a', {'montant': _montant, 'nom': _nom}),
            textAlign: TextAlign.center, style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w800)),
        const SizedBox(height: 24),
        GrosBoutonAction(icone: Ic.check, texte: context.t('j_ai_donne'), onPressed: () => _aller(_Etape.code)),
      ];

  List<Widget> _etapeCode(BuildContext context) => [
        Text(context.t('demandez_code', {'nom': _nom}), style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800)),
        const SizedBox(height: 12),
        GrandeTuile(
          icone: Ic.qrCodeScanner,
          texte: context.t('scanner_qr'),
          couleur: Couleurs.bleu,
          onTap: _occupe ? null : _scanner,
        ),
        const SizedBox(height: 16),
        Row(
          children: [
            const Icone(Ic.pin, size: 36, color: Couleurs.gris),
            const SizedBox(width: 12),
            Expanded(
              child: TextField(
                controller: _code,
                keyboardType: TextInputType.number,
                textAlign: TextAlign.center,
                inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(8)],
                style: const TextStyle(fontSize: 40, fontWeight: FontWeight.w900, letterSpacing: 12),
                decoration: const InputDecoration(hintText: '• • • •'),
                onChanged: (_) => setState(() {}),
              ),
            ),
          ],
        ),
        const SizedBox(height: 20),
        GrosBoutonAction(
          icone: Ic.check,
          texte: context.t('valider'),
          onPressed: RegExp(r'^(\d{4}|\d{8})$').hasMatch(_code.text) && !_occupe ? () => _declarer('especes') : null,
        ),
        const SizedBox(height: 12),
        // Pas de code (téléphone du receveur éteint) : il confirmera plus tard dans son application.
        OutlinedButton.icon(
          style: OutlinedButton.styleFrom(
            minimumSize: const Size.fromHeight(60),
            textStyle: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700),
          ),
          onPressed: _occupe
              ? null
              : () {
                  _code.clear();
                  _declarer('especes');
                },
          icon: const Icone(Ic.hourglassTop, size: 28),
          label: Text(context.t('sans_code_bouton', {'nom': _nom})),
        ),
      ];
}

/// Couleur de chaque opérateur, toujours avec son nom : on la reconnaît sans lire.
Color couleurOperateur(String op) => switch (op) {
      'mpesa' => const Color(0xFFD32F2F),
      'airtel' => const Color(0xFFE53935),
      'orange' => const Color(0xFFFF7900),
      _ => Couleurs.gris,
    };

class PastilleOperateur extends StatelessWidget {
  const PastilleOperateur(this.operateur, {super.key});
  final String operateur;

  @override
  Widget build(BuildContext context) => Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          CircleAvatar(backgroundColor: couleurOperateur(operateur), radius: 10),
          const SizedBox(width: 8),
          Text(context.t('op_$operateur'), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
        ],
      );
}

class _LigneCopiable extends StatelessWidget {
  const _LigneCopiable({required this.icone, required this.valeur, required this.onCopier});
  final Ico icone;
  final String valeur;
  final VoidCallback onCopier;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        Icone(icone, size: 30, color: Couleurs.gris),
        const SizedBox(width: 10),
        Expanded(child: SelectableText(valeur, style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w900))),
        FilledButton.tonalIcon(
          style: FilledButton.styleFrom(minimumSize: const Size(0, 52)),
          onPressed: onCopier,
          icon: const Icone(Ic.copy),
          label: Text(context.t('copier')),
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
    final doivent = membresDe(l)
        .where((m) => m['moi'] != true && m['aCotise'] != true && !toursDe(m).contains(tour))
        .toList();
    final payeur = _payeur;

    return Scaffold(
      appBar: AppBar(title: Text(context.t('recevoir_especes'))),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(20, 18, 20, 24),
          children: [
            // Le montant de celle qui paie (sa part), sinon la cotisation du groupe.
            Text('${l['nom']} · ${context.t('tour_n', {'n': tour})} · ${argent(cotisationDe(l, payeur), l['devise'] as String?)}',
                style: const TextStyle(fontSize: 17, color: Couleurs.gris)),
            const SizedBox(height: 12),
            if (cle == null)
              Text(context.t('pas_de_cle'), style: const TextStyle(fontSize: 18, color: Couleurs.rouge))
            else if (payeur == null) ...[
              Row(
                children: [
                  Expanded(
                    child: Text(context.t('qui_vous_paie'), style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800)),
                  ),
                  BoutonEcouter(context.t('voix_qui_paie')),
                ],
              ),
              const SizedBox(height: 10),
              if (doivent.isEmpty) Text(context.t('personne_doit'), style: const TextStyle(fontSize: 17, color: Couleurs.gris)),
              for (final m in doivent)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Carte(
                    onTap: () => setState(() => _payeur = m),
                    child: Row(
                      children: [
                        Initiale('${m['nom']}'),
                        const SizedBox(width: 14),
                        Expanded(child: Text('${m['nom']}', style: const TextStyle(fontSize: 21, fontWeight: FontWeight.w800))),
                        const Icone(Ic.qrCode2, size: 34, color: Couleurs.vert),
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
      Row(
        children: [
          Initiale('${payeur['nom']}'),
          const SizedBox(width: 12),
          Expanded(
            child: Text(context.t('montrer_code', {'nom': payeur['nom']}),
                style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w800)),
          ),
        ],
      ),
      const SizedBox(height: 12),
      Center(
        child: Container(
          color: Colors.white,
          padding: const EdgeInsets.all(12),
          child: QrImageView(data: contenuQr(l['id'] as String, tour, payeurId, code8), size: 240),
        ),
      ),
      const SizedBox(height: 12),
      Row(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Text(pin, style: const TextStyle(fontSize: 60, fontWeight: FontWeight.w900, letterSpacing: 14)),
          const SizedBox(width: 8),
          // Le code dit chiffre par chiffre, à répéter au cotisant.
          BoutonEcouter(context.t('voix_le_code', {'code': chiffresParles(pin)}), taille: 36),
        ],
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
    final payeur = nomDe(l, p['payeurId'] as String? ?? context.read<Session>().profil?['id'] as String?, p['payeur'] as String?);
    final receveur = nomDe(l, p['receveurId'] as String?, p['receveur'] as String?);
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
          padding: const EdgeInsets.fromLTRB(20, 18, 20, 24),
          children: [
            Carte(
              couleur: statut == 'valide' ? Couleurs.vertClair : Colors.white,
              bordure: statut == 'valide' ? Couleurs.vert : Couleurs.bordure,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(context.t('recu_numero', {'n': '${p['id']}'.substring(0, 8).toUpperCase()}),
                      style: const TextStyle(fontSize: 15, color: Couleurs.gris)),
                  Row(
                    children: [
                      Expanded(
                        child: Text(argent(p['montant'] as int, p['devise'] as String?),
                            style: const TextStyle(fontSize: 34, fontWeight: FontWeight.w900)),
                      ),
                      BoutonEcouter(context.t('voix_recu', {
                        'payeur': payeur,
                        'receveur': receveur,
                        'montant': argentParle(p['montant'] as int, p['devise'] as String?),
                        'statut': context.t(switch (statut) {
                          'valide' => 'statut_valide',
                          'conteste' => 'statut_conteste',
                          'rejete' => 'statut_rejete',
                          'declare' => 'statut_declare',
                          _ => 'en_attente_envoi',
                        }),
                      })),
                    ],
                  ),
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
      'valide' => (Couleurs.vert, 'statut_valide', Ic.verified),
      'conteste' => (Couleurs.orange, 'statut_conteste', Ic.reportOutlined),
      'rejete' => (Couleurs.rouge, 'statut_rejete', Ic.block),
      'declare' => (Couleurs.bleu, 'statut_declare', Ic.hourglassTop),
      _ => (Couleurs.gris, 'en_attente_envoi', Ic.cloudOff),
    };
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icone(icone, color: couleur, size: 26),
        const SizedBox(width: 6),
        Text(context.t(cle), style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: couleur)),
      ],
    );
  }
}
