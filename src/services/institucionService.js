import { getFunctions, httpsCallable } from "firebase/functions";
import { doc, getDoc } from "firebase/firestore";

import { app, db } from "../firebase";

// Misma región que las Cloud Functions (setGlobalOptions en functions/index.js)
const functions = getFunctions(app, "southamerica-east1");

/** Código de invitación actual de la institución (null si todavía no tiene). */
export async function getCodigoInvitacion(uid) {
  const snap = await getDoc(doc(db, "users", uid));
  return snap.exists() ? (snap.data().codigo_invitacion ?? null) : null;
}

/**
 * Crea el código (si no existe) o lo reemplaza por uno nuevo.
 * El anterior deja de servir; quienes ya se unieron siguen en la institución.
 */
export async function regenerarCodigoInstitucion() {
  const res = await httpsCallable(functions, "regenerarCodigoInstitucion")();
  return res.data.codigo;
}

/** Profesor o alumno: se une a una institución con su código. */
export async function unirseInstitucion(codigo) {
  const res = await httpsCallable(functions, "unirseInstitucion")({ codigo });
  return res.data;
}
