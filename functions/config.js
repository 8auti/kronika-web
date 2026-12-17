// ---- Ajustes que el equipo puede tocar ----
const MAX_VIDAS = 5;
// jefe: solo se usa si el nodo no trae jefe.recompensa_xp
const XP_POR_TIPO = { lectura: 5, trivia: 10, ordenar: 15, emparejar: 15, jefe: 100 };
const PLAN_ILIMITADO = "premium"; // <- poné el valor real del campo "plan" con vidas infinitas
// Horas que tarda en regenerarse una vida (RF-37). Es el valor por defecto: si existe el documento
// config/juego con el campo numérico "horas_regeneracion_vida", ese valor lo reemplaza (sin redeploy).
const HORAS_REGENERACION_VIDA = 1;
const ZONA = "America/Argentina/Buenos_Aires";

// Tope de respuestas por envío (un duelo puede repetir retos)
const MAX_RESPUESTAS = 200;

// Id de intento que genera la app al abrir un nodo (para no cobrar dos veces los fallos)
const ID_INTENTO = /^[A-Za-z0-9_-]{8,64}$/;

module.exports = {
  MAX_VIDAS,
  XP_POR_TIPO,
  PLAN_ILIMITADO,
  HORAS_REGENERACION_VIDA,
  ZONA,
  MAX_RESPUESTAS,
  ID_INTENTO,
};
