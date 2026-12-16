import { getFunctions, httpsCallable } from "firebase/functions";
import { collection, getDocs, query, where } from "firebase/firestore";

import { app, db } from "../firebase";

// Misma región que las Cloud Functions (setGlobalOptions en functions/index.js)
const functions = getFunctions(app, "southamerica-east1");

function aMillis(ts) {
  if (!ts) return 0;
  if (typeof ts.toMillis === "function") return ts.toMillis();
  if (typeof ts.seconds === "number") return ts.seconds * 1000;
  return 0;
}

/**
 * Códigos de la institución (activos e inactivos), del más nuevo al más viejo.
 * Lectura directa a codigos_institucion: las reglas solo permiten la consulta
 * where("institucionId", "==", uid). No lleva orderBy para no pedir un índice;
 * se ordena acá.
 */
export async function listarCodigosInstitucion(uid) {
  const snap = await getDocs(
    query(collection(db, "codigos_institucion"), where("institucionId", "==", uid)),
  );
  return snap.docs
    .map((d) => {
      const data = d.data();
      return {
        codigo: d.id,
        activo: data.activo !== false, // sin el campo = activo
        creado: data.creado ?? data.creadoEn ?? null,
      };
    })
    .sort((a, b) => aMillis(b.creado) - aMillis(a.creado));
}

/**
 * La institución crea un código nuevo. Es uno solo y lo comparten alumnos y
 * profesores: cada uno queda con el rol que ya tiene su cuenta al unirse.
 */
export async function generarCodigoInstitucion() {
  const res = await httpsCallable(functions, "generarCodigoInstitucion")();
  return res.data.codigo;
}

/** La institución anula un código: deja de servir; quienes ya se unieron siguen. */
export async function desactivarCodigoInstitucion(codigo) {
  const res = await httpsCallable(functions, "desactivarCodigoInstitucion")({ codigo });
  return res.data;
}

/** Profesor (web) o alumno (app móvil): se une con el código; el rol es el de su cuenta. */
export async function unirseInstitucion(codigo) {
  const res = await httpsCallable(functions, "unirseInstitucion")({ codigo });
  // La Function devuelve institucionNombre; el modal lee "nombre"
  return { ...res.data, nombre: res.data.institucionNombre ?? "" };
}

/** Nombre de la institución a la que pertenece la cuenta (profesor o alumno). */
export async function obtenerMiInstitucion() {
  const res = await httpsCallable(functions, "obtenerMiInstitucion")();
  return res.data; // { institucionId, nombre }
}

/** Profesor o alumno abandonan su institución. */
export async function abandonarInstitucion() {
  const res = await httpsCallable(functions, "abandonarInstitucion")();
  return res.data;
}