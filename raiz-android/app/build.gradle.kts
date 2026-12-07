import java.util.Properties

plugins {
  id("com.android.application")
  id("org.jetbrains.kotlin.plugin.compose")
  id("org.jetbrains.kotlin.plugin.serialization")
  id("com.google.devtools.ksp")
}

// Release signing (SPEC 13) with the owner's own key. On GitHub Actions it comes from the
// RAIZ_* secrets; on a computer, from keystore.properties. Neither is ever committed. Without
// a key the release stays unsigned, so it can never go out signed with the shared test key.
val keystoreProps = Properties().apply {
  val f = rootProject.file("keystore.properties")
  if (f.exists()) f.inputStream().use { load(it) }
}
fun signing(env: String, prop: String): String? =
  System.getenv(env)?.takeIf { it.isNotBlank() } ?: keystoreProps.getProperty(prop)?.takeIf { it.isNotBlank() }
val releaseStoreFile: File? = System.getenv("RAIZ_KEYSTORE_PATH")?.takeIf { it.isNotBlank() }?.let(::File)
  ?: keystoreProps.getProperty("storeFile")?.let(rootProject::file)

android {
  namespace = "com.ancylostoma.raiz"
  compileSdk { version = release(37) { minorApiLevel = 2 } }

  defaultConfig {
    applicationId = "com.ancylostoma.raiz"
    minSdk = 26
    targetSdk = 37
    versionCode = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()
    versionName = "0.1.${System.getenv("GITHUB_RUN_NUMBER") ?: "0"}"
    testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
  }

  signingConfigs {
    // Shared test key: every debug build (local or CI) installs over the previous
    // one without uninstalling, so local data survives updates. Not for the Play Store.
    create("pruebas") {
      storeFile = rootProject.file("pruebas.keystore")
      storePassword = "android"
      keyAlias = "androiddebugkey"
      keyPassword = "android"
    }
    if (releaseStoreFile != null) {
      create("release") {
        val password = signing("RAIZ_STORE_PASSWORD", "storePassword")
        storeFile = releaseStoreFile
        storePassword = password
        keyAlias = signing("RAIZ_KEY_ALIAS", "keyAlias") ?: "raiz"
        // keytool's default (PKCS12) keystores use one password for the store and the key.
        keyPassword = signing("RAIZ_KEY_PASSWORD", "keyPassword") ?: password
      }
    }
  }

  buildTypes {
    debug {
      signingConfig = signingConfigs.getByName("pruebas")
    }
    release {
      isMinifyEnabled = true
      isShrinkResources = true
      proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
      signingConfig = signingConfigs.findByName("release")
    }
  }

  compileOptions {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
  }

  buildFeatures {
    compose = true
    buildConfig = true
  }

  testOptions {
    // Robolectric reads the real resources and assets of the app.
    unitTests.isIncludeAndroidResources = true
  }
}

ksp {
  arg("room.schemaLocation", "$projectDir/schemas")
}

dependencies {
  implementation(platform("androidx.compose:compose-bom:2026.12.00"))
  implementation("androidx.compose.ui:ui")
  implementation("androidx.compose.ui:ui-graphics")
  implementation("androidx.compose.ui:ui-tooling-preview")
  implementation("androidx.compose.material3:material3")
  implementation("androidx.compose.material:material-icons-core")
  implementation("androidx.core:core-ktx:1.19.1")
  implementation("androidx.activity:activity-compose:1.13.0")
  implementation("androidx.lifecycle:lifecycle-runtime-compose:2.11.1")
  implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.11.1")
  implementation("androidx.navigation:navigation-compose:2.10.2")
  implementation("androidx.datastore:datastore-preferences:1.3.0")
  implementation("androidx.room:room-runtime:2.8.5")
  implementation("androidx.room:room-ktx:2.8.5")
  ksp("androidx.room:room-compiler:2.8.5")
  implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.13.0")
  // Phase 2 (SPEC 2): background rotation and the home screen widget.
  implementation("androidx.work:work-runtime-ktx:2.12.0")
  implementation("androidx.glance:glance-appwidget:1.2.0")
  debugImplementation("androidx.compose.ui:ui-tooling")

  testImplementation("junit:junit:4.13.2")
  // End-to-end UI test and screenshots on the JVM (no emulator available in CI or the cloud).
  testImplementation(platform("androidx.compose:compose-bom:2026.12.00"))
  testImplementation("androidx.compose.ui:ui-test-junit4")
  testImplementation("org.robolectric:robolectric:4.18.1")
  debugImplementation("androidx.compose.ui:ui-test-manifest")
  testImplementation("app.cash.turbine:turbine:1.2.1")
  testImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.11.0")
  testImplementation("androidx.work:work-testing:2.12.0")
  testImplementation("androidx.glance:glance-appwidget-testing:1.2.0")

  androidTestImplementation("androidx.test.ext:junit:1.3.0")
  androidTestImplementation("androidx.test:runner:1.7.0")
  androidTestImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.11.0")
}
