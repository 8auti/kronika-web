import { useState } from "react";
import { Download, Upload } from "lucide-react";

import { useAuth } from "../../auth/useAuth";
import { etiquetaTipoNodo } from "../../services/cursosService";
import {
  MAX_BYTES_IMPORTACION,
  contarPlan,
  importarContenido,
  parsearImportacion,
  plantillaImportacion,
} from "../../services/importacionService";
import { btnLink, btnPrimario, btnSecundario } from "./estilos";

function ListaNodos({ nodos }) {
  return (
    <ul className="mt-1 space-y-1">
      {nodos.map((n, i) => (
        <li key={i} className="flex min-w-0 items-center gap-2 text-sm text-gray-700">
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-xs font-semibold text-indigo-700">
            {i + 1}
          </span>
          <span className="min-w-0 break-words">{n.titulo}</span>
          <span className="shrink-0 rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-600">
            {etiquetaTipoNodo(n.tipo)}
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Diálogo para importar unidades / nodos desde un archivo JSON.
 *  - Sin `unidad`: importación a nivel curso (unidades enteras con sus nodos,
 *    o nodos sueltos que quedan en "Nodos sin unidad").
 *  - Con `unidad`: los nodos del archivo se agregan al final de esa unidad.
 */
export default function ImportarJson({ cursoId, unidad = null, onCancelar, onImportado }) {
  const { rol } = useAuth();

  const [nombreArchivo, setNombreArchivo] = useState("");
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState("");
  const [importando, setImportando] = useState(false);

  const elegirArchivo = async (e) => {
    const archivo = e.target.files?.[0];
    e.target.value = ""; // permite volver a elegir el mismo archivo
    setPlan(null);
    setError("");
    if (!archivo) return;

    setNombreArchivo(archivo.name);
    if (archivo.size > MAX_BYTES_IMPORTACION) {
      return setError(
        `El archivo pesa demasiado (máximo ${MAX_BYTES_IMPORTACION / 1024 / 1024} MB).`
      );
    }
    try {
      const contenido = await archivo.text();
      setPlan(parsearImportacion(contenido, { rol, enUnidad: Boolean(unidad) }));
    } catch (err) {
      console.error(err);
      setError("No se pudo leer el archivo.");
    }
  };

  const descargarPlantilla = () => {
    const plantilla = plantillaImportacion(rol, { soloNodos: Boolean(unidad) });
    const blob = new Blob([JSON.stringify(plantilla, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = unidad
      ? "kronika-importar-nodos-ejemplo.json"
      : "kronika-importar-unidad-ejemplo.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  const confirmar = async () => {
    try {
      setError("");
      setImportando(true);
      const resultado = await importarContenido(cursoId, plan, {
        unidadId: unidad?.id ?? null,
      });
      onImportado({ ...resultado, unidadId: unidad?.id ?? null });
    } catch (err) {
      console.error(err);
      setError("No se pudo importar. No se guardó nada, probá de nuevo.");
      setImportando(false);
    }
  };

  const total = plan ? contarPlan(plan) : 0;
  const hayErrores = Boolean(plan?.errores.length);
  const puedeConfirmar = plan && !hayErrores && !importando;

  return (
    <section className="mb-6 min-w-0 space-y-4 rounded-xl border border-indigo-200 bg-white p-3 shadow-sm sm:p-5">
      <div>
        <h2 className="text-lg font-semibold">
          {unidad ? `Importar nodos en "${unidad.titulo}"` : "Importar desde JSON"}
        </h2>
        <p className="mt-1 text-sm text-gray-500">
          {unidad
            ? "Subí un JSON con uno o varios nodos: se agregan al final de esta unidad."
            : "Subí un JSON con una unidad completa (con sus nodos), varias unidades o nodos sueltos."}{" "}
          <button type="button" onClick={descargarPlantilla} className={btnLink}>
            <Download size={14} className="mr-1 inline" />
            Descargar ejemplo
          </button>
        </p>
      </div>

      <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-dashed border-gray-300 bg-gray-50 p-4 text-sm text-gray-700 hover:bg-gray-100">
        <Upload size={18} className="shrink-0 text-gray-500" />
        <span className="min-w-0 break-words">
          {nombreArchivo || "Elegir archivo .json"}
        </span>
        <input
          type="file"
          accept=".json,application/json"
          onChange={elegirArchivo}
          disabled={importando}
          className="sr-only"
        />
      </label>

      {plan && hayErrores && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3">
          <p className="text-sm font-medium text-red-800">
            Corregí el archivo antes de importar ({plan.errores.length}{" "}
            {plan.errores.length === 1 ? "problema" : "problemas"}):
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-red-700">
            {plan.errores.map((m, i) => (
              <li key={i} className="break-words">
                {m}
              </li>
            ))}
          </ul>
        </div>
      )}

      {plan && !hayErrores && (
        <div className="space-y-3">
          <p className="text-sm font-medium text-gray-800">
            Se van a crear{" "}
            {plan.unidades.length > 0 &&
              `${plan.unidades.length} unidad${plan.unidades.length === 1 ? "" : "es"} y `}
            {total} nodo{total === 1 ? "" : "s"}:
          </p>

          <div className="max-h-72 space-y-3 overflow-y-auto rounded-lg border border-gray-200 bg-gray-50 p-3">
            {plan.unidades.map((u, i) => (
              <div key={i}>
                <h3 className="text-sm font-semibold text-gray-900">
                  Unidad: {u.titulo}
                </h3>
                {u.nodos.length > 0 && <ListaNodos nodos={u.nodos} />}
              </div>
            ))}
            {plan.sueltos.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold text-gray-900">
                  {unidad ? `Nodos para "${unidad.titulo}"` : "Nodos sin unidad"}
                </h3>
                <ListaNodos nodos={plan.sueltos} />
              </div>
            )}
          </div>

          {plan.avisos.length > 0 && (
            <ul className="list-disc space-y-1 pl-5 text-sm text-amber-700">
              {plan.avisos.map((m, i) => (
                <li key={i} className="break-words">
                  {m}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="flex w-full flex-wrap gap-2 sm:w-auto">
        <button
          type="button"
          onClick={confirmar}
          disabled={!puedeConfirmar}
          className={btnPrimario}
        >
          {importando ? "Importando..." : "Confirmar importación"}
        </button>
        <button
          type="button"
          onClick={onCancelar}
          disabled={importando}
          className={btnSecundario}
        >
          Cancelar
        </button>
      </div>
    </section>
  );
}
