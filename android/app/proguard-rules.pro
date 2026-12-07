# Targeted R8 rules for ParkiSthlm release builds (allows full R8 shrinking/optimization)

# Keep Capacitor plugins and reflection-invoked methods
-keep @com.getcapacitor.annotation.CapacitorPlugin class * {
    public <init>();
}
-keep class * extends com.getcapacitor.Plugin {
    public <init>();
}
-keepclassmembers class * {
    @com.getcapacitor.PluginMethod <methods>;
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.getcapacitor.BridgeActivity { *; }

# Keep Kotlin metadata needed by Capacitor/Ionic Kotlin plugins
-keep class kotlin.Metadata { *; }

# Suppress optional Play Core warnings without blocking shrinking
-dontwarn com.google.android.play.core.**
