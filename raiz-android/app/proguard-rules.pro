# kotlinx.serialization: keep generated serializers of the asset models.
-keepattributes *Annotation*, InnerClasses
-keepclassmembers @kotlinx.serialization.Serializable class com.ancylostoma.raiz.** {
    *** Companion;
    kotlinx.serialization.KSerializer serializer(...);
}
-keep,includedescriptorclasses class com.ancylostoma.raiz.**$$serializer { *; }
