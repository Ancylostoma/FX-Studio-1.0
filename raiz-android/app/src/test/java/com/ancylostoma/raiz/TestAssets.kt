package com.ancylostoma.raiz

import com.ancylostoma.raiz.data.assets.AssetParser
import com.ancylostoma.raiz.data.assets.ParentingPlan
import com.ancylostoma.raiz.data.assets.PhraseBook
import java.io.File

/** Loads the real assets from src/main/assets (unit tests run from the module directory). */
object TestAssets {
  fun read(name: String) = File("src/main/assets/$name").readText(Charsets.UTF_8)

  fun content() = com.ancylostoma.raiz.data.assets.ContentRepository(::read)

  val plan: ParentingPlan by lazy { AssetParser.parsePlan(read(AssetParser.PLAN_FILE)) }
  val phrases: PhraseBook by lazy { AssetParser.parsePhrases(read(AssetParser.PHRASES_FILE)) }

  /** The content in [language] ("es" is the original at the root of assets). */
  fun plan(language: String): ParentingPlan = AssetParser.parsePlan(read(AssetParser.path(language, AssetParser.PLAN_FILE)))
  fun phrases(language: String): PhraseBook = AssetParser.parsePhrases(read(AssetParser.path(language, AssetParser.PHRASES_FILE)))
}
