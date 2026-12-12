import 'package:material_ui/material_ui.dart';

/// Couleurs de la maquette Pata.
class Couleurs {
  /// Couleur de la marque : en-têtes, boutons, onglets, icônes.
  static const marque = Color(0xFF4A2C5E); // aubergine
  static const marqueFonce = Color(0xFF331D42);
  static const marqueClair = Color(0xFFF1EAF5);

  /// Le vert garde un sens : oui, reçu, j'en ai, espèces, gagné (la voix dit « touchez le vert »).
  static const vert = Color(0xFF1F7A4D);
  static const vertFonce = Color(0xFF145C39);
  static const vertClair = Color(0xFFE6F3EA);
  static const orange = Color(0xFFE07B00);
  static const orangeClair = Color(0xFFFFF0DB);
  static const bleu = Color(0xFF2C5E8C);
  static const bleuClair = Color(0xFFE5EEF7);
  static const rouge = Color(0xFFC0392B);
  static const rougeClair = Color(0xFFFBE7E4);
  static const creme = Color(0xFFFFF7EB);
  static const bordure = Color(0xFFE8DCC0);
  static const bordureChamp = Color(0xFFD4C4A0);
  static const texte = Color(0xFF1E1A14);
  static const gris = Color(0xFF5A5248);
}

/// Ombre douce des cartes et des grands boutons : le relief remplace le gros bord beige.
const ombreDouce = [
  BoxShadow(color: Color(0x14000000), blurRadius: 14, offset: Offset(0, 4)),
  BoxShadow(color: Color(0x0A000000), blurRadius: 2, offset: Offset(0, 1)),
];

/// Police du téléphone Android, nommée pour qu'elle s'applique aussi aux styles du thème.
const police = 'Roboto';

ThemeData themePata() {
  final base = ThemeData(
    useMaterial3: true,
    fontFamily: police,
    colorScheme: ColorScheme.fromSeed(seedColor: Couleurs.marque, primary: Couleurs.marque, surface: Couleurs.creme),
    scaffoldBackgroundColor: Couleurs.creme,
  );
  final bordureChamp = OutlineInputBorder(
    borderRadius: BorderRadius.circular(16),
    borderSide: const BorderSide(color: Couleurs.bordureChamp, width: 1.5),
  );
  return base.copyWith(
    textTheme: base.textTheme.apply(bodyColor: Couleurs.texte, displayColor: Couleurs.texte),
    // En-tête aubergine aux coins arrondis : on sait tout de suite sur quel écran on est.
    appBarTheme: const AppBarTheme(
      backgroundColor: Couleurs.marque,
      foregroundColor: Colors.white,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      scrolledUnderElevation: 0,
      toolbarHeight: 68,
      iconTheme: IconThemeData(color: Colors.white, size: 28),
      actionsIconTheme: IconThemeData(color: Colors.white, size: 28),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.vertical(bottom: Radius.circular(24))),
      titleTextStyle: TextStyle(fontFamily: police, fontSize: 24, fontWeight: FontWeight.w800, color: Colors.white),
    ),
    tabBarTheme: const TabBarThemeData(
      labelColor: Colors.white,
      unselectedLabelColor: Color(0xCCFFFFFF),
      indicatorColor: Colors.white,
      dividerColor: Colors.transparent,
      labelStyle: TextStyle(fontFamily: police, fontSize: 17, fontWeight: FontWeight.w800),
      unselectedLabelStyle: TextStyle(fontFamily: police, fontSize: 17, fontWeight: FontWeight.w600),
      indicatorSize: TabBarIndicatorSize.label,
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Colors.white,
      contentPadding: const EdgeInsets.symmetric(horizontal: 18, vertical: 18),
      border: bordureChamp,
      enabledBorder: bordureChamp,
      focusedBorder: bordureChamp.copyWith(borderSide: const BorderSide(color: Couleurs.marque, width: 2.5)),
      hintStyle: const TextStyle(fontFamily: police, color: Couleurs.gris, fontSize: 18),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: Couleurs.marque,
        foregroundColor: Colors.white,
        minimumSize: const Size.fromHeight(58),
        elevation: 0,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
        textStyle: const TextStyle(fontFamily: police, fontSize: 19, fontWeight: FontWeight.w800),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: Couleurs.marque,
        backgroundColor: Colors.white,
        minimumSize: const Size.fromHeight(54),
        side: const BorderSide(color: Couleurs.marque, width: 2),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
        textStyle: const TextStyle(fontFamily: police, fontSize: 17, fontWeight: FontWeight.w800),
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(
        foregroundColor: Couleurs.marque,
        minimumSize: const Size(64, 52),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
        textStyle: const TextStyle(fontFamily: police, fontSize: 17, fontWeight: FontWeight.w700),
      ),
    ),
    switchTheme: SwitchThemeData(
      thumbColor: const WidgetStatePropertyAll(Colors.white),
      trackColor: WidgetStateProperty.resolveWith(
        (s) => s.contains(WidgetState.selected) ? Couleurs.marque : Couleurs.bordureChamp,
      ),
      trackOutlineColor: const WidgetStatePropertyAll(Colors.transparent),
    ),
    bottomSheetTheme: const BottomSheetThemeData(
      backgroundColor: Couleurs.creme,
      surfaceTintColor: Colors.transparent,
      showDragHandle: true,
      dragHandleColor: Couleurs.bordureChamp,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(28))),
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: Couleurs.creme,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(28)),
      titleTextStyle: const TextStyle(
        fontFamily: police,
        fontSize: 22,
        fontWeight: FontWeight.w800,
        color: Couleurs.texte,
      ),
    ),
    snackBarTheme: SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      backgroundColor: Couleurs.texte,
      contentTextStyle: const TextStyle(fontFamily: police, fontSize: 17, color: Colors.white),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
    ),
    // Puces à toucher du pouce : au moins ~52 px de haut (zone de toucher confortable, mains de marché).
    chipTheme: ChipThemeData(
      backgroundColor: Colors.white,
      side: const BorderSide(color: Couleurs.bordure),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 14),
      labelStyle: const TextStyle(fontFamily: police, fontSize: 18, color: Couleurs.texte),
    ),
    progressIndicatorTheme: const ProgressIndicatorThemeData(color: Couleurs.marque),
    dividerTheme: const DividerThemeData(color: Couleurs.bordure, thickness: 1),
  );
}
