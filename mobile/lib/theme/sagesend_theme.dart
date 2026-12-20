import 'package:flutter/material.dart';

class SageSendTheme {
  static const warmIvory = Color(0xFFF7F4ED);
  static const warmCard = Color(0xFFFAF8F3);
  static const warmSurface = Color(0xFFEFEAE0);
  static const warmBorder = Color(0xFFE2DDD2);
  static const inkLight = Color(0xFF111110);
  static const mutedLight = Color(0xFF6B675E);
  static const pitchBlack = Color(0xFF0B0B0A);
  static const royalBlue = Color(0xFF4169E1);

  static const pureBlack = Color(0xFF000000);
  static const darkCard = Color(0xFF0A0A0A);
  static const darkSurface = Color(0xFF121212);
  static const darkBorder = Color(0xFF1F1F1E);
  static const ivoryButton = Color(0xFFF5F1E8);
  static const mutedDark = Color(0xFF9A958B);

  static ThemeData light() {
    final base = ThemeData.light(useMaterial3: true);
    final inter = base.textTheme.apply(
      fontFamily: 'Inter',
      bodyColor: inkLight,
      displayColor: inkLight,
    );

    return base.copyWith(
      scaffoldBackgroundColor: warmIvory,
      textTheme: inter,
      dividerColor: warmBorder,
      colorScheme: const ColorScheme.light(
        surface: warmCard,
        primary: royalBlue,
        onPrimary: Colors.white,
        secondary: warmSurface,
        onSecondary: inkLight,
        onSurface: inkLight,
      ),
      appBarTheme: const AppBarTheme(
        backgroundColor: warmIvory,
        foregroundColor: inkLight,
        elevation: 0,
        surfaceTintColor: Colors.transparent,
        titleTextStyle: TextStyle(
          fontFamily: 'Inter',
          fontSize: 20,
          fontWeight: FontWeight.w700,
          color: inkLight,
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: royalBlue,
          foregroundColor: Colors.white,
          textStyle: const TextStyle(
            fontFamily: 'Inter',
            fontWeight: FontWeight.w600,
            fontSize: 14,
          ),
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 14),
          shape:
              RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: inkLight,
          side: const BorderSide(color: warmBorder),
          textStyle: const TextStyle(
            fontFamily: 'Inter',
            fontWeight: FontWeight.w600,
            fontSize: 13,
          ),
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
          shape:
              RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
        ),
      ),
    );
  }

  static ThemeData dark() {
    final base = ThemeData.dark(useMaterial3: true);
    final inter = base.textTheme.apply(
      fontFamily: 'Inter',
      bodyColor: ivoryButton,
      displayColor: ivoryButton,
    );

    return base.copyWith(
      scaffoldBackgroundColor: pureBlack,
      textTheme: inter,
      dividerColor: darkBorder,
      colorScheme: const ColorScheme.dark(
        surface: darkCard,
        primary: royalBlue,
        onPrimary: Colors.white,
        secondary: darkSurface,
        onSecondary: ivoryButton,
        onSurface: ivoryButton,
      ),
      appBarTheme: const AppBarTheme(
        backgroundColor: pureBlack,
        foregroundColor: ivoryButton,
        elevation: 0,
        surfaceTintColor: Colors.transparent,
        titleTextStyle: TextStyle(
          fontFamily: 'Inter',
          fontSize: 20,
          fontWeight: FontWeight.w700,
          color: ivoryButton,
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: royalBlue,
          foregroundColor: Colors.white,
          textStyle: const TextStyle(
            fontFamily: 'Inter',
            fontWeight: FontWeight.w600,
            fontSize: 14,
          ),
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 14),
          shape:
              RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: ivoryButton,
          side: const BorderSide(color: darkBorder),
          textStyle: const TextStyle(
            fontFamily: 'Inter',
            fontWeight: FontWeight.w600,
            fontSize: 13,
          ),
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
          shape:
              RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
        ),
      ),
    );
  }
}
