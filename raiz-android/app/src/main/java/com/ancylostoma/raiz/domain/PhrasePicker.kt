package com.ancylostoma.raiz.domain

import com.ancylostoma.raiz.data.assets.Moment
import com.ancylostoma.raiz.data.assets.Phrase
import kotlin.random.Random

/** Parts of the day (SPEC 7.4): 0–5, 6–11, 12–17, 18–23. */
enum class DayPart(val moment: Moment) {
  EARLY_HOURS(Moment.EARLY_HOURS),
  MORNING(Moment.MORNING),
  AFTERNOON(Moment.AFTERNOON),
  NIGHT(Moment.NIGHT);

  companion object {
    fun fromHour(hour: Int): DayPart = when (hour) {
      in 0..5 -> EARLY_HOURS
      in 6..11 -> MORNING
      in 12..17 -> AFTERNOON
      else -> NIGHT
    }
  }
}

/** Where the phrase will be shown; each place has its own rules. */
enum class PhraseTarget { APP, WIDGET, WALLPAPER, NOTIFICATION }

/** A phrase from frases.json or one written by the user. */
data class PhraseCandidate(
  val id: String,
  val text: String,
  val category: String,
  val moment: Moment,
  val safety: Boolean = false,
  val masculine: Boolean = false,
  val custom: Boolean = false,
) {
  companion object {
    fun from(p: Phrase) = PhraseCandidate(
      id = p.id, text = p.text, category = p.category, moment = p.moment,
      safety = p.safety, masculine = p.isMasculine,
    )

    /** Category stored with phrases the user writes ("Mis frases"). */
    const val CUSTOM_CATEGORY = "propias"
  }
}

data class PickRules(
  /** Active categories; null means all. */
  val activeCategories: Set<String>? = null,
  val includeCustom: Boolean = true,
  /** Discreet mode: the wallpaper skips categories anyone looking at the screen could read as private. */
  val discreet: Boolean = true,
  /** Only the father sees `voz: "masculina"` phrases, and for him they weigh double. */
  val caregiverIsDad: Boolean = true,
)

class PhrasePicker(private val random: Random = Random.Default) {

  /**
   * Picks one phrase, or null if no phrase passes the filters. The last [RECENT_LIMIT]
   * shown phrases are skipped; if that leaves nothing, repeats are allowed again
   * rather than showing nothing.
   */
  fun pick(
    all: List<PhraseCandidate>,
    hour: Int,
    target: PhraseTarget,
    rules: PickRules,
    recentlyShown: List<String> = emptyList(),
    exclude: Set<String> = emptySet(),
  ): PhraseCandidate? {
    val part = DayPart.fromHour(hour)
    val eligible = all.filter { isEligible(it, part, target, rules) && it.id !in exclude }
    val recent = recentlyShown.take(RECENT_LIMIT).toSet()
    val pool = eligible.filter { it.id !in recent }.ifEmpty { eligible }
    if (pool.isEmpty()) return null
    return weightedChoice(pool) { weight(it, part, rules) }
  }

  fun isEligible(p: PhraseCandidate, part: DayPart, target: PhraseTarget, rules: PickRules): Boolean {
    if (p.moment != part.moment && p.moment != Moment.ANY) return false
    if (p.custom && !rules.includeCustom) return false
    // Own phrases have no category of their own: they follow includeCustom only.
    if (!p.custom && rules.activeCategories != null && p.category !in rules.activeCategories) return false
    if (p.masculine && !rules.caregiverIsDad) return false
    // `seguridad` phrases talk about crisis; the app is about growth, so they are never shown (DECISIONS.md).
    if (p.safety) return false
    if (target in SEEN_LOCKED && rules.discreet && p.category in DISCREET_EXCLUDED) return false
    return true
  }

  fun weight(p: PhraseCandidate, part: DayPart, rules: PickRules): Int {
    var w = 1
    if (p.moment == part.moment) w *= 2
    if (p.masculine && rules.caregiverIsDad) w *= 2
    return w
  }

  private fun <T> weightedChoice(items: List<T>, weightOf: (T) -> Int): T {
    val total = items.sumOf(weightOf)
    var r = random.nextInt(total)
    for (item in items) {
      r -= weightOf(item)
      if (r < 0) return item
    }
    return items.last()
  }

  companion object {
    const val RECENT_LIMIT = 20

    /**
     * Categories hidden in discreet mode (SPEC 7.4) where anyone can read them on a locked
     * phone: the wallpaper and the notifications. With frases.json v2 these are the marriage
     * and the temper ones.
     */
    val DISCREET_EXCLUDED = setOf("esposo", "calma")

    private val SEEN_LOCKED = setOf(PhraseTarget.WALLPAPER, PhraseTarget.NOTIFICATION)
  }
}
