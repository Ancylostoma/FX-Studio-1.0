package com.ancylostoma.raiz.data

import com.ancylostoma.raiz.data.assets.ContentRepository
import com.ancylostoma.raiz.data.assets.Moment
import com.ancylostoma.raiz.data.db.FavoritePhrase
import com.ancylostoma.raiz.data.db.PhraseDao
import com.ancylostoma.raiz.data.db.ShownPhrase
import com.ancylostoma.raiz.data.prefs.Caregiver
import com.ancylostoma.raiz.data.prefs.DailyPhrase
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
  private val picker: PhrasePicker,
  private val clock: Clock,
) {
  val favoriteIds: Flow<Set<String>> = dao.observeFavoriteIds().map { it.toSet() }

  // The first call parses frases.json, so it runs off the main thread.
  suspend fun allCandidates(): List<PhraseCandidate> = withContext(Dispatchers.IO) {
    content.phrases.phrases.map(PhraseCandidate::from) +
      dao.getCustom().map {
        PhraseCandidate(id = customId(it.id), text = it.text, category = it.category, moment = Moment.ANY, custom = true)
      }
  }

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
    dao.recordShown(ShownPhrase(phraseId = picked.id, shownAt = clock.millis()))
    dao.trimShown(SHOWN_HISTORY)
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
    fun customId(rowId: Long) = "c$rowId"
  }
}
