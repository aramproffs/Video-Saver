# R8 rules for the release build (minifyEnabled). The engine module adds its own
# (mobile/android/engine/consumer-rules.pro: youtubedl-android, Jackson, our plugins).

# Capacitor finds plugins, their methods and callbacks by reflection.
-keep class com.getcapacitor.** { *; }
-keep class com.capacitorjs.plugins.** { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin public class * {
    @com.getcapacitor.PluginMethod public <methods>;
    @com.getcapacitor.annotation.ActivityCallback <methods>;
    @com.getcapacitor.annotation.PermissionCallback <methods>;
}
-keepattributes *Annotation*, Signature, InnerClasses, EnclosingMethod

# Kotlin coroutines in the engine plugin.
-dontwarn kotlinx.coroutines.**
