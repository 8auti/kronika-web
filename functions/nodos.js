const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { FieldValue, Timestamp } = require("firebase-admin/firestore");

const { db } = require("./admin");
const { MAX_VIDAS, XP_POR_TIPO, PLAN_ILIMITADO, ZONA, MAX_RESPUESTAS, ID_INTENTO } = require("./config");
const { tipoDeReto, aNumero, retoValido, esCorrecta, erroresDeReto } = require("./retos");
const { intervaloVidaMs, calcularVidas } = require("./vidas");

// ---- Racha ----
function diaLocal(fecha) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: ZONA }).format(fecha); // AAAA-MM-DD
}

// Opción A: +1 si la última actividad fue ayer, se mantiene si fue hoy, vuelve a 1 si no.
function calcularRacha(user, ahora) {
  const actual = user.racha_dias || 0;
  if (!user.fecha_ultima_actividad) return 1;
  const ultimo = diaLocal(user.fecha_ultima_actividad.toDate());
  if (ultimo === diaLocal(ahora)) return Math.max(actual, 1);
  if (ultimo === diaLocal(new Date(ahora.getTime() - 24 * 3600 * 1000))) return actual + 1;
  return 1;
}

// ---- Función principal ----
exports.completarNodo = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Iniciá sesión.");
  const uid = request.auth.uid;
  const { cursoId, nodoId, respuestas, intentoId } = request.data || {};
  if (typeof cursoId !== "string" || typeof nodoId !== "string") {
    throw new HttpsError("invalid-argument", "Faltan cursoId o nodoId.");
  }
  const intentoValido = typeof intentoId === "string" && ID_INTENTO.test(intentoId);

  return db.runTransaction(async (tx) => {
    const userRef = db.doc(`users/${uid}`);
    const cursoRef = db.doc(`cursos/${cursoId}`);
    const nodoRef = cursoRef.collection("nodos").doc(nodoId);
    const progRef = userRef.collection("progreso").doc(cursoId);
    const intentoRef = intentoValido ? userRef.collection("intentos").doc(intentoId) : null;
    const snaps = await tx.getAll(userRef, cursoRef, nodoRef, progRef, ...(intentoRef ? [intentoRef] : []));
    const [userSnap, cursoSnap, nodoSnap, progSnap] = snaps;
    // vidas que ya se descontaron durante este intento con registrarFallo
    const cobrados = intentoRef && snaps[4].exists ? Number(snaps[4].data().cobrados) || 0 : 0;

    if (!userSnap.exists) throw new HttpsError("permission-denied", "Perfil inexistente.");
    if (!cursoSnap.exists || !nodoSnap.exists) throw new HttpsError("not-found", "Curso o nodo inexistente.");
    const user = userSnap.data();
    const curso = cursoSnap.data();
    const nodo = nodoSnap.data();

    if (user.estado === "suspendido" || user.activo === false) {
      throw new HttpsError("permission-denied", "Cuenta suspendida.");
    }
    if (curso.publicado === false) throw new HttpsError("failed-precondition", "Curso no publicado.");

    // ---- Rol y acceso ----
    const esUsuario = user.rol === "usuario";
    const esAlumno = user.rol === "alumno";
    if (!esUsuario && !esAlumno) throw new HttpsError("permission-denied", "Tu rol no completa nodos.");

    const aulaId = curso.aula_id || null;
    if (esUsuario && aulaId) throw new HttpsError("permission-denied", "Ese curso es de un aula.");
    if (esAlumno) {
      if (!aulaId || nodo.tipo === "jefe") {
        throw new HttpsError("permission-denied", "Nodo no disponible para alumnos.");
      }
      const insc = await tx.get(
        db.collection("inscripcion_aula")
          .where("alumno_id", "==", uid).where("aula_id", "==", aulaId).limit(1)
      );
      if (insc.empty) throw new HttpsError("permission-denied", "No estás inscripto en esa aula.");
    }

    // ---- Desbloqueo ----
    const previos = (progSnap.exists && progSnap.data().nodos) || {};
    const requiere = Array.isArray(nodo.requiere) ? nodo.requiere : [];
    const pendientes = requiere.filter((id) => !(previos[id] && previos[id].completado));
    if (pendientes.length > 0) {
      // Un prerrequisito que ya no existe (borrado) no debe bloquear a nadie
      const refs = pendientes.map((id) => cursoRef.collection("nodos").doc(id));
      const snapsPrev = await tx.getAll(...refs);
      const bloqueantes = pendientes.filter((id, i) => snapsPrev[i].exists);
      if (bloqueantes.length > 0) {
        throw new HttpsError("failed-precondition", `Nodo bloqueado: falta completar ${bloqueantes[0]}.`);
      }
    }

    const tipo = nodo.tipo;
    const retos = Array.isArray(nodo.retos) ? nodo.retos : [];
    const limitada = esUsuario && user.plan !== PLAN_ILIMITADO; // vidas de la cuenta limitadas
    const ahora = new Date();
    const intervaloMs = await intervaloVidaMs();
    const regen = limitada ? calcularVidas(user, ahora, intervaloMs) : null;
    const vidasIniciales = limitada ? regen.vidas : null;
    // vidas que tenía el usuario al arrancar el intento (las de ahora + las ya cobradas con registrarFallo)
    const vidasAlInicio = limitada ? Math.min(MAX_VIDAS, vidasIniciales + cobrados) : null;

    if (limitada && tipo !== "lectura" && vidasIniciales <= 0) {
      // No se lanza error: hay que guardar desde cuándo corre el contador (si no, nunca regenera)
      const anclaSinVidas = regen.ancla || ahora;
      if (!user.vidas_actualizadas_at) {
        tx.update(userRef, { vidas: 0, vidas_actualizadas_at: Timestamp.fromDate(anclaSinVidas) });
      }
      if (intentoRef) tx.delete(intentoRef); // el intento ya quedó liquidado
      return {
        completado: false,
        motivo: "sin_vidas",
        estrellas: null,
        xpGanado: 0,
        vidas: 0,
        proximaVidaEn: anclaSinVidas.getTime() + intervaloMs,
        racha: null,
        jefeVencido: false,
        coleccionablesNuevos: [],
      };
    }

    // ---- Evaluación ----
    let errores = 0;
    let jefeVencido = false;
    let sinVidas = false;
    let derrota = false;

    if (tipo !== "lectura") {
      if (!["trivia", "ordenar", "emparejar", "jefe"].includes(tipo)) {
        throw new HttpsError("invalid-argument", `Tipo de nodo no soportado: ${tipo}`);
      }
      // Solo cuentan los retos bien formados (la app descarta los demás y manda su índice original)
      const indicesValidos = new Set(retos.map((_, i) => i).filter((i) => retoValido(retos[i], tipo)));
      const totalValidos = indicesValidos.size;
      if (totalValidos === 0) throw new HttpsError("internal", "El nodo no tiene retos válidos.");
      if (!Array.isArray(respuestas) || respuestas.length === 0 || respuestas.length > MAX_RESPUESTAS) {
        throw new HttpsError("invalid-argument", "Faltan respuestas.");
      }
      const vistos = new Set();
      for (const r of respuestas) {
        // En un duelo un reto fallado vuelve a preguntarse, así que ahí puede repetirse
        const valido = r && Number.isInteger(r.reto) && indicesValidos.has(r.reto) &&
          (tipo === "jefe" || !vistos.has(r.reto));
        if (!valido) throw new HttpsError("invalid-argument", "Respuestas inválidas.");
        vistos.add(r.reto);
      }

      if (tipo === "jefe") {
        const jefe = nodo.jefe || {};
        const vidaTotal = aNumero(jefe.vida_total ?? jefe.vida);
        if (!(vidaTotal > 0)) throw new HttpsError("internal", "Jefe mal configurado: falta la vida.");
        // Si no hay daño definido (o no es positivo), acertar todos los retos válidos mata al jefe justo
        const danioConfig = aNumero(jefe.danio_por_respuesta ?? jefe.danio);
        const danio = danioConfig > 0 ? danioConfig : Math.ceil(vidaTotal / totalValidos);
        // RF-52: las vidas del duelo son las de la cuenta
        const vidasMax = limitada ? vidasAlInicio : Infinity;

        let vidaJefe = vidaTotal;
        for (const r of respuestas) {
          const reto = retos[r.reto];
          const ok = esCorrecta(tipoDeReto(reto, tipo), reto, r.valor);
          if (ok) vidaJefe -= danio;
          errores += erroresDeReto(ok, r.fallos);
          if (vidaJefe <= 0) { jefeVencido = true; break; }
          if (errores >= vidasMax) { sinVidas = true; break; }
        }
        if (!jefeVencido && !sinVidas) {
          if (respuestas.length < totalValidos) {
            throw new HttpsError("failed-precondition", "El duelo no terminó.");
          }
          derrota = true; // contestó todo y el jefe sigue vivo
        }
      } else {
        for (const r of respuestas) {
          const reto = retos[r.reto];
          const ok = esCorrecta(tipoDeReto(reto, tipo), reto, r.valor);
          errores += erroresDeReto(ok, r.fallos);
        }
        sinVidas = limitada && errores >= vidasAlInicio;
        // Solo se acepta una tanda incompleta si fue porque se acabaron las vidas
        if (!sinVidas && respuestas.length !== totalValidos) {
          throw new HttpsError("invalid-argument", "Hay que responder todos los retos.");
        }
      }
    }

    const completado = !sinVidas && !derrota && (tipo !== "jefe" || jefeVencido);
    const motivo = completado ? null : (sinVidas ? "sin_vidas" : "derrota");
    const estrellas = tipo === "lectura" ? null : errores === 0 ? 3 : errores === 1 ? 2 : 1;
    const previo = previos[nodoId] || null;
    const yaCompletado = !!(previo && previo.completado);
    const ts = Timestamp.fromDate(ahora);

    // Solo se cobra lo que todavía no se descontó con registrarFallo (también al repetir un nodo)
    const erroresPorCobrar = Math.max(0, errores - cobrados);
    const vidasFinales = limitada ? Math.max(0, vidasIniciales - erroresPorCobrar) : null;
    // Hora desde la que corre el contador de la próxima vida
    let anclaFinal = null;
    if (limitada && vidasFinales < MAX_VIDAS) {
      anclaFinal = (erroresPorCobrar > 0 && regen.ancla === null) ? ahora : (regen.ancla || ahora);
    }
    const xpGanado = completado && !yaCompletado && esUsuario
      ? (tipo === "jefe" ? (nodo.jefe?.recompensa_xp ?? XP_POR_TIPO.jefe) : (XP_POR_TIPO[tipo] || 0))
      : 0;
    const racha = completado && esUsuario ? calcularRacha(user, ahora) : null;

    // ---- Coleccionables: al vencer a un jefe se otorga la carta cuya condición apunta a este nodo ----
    // (es una lectura, así que va antes de las escrituras)
    const cartasNuevas = []; // { id, datos }
    if (completado && esUsuario && tipo === "jefe") {
      const catalogo = await tx.get(
        db.collection("coleccionables").where("condicion.nodo_id", "==", nodoId)
      );
      const yaTiene = user.coleccionables_obtenidos || {};
      for (const c of catalogo.docs) {
        const carta = c.data();
        if (carta.activa === false) continue;                       // carta desactivada
        if (!carta.condicion || carta.condicion.tipo !== "jefe") continue;
        if (yaTiene[c.id]) continue;                                // no se repite
        cartasNuevas.push({ id: c.id, datos: carta });
      }
    }

    // ---- Escrituras (todas después de las lecturas) ----
    const cambiosUser = {};
    for (const { id } of cartasNuevas) {
      // clave con punto = campo anidado: escribe solo esa carta, sin pisar las demás
      cambiosUser[`coleccionables_obtenidos.${id}`] = { fecha_obtenido: ts, origen: "jefe" };
    }
    // También se guarda la hora de arranque si el usuario está por debajo del máximo y todavía no la tiene
    // Se guarda el valor ya regenerado cada vez que cambia, para que el perfil no quede desactualizado.
    const faltaAncla = limitada && vidasFinales < MAX_VIDAS && !user.vidas_actualizadas_at;
    const cambioVidas = limitada && vidasFinales !== (user.vidas ?? MAX_VIDAS);
    if (limitada && (erroresPorCobrar > 0 || faltaAncla || cambioVidas)) {
      cambiosUser.vidas = vidasFinales;
      // al llegar al máximo ya no hay contador corriendo
      cambiosUser.vidas_actualizadas_at = anclaFinal ? Timestamp.fromDate(anclaFinal) : FieldValue.delete();
    }
    if (completado && esUsuario) {
      cambiosUser.racha_dias = racha;
      cambiosUser.fecha_ultima_actividad = ts;
      if (xpGanado > 0) {
        cambiosUser.xp = FieldValue.increment(xpGanado);
        cambiosUser.puntos_liga_semana = FieldValue.increment(xpGanado);
      }
    }
    if (Object.keys(cambiosUser).length > 0) tx.update(userRef, cambiosUser);
    if (intentoRef) tx.delete(intentoRef); // el intento ya quedó liquidado

    if (completado) {
      const dato = {};
      if (!yaCompletado) { dato.completado = true; dato.fecha = ts; }
      const estrellasPrevias = (previo && previo.estrellas) || 0;
      if (estrellas !== null && estrellas > estrellasPrevias) dato.estrellas = estrellas;

      const cambios = {
        curso_version: curso.version ?? 1,
        ultimo_nodo_id: nodoId,
        ultima_actividad: ts,
      };
      if (aulaId) cambios.aula_id = aulaId;
      if (Object.keys(dato).length > 0) cambios.nodos = { [nodoId]: dato };
      tx.set(progRef, cambios, { merge: true });
    }

    return {
      completado,
      motivo,
      estrellas: completado ? estrellas : null,
      xpGanado,
      vidas: vidasFinales,
      // cuándo llega la próxima vida (ms desde epoch), o null si está al máximo o es plan pago
      proximaVidaEn: anclaFinal ? anclaFinal.getTime() + intervaloMs : null,
      racha,
      jefeVencido,
      coleccionablesNuevos: cartasNuevas.map(({ id, datos }) => ({
        id,
        nombre: datos.nombre ?? null,
        titulo: datos.titulo ?? null,
        rareza: datos.rareza ?? null,
        descripcion: datos.descripcion ?? null,
        imagen_url: datos.imagen_url ?? null,
      })),
    };
  });
});
