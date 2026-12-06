# ProGuard / R8 rules for ParkiSthlm release builds

# Keep Capacitor core, plugins, and annotations (reflection-invoked methods & callbacks)
-keep class com.getcapacitor.** { *; }
-keep class com.capacitorjs.** { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }

# Keep Ionic Geolocation library used by @capacitor/geolocation v8
-keep class io.ionic.libs.iongeolocationlib.** { *; }

# Keep Google Play Services Location and Play Core In-App Updates
-keep class com.google.android.gms.location.** { *; }
-keep class com.google.android.play.core.** { *; }
-dontwarn com.google.android.play.core.**

# Keep Kotlin reflection/metadata and coroutines used by Capacitor plugins
-keep class kotlin.Metadata { *; }
-keep class kotlinx.coroutines.** { *; }
