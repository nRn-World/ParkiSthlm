# ParkiSthlm – Fixes

- **2026-11-24 – Gradle build-fel med AGP 8.13.0:** Återställde `gradle-wrapper.properties` från Gradle `9.7.1` till `8.14.3` eftersom AGP `8.13.0` använder intern API borttagen i Gradle 9.6+.
- **2026-12-06 – GPS-knappen visade "Could not read your position. Check the location permission":** `getCurrentLocation` saknade explicit `checkPermissions`/`requestPermissions`, hade ingen fallback från `enableHighAccuracy: true` (12 s timeout i stadsmiljö / Android 12+ ungefärlig plats) till balanserad plats (`enableHighAccuracy: false`, `maximumAge: 60s`), och mappade alla fel till samma generiska behörighetsmeddelande. Löst i `src/native-location.ts`, `src/App.tsx` och `src/i18n-en.ts`.
