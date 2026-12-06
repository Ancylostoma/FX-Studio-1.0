package com.ancylostoma.raiz.data.assets

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

// Models that mirror the read-only JSON assets one to one. Property names are in
// English; @SerialName keeps the exact JSON keys. The parser is strict (unknown
// keys fail), so any drift between these classes and the assets breaks a test.

@Serializable
enum class Confidence {
  @SerialName("Seguro") SURE,
  @SerialName("Probable") LIKELY,
  @SerialName("Suposición") ASSUMPTION,
}

// ---------- plan_crianza.json ----------

@Serializable
data class ParentingPlan(
  val version: Int,
  @SerialName("titulo") val title: String,
  @SerialName("nota_fechas") val datesNote: String,
  @SerialName("etiquetas_confianza") val confidenceLabels: Map<String, String>,
  @SerialName("principios") val principles: List<ConfidentText>,
  @SerialName("pilares") val pillars: List<Pillar>,
  @SerialName("enfasis_por_etapa") val emphasisByStage: List<PillarEmphasis>,
  @SerialName("habitos_nucleo") val coreHabits: CoreHabits,
  @SerialName("habitos_por_edad") val habitsByAge: List<AgeHabit>,
  @SerialName("etapas") val stages: List<Stage>,
  @SerialName("errores_a_evitar") val mistakesToAvoid: List<Mistake>,
  @SerialName("revision_trimestral") val quarterlyReview: List<ReviewArea>,
  @SerialName("fuentes") val sources: List<PlanSource>,
)

@Serializable
data class ConfidentText(
  @SerialName("texto") val text: String,
  @SerialName("confianza") val confidence: Confidence?,
)

@Serializable
data class Pillar(
  val id: Int,
  @SerialName("nombre") val name: String,
  @SerialName("produce") val produces: String,
  @SerialName("confianza") val confidence: Confidence?,
  @SerialName("como_se_entrena") val howToTrain: String,
)

@Serializable
data class PillarEmphasis(
  @SerialName("pilar_id") val pillarId: Int,
  /** One level per stage, in stage order: 3 high, 2 medium, 1 base. */
  @SerialName("niveles") val levels: List<Int>,
)

@Serializable
data class CoreHabits(
  @SerialName("desde_meses") val fromMonths: Int,
  @SerialName("hasta_meses") val toMonths: Int,
  @SerialName("habitos") val habits: List<CoreHabit>,
)

@Serializable
data class CoreHabit(
  val id: String,
  @SerialName("titulo") val title: String,
  @SerialName("detalle") val detail: String,
  @SerialName("confianza") val confidence: Confidence?,
)

@Serializable
data class AgeHabit(
  @SerialName("habito") val habit: String,
  @SerialName("por_rango") val ranges: List<AgeHabitRange>,
)

@Serializable
data class AgeHabitRange(
  @SerialName("etiqueta") val label: String,
  @SerialName("desde_meses") val fromMonths: Int,
  @SerialName("hasta_meses") val toMonths: Int,
  @SerialName("valor") val value: String,
)

@Serializable
data class Stage(
  val id: String,
  @SerialName("numero") val number: Int,
  @SerialName("titulo") val title: String,
  @SerialName("desde_meses") val fromMonths: Int,
  @SerialName("hasta_meses") val toMonths: Int,
  @SerialName("foco") val focus: ConfidentText,
  @SerialName("notas") val notes: List<ConfidentText>,
  @SerialName("bloques") val blocks: List<Block>,
)

@Serializable
data class Block(
  val id: String,
  @SerialName("etiqueta") val label: String,
  @SerialName("desde_meses") val fromMonths: Int,
  @SerialName("hasta_meses") val toMonths: Int,
  @SerialName("tareas") val tasks: List<PlanTask>,
)

@Serializable
data class PlanTask(
  val id: String,
  @SerialName("texto") val text: String,
  @SerialName("confianza") val confidence: Confidence?,
)

@Serializable
data class Mistake(
  val error: String,
  @SerialName("por_que") val why: String,
  @SerialName("en_su_lugar") val instead: String,
  @SerialName("confianza") val confidence: Confidence?,
)

@Serializable
data class ReviewArea(
  val area: String,
  @SerialName("pregunta") val question: String,
  @SerialName("alerta") val warning: String,
  @SerialName("accion") val action: String,
)

@Serializable
data class PlanSource(
  @SerialName("tema") val topic: String,
  @SerialName("titulo") val title: String,
  val url: String,
)

// ---------- frases.json ----------

@Serializable
data class PhraseBook(
  val version: Int,
  @SerialName("notas") val notes: String,
  @SerialName("categorias") val categories: List<PhraseCategory>,
  @SerialName("frases") val phrases: List<Phrase>,
)

@Serializable
data class PhraseCategory(
  val id: String,
  @SerialName("nombre") val name: String,
)

@Serializable
enum class Moment {
  @SerialName("madrugada") EARLY_HOURS,
  @SerialName("manana") MORNING,
  @SerialName("tarde") AFTERNOON,
  @SerialName("noche") NIGHT,
  @SerialName("cualquiera") ANY,
}

@Serializable
data class Phrase(
  val id: String,
  @SerialName("categoria") val category: String,
  @SerialName("momento") val moment: Moment,
  @SerialName("texto") val text: String,
  /** Crisis-oriented phrases (depression, losing control). The app never shows them; see DECISIONS.md. */
  @SerialName("seguridad") val safety: Boolean = false,
  /** "masculina" marks phrases written for a father and husband. */
  @SerialName("voz") val voice: String? = null,
) {
  val isMasculine: Boolean get() = voice == VOICE_MASCULINE

  companion object {
    const val VOICE_MASCULINE = "masculina"
  }
}
