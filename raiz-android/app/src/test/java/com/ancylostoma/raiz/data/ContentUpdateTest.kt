package com.ancylostoma.raiz.data

import com.ancylostoma.raiz.TestAssets
import com.ancylostoma.raiz.data.assets.ParentingPlan
import com.ancylostoma.raiz.data.assets.PhraseBook
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The content is updated with new versions of the app (it has no internet). What a phone saved
 * points to the content by id: ticked tasks, habit days, favorite phrases, chosen categories. An
 * update keeps every id it ever shipped, in every language, or that progress silently disappears.
 * The ids are listed in src/test/resources/shipped_ids.txt.
 */
class ContentUpdateTest {

  private class Registry(val active: Set<String>, val retired: Set<String>)

  private val registry: Registry by lazy {
    val active = mutableSetOf<String>()
    val retired = mutableSetOf<String>()
    File("src/test/resources/shipped_ids.txt").readLines()
      .map { it.substringBefore('#').trim() }
      .filter { it.isNotEmpty() }
      .forEach { line ->
        val id = line.removePrefix("retired ").trim()
        assertTrue("written twice: $id", id !in active && id !in retired)
        if (line.startsWith("retired ")) retired += id else active += id
      }
    Registry(active, retired)
  }

  private fun ids(plan: ParentingPlan, phrases: PhraseBook): Set<String> = buildSet {
    plan.stages.flatMap { it.blocks }.flatMap { it.tasks }.forEach { add("task ${it.id}") }
    plan.coreHabits.habits.forEach { add("habit ${it.id}") }
    // Age habits are saved as "age-<position>" (StageResolver.dailyHabits).
    plan.habitsByAge.indices.forEach { add("habit age-$it") }
    phrases.categories.forEach { add("category ${it.id}") }
    phrases.phrases.forEach { add("phrase ${it.id}") }
  }

  private val languages = mapOf(
    "es" to ids(TestAssets.plan, TestAssets.phrases),
    "en" to ids(TestAssets.plan("en"), TestAssets.phrases("en")),
  )

  @Test fun noShippedIdDisappears() {
    languages.forEach { (language, ids) ->
      val missing = registry.active - ids
      assertTrue(
        "$language: these ids are saved on phones and are gone: $missing. Put the content back, or mark the id " +
          "\"retired\" in shipped_ids.txt and say why.",
        missing.isEmpty(),
      )
    }
  }

  @Test fun everyNewIdIsRegistered() {
    languages.forEach { (language, ids) ->
      val unknown = ids - registry.active - registry.retired
      assertTrue("$language: add these ids to shipped_ids.txt: $unknown", unknown.isEmpty())
    }
  }

  /** A retired id used again would bring old ticks or favorites back onto different content. */
  @Test fun aRetiredIdIsNeverUsedAgain() {
    languages.forEach { (language, ids) ->
      val reused = ids intersect registry.retired
      assertTrue("$language: these ids were retired and are back: $reused. Use new ids.", reused.isEmpty())
    }
  }

  /** The version says which content a phone has; both languages always ship the same one. */
  @Test fun bothLanguagesHaveTheSameContentVersion() {
    assertEquals(TestAssets.plan.version, TestAssets.plan("en").version)
    assertEquals(TestAssets.phrases.version, TestAssets.phrases("en").version)
  }
}
