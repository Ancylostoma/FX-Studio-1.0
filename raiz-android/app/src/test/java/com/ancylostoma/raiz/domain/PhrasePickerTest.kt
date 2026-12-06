package com.ancylostoma.raiz.domain

import com.ancylostoma.raiz.TestAssets
import com.ancylostoma.raiz.data.assets.Moment
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.random.Random

/** SPEC 7.4. The full test set for Phase 2 builds on these. */
class PhrasePickerTest {

  private val all = TestAssets.phrases.phrases.map(PhraseCandidate::from)
  private val picker = PhrasePicker(Random(42))
  private val dad = PickRules(caregiverIsDad = true)
  private val mom = PickRules(caregiverIsDad = false)

  private fun many(hour: Int, target: PhraseTarget, rules: PickRules, n: Int = 2000) =
    (1..n).mapNotNull { picker.pick(all, hour, target, rules) }

  @Test fun dayParts() {
    assertEquals(DayPart.EARLY_HOURS, DayPart.fromHour(0))
    assertEquals(DayPart.EARLY_HOURS, DayPart.fromHour(5))
    assertEquals(DayPart.MORNING, DayPart.fromHour(6))
    assertEquals(DayPart.MORNING, DayPart.fromHour(11))
    assertEquals(DayPart.AFTERNOON, DayPart.fromHour(12))
    assertEquals(DayPart.AFTERNOON, DayPart.fromHour(17))
    assertEquals(DayPart.NIGHT, DayPart.fromHour(18))
    assertEquals(DayPart.NIGHT, DayPart.fromHour(23))
  }

  @Test fun onlyCurrentPartOrAny() {
    val picked = many(hour = 9, target = PhraseTarget.APP, rules = dad)
    assertTrue(picked.all { it.moment == Moment.MORNING || it.moment == Moment.ANY })
  }

  @Test fun skipsTheLast20Shown() {
    val morning = all.filter { picker.isEligible(it, DayPart.MORNING, PhraseTarget.APP, dad) }
    val recent = morning.take(20).map { it.id }
    repeat(500) {
      val p = picker.pick(all, 9, PhraseTarget.APP, dad, recentlyShown = recent)
      assertNotNull(p)
      assertFalse(p!!.id in recent)
    }
  }

  @Test fun whenEverythingWasShownRepeatsInsteadOfShowingNothing() {
    val only = all.filter { it.moment == Moment.ANY && !it.safety && !it.masculine }.take(3)
    val p = picker.pick(only, 9, PhraseTarget.APP, mom, recentlyShown = only.map { it.id })
    assertNotNull(p)
  }

  @Test fun safetyPhrasesAreNeverShown() {
    // frases.json v2 has none; the filter stays for any file that marks one.
    assertTrue(all.none { it.safety })
    val safety = listOf(
      PhraseCandidate("s1", "x", "calma", Moment.ANY, safety = true),
      PhraseCandidate("s2", "y", "calma", Moment.EARLY_HOURS, safety = true),
    )
    for (target in PhraseTarget.entries) {
      for (hour in 0..23) {
        val part = DayPart.fromHour(hour)
        assertTrue("$target at $hour", safety.none { picker.isEligible(it, part, target, dad) })
      }
    }
    // Even when they are the only candidates, nothing is picked.
    assertNull(picker.pick(safety, 3, PhraseTarget.WIDGET, dad))
  }

  @Test fun discreetModeHidesPrivateCategoriesOnTheWallpaperOnly() {
    val wallpaper = many(20, PhraseTarget.WALLPAPER, dad.copy(discreet = true))
    assertTrue(wallpaper.none { it.category in PhrasePicker.DISCREET_EXCLUDED })
    val app = many(20, PhraseTarget.APP, dad.copy(discreet = true))
    assertTrue(app.any { it.category in PhrasePicker.DISCREET_EXCLUDED })
  }

  @Test fun masculineVoiceHiddenUnlessDad() {
    assertTrue(many(20, PhraseTarget.APP, mom).none { it.masculine })
    assertTrue(many(20, PhraseTarget.APP, dad).any { it.masculine })
  }

  @Test fun weights() {
    val night = all.first { it.moment == Moment.NIGHT && !it.masculine }
    val any = all.first { it.moment == Moment.ANY && !it.masculine }
    val anyMasculine = all.first { it.moment == Moment.ANY && it.masculine }
    assertEquals(2, picker.weight(night, DayPart.NIGHT, dad))
    assertEquals(1, picker.weight(any, DayPart.NIGHT, dad))
    assertEquals(2, picker.weight(anyMasculine, DayPart.NIGHT, dad))
  }

  @Test fun inactiveCategoriesAndCustomPhrases() {
    val custom = PhraseCandidate("c1", "Mi frase", PhraseCandidate.CUSTOM_CATEGORY, Moment.ANY, custom = true)
    val pool = all + custom
    val onlyDiscipline = PickRules(activeCategories = setOf("disciplina"), includeCustom = false)
    val picked = (1..500).mapNotNull { picker.pick(pool, 9, PhraseTarget.APP, onlyDiscipline) }
    assertTrue(picked.all { it.category == "disciplina" && !it.custom })
    assertNull(picker.pick(listOf(custom), 9, PhraseTarget.APP, onlyDiscipline))
    // Custom phrases are not tied to a category: with includeCustom they pass any category filter.
    assertEquals("c1", picker.pick(listOf(custom), 9, PhraseTarget.APP, onlyDiscipline.copy(includeCustom = true))?.id)
  }

  @Test fun excludeKeepsOtraFromRepeatingTheSamePhrase() {
    val two = all.filter { it.moment == Moment.ANY && !it.safety && !it.masculine }.take(2)
    repeat(100) { assertEquals(two[1].id, picker.pick(two, 9, PhraseTarget.APP, mom, exclude = setOf(two[0].id))?.id) }
  }
}
