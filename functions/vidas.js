const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { FieldValue, Timestamp } = require("firebase-admin/firestore");

const { db } = require("./admin");
const { MAX_VIDAS, PLAN_ILIMITADO, HORAS_REGENERACION_VIDA, ID_INTENTO } = require("./config");

// Lee las horas de regeneración desde config/juego (cacheado 60 s para no leer en cada llamada)
const cacheConfig = { at: 0, ms: HORAS_REGENERACION_VIDA * 3600 * 1000 };
async function intervaloVidaMs() {
  const ahora = Date.now();
  if (ahora - cacheConfig.at < 60 * 1000) return cacheConfig.ms;
  let horas = HORAS_REGENERACION_VIDA;
  try {
    const snap = await db.collection("config").doc("juego").get();
    const h = snap.exists ? snap.data().horas_regeneracion_vida : undefined;
    if (typeof h === "number" && h > 0 && h <= 168) horas = h; // entre 0 y 1 semana
  } catch (e) {
    console.warn("No se pudo leer config/juego, uso el valor por defecto", e);
  }
  cacheConfig.at = ahora;
  cacheConfig.ms = horas * 3600 * 1000;
  return cacheConfig.ms;
}

// Regeneración perezosa: no hay ningún proceso corriendo, la cuenta se hace cuando se necesita.
// Campos del usuario: vidas (número guardado) y vidas_actualizadas_at (desde cuándo se cuenta).
// La app tiene que usar esta misma fórmula para mostrar las vidas y el contador.
function calcularVidas(user, ahora, intervaloMs) {
  const guardadas = Math.min(MAX_VIDAS, Math.max(0, user.vidas ?? MAX_VIDAS));
  if (guardadas >= MAX_VIDAS) return { vidas: MAX_VIDAS, ancla: null };
  const ancla = user.vidas_actualizadas_at ? user.vidas_actualizadas_at.toDate() : ahora;
  const ganadas = Math.floor((ahora.getTime() - ancla.getTime()) / intervaloMs);
  const vidas = Math.min(MAX_VIDAS, guardadas + ganadas);
  if (vidas >= MAX_VIDAS) return { vidas, ancla: null };
  // se conserva el resto de tiempo ya transcurrido para la próxima vida
  return { vidas, ancla: new Date(ancla.getTime() + ganadas * intervaloMs) };
}

// Quién tiene vidas limitadas: solo rol "usuario" con plan distinto del ilimitado.
function esLimitada(user) {
  return user.rol === "usuario" && user.plan !== PLAN_ILIMITADO;
}

// =====================================================================
// VIDAS: sincronización pasiva y descuento inmediato por fallo
// =====================================================================

// Pone al día las vidas guardadas (regeneración pasiva) y devuelve el estado real.
// La app la llama al abrir el curso / el nodo y cuando vence el contador.
exports.sincronizarVidas = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Iniciá sesión.");
  const uid = request.auth.uid;
  const intervaloMs = await intervaloVidaMs();

  return db.runTransaction(async (tx) => {
    const userRef = db.doc(`users/${uid}`);
    const snap = await tx.get(userRef);
    if (!snap.exists) throw new HttpsError("permission-denied", "Perfil inexistente.");
    const user = snap.data();

    if (!esLimitada(user)) return { vidas: null, ilimitadas: true, proximaVidaEn: null };

    const ahora = new Date();
    const { vidas, ancla } = calcularVidas(user, ahora, intervaloMs);
    const cambios = {};
    if (vidas !== (user.vidas ?? MAX_VIDAS)) cambios.vidas = vidas;
    if (vidas >= MAX_VIDAS) {
      if (user.vidas_actualizadas_at) cambios.vidas_actualizadas_at = FieldValue.delete();
    } else {
      const actual = user.vidas_actualizadas_at ? user.vidas_actualizadas_at.toDate().getTime() : null;
      if (actual !== ancla.getTime()) cambios.vidas_actualizadas_at = Timestamp.fromDate(ancla);
    }
    if (Object.keys(cambios).length > 0) tx.update(userRef, cambios);

    return {
      vidas,
      ilimitadas: false,
      proximaVidaEn: vidas >= MAX_VIDAS ? null : ancla.getTime() + intervaloMs,
    };
  });
});

// Descuenta UNA vida en el momento del error. Así salir del nodo a mitad no devuelve las vidas.
// "intentoId" lo genera la app al abrir el nodo; completarNodo lo usa para no cobrar dos veces.
exports.registrarFallo = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Iniciá sesión.");
  const uid = request.auth.uid;
  const { intentoId } = request.data || {};
  if (typeof intentoId !== "string" || !ID_INTENTO.test(intentoId)) {
    throw new HttpsError("invalid-argument", "intentoId inválido.");
  }
  const intervaloMs = await intervaloVidaMs();

  return db.runTransaction(async (tx) => {
    const userRef = db.doc(`users/${uid}`);
    const intentoRef = userRef.collection("intentos").doc(intentoId);
    const [userSnap, intentoSnap] = await tx.getAll(userRef, intentoRef);
    if (!userSnap.exists) throw new HttpsError("permission-denied", "Perfil inexistente.");
    const user = userSnap.data();

    if (!esLimitada(user)) return { vidas: null, proximaVidaEn: null };

    const ahora = new Date();
    const regen = calcularVidas(user, ahora, intervaloMs);

    if (regen.vidas <= 0) {
      // ya no hay nada que descontar; solo asegurar que el contador esté corriendo
      const ancla = regen.ancla || ahora;
      if (!user.vidas_actualizadas_at) {
        tx.update(userRef, { vidas: 0, vidas_actualizadas_at: Timestamp.fromDate(ancla) });
      }
      return { vidas: 0, proximaVidaEn: ancla.getTime() + intervaloMs };
    }

    const vidas = regen.vidas - 1;
    const ancla = regen.ancla || ahora; // si estaba al máximo, el contador arranca ahora
    tx.update(userRef, { vidas, vidas_actualizadas_at: Timestamp.fromDate(ancla) });

    const cobrados = intentoSnap.exists ? Number(intentoSnap.data().cobrados) || 0 : 0;
    tx.set(intentoRef, {
      cobrados: cobrados + 1,
      actualizado: Timestamp.fromDate(ahora),
      // Activá una política TTL de Firestore sobre este campo (grupo de colecciones "intentos")
      expira: Timestamp.fromDate(new Date(ahora.getTime() + 24 * 3600 * 1000)),
    });

    return { vidas, proximaVidaEn: ancla.getTime() + intervaloMs };
  });
});

module.exports.intervaloVidaMs = intervaloVidaMs;
module.exports.calcularVidas = calcularVidas;
module.exports.esLimitada = esLimitada;
