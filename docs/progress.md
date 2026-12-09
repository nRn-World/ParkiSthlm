# ParkiSthlm – Progress

- **Status:** Fixat Kartvy-hämtningen i `v1.1.7` (`versionCode 33`): snabb fungerande Overpass-spegling (`overpass.private.coffee` först med POST), 6 h lokal cache för områdessökning, direkt paketerad JSON i native-appen, och `Promise.allSettled` i `loadCurrentMapView`.
- **Ändrade filer:** `src/App.tsx`, `android/app/build.gradle`, `docs/fixes.md`, `docs/progress.md`.
- **Nästa steg:** Ladda upp `D:\APPS By nRn World\ParkiSthlm\ParkiSthlm-v1.1.7.aab` i Google Play Console; webben (`https://nrnworld.one/ParkiSthlm/`) uppdateras automatiskt via GitHub Pages.

- 2026-12-07: Optimerade R8 (`shrinkResources true` + snävare ProGuard-regler i `android/app/build.gradle` och `proguard-rules.pro`); verifierat grönt med `assembleRelease`. Nästa: bygg ny `.aab` (höj `versionCode` till 34) och ladda upp till Google Play.
- 2026-12-07: Byggde signerad AAB för `1.1.8 (34)` och skickade in till Produktion i Google Play Console (status: Ändringarna granskas, Hanterad publicering aktiv).
- 2026-12-07: Byggde och emulator-verifierade release-bygge `1.1.9 (35)` (signerad `.aab` redo för uppladdning i Play Console + push till GitHub).
- 2026-12-09: Uppdaterade `src/native-location.ts` och `src/i18n-en.ts` med separata felmeddelanden för webb/dator vs telefon (`locationErrorMessage`). Nästa: pusha till GitHub för att uppdatera `nrnworld.one/ParkiSthlm/`.
