import { useEffect, useState } from "react";
import { Check, Copy, RefreshCw } from "lucide-react";

import {
  desactivarCodigoInstitucion,
  generarCodigoInstitucion,
  listarCodigosInstitucion,
} from "../../services/institucionService";

// Código vigente = el activo más reciente (la lista ya viene ordenada)
async function getCodigoActivo(uid) {
  const lista = await listarCodigosInstitucion(uid);
  return lista.find((c) => c.activo)?.codigo ?? null;
}

// Una sola carga a la vez por institución, para que el doble montaje de React
// no genere códigos repetidos.
const cargasEnCurso = new Map();
function cargarCodigo(uid) {
  if (!cargasEnCurso.has(uid)) {
    const tarea = (async () =>
      (await getCodigoActivo(uid)) ?? (await generarCodigoInstitucion()))()
      .finally(() => cargasEnCurso.delete(uid));
    cargasEnCurso.set(uid, tarea);
  }
  return cargasEnCurso.get(uid);
}

// "Nuevo código": se crea el nuevo y recién después se anula el anterior,
// así la institución nunca se queda sin código si algo falla en el medio.
async function reemplazarCodigo(uid) {
  const anterior = await getCodigoActivo(uid);
  const nuevo = await generarCodigoInstitucion();
  if (anterior) await desactivarCodigoInstitucion(anterior);
  return nuevo;
}

// Tarjeta del panel de la institución: muestra el código de invitación y
// permite generar uno nuevo (el anterior deja de funcionar).
export default function CodigoInvitacion({ institucionId }) {
  const [codigo, setCodigo] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [regenerando, setRegenerando] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let activo = true;

    (async () => {
      try {
        // Si todavía no tiene un código activo, se le crea el primero
        const actual = await cargarCodigo(institucionId);
        if (activo) setCodigo(actual);
      } catch (e) {
        console.error(e);
        if (activo) setError("No se pudo cargar el código de invitación.");
      } finally {
        if (activo) setCargando(false);
      }
    })();

    return () => {
      activo = false;
    };
  }, [institucionId]);

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(codigo);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      setError("No se pudo copiar. Seleccioná el código y copialo a mano.");
    }
  };

  const regenerar = async () => {
    const ok = window.confirm(
      "Se creará un código nuevo y el actual dejará de funcionar. " +
        "Quienes ya se unieron seguirán en la institución. ¿Continuar?",
    );
    if (!ok) return;

    try {
      setRegenerando(true);
      setError("");
      setCodigo(await reemplazarCodigo(institucionId));
    } catch (e) {
      console.error(e);
      setError(e.message || "No se pudo generar un código nuevo.");
    } finally {
      setRegenerando(false);
    }
  };

  return (
    <section className="mx-auto max-w-7xl px-2 pt-2 sm:px-6 sm:pt-6">
      <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm sm:p-5">
        <h2 className="text-lg font-semibold text-gray-900">
          Código de invitación
        </h2>
        <p className="mt-1 text-sm text-gray-500">
          Compartilo con profesores y alumnos para que se unan a tu
          institución.
        </p>

        {error && (
          <div className="mt-3 rounded-lg bg-red-100 p-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-3">
          {(cargando || codigo) && (
            <span className="max-w-full break-all rounded-lg bg-indigo-50 px-3 py-2 font-mono text-xl font-bold tracking-widest text-indigo-700 select-all sm:px-4 sm:text-2xl">
              {cargando ? "········" : codigo}
            </span>
          )}

          <button
            type="button"
            onClick={copiar}
            disabled={!codigo || regenerando}
            className="inline-flex items-center gap-2 rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium hover:bg-gray-50 disabled:opacity-50"
          >
            {copiado ? <Check size={16} /> : <Copy size={16} />}
            {copiado ? "Copiado" : "Copiar"}
          </button>

          <button
            type="button"
            onClick={regenerar}
            disabled={cargando || regenerando}
            className="inline-flex items-center gap-2 rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium hover:bg-gray-50 disabled:opacity-50"
          >
            <RefreshCw size={16} className={regenerando ? "animate-spin" : ""} />
            {regenerando ? "Generando…" : "Generar nuevo código"}
          </button>
        </div>
      </div>
    </section>
  );
}