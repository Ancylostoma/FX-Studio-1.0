package com.ancylostoma.raiz.data

import com.ancylostoma.raiz.data.assets.ContentRepository
import com.ancylostoma.raiz.data.assets.Moment
import com.ancylostoma.raiz.data.db.CustomPhrase
import com.ancylostoma.raiz.data.db.FavoritePhrase
import com.ancylostoma.raiz.data.db.PhraseDao
import com.ancylostoma.raiz.data.db.ShownPhrase
import com.ancylostoma.raiz.data.prefs.Caregiver
import com.ancylostoma.raiz.data.prefs.DailyPhrase
import com.ancylostoma.raiz.data.prefs.ScreenPrefsRepository
import com.ancylostoma.raiz.data.prefs.UserPrefsRepository
import com.ancylostoma.raiz.domain.PhraseCandidate
import com.ancylostoma.raiz.domain.PhrasePicker
import com.ancylostoma.raiz.domain.PhraseTarget
import com.ancylostoma.raiz.domain.PickRules
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.withContext
import java.time.Clock
import java.time.LocalDate
import java.time.LocalTime

class PhraseRepository(
  private val content: ContentRepository,
  private val dao: PhraseDao,
  private val prefs: UserPrefsRepository,
  private val screen: ScreenPrefsRepository,
  private val picker: PhrasePicker,
  private val clock: Clock,
) {
  val favoriteIds: Flow<Set<String>> = dao.observeFavoriteIds().map { it.toSet() }

  /** "Mis frases", oldest first. */
  val customPhrases: Flow<List<PhraseCandidate>> = dao.observeCustom().map { list -> list.map(::toCandidate) }

  // The first call parses frases.json, so it runs off the main thread.
  suspend fun allCandidates(): List<PhraseCandidate> = withContext(Dispatchers.IO) {
    content.phrases.phrases.map(PhraseCandidate::from) +
      dao.getCustom().map(::toCandidate)
  }

  /** Saves an own phrase; blank or longer than [MAX_CUSTOM_LENGTH] is refused. */
  suspend fun addCustom(text: String): Boolean {
    val clean = text.trim().replace(Regex("\\s+"), " ")
    if (clean.isEmpty() || clean.length > MAX_CUSTOM_LENGTH) return false
    dao.insertCustom(CustomPhrase(text = clean, category = PhraseCandidate.CUSTOM_CATEGORY))
    return true
  }

  suspend fun deleteCustom(id: String) {
    val rowId = id.removePrefix(CUSTOM_PREFIX).toLongOrNull() ?: return
    dao.deleteCustom(rowId)
    dao.removeFavorite(id)
  }

  /**
   * A phrase for one of the phone's screens (widget, wallpaper, notification), with the
   * rotation settings. If those leave nothing (e.g. only "Mis frases" and none written yet),
   * every category is used rather than showing nothing.
   */
  suspend fun pickFor(target: PhraseTarget, exclude: Set<String> = emptySet()): PhraseCandidate? {
    val caregiver = prefs.settings.first().caregiver
    val rules = screen.rules(caregiver)
    val all = allCandidates()
    val hour = LocalTime.now(clock).hour
    val recent = dao.recentlyShown(PhrasePicker.RECENT_LIMIT)
    val picked = picker.pick(all, hour, target, rules, recent, exclude)
      ?: picker.pick(all, hour, target, rules.copy(activeCategories = null, includeCustom = true), recent, exclude)
      ?: return null
    recordShown(picked.id)
    return picked
  }

  private suspend fun recordShown(id: String) {
    dao.recordShown(ShownPhrase(phraseId = id, shownAt = clock.millis()))
    dao.trimShown(SHOWN_HISTORY)
  }

  private fun toCandidate(c: CustomPhrase) =
    PhraseCandidate(id = customId(c.id), text = c.text, category = c.category, moment = Moment.ANY, custom = true)

  suspend fun findById(id: String): PhraseCandidate? = allCandidates().firstOrNull { it.id == id }

  /**
   * The Today card phrase: the same one all day, a new one each day. Returns the stored
   * phrase if it is from today and still allowed (e.g. the caregiver did not change).
   */
  suspend fun phraseOfTheDay(): PhraseCandidate? {
    val today = LocalDate.now(clock)
    val rules = appRules()
    val all = allCandidates()
    val stored = prefs.dailyPhrase.first()
    if (stored != null && stored.date == today) {
      val current = all.firstOrNull { it.id == stored.phraseId }
      if (current != null && isAllowedInApp(current, rules)) return current
    }
    return pickAndStore(all, rules, exclude = emptySet())
  }

  /** "otra": a different phrase, which becomes today's phrase. */
  suspend fun nextPhrase(currentId: String?): PhraseCandidate? =
    pickAndStore(allCandidates(), appRules(), exclude = setOfNotNull(currentId))

  suspend fun toggleFavorite(phraseId: String) {
    if (dao.isFavorite(phraseId)) dao.removeFavorite(phraseId) else dao.addFavorite(FavoritePhrase(phraseId))
  }

  private suspend fun pickAndStore(all: List<PhraseCandidate>, rules: PickRules, exclude: Set<String>): PhraseCandidate? {
    val hour = LocalTime.now(clock).hour
    val recent = dao.recentlyShown(PhrasePicker.RECENT_LIMIT)
    val picked = picker.pick(all, hour, PhraseTarget.APP, rules, recent, exclude) ?: return null
    prefs.setDailyPhrase(DailyPhrase(picked.id, LocalDate.now(clock)))
    recordShown(picked.id)
    return picked
  }

  // The stored phrase stays valid all day even if its time-of-day band has passed.
  private fun isAllowedInApp(p: PhraseCandidate, rules: PickRules): Boolean =
    !p.safety && !(p.masculine && !rules.caregiverIsDad)

  private suspend fun appRules(): PickRules {
    val settings = prefs.settings.first()
    return PickRules(caregiverIsDad = settings.caregiver == Caregiver.DAD)
  }

  companion object {
    private const val SHOWN_HISTORY = 100
    private const val CUSTOM_PREFIX = "c"
    const val MAX_CUSTOM_LENGTH = 140
    fun customId(rowId: Long) = "$CUSTOM_PREFIX$rowId"
  }
}
