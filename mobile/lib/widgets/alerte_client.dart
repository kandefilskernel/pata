import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:vibration/vibration.dart';

import '../api/api_client.dart';
import '../etat/session.dart';
import '../i18n/textes.dart';
import '../theme.dart';
import 'icones.dart';
import 'voix.dart';

/// Un collègue m'envoie un client : le téléphone vibre jusqu'à 3 minutes pour réveiller la vendeuse,
/// avec une grande alerte et la voix, jusqu'à ce qu'elle touche « Voir » ou « J'ai vu ».
///
/// Pour l'instant l'application doit être ouverte (même écran éteint) : elle demande au serveur toutes
/// les [intervalle]. Quand Firebase sera branché, le push fera vibrer même application fermée.
class AlerteClientEnvoye extends StatefulWidget {
  const AlerteClientEnvoye({super.key, required this.child, required this.voir});

  final Widget child;

  /// Ouvre l'écran où la vendeuse voit le client et confirme la vente (les messages).
  final VoidCallback voir;

  static const intervalle = Duration(seconds: 15);
  static const dureeVibration = Duration(minutes: 3);

  @override
  State<AlerteClientEnvoye> createState() => _AlerteClientEnvoyeState();
}

class _AlerteClientEnvoyeState extends State<AlerteClientEnvoye> {
  late final Timer _minuterie;
  Timer? _finVibration;
  final _dejaAlertes = <String>{};
  bool _alerteOuverte = false;

  @override
  void initState() {
    super.initState();
    _minuterie = Timer.periodic(AlerteClientEnvoye.intervalle, (_) => _verifier());
    _verifier();
  }

  @override
  void dispose() {
    _minuterie.cancel();
    _arreterVibration();
    super.dispose();
  }

  Future<void> _verifier() async {
    if (_alerteOuverte) return;
    final List<Map<String, dynamic>> clients;
    try {
      clients = (await context.read<ApiClient>().get('/notifications/clients-envoyes') as List<dynamic>)
          .cast<Map<String, dynamic>>();
    } on HorsLigneException {
      return; // On réessaiera au prochain tour.
    } on ApiException {
      return;
    }
    final nouveaux = clients.where((c) => !_dejaAlertes.contains(c['id'])).toList();
    if (nouveaux.isEmpty || !mounted) return;
    _dejaAlertes.addAll(nouveaux.map((c) => c['id'] as String));
    await _alerter(nouveaux.first, nouveaux.length);
  }

  Future<void> _alerter(Map<String, dynamic> client, int combien) async {
    _alerteOuverte = true;
    _vibrer();
    final langue = context.read<Session>().langue;
    final message = _phrase(langue, client);
    Voix.dire('${texte(langue, 'client_arrive')} $message');

    final voir = await showDialog<bool>(
      context: context,
      barrierDismissible: false,
      builder: (context) => _DialogueClient(message: message, autres: combien - 1),
    );
    _arreterVibration();
    Voix.arreter();
    _alerteOuverte = false;
    if (voir == true && mounted) widget.voir();
  }

  static String _phrase(String langue, Map<String, dynamic> client) {
    final variables = <String, Object>{'nom': client['nom'] ?? '', 'produit': client['produit'] ?? ''};
    return texte(langue, client['produit'] == null ? 'client_envoye_par' : 'client_envoye_pour', variables);
  }

  /// Vibrations longues et répétées (0,8 s de vibration, 0,4 s de pause), coupées au bout de 3 minutes.
  void _vibrer() {
    if (kIsWeb) return; // pas de vibreur dans un navigateur d'ordinateur
    unawaited(Vibration.vibrate(pattern: [0, 800, 400], repeat: 0).catchError((_) {}));
    _finVibration?.cancel();
    _finVibration = Timer(AlerteClientEnvoye.dureeVibration, _arreterVibration);
  }

  void _arreterVibration() {
    _finVibration?.cancel();
    _finVibration = null;
    if (!kIsWeb) unawaited(Vibration.cancel().catchError((_) {}));
  }

  @override
  Widget build(BuildContext context) => widget.child;
}

class _DialogueClient extends StatelessWidget {
  const _DialogueClient({required this.message, required this.autres});
  final String message;
  final int autres;

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      backgroundColor: Couleurs.orangeClair,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(28),
        side: const BorderSide(color: Couleurs.orange, width: 4),
      ),
      icon: const Icone(Ic.directionsWalk, size: 72, color: Couleurs.orange),
      title: Text(
        context.t('client_arrive'),
        textAlign: TextAlign.center,
        style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w800),
      ),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(message, textAlign: TextAlign.center, style: const TextStyle(fontSize: 21)),
          if (autres > 0) ...[
            const SizedBox(height: 8),
            Text(
              context.t('et_autres_clients', {'n': autres}),
              textAlign: TextAlign.center,
              style: const TextStyle(fontSize: 17, color: Couleurs.gris),
            ),
          ],
          const SizedBox(height: 8),
          BoutonEcouter('${context.t('client_arrive')} $message', taille: 40),
        ],
      ),
      actionsOverflowDirection: VerticalDirection.down,
      actionsOverflowButtonSpacing: 10,
      actions: [
        GrosBoutonAction(
          icone: Ic.arrowForwardRounded,
          texte: context.t('voir_client'),
          couleur: Couleurs.orange,
          onPressed: () => Navigator.of(context).pop(true),
        ),
        GrosBoutonAction(
          icone: Ic.check,
          texte: context.t('j_ai_vu'),
          couleur: Couleurs.gris,
          onPressed: () => Navigator.of(context).pop(false),
        ),
      ],
    );
  }
}
