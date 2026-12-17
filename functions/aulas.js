const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { FieldValue, Timestamp } = require("firebase-admin/firestore");

const { db } = require("./admin");

// =====================================================================
// AULAS: el alumno se une con el código de invitación (RF-18)
// =====================================================================

// Anti fuerza bruta: el código es lo único que protege el acceso a un aula
const MAX_CODIGOS_FALLIDOS = 5;
const VENTANA_CODIGOS_MS = 15 * 60 * 1000;

exports.unirseAula = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Iniciá sesión.");
  const uid = request.auth.uid;
  const bruto = request.data && request.data.codigo;
  if (typeof bruto !== "string") throw new HttpsError("invalid-argument", "Ingresá el código del aula.");
  const codigo = bruto.trim();
  if (codigo.length < 3 || codigo.length > 40) {
    throw new HttpsError("invalid-argument", "El código no es válido.");
  }

  const userSnap = await db.doc(`users/${uid}`).get();
  if (!userSnap.exists) throw new HttpsError("permission-denied", "Perfil inexistente.");
  const user = userSnap.data();
  if (user.estado === "suspendido" || user.activo === false) {
    throw new HttpsError("permission-denied", "Cuenta suspendida.");
  }
  if (user.rol !== "alumno") {
    throw new HttpsError("permission-denied", "Solo los alumnos pueden unirse a un aula.");
  }

  // ---- Límite de intentos fallidos ----
  const ahora = new Date();
  const limRef = db.doc(`users/${uid}/limites/unirse_aula`);
  const limSnap = await limRef.get();
  const lim = limSnap.exists ? limSnap.data() : null;
  const enVentana = !!(lim && lim.desde &&
    ahora.getTime() - lim.desde.toDate().getTime() < VENTANA_CODIGOS_MS);
  if (enVentana && (lim.fallidos || 0) >= MAX_CODIGOS_FALLIDOS) {
    throw new HttpsError("resource-exhausted", "Demasiados intentos. Probá de nuevo en unos minutos.");
  }

  // ---- Buscar el aula (se prueba tal cual y en mayúsculas) ----
  const candidatos = [...new Set([codigo, codigo.toUpperCase()])];
  const q = await db.collection("aulas").where("codigo_aula", "in", candidatos).limit(2).get();
  if (q.empty) {
    if (enVentana) await limRef.set({ fallidos: FieldValue.increment(1) }, { merge: true });
    else await limRef.set({ fallidos: 1, desde: Timestamp.fromDate(ahora) });
    throw new HttpsError("not-found", "No encontramos un aula con ese código.");
  }
  if (q.size > 1) {
    console.error("Código de aula repetido", codigo);
    throw new HttpsError("failed-precondition", "Ese código está repetido. Avisale a tu profesor.");
  }
  const aulaDoc = q.docs[0];
  const aula = aulaDoc.data();

  // Si el alumno y el aula declaran institución, tienen que coincidir
  if (user.institucionId && aula.institucion_id && user.institucionId !== aula.institucion_id) {
    throw new HttpsError("permission-denied", "Esa aula es de otra institución.");
  }

  // ---- Inscripción (idempotente: id = aulaId_uid) ----
  const inscRef = db.doc(`inscripcion_aula/${aulaDoc.id}_${uid}`);
  const yaInscripto = await db.runTransaction(async (tx) => {
    const snap = await tx.get(inscRef);
    if (snap.exists) return true;
    tx.set(inscRef, {
      alumno_id: uid,
      aula_id: aulaDoc.id,
      fecha_inscripcion: Timestamp.fromDate(ahora),
    });
    return false;
  });
  if (lim) await limRef.delete(); // código correcto: se reinicia el contador de fallos

  return { aulaId: aulaDoc.id, nombre: aula.nombre ?? "", yaInscripto };
});
