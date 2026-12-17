// Contrato de retos: valida retos y corrige respuestas.
// ---- Contrato de retos: tiene que dar EXACTAMENTE lo mismo que LogicaRetos.kt en la app ----
const TIPOS_RETO = ["trivia", "ordenar", "emparejar"];

// El tipo de cada reto manda: un nodo (sobre todo un jefe) puede mezclar tipos de reto.
// Sin "tipo" explícito: en un jefe se deduce de los datos; en el resto vale el tipo del nodo.
function tipoDeReto(reto, tipoNodo) {
  if (!reto) return "";
  if (TIPOS_RETO.includes(reto.tipo)) return reto.tipo;
  if (tipoNodo !== "jefe") return tipoNodo;
  if (Array.isArray(reto.pares) && reto.pares.length > 0) return "emparejar";
  if (Array.isArray(reto.items) && reto.items.length > 0) return "ordenar";
  return "trivia";
}

// Acepta números y también números guardados como texto ("10"); undefined si no es un número.
function aNumero(v) {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return undefined;
}

// Acepta los nombres del panel y los de las pruebas manuales
function indiceCorrecto(reto) {
  return aNumero(reto.respuesta_correcta_index ?? reto.correcta_index);
}

const noVacio = (t) => typeof t === "string" && t.trim() !== "";

// Un reto mal formado no cuenta: ni se juega en la app ni se exige en el servidor.
function retoValido(reto, tipoNodo) {
  switch (tipoDeReto(reto, tipoNodo)) {
    case "trivia": {
      const ops = reto.respuestas;
      const idx = indiceCorrecto(reto);
      return noVacio(reto.pregunta) && Array.isArray(ops) && ops.length >= 2 &&
        Number.isInteger(idx) && idx >= 0 && idx < ops.length;
    }
    case "ordenar":
      return Array.isArray(reto.items) && reto.items.length >= 2 && reto.items.every(noVacio);
    case "emparejar": {
      const p = reto.pares;
      return Array.isArray(p) && p.length >= 2 &&
        p.every((x) => x && noVacio(x.izquierda) && noVacio(x.derecha)) &&
        new Set(p.map((x) => x.izquierda)).size === p.length;
    }
    default:
      return false;
  }
}

// Errores de UN reto. El cliente manda "fallos" (intentos fallidos dentro del reto: ordenar con
// reintentos, pares mal armados en emparejar). Si además la respuesta final es incorrecta
// (se quedó sin vidas a mitad del reto) ese último fallo YA viene contado en "fallos",
// por eso se toma el máximo y no la suma.
function erroresDeReto(correcta, fallos) {
  const f = Number.isInteger(fallos) && fallos > 0 ? Math.min(fallos, 50) : 0;
  return Math.max(f, correcta ? 0 : 1);
}

function esCorrecta(tipo, reto, valor) {
  switch (tipo) {
    case "trivia": {
      // acepta los nombres del panel y los de las pruebas manuales; tolera números guardados como texto
      const correcta = indiceCorrecto(reto);
      return Number.isInteger(valor) && valor === correcta;
    }
    case "ordenar":
      return Array.isArray(valor) && Array.isArray(reto.items) &&
        valor.length === reto.items.length && valor.every((v, i) => v === reto.items[i]);
    case "emparejar": {
      const pares = Array.isArray(reto.pares) ? reto.pares : [];
      if (!Array.isArray(valor) || valor.length !== pares.length) return false;
      const izquierdas = new Set(valor.map((p) => p && p.izquierda));
      return izquierdas.size === pares.length &&
        valor.every((p) => p && pares.some((q) => q.izquierda === p.izquierda && q.derecha === p.derecha));
    }
    default:
      return false;
  }
}

module.exports = { TIPOS_RETO, tipoDeReto, aNumero, indiceCorrecto, retoValido, esCorrecta, erroresDeReto };
