# Kept when the app is minified (R8): youtubedl-android maps yt-dlp's JSON with Jackson and
# looks up classes by name; Capacitor finds plugins and their methods by reflection.
-keep class com.yausername.** { *; }
# Unpacking Python/ffmpeg uses Commons Compress, which creates its zip helpers by class name.
-keep class org.apache.commons.compress.** { *; }
-dontwarn org.apache.commons.compress.**
-keep class org.apache.commons.io.** { *; }
-dontwarn org.apache.commons.io.**
-keep class com.fasterxml.jackson.** { *; }
-dontwarn com.fasterxml.jackson.**
-keep class com.videosaver.engine.** { *; }
# ONNX Runtime (Remove music) creates its Java objects from native code.
-keep class ai.onnxruntime.** { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
