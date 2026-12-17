const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { FieldValue, Timestamp } = require("firebase-admin/firestore");
const { randomInt } = require("crypto");

const { db } = require("./admin");

// =====================================================================
// INSTITUCIONES: un código para alumnos y otro para profesores
// =====================================================================
// ── Ajustar a su esquema ────────────────────────────────────────────────────
const COL_CODIGOS = "codigos_institucion"; // doc id = el código
// Campos en codigos_institucion/{codigo}:
//   institucionId: string   rol: "alumno" | "profesor"   activo: boolean
//   vence: Timestamp | null  usosMax: number | null       usos: number   creadoEn: Timestamp
// (los códigos viejos no tienen "rol": siguen funcionando como antes hasta que se reemplacen)
//
// En el perfil de la institución (users/{institucionId}) se guarda cuál es el código vigente de cada rol:
//   codigos: { alumno: "AB3K9Q" | null, profesor: "Q7M2XP" | null }
//   (campo ausente = todavía no se generó; null = la institución lo desactivó)
const CAMPO_PLAN = "plan"; // campo del perfil de la institución: "escuela" | "colegio"

// Límites por plan (RF-83). null = ilimitado.
const LIMITES = {
  escuela: { alumno: 400, profesor: 20 },
  colegio: { alumno: 800, profesor: null },
};

const MAX_FALLOS = 10;                 // RNF-13
const BLOQUEO_MS = 60 * 60 * 1000;     // 1 hora
const FORMATO_CODIGO = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/; // RNF-12, 31 símbolos
const ROLES_INSTITUCION = ["alumno", "profesor"];
// ────────────────────────────────────────────────────────────────────────────

// Entrada: { codigo, rol?: "alumno" | "profesor", nombre?, apellido? }
//   - El rol lo define el código: alumnos y profesores usan códigos distintos.
//   - Cuenta con perfil: su rol tiene que coincidir con el del código. Si no coincide, se responde
//     igual que con un código inexistente (y cuenta como fallo), para no revelar que el código existe.
//   - Cuenta sin perfil (registro con código): se crea con el rol del código; "nombre" es obligatorio.
//   - "rol" solo se usa con códigos viejos que no tienen rol.
// Salida:  { ok: true, rol, institucionId, institucionNombre }
exports.unirseInstitucion = onCall(async (request) => {
  // 1) Sesión
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Tenés que iniciar sesión.");
  }
  const uid = request.auth.uid;
  const email = request.auth.token.email || "";

  // 2) Datos de entrada
  const codigo = String(request.data?.codigo || "").trim().toUpperCase();
  const rolPedido = String(request.data?.rol || "").trim();
  const nombre = String(request.data?.nombre || "").trim();
  const apellido = request.data?.apellido != null ? String(request.data.apellido).trim() : null;

  if (!FORMATO_CODIGO.test(codigo)) {
    throw new HttpsError("invalid-argument", "El código tiene que tener 6 caracteres.");
  }

  // 3) Bloqueo por intentos fallidos (mismo criterio que unirseAula)
  const limiteRef = db.doc(`users/${uid}/limites/codigos_institucion`);
  const limiteSnap = await limiteRef.get();
  const bloqueadoHasta = limiteSnap.exists ? limiteSnap.get("bloqueadoHasta") : null;
  if (bloqueadoHasta && bloqueadoHasta.toMillis() > Date.now()) {
    throw new HttpsError("resource-exhausted", "Demasiados intentos, probá en una hora.");
  }

  const codigoRef = db.collection(COL_CODIGOS).doc(codigo);
  const codigoSnap = await codigoRef.get();

  // Código que no sirve para esta cuenta: suma un fallo y, al llegar a 10, bloquea 1 hora.
  // Siempre el mismo mensaje, para no dar pistas de si el código existe.
  const codigoInvalido = async () => {
    const fallos = (limiteSnap.exists ? limiteSnap.get("fallos") || 0 : 0) + 1;
    await limiteRef.set(
      fallos >= MAX_FALLOS
        ? { fallos: 0, bloqueadoHasta: Timestamp.fromMillis(Date.now() + BLOQUEO_MS) }
        : { fallos },
      { merge: true }
    );
    return new HttpsError("not-found", "Código inválido.");
  };

  if (!codigoSnap.exists) throw await codigoInvalido();

  const institucionId = codigoSnap.get("institucionId");
  const rolCodigo = codigoSnap.get("rol") ?? null; // null en los códigos viejos
  if (!institucionId || (rolCodigo !== null && !ROLES_INSTITUCION.includes(rolCodigo))) {
    throw new HttpsError("failed-precondition", "El código está mal configurado. Avisale a tu institución.");
  }

  // 4) Rol con el que se une: lo define el código
  const perfilRef = db.doc(`users/${uid}`);
  const perfilSnap = await perfilRef.get();
  let rol;
  if (perfilSnap.exists) {
    rol = perfilSnap.get("rol");
    if (rol === "usuario") {
      throw new HttpsError(
        "permission-denied",
        "Esta cuenta es individual. Para unirte a tu institución, registrate con otro email."
      );
    }
    if (!ROLES_INSTITUCION.includes(rol)) {
      throw new HttpsError("permission-denied", "Tu tipo de cuenta no puede unirse a una institución.");
    }
    // Código del otro rol: se trata como inválido
    if (rolCodigo && rol !== rolCodigo) throw await codigoInvalido();
  } else {
    rol = rolCodigo || rolPedido; // códigos viejos: el rol lo elige quien se registra
    if (!ROLES_INSTITUCION.includes(rol)) {
      throw new HttpsError("invalid-argument", "Elegí si te unís como alumno o como profesor.");
    }
  }

  // 5) La institución tiene que existir y estar activa
  //    (el cupo por plan está desactivado más abajo; el count() iba fuera de la transacción:
  //    en el peor caso, dos altas simultáneas podían pasarse del límite por 1).
  const instSnap = await db.doc(`users/${institucionId}`).get();
  if (!instSnap.exists || instSnap.get("rol") !== "institucion" ||
      instSnap.get("estado") === "suspendido" || instSnap.get("activo") === false) {
    throw new HttpsError("failed-precondition", "La institución no está activa.");
  }
  // ---- DESACTIVADO: exigir plan y controlar el cupo ----
  // Por ahora cualquier institución activa puede sumar alumnos y profesores, tenga o no plan.
  // Para volver a exigir el plan (y los límites de LIMITES), descomentá este bloque.
  // // acepta "Colegio", " escuela ", etc.
  // const plan = String(instSnap.get(CAMPO_PLAN) ?? "").trim().toLowerCase();
  // const limites = LIMITES[plan];
  // if (!limites) {
  //   console.warn("Institución sin plan válido", institucionId, instSnap.get(CAMPO_PLAN));
  //   throw new HttpsError("failed-precondition", "La institución no tiene un plan activo.");
  // }
  // const maximo = limites[rol];
  // if (maximo != null) {
  //   const agg = await db.collection("users")
  //     .where("institucionId", "==", institucionId)
  //     .where("rol", "==", rol)
  //     .count()
  //     .get();
  //   if (agg.data().count >= maximo) {
  //     throw new HttpsError("resource-exhausted", "La institución alcanzó el máximo de cuentas de su plan.");
  //   }
  // }

  // 6) Transacción: revalida el código, suma el uso y crea o vincula el perfil
  await db.runTransaction(async (tx) => {
    const [cSnap, pSnap] = await Promise.all([tx.get(codigoRef), tx.get(perfilRef)]);
    // la institución pudo haber reemplazado o desactivado el código mientras tanto
    if (!cSnap.exists) {
      throw new HttpsError("not-found", "El código ya no es válido. Pedí el código nuevo.");
    }
    const c = cSnap.data();

    if (c.activo === false) {
      throw new HttpsError("failed-precondition", "El código está desactivado.");
    }
    if (c.vence && c.vence.toMillis() < Date.now()) {
      throw new HttpsError("failed-precondition", "El código está vencido.");
    }
    if (c.usosMax != null && (c.usos || 0) >= c.usosMax) {
      throw new HttpsError("failed-precondition", "El código ya no tiene usos disponibles.");
    }

    if (pSnap.exists) {
      const p = pSnap.data();
      if (p.institucionId) {
        throw new HttpsError("already-exists", "Tu cuenta ya está vinculada a una institución.");
      }
      if (p.rol !== rol) {
        throw new HttpsError("aborted", "Tu cuenta cambió mientras te unías. Probá de nuevo.");
      }
      tx.update(perfilRef, { institucionId });
    } else {
      // Registro con código: se crea el perfil completo
      if (nombre.length === 0 || nombre.length > 30) {
        throw new HttpsError("invalid-argument", "El nombre tiene que tener entre 1 y 30 caracteres.");
      }
      const perfil = {
        email,
        estado: "activo",
        nombre,
        rol,
        institucionId,
        creadoEn: FieldValue.serverTimestamp(),
      };
      if (apellido) perfil.apellido = apellido.slice(0, 30);
      if (rol === "alumno") perfil.coleccionables_obtenidos = {};
      tx.create(perfilRef, perfil);
    }

    tx.update(codigoRef, { usos: FieldValue.increment(1) });
  });

  // 7) Un código válido reinicia el contador de fallos
  if (limiteSnap.exists) await limiteRef.set({ fallos: 0 }, { merge: true });

  return {
    ok: true,
    rol,
    institucionId,
    institucionNombre: instSnap.get("nombre") || "",
  };
});

// =====================================================================
// Códigos de la institución: ver, generar (o reemplazar) y desactivar
// (solo cuenta con rol "institucion")
// =====================================================================
const ALFABETO_CODIGO = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // 31 símbolos, sin 0 O 1 I L (RNF-12)

function nuevoCodigo() {
  let c = "";
  for (let i = 0; i < 6; i++) c += ALFABETO_CODIGO[randomInt(ALFABETO_CODIGO.length)];
  return c;
}

async function exigirInstitucion(uid) {
  const snap = await db.doc(`users/${uid}`).get();
  const p = snap.exists ? snap.data() : null;
  if (!p || p.rol !== "institucion" || p.estado === "suspendido" || p.activo === false) {
    throw new HttpsError("permission-denied", "Solo una institución activa puede gestionar códigos.");
  }
  return p;
}

function leerRol(rol) {
  if (!ROLES_INSTITUCION.includes(rol)) {
    throw new HttpsError("invalid-argument", "Indicá si el código es para alumnos o para profesores.");
  }
  return rol;
}

// "2027-03-31" -> fin de ese día, hora de Argentina (UTC-3). Vacío = sin vencimiento.
function leerVence(vence) {
  if (vence == null || vence === "") return null;
  const d = new Date(`${vence}T23:59:59-03:00`);
  if (Number.isNaN(d.getTime()) || d.getTime() < Date.now()) {
    throw new HttpsError("invalid-argument", "La fecha de vencimiento no es válida.");
  }
  return Timestamp.fromDate(d);
}

// Vacío = usos ilimitados
function leerUsosMax(usosMax) {
  if (usosMax == null || usosMax === "") return null;
  const n = Number(usosMax);
  if (!Number.isInteger(n) || n < 1 || n > 5000) {
    throw new HttpsError("invalid-argument", "La cantidad de usos tiene que ser un número entre 1 y 5000.");
  }
  return n;
}

// Crea un código nuevo para cada rol de "pedidos" y, en la misma transacción, borra el anterior
// de ese rol. Así cada institución tiene como máximo un código vigente por rol.
//   pedidos: { alumno?: { vence, usosMax }, profesor?: { vence, usosMax } }
//   soloFaltantes: true = solo crea los que nunca se generaron (no toca los desactivados)
// Devuelve los códigos vigentes: { alumno: "AB3K9Q" | null, profesor: "Q7M2XP" | null }
async function reemplazarCodigos(institucionId, pedidos, { soloFaltantes = false } = {}) {
  const instRef = db.doc(`users/${institucionId}`);
  // Reintenta si un código nuevo ya existe (muy improbable: ~887 millones de combinaciones)
  for (let intento = 0; intento < 5; intento++) {
    try {
      return await db.runTransaction(async (tx) => {
        const instSnap = await tx.get(instRef);
        const actuales = instSnap.get("codigos") || {};
        const roles = Object.keys(pedidos).filter((rol) => !soloFaltantes || actuales[rol] === undefined);

        const nuevos = {};
        for (const rol of roles) {
          let codigo = nuevoCodigo();
          while (Object.values(nuevos).includes(codigo)) codigo = nuevoCodigo();
          const { vence = null, usosMax = null } = pedidos[rol] || {};
          tx.create(db.collection(COL_CODIGOS).doc(codigo), {
            institucionId,
            rol,
            activo: true,
            vence,
            usosMax,
            usos: 0,
            creadoEn: FieldValue.serverTimestamp(),
          });
          // el código anterior de ese rol deja de funcionar (quienes ya se unieron siguen)
          if (actuales[rol]) tx.delete(db.collection(COL_CODIGOS).doc(actuales[rol]));
          nuevos[rol] = codigo;
        }
        if (roles.length > 0) {
          tx.update(instRef, Object.fromEntries(roles.map((rol) => [`codigos.${rol}`, nuevos[rol]])));
        }

        const vigentes = { ...actuales, ...nuevos };
        return { alumno: vigentes.alumno ?? null, profesor: vigentes.profesor ?? null };
      });
    } catch (e) {
      if (e.code !== 6) throw e; // 6 = ALREADY_EXISTS: probar con otro
    }
  }
  throw new HttpsError("internal", "No se pudo generar el código. Probá de nuevo.");
}

// El panel la llama al abrir la pantalla de códigos.
// La primera vez crea los dos códigos (alumnos y profesores); después solo los devuelve.
// Entrada: nada   Salida: { alumno: "AB3K9Q" | null, profesor: "Q7M2XP" | null }
exports.obtenerCodigosInstitucion = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Iniciá sesión.");
  const uid = request.auth.uid;
  await exigirInstitucion(uid);
  return reemplazarCodigos(uid, { alumno: {}, profesor: {} }, { soloFaltantes: true });
});

// Genera un código nuevo para un rol y reemplaza al anterior (que deja de funcionar).
// Sirve para volver a activar un código desactivado o para cambiarlo si se filtró.
// Entrada: { rol: "alumno" | "profesor", vence?: "2027-03-31", usosMax?: 50 }
// Salida:  { rol, codigo: "AB3K9Q" }
exports.generarCodigoInstitucion = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Iniciá sesión.");
  const uid = request.auth.uid;
  await exigirInstitucion(uid);

  const { rol, vence, usosMax } = request.data || {};
  const r = leerRol(rol);
  const pedido = { vence: leerVence(vence), usosMax: leerUsosMax(usosMax) };

  const vigentes = await reemplazarCodigos(uid, { [r]: pedido });
  return { rol: r, codigo: vigentes[r] };
});

// Entrada: { rol: "alumno" | "profesor" }  (o { codigo } para borrar un código viejo sin rol)
// Salida:  { ok: true }
// Borra el código: deja de existir en la base de datos (quienes ya se unieron siguen).
exports.desactivarCodigoInstitucion = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Iniciá sesión.");
  const uid = request.auth.uid;
  await exigirInstitucion(uid);

  const instRef = db.doc(`users/${uid}`);
  const rolPedido = request.data?.rol;
  const codigoPedido = String(request.data?.codigo || "").trim().toUpperCase();

  await db.runTransaction(async (tx) => {
    const instSnap = await tx.get(instRef);
    const actuales = instSnap.get("codigos") || {};

    let codigo;
    let rol = null;
    if (rolPedido != null) {
      rol = leerRol(rolPedido);
      codigo = actuales[rol];
      if (!codigo) return; // ya estaba desactivado
    } else {
      codigo = codigoPedido;
      if (!FORMATO_CODIGO.test(codigo)) {
        throw new HttpsError("invalid-argument", "Indicá qué código querés desactivar.");
      }
      rol = ROLES_INSTITUCION.find((r) => actuales[r] === codigo) || null;
    }

    const ref = db.collection(COL_CODIGOS).doc(codigo);
    const snap = await tx.get(ref);
    if (snap.exists && snap.get("institucionId") !== uid) {
      throw new HttpsError("not-found", "Ese código no existe o no es de tu institución.");
    }
    if (!snap.exists && !rol) {
      throw new HttpsError("not-found", "Ese código no existe o no es de tu institución.");
    }

    if (snap.exists) tx.delete(ref);
    if (rol) tx.update(instRef, { [`codigos.${rol}`]: null });
  });

  return { ok: true };
});

// =====================================================================
// Profesor o alumno: a qué institución pertenece
// =====================================================================
// Salida: { institucionId, nombre }   (institucionId null si no está vinculado a ninguna)
exports.obtenerMiInstitucion = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Iniciá sesión.");
  const perfilSnap = await db.doc(`users/${request.auth.uid}`).get();
  const institucionId = perfilSnap.exists ? perfilSnap.get("institucionId") : null;
  if (!institucionId) return { institucionId: null, nombre: "" };

  const instSnap = await db.doc(`users/${institucionId}`).get();
  return { institucionId, nombre: instSnap.exists ? instSnap.get("nombre") || "" : "" };
});

// =====================================================================
// Profesor o alumno abandonan su institución
// =====================================================================
// La cuenta conserva su rol (alumno sigue siendo alumno, profesor sigue siendo profesor):
// solo se desvincula de la institución. Puede volver a unirse a otra con un código.
// Al alumno además se lo saca de las aulas de esa institución (las aulas sueltas las conserva).
// Salida: { ok: true, rol }
exports.abandonarInstitucion = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Iniciá sesión.");
  const uid = request.auth.uid;
  const perfilRef = db.doc(`users/${uid}`);

  const { rol, institucionId } = await db.runTransaction(async (tx) => {
    const snap = await tx.get(perfilRef);
    if (!snap.exists) throw new HttpsError("permission-denied", "Perfil inexistente.");
    const rolActual = snap.get("rol");
    if (!ROLES_INSTITUCION.includes(rolActual)) {
      throw new HttpsError("permission-denied", "Tu tipo de cuenta no pertenece a una institución.");
    }
    const inst = snap.get("institucionId");
    if (!inst) {
      throw new HttpsError("failed-precondition", "Tu cuenta no está vinculada a ninguna institución.");
    }

    tx.update(perfilRef, {
      institucionId: FieldValue.delete(),
      institucionNombre: FieldValue.delete(),
    });
    return { rol: rolActual, institucionId: inst };
  });

  if (rol === "alumno") {
    // Se lo saca de las aulas de la institución que dejó (o de aulas que ya no existen)
    const insc = await db.collection("inscripcion_aula").where("alumno_id", "==", uid).get();
    if (!insc.empty) {
      const aulas = await db.getAll(...insc.docs.map((d) => db.doc(`aulas/${d.get("aula_id")}`)));
      const batch = db.batch();
      let borrar = 0;
      insc.docs.forEach((d, i) => {
        const aula = aulas[i];
        if (!aula.exists || aula.get("institucion_id") === institucionId) {
          batch.delete(d.ref);
          borrar++;
        }
      });
      if (borrar > 0) await batch.commit();
    }
  }

  return { ok: true, rol };
});