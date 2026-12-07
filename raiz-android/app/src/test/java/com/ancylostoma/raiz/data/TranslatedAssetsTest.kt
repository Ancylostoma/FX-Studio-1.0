package com.ancylostoma.raiz.data

import com.ancylostoma.raiz.TestAssets
import com.ancylostoma.raiz.data.assets.AssetParser
import com.ancylostoma.raiz.data.assets.ContentRepository
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Each translation of the plan and the phrases has the Spanish original's shape with only the
 * texts changed: same ids, confidence, links, categories, moments and voice. So a phrase or a
 * task checked in one language is the same one in the other. The English texts are adapted for
 * English-speaking families, not translated word for word (see [englishIsForAnyFamily]).
 */
class TranslatedAssetsTest {

  /** Keys whose values are data, not text: they must match the original exactly. */
  private val data = setOf("id", "confianza", "url", "categoria", "momento", "voz", "pilar_id", "version")

  private fun compare(path: String, original: JsonElement, translated: JsonElement, texts: MutableList<Pair<String, String>>) {
    when (original) {
      is JsonObject -> {
        translated as JsonObject
        assertEquals(path, original.keys, translated.keys)
        original.forEach { (k, v) ->
          val t = translated.getValue(k)
          if (k in data && v is JsonPrimitive) assertEquals("$path.$k", v, t) else compare("$path.$k", v, t, texts)
        }
      }
      is JsonArray -> {
        translated as JsonArray
        assertEquals(path, original.size, translated.size)
        original.indices.forEach { compare("$path.$it", original[it], translated[it], texts) }
      }
      is JsonPrimitive -> {
        translated as JsonPrimitive
        assertEquals(path, original.isString, translated.isString)
        if (original.isString) {
          assertTrue("$path is empty", translated.content.isNotBlank())
          texts += original.content to translated.content
        } else {
          assertEquals(path, original, translated)
        }
      }
    }
  }

  private fun checkFile(file: String, language: String) {
    val original = Json.parseToJsonElement(TestAssets.read(file))
    val translated = Json.parseToJsonElement(TestAssets.read(AssetParser.path(language, file)))
    val texts = mutableListOf<Pair<String, String>>()
    compare(file, original, translated, texts)
    // Translated, not copied: only symbols and names may stay the same ("—", "9–12", "Mueller y Dweck"…).
    val same = texts.count { (a, b) -> a == b && a.any { it.isLetter() } }
    assertTrue("$file: $same texts are still in Spanish", same <= 2)
  }

  @Test fun englishPlanMirrorsTheOriginal() = checkFile(AssetParser.PLAN_FILE, "en")

  @Test fun englishPhrasesMirrorTheOriginal() = checkFile(AssetParser.PHRASES_FILE, "en")

  @Test fun englishParsesWithTheStrictModelsAndFitsTheLimits() {
    val plan = TestAssets.plan("en")
    assertEquals(142, plan.stages.sumOf { s -> s.blocks.sumOf { it.tasks.size } })
    val book = TestAssets.phrases("en")
    assertEquals(123, book.phrases.size)
    val long = book.phrases.filter { it.text.length > 140 }.map { it.id }
    assertEquals("over the 140-character limit", emptyList<String>(), long)
  }

  /**
   * The Spanish plan was written for one family: a daughter, Spanish at home. The English one
   * is for any family: the child is "your child" or "they", the partner is "your partner",
   * and nothing assumes a second language at home.
   */
  @Test fun englishIsForAnyFamily() {
    val assumes = Regex("""\b(she|her|hers|herself|daughters?|girls?|boys?|son|wife|husband|Spanish)\b""", RegexOption.IGNORE_CASE)
    val plan = Json.parseToJsonElement(TestAssets.read(AssetParser.path("en", AssetParser.PLAN_FILE)))
    val texts = buildList { collect("plan", plan, this) }.toMutableList()
    texts += TestAssets.phrases("en").phrases.map { it.id to it.text }
    // Puberty is the one place where girls and boys differ on purpose.
    val found = texts.filter { (_, text) -> assumes.containsMatchIn(text) && "puberty" !in text }
      .map { (path, text) -> "$path: $text" }
    assertEquals(emptyList<String>(), found)
  }

  /**
   * The Spanish plan started as one family's (a daughter, Spanish at home). Now it is for any
   * family too: "tu peque" or "tu hijo o hija", "sin ayuda" instead of "sola", "tu pareja".
   */
  @Test fun spanishIsForAnyFamily() {
    val assumes = Regex("""\b(ella|ellas|niña|niñas|hija|hijas|esposa|sola|español|inglés)\b""", RegexOption.IGNORE_CASE)
    val plan = Json.parseToJsonElement(TestAssets.read(AssetParser.PLAN_FILE))
    val texts = buildList { collect("plan", plan, this) }.toMutableList()
    texts += TestAssets.phrases("es").phrases.map { it.id to it.text }
    // Puberty is the one place where girls and boys differ on purpose; "hijo o hija" names both.
    val found = texts.filter { (_, text) -> assumes.containsMatchIn(text.replace("hijo o hija", "")) && "pubertad" !in text && "niño o niña" !in text && "niño o una niña" !in text }
      .map { (path, text) -> "$path: $text" }
    assertEquals(emptyList<String>(), found)
  }

  private fun collect(path: String, e: JsonElement, out: MutableList<Pair<String, String>>) {
    when (e) {
      is JsonObject -> e.forEach { (k, v) -> if (k != "url") collect("$path.$k", v, out) }
      is JsonArray -> e.forEachIndexed { i, v -> collect("$path.$i", v, out) }
      is JsonPrimitive -> if (e.isString) out += path to e.content
    }
  }

  @Test fun contentFollowsTheLanguage() {
    var language = "es"
    val content = ContentRepository(TestAssets::read) { language }
    val spanish = content.phrases.phrases.first { it.id == "f96" }.text
    language = "en"
    val english = content.phrases.phrases.first { it.id == "f96" }.text
    assertEquals("Apologizing first isn't losing. It's leading.", english)
    assertNotEquals(spanish, english)
    language = "fr" // no translation: the original
    assertEquals(spanish, content.phrases.phrases.first { it.id == "f96" }.text)
  }
}
