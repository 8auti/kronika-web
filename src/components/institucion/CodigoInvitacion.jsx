import { useEffect, useState } from "react";
import { Check, Copy, RefreshCw, Ban } from "lucide-react";

import {
  desactivarCodigoInstitucion,
  generarCodigoInstitucion,
  obtenerCodigosInstitucion,
} from "../../services/institucionService";

const ROLES = [
  {
    rol: "alumno",
    titulo: "Código para alumnos",
    ayuda: "Compartilo con tus alumnos para que se unan desde la app.",
  },
  {
    rol: "profesor",
    titulo: "Código para profesores",
    ayuda: "Compartilo solo con los profesores de tu institución.",
  },
];

// Una fila por rol: muestra el código y permite copiarlo, cambiarlo o desactivarlo.
function FilaCodigo({ titulo, ayuda, codigo, cargando, ocupado, onGenerar, onDesactivar }) {
  const [copiado, setCopiado] = useState(false);
  const [errorCopia, setErrorCopia] = useState("");
  const desactivado = !cargando && !codigo;

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(codigo);
      setErrorCopia("");
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      setErrorCopia("No se pudo copiar. Seleccioná el código y copialo a mano.");
    }
  };

  const boton =
    "inline-flex items-center gap-2 rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium hover:bg-gray-50 disabled:opacity-50";

  return (
    <div className="border-t border-gray-100 pt-4 first:border-t-0 first:pt-0">
      <h3 className="text-sm font-semibold text-gray-900">{titulo}</h3>
      <p className="text-sm text-gray-500">{ayuda}</p>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        {desactivado ? (
          <span className="rounded-lg bg-gray-100 px-3 py-2 text-sm font-medium text-gray-500">
            Desactivado: nadie puede unirse con este código
          </span>
        ) : (
          <span className="max-w-full break-all rounded-lg bg-indigo-50 px-3 py-2 font-mono text-xl font-bold tracking-widest text-indigo-700 select-all sm:px-4 sm:text-2xl">
            {cargando ? "······" : codigo}
          </span>
        )}

        {!desactivado && (
          <button type="button" onClick={copiar} disabled={!codigo || ocupado} className={boton}>
            {copiado ? <Check size={16} /> : <Copy size={16} />}
            {copiado ? "Copiado" : "Copiar"}
          </button>
        )}

        <button type="button" onClick={onGenerar} disabled={cargando || ocupado} className={boton}>
          <RefreshCw size={16} className={ocupado ? "animate-spin" : ""} />
          {ocupado ? "Generando…" : desactivado ? "Activar código" : "Generar nuevo código"}
        </button>

        {!desactivado && (
          <button
            type="button"
            onClick={onDesactivar}
            disabled={cargando || ocupado}
            className={`${boton} text-red-700`}
          >
            <Ban size={16} />
            Desactivar
          </button>
        )}
      </div>

      {errorCopia && <p className="mt-2 text-sm text-red-700">{errorCopia}</p>}
    </div>
  );
}

// Tarjeta del panel de la institución: un código para alumnos y otro para profesores.
// El rol de quien se une lo define el código que usa.
export default function CodigoInvitacion({ institucionId }) {
  const [codigos, setCodigos] = useState({ alumno: null, profesor: null });
  const [cargando, setCargando] = useState(true);
  const [ocupado, setOcupado] = useState(null); // rol que se está generando o desactivando
  const [error, setError] = useState("");

  useEffect(() => {
    let activo = true;
    setCargando(true);

    (async () => {
      try {
        // La primera vez el servidor crea los dos códigos; después solo los devuelve.
        // Es seguro llamarla dos veces (doble montaje de React): no crea repetidos.
        const actuales = await obtenerCodigosInstitucion();
        if (activo) setCodigos(actuales);
      } catch (e) {
        console.error(e);
        if (activo) setError("No se pudieron cargar los códigos de invitación.");
      } finally {
        if (activo) setCargando(false);
      }
    })();

    return () => {
      activo = false;
    };
  }, [institucionId]);

  const generar = async (rol) => {
    if (codigos[rol]) {
      const ok = window.confirm(
        "Se creará un código nuevo y el actual dejará de funcionar. " +
          "Quienes ya se unieron seguirán en la institución. ¿Continuar?",
      );
      if (!ok) return;
    }
    try {
      setOcupado(rol);
      setError("");
      const { codigo } = await generarCodigoInstitucion(rol);
      setCodigos((c) => ({ ...c, [rol]: codigo }));
    } catch (e) {
      console.error(e);
      setError(e.message || "No se pudo generar un código nuevo.");
    } finally {
      setOcupado(null);
    }
  };

  const desactivar = async (rol) => {
    const ok = window.confirm(
      "Nadie más va a poder unirse con este código hasta que generes uno nuevo. " +
        "Quienes ya se unieron seguirán en la institución. ¿Desactivarlo?",
    );
    if (!ok) return;
    try {
      setOcupado(rol);
      setError("");
      await desactivarCodigoInstitucion(rol);
      setCodigos((c) => ({ ...c, [rol]: null }));
    } catch (e) {
      console.error(e);
      setError(e.message || "No se pudo desactivar el código.");
    } finally {
      setOcupado(null);
    }
  };

  return (
    <section className="mx-auto max-w-7xl px-2 pt-2 sm:px-6 sm:pt-6">
      <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm sm:p-5">
        <h2 className="text-lg font-semibold text-gray-900">Códigos de invitación</h2>
        <p className="mt-1 text-sm text-gray-500">
          Cada código suma a la persona con su rol: alumnos con el de alumnos y profesores con el
          de profesores.
        </p>

        {error && (
          <div className="mt-3 rounded-lg bg-red-100 p-3 text-sm text-red-700">{error}</div>
        )}

        <div className="mt-5 space-y-4">
          {ROLES.map(({ rol, titulo, ayuda }) => (
            <FilaCodigo
              key={rol}
              titulo={titulo}
              ayuda={ayuda}
              codigo={codigos[rol]}
              cargando={cargando}
              ocupado={ocupado === rol}
              onGenerar={() => generar(rol)}
              onDesactivar={() => desactivar(rol)}
            />
          ))}
        </div>
      </div>
    </section>
  );
}