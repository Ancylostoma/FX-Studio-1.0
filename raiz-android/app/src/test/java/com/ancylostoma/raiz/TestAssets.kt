package com.ancylostoma.raiz

import com.ancylostoma.raiz.data.assets.AssetParser
import com.ancylostoma.raiz.data.assets.HelpBook
import com.ancylostoma.raiz.data.assets.ParentingPlan
import com.ancylostoma.raiz.data.assets.PhraseBook
import java.io.File

/** Loads the real assets from src/main/assets (unit tests run from the module directory). */
object TestAssets {
  fun read(name: String) = File("src/main/assets/$name").readText(Charsets.UTF_8)

  fun content() = com.ancylostoma.raiz.data.assets.ContentRepository(::read)

  val plan: ParentingPlan by lazy { AssetParser.parsePlan(read(AssetParser.PLAN_FILE)) }
  val phrases: PhraseBook by lazy { AssetParser.parsePhrases(read(AssetParser.PHRASES_FILE)) }
  val help: HelpBook by lazy { AssetParser.parseHelp(read(AssetParser.HELP_FILE)) }
}
