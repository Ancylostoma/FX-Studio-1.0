// Versions are pinned here once; the app module applies the plugins without versions.
// AGP 9 compiles Kotlin itself ("built-in Kotlin"); declaring the Kotlin plugin here
// only selects the Kotlin version it uses.
plugins {
  id("com.android.application") version "9.5.3" apply false
  id("org.jetbrains.kotlin.android") version "2.5.0" apply false
  id("org.jetbrains.kotlin.plugin.compose") version "2.5.0" apply false
  id("org.jetbrains.kotlin.plugin.serialization") version "2.5.0" apply false
  id("com.google.devtools.ksp") version "2.3.15" apply false
}
