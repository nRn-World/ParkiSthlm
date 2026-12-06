# ParkiSthlm – Progress

- **Status:** GPS/platshämtning fixad med explicit behörighetskontroll, Android 12+ coarse/fine-stöd, automatisk fallback från hög precision till balanserad plats, samt tydliga felmeddelanden på svenska och engelska.
- **Ändrade filer:** `src/native-location.ts`, `src/native.ts`, `src/App.tsx`, `src/i18n-en.ts`, `android/gradle/wrapper/gradle-wrapper.properties`.
- **Nästa steg:** Testa den nya debug-APK:n (eller bygg ny release `.aab` med höjd `versionCode`) på mobil/emulator och verifiera GPS-knappen utomhus.
