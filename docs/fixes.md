# ParkiSthlm – Fixes

- **2026-11-24 – Gradle build-fel med AGP 8.13.0:** Återställde `gradle-wrapper.properties` från Gradle `9.7.1` till `8.14.3` eftersom AGP `8.13.0` använder intern API borttagen i Gradle 9.6+.
- **2026-12-06 – GPS-knappen felade med generiskt felmeddelande:** Skapade `src/native-location.ts` med explicit `checkPermissions`/`requestPermissions`, Android 12+ coarse/fine-stöd, automatisk fallback till balanserad plats, samt tydliga felmeddelanden i `src/App.tsx` och `src/i18n-en.ts`.
- **2026-12-06 – GPS-knappen gav `POSITION_UNAVAILABLE` i Google Play release-bygge (`minifyEnabled true`):** Tom `android/app/proguard-rules.pro` lät R8 obfuskera/ta bort `io.ionic.libs.iongeolocationlib`, `com.capacitorjs.*` och `kotlinx.coroutines` i release-bygget (medan debug-bygget fungerade direkt). Löst med `-keep`-regler i `android/app/proguard-rules.pro` och verifierat i signerad `app-release.apk` på emulatorn (`59.3293, 18.0686` zoomade in med blå GPS-punkt).
