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
 * Códigos vigentes de la institución: uno para alumnos y otro para profesores.
 * La primera vez el servidor crea los dos; después solo los devuelve.
 * Es seguro llamarla dos veces seguidas (no crea repetidos).
 * @returns {Promise<{ alumno: string | null, profesor: string | null }>}
 *          null = ese código está desactivado
 */
export async function obtenerCodigosInstitucion() {
  const res = await httpsCallable(functions, "obtenerCodigosInstitucion")();
  return res.data;
}

/**
 * Crea un código nuevo para un rol y anula el anterior de ese rol
 * (quienes ya se unieron siguen). También sirve para reactivar uno desactivado.
 * @param {"alumno" | "profesor"} rol
 * @param {{ vence?: string, usosMax?: number }} [opciones] vence: "2027-03-31"
 * @returns {Promise<{ rol: string, codigo: string }>}
 */
export async function generarCodigoInstitucion(rol, opciones = {}) {
  const res = await httpsCallable(functions, "generarCodigoInstitucion")({ rol, ...opciones });
  return res.data;
}

/**
 * Desactiva el código de un rol: deja de servir hasta que se genere uno nuevo.
 * Quienes ya se unieron siguen en la institución.
 * @param {"alumno" | "profesor"} rol
 */
export async function desactivarCodigoInstitucion(rol) {
  const res = await httpsCallable(functions, "desactivarCodigoInstitucion")({ rol });
  return res.data;
}

/**
 * Borra un código viejo (de cuando había uno solo para todos) que no tiene rol.
 * Los códigos nuevos se desactivan con desactivarCodigoInstitucion(rol).
 */
export async function borrarCodigoViejoInstitucion(codigo) {
  const res = await httpsCallable(functions, "desactivarCodigoInstitucion")({ codigo });
  return res.data;
}

/**
 * Historial de códigos de la institución (vigentes y viejos), del más nuevo al más viejo.
 * Lectura directa a codigos_institucion: las reglas solo permiten la consulta
 * where("institucionId", "==", uid). No lleva orderBy para no pedir un índice;
 * se ordena acá. El panel de códigos ya no la usa: sirve para ver o limpiar códigos viejos.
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
        rol: data.rol ?? null, // null = código viejo, compartido por alumnos y profesores
        activo: data.activo !== false, // sin el campo = activo
        usos: data.usos ?? 0,
        usosMax: data.usosMax ?? null,
        vence: data.vence ?? null,
        creado: data.creado ?? data.creadoEn ?? null,
      };
    })
    .sort((a, b) => aMillis(b.creado) - aMillis(a.creado));
}

/**
 * Profesor (web) o alumno (app móvil): se une con el código de su rol.
 * Con el código del otro rol responde "Código inválido.", igual que con uno inexistente.
 */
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