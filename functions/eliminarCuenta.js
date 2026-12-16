const { onCall, HttpsError } = require("firebase-functions/v2/https");
const admin = require("firebase-admin");
if (!admin.apps.length) admin.initializeApp();

// Roles que usan la app y pueden borrar su cuenta desde ahí. Profesores, instituciones, editores y
// admins tienen aulas y contenido a su cargo: esas cuentas se dan de baja desde el panel.
const ROLES_QUE_PUEDEN_BORRARSE = ["usuario", "alumno"];

exports.eliminarCuenta = onCall({ region: "southamerica-east1" }, async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Iniciá sesión.");
  const uid = request.auth.uid;

  // Exige un inicio de sesión reciente (la app reautentica justo antes de llamar)
  const hace = Date.now() / 1000 - request.auth.token.auth_time;
  if (hace > 300) throw new HttpsError("failed-precondition", "Volvé a iniciar sesión para continuar.");

  const db = admin.firestore();

  const perfil = await db.collection("users").doc(uid).get();
  const rol = perfil.exists ? perfil.get("rol") : null;
  if (perfil.exists && !ROLES_QUE_PUEDEN_BORRARSE.includes(rol)) {
    throw new HttpsError("permission-denied", "Esta cuenta se elimina desde el panel.");
  }

  // 1) Movimientos de gemas del usuario
  const gemas = await db.collection("gemas_transacciones").where("usuario_id", "==", uid).get();
  const lote = db.batch();
  gemas.docs.forEach((d) => lote.delete(d.ref));

  // 2) Inscripciones a aulas
  const inscripciones = await db.collection("inscripcion_aula").where("alumno_id", "==", uid).get();
  inscripciones.docs.forEach((d) => lote.delete(d.ref));
  await lote.commit();

  // 3) Mensajes que escribió en los foros. Una consulta por grupo de colección necesita un índice
  //    (la primera vez Firestore devuelve un enlace para crearlo). Si falla no se frena el borrado.
  try {
    const mensajes = await db.collectionGroup("mensajes").where("autor_id", "==", uid).get();
    await Promise.all(mensajes.docs.map((d) => d.ref.delete()));
  } catch (e) {
    console.warn("No se pudieron borrar los mensajes del foro", e.message);
  }

  // 4) users/{uid} con todas sus subcolecciones (progreso, intentos, limites)
  await db.recursiveDelete(db.collection("users").doc(uid));

  // 5) Por último el usuario de Auth (si algo falla antes, la persona puede reintentar)
  await admin.auth().deleteUser(uid);
  return { ok: true };
});