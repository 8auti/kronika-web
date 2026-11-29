import { collection, doc, increment, writeBatch } from "firebase/firestore";
import { db } from "../firebase";
import {
  TIPOS_NODO,
  contenidoVacio,
  getCurso,
  getNodos,
  limpiarContenido,
  normalizarRetos,
  siguienteId,
  siguienteOrden,
  tiposNodoPermitidos,
  unidadesOrdenadas,
  validarContenido,
} from "./cursosService";

/*
 * IMPORTACIÓN DE NODOS / UNIDADES DESDE JSON
 *
 * Formatos aceptados (el orden de las listas es el orden final):
 *
 *   1) Un nodo:            { "tipo": "trivia", "titulo": "...", "retos": [...] }
 *   2) Varios nodos:       { "nodos": [ {...}, {...} ] }   o   [ {...}, {...} ]
 *   3) Una unidad entera:  { "unidad": { "titulo": "..." }, "nodos": [ {...} ] }
 *   4) Varias unidades:    { "unidades": [ { "titulo": "...", "nodos": [...] } ] }
 *
 * Cada nodo usa el mismo contenido que guarda el editor:
 *   trivia | emparejar | ordenar -> retos: [...]
 *   lectura                      -> bloques: [{ tipo: "texto"|"imagen", ... }]
 *   jefe                         -> jefe: { nombre, imagen, vida }, vidasJugador, retos
 *
 * `id`, `orden` y `unidadId` del JSON se ignoran: se generan al importar.
 * Todo se valida con las mismas reglas del editor ANTES de escribir, y la
 * escritura es un único batch (se guarda todo o no se guarda nada).
 */

export const MAX_BYTES_IMPORTACION = 2 * 1024 * 1024;
// Con 300 nodos + la actualización del curso el batch queda lejos del límite
// de 500 operaciones de Firestore, así que la importación siempre es atómica.
export const MAX_NODOS_IMPORTACION = 300;

const TIPOS_RETO = ["trivia", "emparejar", "ordenar"];

const esObjeto = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const texto = (v) => String(v ?? "").trim();

/* ============================== PARSEO ============================== */

// Devuelve { nodo } listo para guardar o { error }
function prepararNodo(crudo, tiposPermitidos) {
  if (!esObjeto(crudo)) return { error: "No es un objeto." };

  const titulo = texto(crudo.titulo);
  if (!titulo) return { error: "Falta el título." };

  const tipo = texto(crudo.tipo);
  const lista = TIPOS_NODO.map((t) => t.valor).join(", ");
  if (!tipo) return { error: `Falta el tipo (usá: ${lista}).` };
  if (!TIPOS_NODO.some((t) => t.valor === tipo))
    return { error: `Tipo "${tipo}" desconocido (usá: ${lista}).` };
  if (!tiposPermitidos.includes(tipo))
    return { error: `Tu rol no puede crear nodos de tipo "${tipo}".` };

  try {
    let contenido;

    if (tipo === "lectura") {
      const bloques = Array.isArray(crudo.bloques) ? crudo.bloques : [];
      for (const [i, b] of bloques.entries()) {
        if (!esObjeto(b) || !["texto", "imagen"].includes(b.tipo))
          return { error: `Bloque ${i + 1}: el tipo debe ser "texto" o "imagen".` };
      }
      contenido = {
        bloques: bloques.map((b) =>
          b.tipo === "imagen"
            ? { tipo: "imagen", url: b.url }
            : { tipo: "texto", texto: b.texto }
        ),
      };
    } else {
      const crudos = Array.isArray(crudo.retos) ? crudo.retos : [];
      for (const [i, r] of crudos.entries()) {
        if (!esObjeto(r)) return { error: `Reto ${i + 1}: no es un objeto.` };
        if (tipo === "jefe" && r.tipo !== undefined && !TIPOS_RETO.includes(r.tipo))
          return {
            error: `Reto ${i + 1}: el tipo debe ser ${TIPOS_RETO.join(", ")}.`,
          };
      }
      // Fuera del jefe, todos los retos son del tipo del nodo
      const retos = normalizarRetos(
        tipo === "jefe" ? crudos : crudos.map((r) => ({ ...r, tipo })),
        tipo
      );

      if (tipo === "jefe") {
        const base = contenidoVacio("jefe");
        const j = esObjeto(crudo.jefe) ? crudo.jefe : {};
        contenido = {
          jefe: {
            nombre: j.nombre,
            imagen: j.imagen ?? base.jefe.imagen,
            vida: j.vida ?? base.jefe.vida,
          },
          vidasJugador: crudo.vidasJugador ?? base.vidasJugador,
          retos,
        };
      } else {
        contenido = { retos };
      }
    }

    const error = validarContenido(tipo, contenido);
    if (error) return { error };

    return { nodo: { tipo, titulo, ...limpiarContenido(tipo, contenido) } };
  } catch {
    return { error: "El contenido tiene una estructura inválida." };
  }
}

/**
 * Lee y valida el JSON. Devuelve
 *   { unidades: [{ titulo, nodos }], sueltos: [nodo], errores: [], avisos: [] }
 * Si `errores` no está vacío no se debe importar.
 * `enUnidad`: la importación se hace dentro de una unidad (solo admite nodos).
 */
export function parsearImportacion(textoJson, { rol, enUnidad = false } = {}) {
  const res = { unidades: [], sueltos: [], errores: [], avisos: [] };
  const permitidos = tiposNodoPermitidos(rol).map((t) => t.valor);

  let datos;
  try {
    datos = JSON.parse(String(textoJson).replace(/^\uFEFF/, ""));
  } catch (e) {
    res.errores.push(`El archivo no es un JSON válido (${e.message}).`);
    return res;
  }

  const leerNodos = (lista, contexto) => {
    if (!Array.isArray(lista)) {
      res.errores.push(`${contexto || ""}"nodos" debe ser una lista.`);
      return [];
    }
    const nodos = [];
    lista.forEach((crudo, i) => {
      const { nodo, error } = prepararNodo(crudo, permitidos);
      if (error) {
        const nombre =
          esObjeto(crudo) && texto(crudo.titulo) ? ` "${texto(crudo.titulo)}"` : "";
        res.errores.push(`${contexto}Nodo ${i + 1}${nombre}: ${error}`);
      } else {
        nodos.push(nodo);
      }
    });
    return nodos;
  };

  const agregarUnidad = (titulo, nodos, etiqueta) => {
    const t = texto(titulo);
    if (!t) {
      res.errores.push(`${etiqueta}: falta el título de la unidad.`);
      return;
    }
    const lista = nodos === undefined ? [] : nodos;
    const leidos = leerNodos(lista, `Unidad "${t}" › `);
    if (Array.isArray(lista) && lista.length === 0)
      res.avisos.push(`La unidad "${t}" no tiene nodos: se crea vacía.`);
    res.unidades.push({ titulo: t, nodos: leidos });
  };

  if (Array.isArray(datos)) {
    res.sueltos = leerNodos(datos, "");
  } else if (esObjeto(datos)) {
    if (datos.unidades !== undefined) {
      if (!Array.isArray(datos.unidades)) {
        res.errores.push('"unidades" debe ser una lista.');
      } else if (datos.nodos !== undefined) {
        res.errores.push('No mezcles "unidades" con "nodos" sueltos en el mismo archivo.');
      } else {
        datos.unidades.forEach((u, i) => {
          if (!esObjeto(u)) res.errores.push(`Unidad ${i + 1}: no es un objeto.`);
          else agregarUnidad(u.titulo, u.nodos, `Unidad ${i + 1}`);
        });
      }
    } else if (datos.unidad !== undefined) {
      const u = datos.unidad;
      const titulo = esObjeto(u) ? u.titulo : u;
      const nodos = datos.nodos ?? (esObjeto(u) ? u.nodos : undefined);
      agregarUnidad(titulo, nodos, "Unidad");
    } else if (datos.nodos !== undefined) {
      res.sueltos = leerNodos(datos.nodos, "");
    } else if (datos.tipo !== undefined) {
      res.sueltos = leerNodos([datos], "");
    } else {
      res.errores.push(
        'Formato no reconocido: el JSON debe tener "unidad", "unidades", "nodos" o ser un nodo (con "tipo").'
      );
    }
  } else {
    res.errores.push("El JSON debe ser un objeto o una lista de nodos.");
  }

  if (enUnidad && res.unidades.length > 0) {
    res.errores.push(
      'El archivo trae unidades completas. Importalo con el botón "Importar" del curso, no con el de una unidad.'
    );
  }

  const total = contarPlan(res);
  if (total > MAX_NODOS_IMPORTACION)
    res.errores.push(
      `El archivo tiene ${total} nodos y el máximo por importación es ${MAX_NODOS_IMPORTACION}.`
    );

  if (res.errores.length === 0 && res.unidades.length + res.sueltos.length === 0)
    res.errores.push("El archivo no tiene nada para importar.");

  if (!enUnidad && res.sueltos.length > 0)
    res.avisos.push(
      `${res.sueltos.length} nodo${res.sueltos.length === 1 ? "" : "s"} sin unidad: se crean en "Nodos sin unidad" y después los podés arrastrar a una unidad.`
    );

  return res;
}

export const contarPlan = (plan) =>
  plan.sueltos.length + plan.unidades.reduce((s, u) => s + u.nodos.length, 0);

/* ============================= ESCRITURA ============================= */

/**
 * Escribe el plan (resultado de `parsearImportacion` sin errores).
 *  - Unidades nuevas: se agregan al final del curso, con orden consecutivo.
 *  - Nodos sueltos: van a `unidadId` (al final de esa unidad) o, sin unidad,
 *    quedan en "Nodos sin unidad".
 * Un solo batch: o se guarda todo o no se guarda nada. Sube la versión.
 * Devuelve { unidadesNuevas: [ids], nodos: cantidad }.
 */
export async function importarContenido(cursoId, plan, { unidadId = null } = {}) {
  if (plan.errores.length) throw new Error("El archivo tiene errores.");
  if (contarPlan(plan) > MAX_NODOS_IMPORTACION)
    throw new Error("Demasiados nodos para una sola importación.");

  const curso = await getCurso(cursoId);
  if (!curso) throw new Error("El curso no existe.");

  const unidades = unidadesOrdenadas(curso);
  if (unidadId && !unidades.some((u) => u.id === unidadId))
    throw new Error("La unidad ya no existe.");

  const nodosActuales = await getNodos(cursoId);
  const nodosCol = collection(db, "cursos", cursoId, "nodos");

  const ops = [];
  const crear = (nodo, uid, orden) =>
    ops.push({ ref: doc(nodosCol), data: { unidadId: uid, orden, ...nodo } });

  const unidadesFinal = [...unidades];
  const unidadesNuevas = [];
  let ordenUnidad = siguienteOrden(unidades);

  for (const u of plan.unidades) {
    const id = siguienteId("u", unidadesFinal);
    unidadesFinal.push({ id, titulo: u.titulo, orden: ordenUnidad++ });
    unidadesNuevas.push(id);
    u.nodos.forEach((n, i) => crear(n, id, i + 1));
  }

  if (unidadId) {
    let orden = siguienteOrden(nodosActuales.filter((n) => n.unidadId === unidadId));
    plan.sueltos.forEach((n) => crear(n, unidadId, orden++));
  } else {
    plan.sueltos.forEach((n) => crear(n, null, null));
  }

  const batch = writeBatch(db);
  ops.forEach(({ ref, data }) => batch.set(ref, data));
  batch.update(doc(db, "cursos", cursoId), {
    ...(unidadesNuevas.length ? { unidades: unidadesFinal } : {}),
    version: increment(1),
  });
  await batch.commit();

  return { unidadesNuevas, nodos: ops.length };
}

/* ============================= PLANTILLA ============================= */

// Archivo de ejemplo descargable desde el diálogo de importación.
// Con `soloNodos` (importación dentro de una unidad) no incluye la unidad.
export function plantillaImportacion(rol, { soloNodos = false } = {}) {
  const nodos = [
    {
      tipo: "lectura",
      titulo: "Introducción",
      bloques: [{ tipo: "texto", texto: "Texto de la lectura." }],
    },
    {
      tipo: "trivia",
      titulo: "Trivia de ejemplo",
      retos: [
        {
          pregunta: "¿Cuál es la respuesta correcta?",
          respuestas: ["Esta", "Otra", "Otra más"],
          respuesta_correcta_index: 0,
        },
      ],
    },
    {
      tipo: "emparejar",
      titulo: "Emparejar de ejemplo",
      retos: [
        {
          pares: [
            { izquierda: "A", derecha: "1" },
            { izquierda: "B", derecha: "2" },
          ],
        },
      ],
    },
    {
      tipo: "ordenar",
      titulo: "Ordenar de ejemplo",
      retos: [
        {
          consigna: "Ordená de primero a último",
          items: ["Primero", "Segundo", "Tercero"],
        },
      ],
    },
  ];

  if (tiposNodoPermitidos(rol).some((t) => t.valor === "jefe")) {
    nodos.push({
      tipo: "jefe",
      titulo: "Jefe final",
      jefe: { nombre: "Nombre del jefe", imagen: "", vida: 100 },
      vidasJugador: 3,
      retos: [
        {
          tipo: "trivia",
          pregunta: "Pregunta del jefe",
          respuestas: ["Sí", "No"],
          respuesta_correcta_index: 0,
        },
      ],
    });
  }

  return soloNodos ? { nodos } : { unidad: { titulo: "Unidad de ejemplo" }, nodos };
}
