import { getApps, initializeApp } from "firebase/app";
import {
  createUserWithEmailAndPassword,
  getAuth,
  signOut,
} from "firebase/auth";
import {
  collection,
  deleteField,
  doc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from "firebase/firestore";

import { app, db } from "../firebase";

// Roles que el admin puede crear: admin, editor, institución, profesor y usuario
export const ROLES = ["usuario", "alumno", "admin", "editor", "institucion", "profesor"];

// Roles que gestiona cada institución (profesor y alumno)
export const ROLES_INSTITUCION = ["profesor", "alumno"];

// Roles que el admin puede crear (los alumnos los crea cada institución)
export const ROLES_ADMIN = ROLES;

// Roles cuyas filas puede editar el admin (y a los que puede cambiar el rol).
// Tiene que coincidir con las reglas de Firestore: el admin NO edita admins ni alumnos.
export const ROLES_ADMIN_EDITABLES = ["usuario", "profesor", "editor", "institucion"];

// Roles que pueden iniciar sesión en la web
export const ROLES_CON_ACCESO = ROLES;

// Valores iniciales de la cuenta de juego (solo rol "usuario")
export const PLAN_INICIAL = "gratis";
export const VIDAS_INICIALES = 5;

export const ESTADOS = {
  ACTIVO: "activo",
  BANEADO: "suspendido",
};

// Dashboard de inicio de cada rol con acceso
export const RUTA_INICIO_POR_ROL = {
  admin: "/usuarios",
  institucion: "/organizacion",
  editor: "/cursos",
  profesor: "/aulas",
};

// Roles que una persona puede elegir al registrarse por su cuenta
export const ROL_USUARIO = "usuario";
export const ROL_PROFESOR = "profesor";
export const ROL_ALUMNO = "alumno";
export const ROLES_REGISTRO = [ROL_USUARIO, ROL_PROFESOR, ROL_ALUMNO];

// Rol por defecto de quien se registra solo
export const ROL_REGISTRO = ROL_USUARIO;

/**
 * Campos propios de cada rol al crear el perfil. Tienen que coincidir con
 * lo que permiten las reglas de Firestore:
 * - usuario: plan, vidas y coleccionables_obtenidos
 * - alumno: coleccionables_obtenidos
 * - resto (admin, editor, institucion, profesor): nada de juego
 */
export function camposDeJuegoPorRol(rol) {
  if (rol === "usuario") {
    return {
      plan: PLAN_INICIAL,
      vidas: VIDAS_INICIALES,
      coleccionables_obtenidos: {},
    };
  }

  if (rol === "alumno") {
    return { coleccionables_obtenidos: {} };
  }

  return {};
}

export async function crearPerfilPropio(
  uid,
  { nombre, email, rol = ROL_REGISTRO },
) {
  if (!ROLES_REGISTRO.includes(rol)) {
    throw new Error("Rol de registro inválido.");
  }

  await setDoc(doc(db, "users", uid), {
    nombre: nombre.trim(),
    // Firebase Auth guarda el correo en minúsculas y las reglas lo comparan
    // con request.auth.token.email: si va con mayúsculas, el perfil se rechaza.
    email: email.trim().toLowerCase(),
    rol,
    estado: ESTADOS.ACTIVO,
    ...camposDeJuegoPorRol(rol),
    creadoEn: serverTimestamp(),
  });
}

/**
 * Indica si un perfil de Firestore está baneado. También reconoce el
 * campo viejo "activo: false" para perfiles anteriores a "estado".
 */
export function estaBaneado(datos) {
  if (datos?.estado !== undefined) {
    return datos.estado === ESTADOS.BANEADO;
  }

  return datos?.activo === false;
}

/**
 * Instancia secundaria de Firebase usada SOLO para crear cuentas.
 * createUserWithEmailAndPassword inicia sesión con el usuario nuevo;
 * si lo hiciéramos con la instancia principal, el admin quedaría
 * deslogueado y logueado como el usuario recién creado.
 */
function getAuthSecundario() {
  const existente = getApps().find((a) => a.name === "secundaria");
  const appSecundaria =
    existente ?? initializeApp(app.options, "secundaria");

  return getAuth(appSecundaria);
}

function traducirErrorAuth(error) {
  switch (error.code) {
    case "auth/email-already-in-use":
      return "Ya existe una cuenta con ese correo.";
    case "auth/invalid-email":
      return "El correo no es válido.";
    case "auth/weak-password":
      return "La contraseña debe tener al menos 6 caracteres.";
    default:
      return "No se pudo crear la cuenta.";
  }
}

/**
 * Lista usuarios. Sin opciones devuelve todos (admin).
 * - institucionId: solo los que pertenecen a esa institución.
 * - roles: solo los usuarios con alguno de esos roles.
 */
export async function getUsuarios({ institucionId, roles } = {}) {
  const referencia = collection(db, "users");
  const consulta = institucionId
    ? query(referencia, where("institucionId", "==", institucionId))
    : referencia;

  const snapshot = await getDocs(consulta);

  return snapshot.docs
    .filter((documento) =>
      roles ? roles.includes(documento.data().rol) : true
    )
    .map((documento) => {
      const datos = documento.data();

      return {
        uid: documento.id,
        ...datos,
        // true si el documento todavía no tiene el campo "estado" guardado
        sinEstado: datos.estado === undefined,
        estado: estaBaneado(datos) ? ESTADOS.BANEADO : ESTADOS.ACTIVO,
      };
    })
    .sort((a, b) =>
      (a.nombre || a.email || "").localeCompare(
        b.nombre || b.email || ""
      )
    );
}

/**
 * Guarda el campo "estado" en los perfiles que todavía no lo tienen
 * (y elimina el campo viejo "activo"), para que figure en Firestore.
 */
export async function completarEstados(usuarios) {
  const pendientes = usuarios.filter((u) => u.sinEstado);

  await Promise.all(
    pendientes.map((u) =>
      updateDoc(doc(db, "users", u.uid), {
        estado: u.estado,
        activo: deleteField(),
      })
    )
  );

  return pendientes.length;
}

export async function crearUsuario(
  { nombre, email, password, rol, institucionId },
  rolesPermitidos = ROLES
) {
  if (!rolesPermitidos.includes(rol)) {
    throw new Error("Rol inválido.");
  }

  const authSecundario = getAuthSecundario();

  let uid;

  // 1. Crear la cuenta en Authentication (sin tocar la sesión del admin)
  try {
    const credenciales = await createUserWithEmailAndPassword(
      authSecundario,
      email.trim(),
      password
    );

    uid = credenciales.user.uid;
  } catch (error) {
    console.error(error);
    throw new Error(traducirErrorAuth(error));
  }

  // 2. Guardar el perfil en Firestore con la sesión del admin
  try {
    await setDoc(doc(db, "users", uid), {
      nombre: nombre.trim(),
      email: email.trim().toLowerCase(),
      rol,
      // Solo profesores y alumnos pertenecen a una institución
      ...(institucionId && ROLES_INSTITUCION.includes(rol)
        ? { institucionId }
        : {}),
      estado: ESTADOS.ACTIVO,
      ...camposDeJuegoPorRol(rol),
      creadoEn: serverTimestamp(),
    });
  } catch (error) {
    console.error(error);
    throw new Error(
      "La cuenta se creó en Authentication pero no se pudo guardar el perfil. Revisá las reglas de Firestore."
    );
  } finally {
    await signOut(authSecundario);
  }

  return uid;
}


export async function actualizarUsuario(
  uid,
  { nombre, rol, institucionId },
  rolesPermitidos = ROLES
) {
  if (!rolesPermitidos.includes(rol)) {
    throw new Error("Rol inválido.");
  }

  const cambios = {
    nombre: nombre.trim(),
    rol,
  };

  // Si se pasa institucionId (undefined = no tocar la institución):
  // profesores y alumnos la guardan; cualquier otro rol la pierde.
  if (institucionId !== undefined) {
    cambios.institucionId =
      ROLES_INSTITUCION.includes(rol) && institucionId
        ? institucionId
        : deleteField();
  }

  await updateDoc(doc(db, "users", uid), cambios);
}


export async function cambiarEstadoUsuario(uid, estado) {
  if (!Object.values(ESTADOS).includes(estado)) {
    throw new Error("Estado inválido.");
  }

  await updateDoc(doc(db, "users", uid), {
    estado,
    activo: deleteField(),
  });
}

/**
 * Desvincula a un profesor o alumno de su institución (le quita el
 * campo "institucionId"). No borra la cuenta ni cambia su estado.
 */
export async function quitarDeInstitucion(uid) {
  await updateDoc(doc(db, "users", uid), {
    institucionId: deleteField(),
  });
}

export function rutaInicio(rol) {
  if (!ROLES_CON_ACCESO.includes(rol)) {
    return "/sin-acceso";
  }

  return RUTA_INICIO_POR_ROL[rol] ?? "/landing";
}