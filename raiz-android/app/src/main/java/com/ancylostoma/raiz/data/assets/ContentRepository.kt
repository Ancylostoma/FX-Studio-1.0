package com.ancylostoma.raiz.data.assets

import android.content.res.AssetManager
import kotlinx.serialization.json.Json
import java.util.concurrent.ConcurrentHashMap

/** Pure parsing, shared by the app and the JVM tests. Strict: unknown keys fail. */
object AssetParser {
  private val json = Json { ignoreUnknownKeys = false }

  fun parsePlan(text: String): ParentingPlan = json.decodeFromString(text)
  fun parsePhrases(text: String): PhraseBook = json.decodeFromString(text)

  const val PLAN_FILE = "plan_crianza.json"
  const val PHRASES_FILE = "frases.json"

  /** Spanish, the original, lives at the root of assets; each translation in a folder. */
  const val ORIGINAL_LANGUAGE = "es"
  val TRANSLATIONS = setOf("en")

  /** Path of [file] in [language]; a language without a translation gets the original. */
  fun path(language: String, file: String): String =
    if (language in TRANSLATIONS) "$language/$file" else file
}

/**
 * Read-only content bundled with the app, in the language the app shows ([language] is read
 * on each access, so a language change applies without restarting). Each file is parsed
 * once per language, on first use. The first access does disk I/O, so callers touch it off
 * the main thread.
 */
class ContentRepository(
  private val read: (fileName: String) -> String,
  private val language: () -> String = { AssetParser.ORIGINAL_LANGUAGE },
) {
  private val plans = ConcurrentHashMap<String, ParentingPlan>()
  private val books = ConcurrentHashMap<String, PhraseBook>()

  val plan: ParentingPlan
    get() = language().let { lang -> plans.getOrPut(lang) { AssetParser.parsePlan(read(AssetParser.path(lang, AssetParser.PLAN_FILE))) } }

  val phrases: PhraseBook
    get() = language().let { lang -> books.getOrPut(lang) { AssetParser.parsePhrases(read(AssetParser.path(lang, AssetParser.PHRASES_FILE))) } }

  /** License text of a bundled font or icon set, from assets/licenses. */
  fun license(fileName: String): String = read("licenses/$fileName")

  companion object {
    fun fromAssets(assets: AssetManager, language: () -> String) = ContentRepository(
      read = { name -> assets.open(name).bufferedReader(Charsets.UTF_8).use { it.readText() } },
      language = language,
    )
  }
}
