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
 * Each translation of the plan and the phrases is the Spanish original with only the texts
 * changed: same shape, same ids, confidence, links, categories, moments and voice. So a
 * phrase or a task checked in one language is the same one in the other.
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
