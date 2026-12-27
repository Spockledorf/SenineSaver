# The text recognition plugin can also read other scripts. Only the Latin reader is included (see
# build.gradle), and the app only ever asks for that one.
-dontwarn com.google.mlkit.vision.text.chinese.**
-dontwarn com.google.mlkit.vision.text.devanagari.**
-dontwarn com.google.mlkit.vision.text.japanese.**
-dontwarn com.google.mlkit.vision.text.korean.**
