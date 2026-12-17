const { onDocumentWritten } = require("firebase-functions/v2/firestore");
const { FieldValue } = require("firebase-admin/firestore");
const { isDeepStrictEqual } = require("util");

const { db } = require("./admin");

// =====================================================================
// MANTENIMIENTO DE NODOS (se dispara solo cuando alguien toca nodos o unidades)
// =====================================================================

// Recalcula para todo el curso: requiere de cada nodo, nodos_total y version.
async function reconstruirCurso(cursoId) {
  const cursoRef = db.doc(`cursos/${cursoId}`);
  await db.runTransaction(async (tx) => {
    const cursoSnap = await tx.get(cursoRef);
    const nodosSnap = await tx.get(cursoRef.collection("nodos"));
    if (!cursoSnap.exists) return;

    const unidades = [...(cursoSnap.data().unidades || [])].sort((a, b) => a.orden - b.orden);
    const nodos = nodosSnap.docs;

    // Secuencia de juego: unidades en orden; dentro de cada una, nodos por "orden" (empates por id)
    const secuencia = unidades.flatMap((u) =>
      nodos
        .filter((d) => (d.data().unidadId ?? d.data().unidad_id) === u.id)
        .sort((a, b) => (a.data().orden ?? 1e9) - (b.data().orden ?? 1e9) || a.id.localeCompare(b.id))
    );

    secuencia.forEach((d, i) => {
      const esperado = i === 0 ? [] : [secuencia[i - 1].id];
      if (!isDeepStrictEqual(d.data().requiere ?? [], esperado)) {
        tx.update(d.ref, { requiere: esperado });
      }
    });

    // "version" le avisa a las apps que refresquen su caché de nodos
    tx.update(cursoRef, { nodos_total: secuencia.length, version: FieldValue.increment(1) });
  });
}

// Cuando se crea, edita o borra un nodo
exports.mantenerNodos = onDocumentWritten("cursos/{cursoId}/nodos/{nodoId}", async (event) => {
  const antes = event.data.before.exists ? event.data.before.data() : null;
  const despues = event.data.after.exists ? event.data.after.data() : null;
  if (antes && despues) {
    const { requiere: _a, ...a } = antes;
    const { requiere: _d, ...d } = despues;
    if (isDeepStrictEqual(a, d)) return; // cambio que hizo esta misma función: no repetir
  }
  await reconstruirCurso(event.params.cursoId);
});

// Cuando cambian las unidades del curso (crear, borrar, reordenar)
exports.mantenerUnidades = onDocumentWritten("cursos/{cursoId}", async (event) => {
  if (!event.data.after.exists) return;
  const antes = event.data.before.exists ? event.data.before.data() : null;
  const despues = event.data.after.data();
  if (antes && isDeepStrictEqual(antes.unidades ?? [], despues.unidades ?? [])) return;
  await reconstruirCurso(event.params.cursoId);
});
