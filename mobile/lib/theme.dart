import 'package:material_ui/material_ui.dart';

/// Couleurs de la maquette Pata.
class Couleurs {
  static const vert = Color(0xFF1F7A4D);
  static const vertClair = Color(0xFFE6F3EA);
  static const orange = Color(0xFFE07B00);
  static const orangeClair = Color(0xFFFFF0DB);
  static const bleu = Color(0xFF2C5E8C);
  static const rouge = Color(0xFFC0392B);
  static const creme = Color(0xFFFFF7EB);
  static const bordure = Color(0xFFE8DCC0);
  static const bordureChamp = Color(0xFFD4C4A0);
  static const texte = Color(0xFF1E1A14);
  static const gris = Color(0xFF5A5248);
}

ThemeData themePata() {
  final base = ThemeData(
    useMaterial3: true,
    colorScheme: ColorScheme.fromSeed(seedColor: Couleurs.vert, primary: Couleurs.vert, surface: Couleurs.creme),
    scaffoldBackgroundColor: Couleurs.creme,
  );
  final bordureChamp = OutlineInputBorder(
    borderRadius: BorderRadius.circular(16),
    borderSide: const BorderSide(color: Couleurs.bordureChamp, width: 2),
  );
  return base.copyWith(
    textTheme: base.textTheme.apply(bodyColor: Couleurs.texte, displayColor: Couleurs.texte),
    appBarTheme: const AppBarTheme(
      backgroundColor: Couleurs.creme,
      foregroundColor: Couleurs.texte,
      elevation: 0,
      titleTextStyle: TextStyle(fontSize: 26, fontWeight: FontWeight.w700, color: Couleurs.texte),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Colors.white,
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 18),
      border: bordureChamp,
      enabledBorder: bordureChamp,
      focusedBorder: bordureChamp.copyWith(borderSide: const BorderSide(color: Couleurs.vert, width: 2)),
      hintStyle: const TextStyle(color: Couleurs.gris, fontSize: 18),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: Couleurs.vert,
        foregroundColor: Colors.white,
        minimumSize: const Size.fromHeight(56),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        textStyle: const TextStyle(fontSize: 19, fontWeight: FontWeight.w700),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: Couleurs.vert,
        minimumSize: const Size.fromHeight(52),
        side: const BorderSide(color: Couleurs.vert, width: 2),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
        textStyle: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700),
      ),
    ),
  );
}
