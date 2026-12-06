package com.ancylostoma.raiz.data.assets

import android.content.res.AssetManager
import kotlinx.serialization.json.Json

/** Pure parsing, shared by the app and the JVM tests. Strict: unknown keys fail. */
object AssetParser {
  private val json = Json { ignoreUnknownKeys = false }

  fun parsePlan(text: String): ParentingPlan = json.decodeFromString(text)
  fun parsePhrases(text: String): PhraseBook = json.decodeFromString(text)

  const val PLAN_FILE = "plan_crianza.json"
  const val PHRASES_FILE = "frases.json"
}

/**
 * Read-only content bundled with the app. Each file is parsed once, on first use.
 * The first access does disk I/O, so callers touch it off the main thread.
 */
class ContentRepository(private val read: (fileName: String) -> String) {
  val plan: ParentingPlan by lazy { AssetParser.parsePlan(read(AssetParser.PLAN_FILE)) }
  val phrases: PhraseBook by lazy { AssetParser.parsePhrases(read(AssetParser.PHRASES_FILE)) }

  /** License text of a bundled font, from assets/licenses. */
  fun license(fileName: String): String = read("licenses/$fileName")

  companion object {
    fun fromAssets(assets: AssetManager) = ContentRepository { name ->
      assets.open(name).bufferedReader(Charsets.UTF_8).use { it.readText() }
    }
  }
}
