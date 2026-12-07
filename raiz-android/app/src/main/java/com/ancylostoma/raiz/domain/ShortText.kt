package com.ancylostoma.raiz.domain

/** A long plan line split for lists: what to do first, how to do it folded under it. */
data class ShortText(val title: String, val detail: String?)

/**
 * Splits a task from the plan into a short title and the rest, so lists show titles only.
 * The title is the text before the first ": ", "; " or ". "; or, when the line ends in a
 * parenthesis, the text before it. Lines with none of these stay whole. Nothing is lost:
 * title and detail together say the same as the line.
 */
object ShortTexts {
  private val separators = listOf(": ", "; ", ". ")

  /** Titles shorter than this read as a label, not a task ("A:"), so the line stays whole. */
  private const val MIN_TITLE = 8

  fun split(text: String): ShortText {
    val line = text.trim()
    val cut = separators
      .map { sep -> line.indexOf(sep).let { it to sep } }
      .filter { (at, _) -> at >= MIN_TITLE }
      .minByOrNull { (at, _) -> at }
    if (cut != null) {
      val (at, sep) = cut
      val rest = line.substring(at + sep.length).trim()
      if (rest.isNotEmpty()) return ShortText(title(line.substring(0, at)), capitalize(rest))
    }
    return endingParenthesis(line) ?: ShortText(title(line), null)
  }

  /** "Rutina de 5 pasos (baño, dientes, cuento)." → "Rutina de 5 pasos" + "Baño, dientes, cuento." */
  private fun endingParenthesis(line: String): ShortText? {
    val body = line.removeSuffix(".")
    if (!body.endsWith(")")) return null
    val open = body.lastIndexOf(" (")
    if (open < MIN_TITLE) return null
    val inner = body.substring(open + 2, body.length - 1).trim()
    if (inner.isEmpty() || '(' in inner) return null
    return ShortText(title(body.substring(0, open)), capitalize(inner).let { if (it.last().isLetterOrDigit()) "$it." else it })
  }

  private fun title(s: String) = s.trim().removeSuffix(".").trim()

  private fun capitalize(s: String) = s.replaceFirstChar { it.uppercaseChar() }
}
