import java.util.Base64
import java.util.Properties

plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

// Clé de signature de l'app publiée : android/key.properties (jamais commité, voir key.properties.example).
val proprietesCle = Properties().apply {
    val fichier = rootProject.file("key.properties")
    if (fichier.exists()) fichier.inputStream().use { load(it) }
}
val cleDePublication = !proprietesCle.isEmpty()

android {
    namespace = "cd.pata.pata"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        // TODO: Specify your own unique Application ID (https://developer.android.com/studio/build/application-id.html).
        applicationId = "cd.pata.pata"
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        // Uses the version code from pubspec.yaml. When using split APKs, 1000 * ABI_VERSION
        // is added automatically by Flutter. (https://developer.android.com/studio/build/configure-apk-splits#configure-APK-versions)
        // You can force using the value of versionCode by specifying the `-P force-version-code-ignoring-abi=true`
        // flag during build.
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    signingConfigs {
        if (cleDePublication) {
            create("publication") {
                storeFile = rootProject.file(proprietesCle.getProperty("storeFile"))
                storePassword = proprietesCle.getProperty("storePassword")
                keyAlias = proprietesCle.getProperty("keyAlias")
                keyPassword = proprietesCle.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            // Sans key.properties, la clé de debug : `flutter run --release` marche encore sur un
            // téléphone de test, mais le Play Store refusera cette app (avertissement plus bas).
            signingConfig = signingConfigs.getByName(if (cleDePublication) "publication" else "debug")
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}

// Une app de production doit savoir où est le serveur : sans --dart-define=API_URL=https://…,
// elle chercherait l'ordinateur de développement et ne marcherait chez aucune vendeuse.
// Et en HTTPS : le HTTP n'est permis qu'en debug (src/debug/AndroidManifest.xml).
gradle.taskGraph.whenReady {
    val publication = allTasks.any { it.project == project && it.name.contains("Release") }
    if (!publication) return@whenReady

    val definitions = (project.findProperty("dart-defines") as String?)
        ?.split(",")
        ?.filter { it.isNotBlank() }
        ?.map { String(Base64.getDecoder().decode(it)) }
        ?: emptyList()
    val apiUrl = definitions.firstOrNull { it.startsWith("API_URL=") }?.substringAfter("=").orEmpty()
    if (!apiUrl.startsWith("https://")) {
        throw GradleException(
            "Adresse du serveur manquante ou pas en HTTPS (API_URL=\"$apiUrl\"). " +
                "Compiler avec : flutter build appbundle --dart-define=API_URL=https://<serveur>",
        )
    }
    if (!cleDePublication) {
        logger.warn("ATTENTION : android/key.properties absent, app signée avec la clé de debug. Le Play Store la refusera.")
    }
}
