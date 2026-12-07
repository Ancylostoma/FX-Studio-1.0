package com.ancylostoma.raiz.ui.common

import androidx.annotation.DrawableRes
import com.ancylostoma.raiz.R

/*
 * Icons for content from the JSON assets, by id. Presentation only: the text stays in the
 * assets. An id without an icon here (new content) falls back to a neutral one.
 */

/** Core daily habits (plan_crianza.json, habitos_nucleo). */
@DrawableRes
fun habitIcon(id: String): Int = when (id) {
  "h1" -> R.drawable.sym_bedtime
  "h2" -> R.drawable.sym_menu_book
  "h3" -> R.drawable.sym_forum
  "h4" -> R.drawable.sym_directions_run
  "h5" -> R.drawable.sym_toys
  "h6" -> R.drawable.sym_restaurant
  "h7" -> R.drawable.sym_cleaning_services
  "h8" -> R.drawable.sym_tv_off
  "h9" -> R.drawable.sym_bathtub
  "h10" -> R.drawable.sym_mobile_off
  else -> R.drawable.sym_task_alt
}

/** Phrase categories (frases.json). */
@DrawableRes
fun categoryIcon(id: String): Int = when (id) {
  "persona" -> R.drawable.sym_self_improvement
  "hombre" -> R.drawable.sym_man
  "padre" -> R.drawable.sym_family_restroom
  "esposo" -> R.drawable.sym_favorite
  "fuerza" -> R.drawable.sym_fitness_center
  "disciplina" -> R.drawable.sym_task_alt
  "calma" -> R.drawable.sym_spa
  "proposito" -> R.drawable.sym_trending_up
  "gratitud" -> R.drawable.sym_volunteer_activism
  "victorias" -> R.drawable.sym_emoji_events
  "perspectiva" -> R.drawable.sym_landscape
  else -> R.drawable.sym_format_quote
}
