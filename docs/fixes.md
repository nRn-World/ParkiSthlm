# ParkiSthlm – Fixes

- **2026-11-24 – Gradle build-fel med AGP 8.13.0:** Återställde `gradle-wrapper.properties` från Gradle `9.7.1` till `8.14.3` eftersom AGP `8.13.0` använder intern API borttagen i Gradle 9.6+.
- **2026-12-06 – GPS-knappen felade med generiskt felmeddelande:** Skapade `src/native-location.ts` med explicit `checkPermissions`/`requestPermissions`, Android 12+ coarse/fine-stöd, automatisk fallback till balanserad plats, samt tydliga felmeddelanden i `src/App.tsx` och `src/i18n-en.ts`.
- **2026-12-06 – GPS-knappen gav `POSITION_UNAVAILABLE` i Google Play release-bygge (`minifyEnabled true`):** Tom `android/app/proguard-rules.pro` lät R8 obfuskera/ta bort `io.ionic.libs.iongeolocationlib`, `com.capacitorjs.*` och `kotlinx.coroutines` i release-bygget. Löst med `-keep`-regler i `android/app/proguard-rules.pro` och verifierat i signerad `app-release.apk` på emulatorn.
- **2026-12-06 – "Kartvy" visade "All parkeringsdata i kartvyn kunde inte hämtas":** `overpass.openstreetmap.fr` gav HTTP 403 och `overpass-api.de` HTTP 406, och `Promise.all` i `loadCurrentMapView` kastade fel trots att Stockholms officiella data laddades. Flyttade `overpass.private.coffee` först med `POST`, lade till 6 h IndexedDB-cache för `fetchNearbyOsmParking`, hoppade över `/api/...` i native-appen, och bytte till `Promise.allSettled` i `loadCurrentMapView`.

- 2026-12-07: Fixade Play Console R8-varning genom att lägga till `shrinkResources true` och ersätta breda `-keep class ...** { *; }` med riktade Capacitor-regler.
