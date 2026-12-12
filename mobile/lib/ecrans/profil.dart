import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../api/api_client.dart';
import '../config.dart';
import '../etat/session.dart';
import '../i18n/textes.dart';
import '../theme.dart';
import '../widgets/categories.dart';
import '../widgets/metiers.dart';
import '../widgets/elements.dart';
import '../widgets/voix.dart';
import 'inscription.dart';
import '../widgets/icones.dart';

/// Écran « Profil et paramètres » : modifier l'étal, la catégorie, la langue, les heures d'ouverture.
/// L'aide en vidéo (section 7) viendra quand les vidéos seront tournées.
class ProfilEcran extends StatefulWidget {
  const ProfilEcran({super.key});

  @override
  State<ProfilEcran> createState() => _ProfilEcranState();
}

class _ProfilEcranState extends State<ProfilEcran> {
  late final Session _session = context.read<Session>();
  late final _nom = TextEditingController(text: _session.nom);
  late final _categorie = TextEditingController(text: _session.profil?['categoriePrincipale'] as String?);
  late final _emplacement = TextEditingController(text: _session.profil?['emplacement'] as String?);
  /// Heures d'ouverture « 07:00-18:00 » (section 5.2) : pas d'appel quand l'étal est fermé.
  late TimeOfDay? _ouverture = _lireHeure(0);
  late TimeOfDay? _fermeture = _lireHeure(1);
  bool _occupe = false;

  TimeOfDay? _lireHeure(int index) {
    final heures = _session.profil?['heuresOuverture'] as String?;
    if (heures == null || !heures.contains('-')) return null;
    final [h, m] = heures.split('-')[index].split(':').map(int.parse).toList();
    return TimeOfDay(hour: h, minute: m);
  }

  static String _hhmm(TimeOfDay t) => '${t.hour.toString().padLeft(2, '0')}:${t.minute.toString().padLeft(2, '0')}';

  Future<void> _choisirHeure(bool ouverture) async {
    final choix = await showTimePicker(
      context: context,
      initialTime: (ouverture ? _ouverture : _fermeture) ?? TimeOfDay(hour: ouverture ? 7 : 18, minute: 0),
    );
    if (choix != null && mounted) setState(() => ouverture ? _ouverture = choix : _fermeture = choix);
  }

  Future<void> _executer(Future<void> Function() action, {String? succes}) async {
    final langue = _session.langue;
    setState(() => _occupe = true);
    try {
      await action();
      if (mounted && succes != null) annoncer(context, texte(langue, succes));
    } on HorsLigneException {
      if (mounted) annoncer(context, texte(langue, 'hors_ligne'));
    } on ApiException catch (e) {
      if (mounted) annoncer(context, e.message.isNotEmpty ? e.message : texte(langue, 'erreur'));
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  Future<void> _photoEtal() async {
    final image = await ImagePicker().pickImage(source: ImageSource.camera, maxWidth: 1024, imageQuality: 60);
    if (image == null) return;
    final octets = await image.readAsBytes();
    await _executer(() => _session.envoyerPhotoEtal(octets), succes: 'enregistre');
  }

  Future<void> _enregistrer() => _executer(
        () => _session.modifierProfil({
          if (_nom.text.trim().isNotEmpty) 'nom': _nom.text.trim(),
          if (_categorie.text.trim().isNotEmpty) 'categoriePrincipale': _categorie.text.trim(),
          if (_emplacement.text.trim().isNotEmpty) 'emplacement': _emplacement.text.trim(),
          'heuresOuverture':
              (_ouverture != null && _fermeture != null) ? '${_hhmm(_ouverture!)}-${_hhmm(_fermeture!)}' : null,
          'langue': _session.langue,
        }),
        succes: 'enregistre',
      );

  @override
  Widget build(BuildContext context) {
    final session = context.watch<Session>();
    final photo = session.profil?['photoEtal'] as String?;
    final metier = Metier.de(session.metier);

    return Scaffold(
      appBar: AppBar(title: Text(context.t('profil_titre')), actions: const [EcouterEcran('aide_profil')]),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(20, 18, 20, 20),
          children: [
            Carte(
              child: Row(
                children: [
                  ClipRRect(
                    borderRadius: BorderRadius.circular(14),
                    child: SizedBox(
                      width: 72,
                      height: 72,
                      child: photo != null
                          ? Image.network(Config.fichier(photo), fit: BoxFit.cover)
                          : const ColoredBox(
                              color: Color(0xFFF1E7D3), child: Icone(Ic.photoCameraOutlined, color: Couleurs.gris)),
                    ),
                  ),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Text(context.t('photo_etal'), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                  ),
                  OutlinedButton(
                    style: OutlinedButton.styleFrom(minimumSize: const Size(0, 48)),
                    onPressed: _occupe ? null : _photoEtal,
                    child: const Icone(Ic.photoCameraOutlined),
                  ),
                ],
              ),
            ),
            _champ(context.t('votre_nom'), _nom),
            // Les mots suivent le métier : « Ce que je vends » ou « Mon moyen de transport », étal ou quartiers.
            if (metier.auMarche || metier.aSpecialite) ...[
              _champ(metier.libelleSpecialite(context), _categorie),
              if (metier.auMarche)
                SuggestionsCategories(champ: _categorie)
              else
                SuggestionsTexte(champ: _categorie, suggestions: metier.suggestions),
            ],
            _champ(metier.libelleEmplacement(context), _emplacement),
            Padding(
              padding: const EdgeInsets.only(top: 18, bottom: 8),
              child: Text(context.t('heures'), style: const TextStyle(fontSize: 16, color: Couleurs.gris)),
            ),
            Row(
              children: [
                for (final ouverture in [true, false]) ...[
                  Expanded(
                    child: OutlinedButton(
                      style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(60)),
                      onPressed: () => _choisirHeure(ouverture),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(context.t(ouverture ? 'ouverture' : 'fermeture'),
                              style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w400)),
                          Text(
                            switch (ouverture ? _ouverture : _fermeture) {
                              final TimeOfDay t => _hhmm(t),
                              null => '--:--',
                            },
                            style: const TextStyle(fontSize: 20),
                          ),
                        ],
                      ),
                    ),
                  ),
                  if (ouverture) const SizedBox(width: 10),
                ],
              ],
            ),
            if (_ouverture != null || _fermeture != null)
              TextButton(
                onPressed: () => setState(() => _ouverture = _fermeture = null),
                child: Text(context.t('effacer')),
              ),
            Padding(
              padding: const EdgeInsets.only(top: 18, bottom: 8),
              child: Text(context.t('langue'), style: const TextStyle(fontSize: 16, color: Couleurs.gris)),
            ),
            ChoixLangue(langue: session.langue, onChoix: session.choisirLangue),
            const SizedBox(height: 28),
            FilledButton(onPressed: _occupe ? null : _enregistrer, child: Text(context.t('enregistrer'))),
            const SizedBox(height: 12),
            OutlinedButton(
              style: OutlinedButton.styleFrom(foregroundColor: Couleurs.rouge, side: const BorderSide(color: Couleurs.rouge, width: 2)),
              onPressed: () async {
                await session.deconnecter();
                if (context.mounted) Navigator.of(context).popUntil((route) => route.isFirst);
              },
              child: Text(context.t('se_deconnecter')),
            ),
            const MentionMchango(),
          ],
        ),
      ),
    );
  }

  Widget _champ(String etiquette, TextEditingController controleur) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.only(top: 18, bottom: 8),
            child: Text(etiquette, style: const TextStyle(fontSize: 16, color: Couleurs.gris)),
          ),
          TextField(
            controller: controleur,
            textCapitalization: TextCapitalization.sentences,
            style: const TextStyle(fontSize: 20),
          ),
        ],
      );
}
