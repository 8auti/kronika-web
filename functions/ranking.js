// =====================================================================
// RANKING / LIGAS
// Se carga desde index.js con:  Object.assign(exports, require("./ranking"));
// (esa línea va AL FINAL de index.js, después de setGlobalOptions, para que tome la región)
// =====================================================================
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { onDocumentCreated } = require("firebase-functions/v2/firestore");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { getFirestore } = require("firebase-admin/firestore");

const db = getFirestore();

// ---- Ajustes que el equipo puede tocar ----
const LIGAS = ["bronce", "plata", "oro", "platino", "diamante"]; // de menor a mayor
const TOP_RANKING = 50;      // cuántos participantes se muestran
const ASCIENDEN = 3;         // cuántos suben de liga al cerrar la semana
const ZONA = "America/Argentina/Buenos_Aires";
// Argentina no tiene horario de verano: la medianoche local es siempre 03:00 UTC.
const OFFSET_UTC_HORAS = 3;
// La semana cierra el lunes a las 00:00 (hora argentina). Si lo cambiás, cambiá también el cron de abajo.

// ---- Auxiliares ----
const primerNombre = (n) => (typeof n === "string" ? n.trim().split(/\s+/)[0] : "") || "";

// Momento (ms desde epoch) en que termina la semana actual: el próximo lunes 00:00 hora argentina
function finDeSemanaMs(ahora) {
  const dia = new Intl.DateTimeFormat("en-US", { timeZone: ZONA, weekday: "short" }).format(ahora);
  const indice = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 }[dia]; // lunes = 0
  const diasHastaLunes = 7 - indice;
  const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone: ZONA }).format(ahora).split("-").map(Number);
  return Date.UTC(y, m - 1, d + diasHastaLunes, OFFSET_UTC_HORAS, 0, 0);
}

function consultaLiga(liga) {
  return db.collection("users").where("rol", "==", "usuario").where("liga", "==", liga);
}

// ---------------------------------------------------------------------
// La app llama a esta function al abrir la pestaña Ranking.
// Devuelve solo lo que se puede mostrar (primer nombre, foto, puntos): nunca emails ni uids.
// ---------------------------------------------------------------------
exports.obtenerRanking = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Iniciá sesión.");
  const uid = request.auth.uid;

  const userRef = db.doc(`users/${uid}`);
  const userSnap = await userRef.get();
  if (!userSnap.exists) throw new HttpsError("permission-denied", "Perfil inexistente.");
  const user = userSnap.data();
  if (user.estado === "suspendido" || user.activo === false) {
    throw new HttpsError("permission-denied", "Cuenta suspendida.");
  }
  if (user.rol !== "usuario") {
    throw new HttpsError("permission-denied", "El ranking es solo para usuarios.");
  }

  // Cuentas anteriores al ranking: se les asigna la liga inicial la primera vez que lo abren
  let liga = user.liga;
  if (!LIGAS.includes(liga)) {
    liga = LIGAS[0];
    await userRef.update({ liga });
  }

  const misPuntos = Number(user.puntos_liga_semana) || 0;

  // Necesita el índice compuesto: rol ASC, liga ASC, puntos_liga_semana DESC (ver firestore.indexes.json)
  const [top, mejores] = await Promise.all([
    consultaLiga(liga)
      .where("puntos_liga_semana", ">", 0)
      .orderBy("puntos_liga_semana", "desc")
      .limit(TOP_RANKING)
      .get(),
    consultaLiga(liga).where("puntos_liga_semana", ">", misPuntos).count().get(),
  ]);

  // Puestos únicos (1, 2, 3, 4, 5...): si hay empate de puntos, el orden lo da Firestore de forma estable
  // (mismo orden en la lista, en "tu puesto" y en el cierre semanal).
  const participantes = top.docs.map((d, i) => {
    const u = d.data();
    const puntos = Number(u.puntos_liga_semana) || 0;
    return {
      uid: d.id,   // para abrir el perfil público del jugador (ver obtenerPerfilPublico)
      posicion: i + 1,
      nombre: primerNombre(u.nombre),
      fotoUrl: u.foto_url || "",
      puntos,
      esYo: d.id === uid,
    };
  });

  // Si estoy en la lista uso su puesto (así coincide con la fila); si no, quedo después de los que tienen más puntos
  const miIndice = participantes.findIndex((p) => p.esYo);
  const yo = {
    uid,
    posicion: miIndice >= 0 ? miIndice + 1 : mejores.data().count + 1,
    nombre: primerNombre(user.nombre),
    fotoUrl: user.foto_url || "",
    puntos: misPuntos,
    esYo: true,
  };

  return { liga, terminaEn: finDeSemanaMs(new Date()), participantes, yo };
});

// ---------------------------------------------------------------------
// Perfil público de otro jugador (al tocarlo en el ranking).
// Devuelve solo lo que se puede mostrar: primer nombre, foto, liga, nivel, racha, puntos de la semana
// y si es Premium (para el banner). Nunca correo ni datos privados.
// OJO: si en tus documentos los campos se llaman distinto (xp, racha, plan), ajustá los de abajo.
// ---------------------------------------------------------------------
const XP_POR_NIVEL = 800; // el mismo valor que usa la app en el perfil

exports.obtenerPerfilPublico = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Iniciá sesión.");

  const quien = await db.doc(`users/${request.auth.uid}`).get();
  if (!quien.exists || quien.data().estado === "suspendido" || quien.data().activo === false) {
    throw new HttpsError("permission-denied", "Cuenta no habilitada.");
  }

  const uid = request.data && request.data.uid;
  if (typeof uid !== "string" || uid.length === 0 || uid.length > 128) {
    throw new HttpsError("invalid-argument", "Falta el jugador.");
  }

  const snap = await db.doc(`users/${uid}`).get();
  const u = snap.exists ? snap.data() : null;
  // Solo se ven jugadores comunes y activos (no profesores, admins ni cuentas suspendidas)
  if (!u || u.rol !== "usuario" || u.estado === "suspendido" || u.activo === false) {
    throw new HttpsError("not-found", "Jugador no encontrado.");
  }

  return {
    nombre: primerNombre(u.nombre),
    fotoUrl: u.foto_url || "",
    liga: LIGAS.includes(u.liga) ? u.liga : LIGAS[0],
    puntos: Number(u.puntos_liga_semana) || 0,
    racha: Number(u.racha) || 0,
    nivel: Math.floor((Number(u.xp) || 0) / XP_POR_NIVEL) + 1,
    premium: u.plan === "premium",
  };
});

// ---------------------------------------------------------------------
// Toda cuenta nueva arranca en la primera liga. Se hace acá y no en la app
// para no depender de las reglas de seguridad de Firestore.
// ---------------------------------------------------------------------
exports.asignarLigaInicial = onDocumentCreated("users/{uid}", async (event) => {
  const data = event.data && event.data.data();
  if (!data || data.rol !== "usuario" || LIGAS.includes(data.liga)) return;
  await event.data.ref.update({ liga: LIGAS[0] });
});

// ---------------------------------------------------------------------
// Cierre semanal: los primeros ASCIENDEN de cada liga suben a la siguiente
// y todos los puntos de la semana vuelven a 0. Corre el lunes 00:00 (hora argentina).
// ---------------------------------------------------------------------
exports.cerrarSemanaLiga = onSchedule({ schedule: "0 0 * * 1", timeZone: ZONA }, async () => {
  const writer = db.bulkWriter();
  for (let i = 0; i < LIGAS.length; i++) {
    const siguiente = LIGAS[i + 1] || null;
    const q = await consultaLiga(LIGAS[i])
      .where("puntos_liga_semana", ">", 0)
      .orderBy("puntos_liga_semana", "desc")
      .get();
    // Mismo orden que se muestra en la app: suben los que aparecen en los primeros ASCIENDEN puestos.
    q.docs.forEach((d, idx) => {
      const cambios = { puntos_liga_semana: 0 };
      if (siguiente && idx < ASCIENDEN) cambios.liga = siguiente;
      writer.update(d.ref, cambios);
    });
  }
  await writer.close();
});

// ---------------------------------------------------------------------
// Migración de UNA sola vez: le pone liga a los usuarios que ya existían.
// La puede llamar solo un admin (desde la app, o con la consola de Functions).
// ---------------------------------------------------------------------
exports.migrarLigas = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Iniciá sesión.");
  const yo = await db.doc(`users/${request.auth.uid}`).get();
  if (!yo.exists || yo.data().rol !== "admin") throw new HttpsError("permission-denied", "Solo admin.");

  const writer = db.bulkWriter();
  let cambiados = 0;
  const todos = await db.collection("users").where("rol", "==", "usuario").get();
  todos.docs.forEach((d) => {
    if (!LIGAS.includes(d.data().liga)) {
      writer.update(d.ref, { liga: LIGAS[0] });
      cambiados++;
    }
  });
  await writer.close();
  return { cambiados };
});