import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../api/api_client.dart';
import '../etat/session.dart';
import '../i18n/textes.dart';
import '../theme.dart';
import '../widgets/categories.dart';
import '../widgets/elements.dart';
import '../widgets/icones.dart';

/// Écran « Inscription » de la maquette : langue, téléphone, nom, marché, ce que je vends, emplacement.
/// D'abord le numéro, vérifié par code SMS (section 11) : un compte qui existe arrive directement à
/// l'accueil. Un nouveau numéro revient ensuite ici pour nom, marché, ce que je vends, emplacement.
enum _Etape { formulaire, pin, code, creer }

class InscriptionEcran extends StatefulWidget {
  const InscriptionEcran({super.key});

  @override
  State<InscriptionEcran> createState() => _InscriptionEcranState();
}

class _InscriptionEcranState extends State<InscriptionEcran> {
  final _formulaire = GlobalKey<FormState>();
  final _telephone = TextEditingController(text: '+243 ');
  final _nom = TextEditingController();
  final _categorie = TextEditingController();
  final _emplacement = TextEditingController();
  final _code = TextEditingController();
  final _pin = TextEditingController();
  final _pin2 = TextEditingController();
  // Le curseur passe tout seul d'une case PIN à l'autre : rien à toucher entre les deux.
  final _focusPin = FocusNode();
  final _focusPin2 = FocusNode();
  List<Map<String, dynamic>> _marches = [];

  /// Pourquoi la liste des marchés est vide : null = chargée (ou en cours), sinon la clé du message.
  String? _problemeMarches;
  bool _chargementMarches = true;
  String? _marcheId;
  _Etape _etape = _Etape.formulaire;
  bool _occupe = false;

  @override
  void initState() {
    super.initState();
    final dernier = context.read<Session>().dernierTelephone;
    if (dernier != null) _telephone.text = dernier;
    _chargerMarches();
  }

  @override
  void dispose() {
    for (final c in [_telephone, _nom, _categorie, _emplacement, _code, _pin, _pin2]) {
      c.dispose();
    }
    _focusPin.dispose();
    _focusPin2.dispose();
    super.dispose();
  }

  /// La session est tombée : le profil est sur le serveur, on ne demande que le numéro.
  bool _reconnexion(Session session) => session.sessionExpiree && !session.connecte;

  bool get _profilSaisi =>
      _nom.text.trim().isNotEmpty &&
      _marcheId != null &&
      _categorie.text.trim().isNotEmpty &&
      _emplacement.text.trim().isNotEmpty;

  /// Sans marché, le menu « Choisir mon marché » reste grisé : on dit pourquoi et on propose de réessayer.
  Future<void> _chargerMarches() async {
    setState(() {
      _chargementMarches = true;
      _problemeMarches = null;
    });
    String? probleme;
    try {
      final marches = (await context.read<ApiClient>().get('/marches') as List<dynamic>).cast<Map<String, dynamic>>();
      if (mounted) setState(() => _marches = marches);
      if (marches.isEmpty) probleme = 'marches_vides';
    } on HorsLigneException {
      probleme = 'marches_hors_ligne';
    } catch (_) {
      probleme = 'marches_erreur';
    }
    if (mounted) {
      setState(() {
        _chargementMarches = false;
        _problemeMarches = probleme;
      });
    }
  }

  Future<void> _continuer() async {
    if (!_formulaire.currentState!.validate()) return;
    final session = context.read<Session>();
    if (session.connecte) return _terminer(); // numéro déjà vérifié
    await _executer(() async {
      // Un numéro qui a déjà un PIN entre avec lui ; sinon le code SMS certifie d'abord le numéro.
      if (await session.aUnPin(_telephone.text)) {
        if (mounted) setState(() => _etape = _Etape.pin);
      } else {
        await _envoyerCode();
      }
    });
  }

  Future<void> _envoyerCode() async {
    await context.read<Session>().demanderCode(_telephone.text);
    if (mounted) {
      _code.clear();
      setState(() => _etape = _Etape.code);
    }
  }

  /// Connexion de tous les jours : le PIN, sans SMS.
  Future<void> _entrerAvecPin() async {
    await _executer(() async {
      await context.read<Session>().connexionPin(_telephone.text, _pin.text);
      await _apresConnexion();
    });
    if (mounted && !context.read<Session>().connecte) {
      _pin.clear();
      _focusPin.requestFocus();
    }
  }

  /// Code SMS juste : on demande de créer le PIN, puis on envoie les deux ensemble.
  void _versCreationPin() {
    _pin.clear();
    _pin2.clear();
    setState(() => _etape = _Etape.creer);
  }

  Future<void> _creerPin() async {
    final langue = context.read<Session>().langue;
    if (_pin.text != _pin2.text) {
      annoncer(context, texte(langue, 'pins_differents'));
      // On recommence les deux cases, depuis la première.
      _pin.clear();
      _pin2.clear();
      _focusPin.requestFocus();
      return;
    }
    await _executer(() async {
      await context.read<Session>().verifierCode(_telephone.text, _code.text.trim(), _pin.text);
      await _apresConnexion();
    });
    // Code refusé (mauvais ou expiré) : retour à la saisie du code.
    if (mounted && !context.read<Session>().connecte) setState(() => _etape = _Etape.code);
  }

  Future<void> _apresConnexion() async {
    {
      final session = context.read<Session>();
      // Ce numéro a déjà un compte complet (reconnexion, ou saisie par erreur du numéro d'une
      // collègue) : on ne touche pas à son profil, même si le formulaire a été rempli.
      if (session.profilComplet) return;
      if (_profilSaisi) return _terminer();
      // Profil encore incomplet : retour au formulaire pour le finir.
      if (mounted) setState(() => _etape = _Etape.formulaire);
    }
  }

  Future<void> _terminer() async {
    final session = context.read<Session>();
    await _executer(
      () => session.modifierProfil({
        'nom': _nom.text.trim(),
        'marcheId': _marcheId,
        'categoriePrincipale': _categorie.text.trim(),
        'emplacement': _emplacement.text.trim(),
        'langue': session.langue,
      }),
    );
  }

  Future<void> _executer(Future<void> Function() action) async {
    final langue = context.read<Session>().langue;
    setState(() => _occupe = true);
    try {
      await action();
    } on HorsLigneException {
      if (mounted) annoncer(context, texte(langue, 'hors_ligne'));
    } on ApiException catch (e) {
      if (mounted) {
        annoncer(context, e.message.isNotEmpty ? e.message : texte(langue, 'erreur'));
      }
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: Column(
        children: [
          switch (_etape) {
            _Etape.code => EnTeteVert(
              icone: Ic.smsOutlined,
              titre: context.t('code_sms'),
              sousTitre: context.t('code_envoye', {'telephone': _telephone.text}),
            ),
            _Etape.pin => EnTeteVert(
              icone: Ic.lockClockOutlined,
              titre: context.t('pin_titre'),
              sousTitre: context.t('pin_sous', {'telephone': _telephone.text}),
            ),
            _Etape.creer => EnTeteVert(
              icone: Ic.lockClockOutlined,
              titre: context.t('creer_pin'),
              sousTitre: context.t('creer_pin_sous'),
            ),
            _Etape.formulaire => EnTeteVert(
              image: Image.asset('assets/logo.png', width: 96, height: 96, semanticLabel: 'Pata Leo'),
              titre: context.t('bienvenue'),
              sousTitre: context.t('slogan'),
            ),
          },
          Expanded(
            child: SafeArea(
              top: false,
              bottom: false,
              child: switch (_etape) {
                _Etape.code => _ecranCode(context),
                _Etape.pin => _ecranPin(context),
                _Etape.creer => _ecranCreerPin(context),
                _Etape.formulaire => _ecranFormulaire(context),
              },
            ),
          ),
          // Signature posée en bas de l'écran, hors du formulaire qui défile ; cachée quand le clavier est ouvert.
          if (MediaQuery.viewInsetsOf(context).bottom == 0)
            const SafeArea(top: false, child: MentionMchango(marge: EdgeInsets.only(top: 8, bottom: 20))),
        ],
      ),
    );
  }

  Widget _ecranFormulaire(BuildContext context) {
    final session = context.watch<Session>();
    // validate() (appelé par _continuer(), hors d'un build) tourne les validateurs : context.t()
    // s'y plante (« listen » hors de l'arbre des widgets) — tHorsBuild() lit la langue sans s'y abonner.
    String? requis(String? v) => (v == null || v.trim().isEmpty) ? context.tHorsBuild('champ_requis') : null;

    return Form(
      key: _formulaire,
      child: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          ChoixLangue(langue: session.langue, onChoix: session.choisirLangue),
          if (_reconnexion(session)) ...[
            const SizedBox(height: 18),
            Carte(
              couleur: Couleurs.orangeClair,
              bordure: Couleurs.orange,
              child: Row(
                children: [
                  const Icone(Ic.lockClockOutlined, size: 36, color: Couleurs.orange),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          context.t('session_terminee'),
                          style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700),
                        ),
                        const SizedBox(height: 4),
                        Text(context.t('reconnexion_intro'), style: const TextStyle(fontSize: 17)),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ],
          if (!session.connecte) ...[
            _etiquette(context.t('telephone')),
            TextFormField(
              controller: _telephone,
              keyboardType: TextInputType.phone,
              style: const TextStyle(fontSize: 20),
              validator: (v) => (v == null || v.replaceAll(RegExp(r'\D'), '').length < 9)
                  ? context.tHorsBuild('numero_invalide')
                  : null,
            ),
          ],
          // D'abord le numéro seul : un numéro déjà inscrit entre avec son code, sans rien ressaisir.
          // Nom, marché… ne sont demandés qu'après le code, et seulement si le profil n'est pas complet.
          if (session.connecte) ..._champsProfil(context, requis),
          const SizedBox(height: 28),
          FilledButton(
            onPressed: _occupe ? null : _continuer,
            child: _occupe ? const _Roue() : Text(context.t('continuer')),
          ),
        ],
      ),
    );
  }

  /// Nom, marché, ce que je vends, emplacement : seulement à l'inscription, pas à la reconnexion.
  List<Widget> _champsProfil(BuildContext context, String? Function(String?) requis) {
    return [
      _etiquette(context.t('votre_nom')),
      TextFormField(
        controller: _nom,
        textCapitalization: TextCapitalization.words,
        decoration: InputDecoration(hintText: context.t('ex_nom')),
        style: const TextStyle(fontSize: 20),
        validator: requis,
      ),
      _etiquette(context.t('marche')),
      DropdownButtonFormField<String>(
        initialValue: _marcheId,
        isExpanded: true,
        hint: Text(
          context.t(_chargementMarches ? 'marches_chargement' : 'choisir_marche'),
          style: const TextStyle(fontSize: 18),
        ),
        items: [
          for (final m in _marches)
            DropdownMenuItem(
              value: m['id'] as String,
              child: Text('${m['nom']} · ${m['ville']}', style: const TextStyle(fontSize: 18)),
            ),
        ],
        onChanged: (v) => setState(() => _marcheId = v),
        validator: requis,
      ),
      if (_problemeMarches != null) ...[
        const SizedBox(height: 10),
        Carte(
          couleur: Couleurs.orangeClair,
          bordure: Couleurs.orange,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Icone(
                    _problemeMarches == 'marches_hors_ligne' ? Ic.cloudOff : Ic.warningAmberRounded,
                    size: 32,
                    color: Couleurs.orange,
                  ),
                  const SizedBox(width: 12),
                  Expanded(child: Text(context.t(_problemeMarches!), style: const TextStyle(fontSize: 17))),
                ],
              ),
              const SizedBox(height: 12),
              OutlinedButton.icon(
                onPressed: _chargementMarches ? null : _chargerMarches,
                icon: const Icone(Ic.refresh),
                label: Text(context.t('reessayer')),
              ),
            ],
          ),
        ),
      ],
      _etiquette(context.t('ce_que_je_vends')),
      TextFormField(
        controller: _categorie,
        textCapitalization: TextCapitalization.sentences,
        decoration: InputDecoration(hintText: context.t('ex_vends')),
        style: const TextStyle(fontSize: 20),
        validator: requis,
      ),
      SuggestionsCategories(champ: _categorie),
      _etiquette(context.t('emplacement')),
      TextFormField(
        controller: _emplacement,
        textCapitalization: TextCapitalization.sentences,
        decoration: InputDecoration(hintText: context.t('ex_emplacement')),
        style: const TextStyle(fontSize: 20),
        validator: requis,
      ),
    ];
  }

  Widget _ecranCode(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.all(20),
      children: [
        TextField(
          controller: _code,
          keyboardType: TextInputType.number,
          maxLength: 6,
          autofocus: true,
          textAlign: TextAlign.center,
          style: const TextStyle(fontSize: 32, letterSpacing: 12, fontWeight: FontWeight.w700),
          onChanged: (v) {
            if (v.length == 6 && !_occupe) _versCreationPin();
          },
        ),
        const SizedBox(height: 12),
        FilledButton(
          onPressed: _occupe || _code.text.trim().length != 6 ? null : _versCreationPin,
          child: Text(context.t('valider')),
        ),
        const SizedBox(height: 12),
        OutlinedButton(
          onPressed: _occupe ? null : () => _executer(() => context.read<Session>().demanderCode(_telephone.text)),
          child: Text(context.t('renvoyer_code')),
        ),
      ],
    );
  }

  Widget _champPin(
    TextEditingController c, {
    FocusNode? focus,
    bool autofocus = false,
    ValueChanged<String>? onChanged,
  }) => TextField(
    controller: c,
    focusNode: focus,
    keyboardType: TextInputType.number,
    obscureText: true,
    maxLength: 4,
    autofocus: autofocus,
    textAlign: TextAlign.center,
    decoration: const InputDecoration(hintText: '• • • •', counterText: ''),
    style: const TextStyle(fontSize: 32, letterSpacing: 16, fontWeight: FontWeight.w700),
    onChanged: onChanged,
  );

  /// Le PIN de tous les jours ; à 4 chiffres, on entre tout de suite.
  Widget _ecranPin(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.all(20),
      children: [
        _etiquette(context.t('ecrire_pin')),
        _champPin(
          _pin,
          focus: _focusPin,
          autofocus: true,
          onChanged: (v) {
            if (v.length == 4 && !_occupe) _entrerAvecPin();
          },
        ),
        const SizedBox(height: 12),
        FilledButton(
          onPressed: _occupe ? null : _entrerAvecPin,
          child: _occupe ? const _Roue() : Text(context.t('continuer')),
        ),
        const SizedBox(height: 12),
        OutlinedButton(onPressed: _occupe ? null : () => _executer(_envoyerCode), child: Text(context.t('pin_oublie'))),
      ],
    );
  }

  Widget _ecranCreerPin(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.all(20),
      children: [
        _etiquette(context.t('ecrire_pin')),
        _champPin(
          _pin,
          focus: _focusPin,
          autofocus: true,
          onChanged: (v) {
            if (v.length == 4) _focusPin2.requestFocus();
          },
        ),
        _etiquette(context.t('confirmer_pin')),
        _champPin(
          _pin2,
          focus: _focusPin2,
          onChanged: (v) {
            if (v.length == 4 && _pin.text.length == 4 && !_occupe) _creerPin();
          },
        ),
        const SizedBox(height: 12),
        FilledButton(
          onPressed: _occupe ? null : _creerPin,
          child: _occupe ? const _Roue() : Text(context.t('valider')),
        ),
      ],
    );
  }

  Widget _etiquette(String texte) => Padding(
    padding: const EdgeInsets.only(top: 18, bottom: 8),
    child: Text(texte, style: const TextStyle(fontSize: 16, color: Couleurs.gris)),
  );
}

/// Les trois langues de la section 5.1.
class ChoixLangue extends StatelessWidget {
  const ChoixLangue({super.key, required this.langue, required this.onChoix});
  final String langue;
  final ValueChanged<String> onChoix;

  static const _langues = {'fr': 'Français', 'sw': 'Kiswahili', 'ln': 'Lingála'};

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        for (final entree in _langues.entries) ...[
          Expanded(
            child: langue == entree.key
                ? FilledButton(
                    style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52), padding: EdgeInsets.zero),
                    onPressed: () => onChoix(entree.key),
                    child: Text(entree.value, style: const TextStyle(fontSize: 16)),
                  )
                : OutlinedButton(
                    style: OutlinedButton.styleFrom(padding: EdgeInsets.zero),
                    onPressed: () => onChoix(entree.key),
                    child: Text(entree.value, style: const TextStyle(fontSize: 16)),
                  ),
          ),
          if (entree.key != 'ln') const SizedBox(width: 8),
        ],
      ],
    );
  }
}

class _Roue extends StatelessWidget {
  const _Roue();

  @override
  Widget build(BuildContext context) =>
      const SizedBox(width: 24, height: 24, child: CircularProgressIndicator(strokeWidth: 3, color: Colors.white));
}
