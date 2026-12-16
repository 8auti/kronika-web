import { useEffect, useState } from "react";

import { useAuth } from "../../auth/useAuth";
import {
  abandonarInstitucion,
  obtenerMiInstitucion,
} from "../../services/institucionService";

// Chip con el nombre de la institución. Al hacer clic abre una confirmación para abandonarla.
export default function InstitucionActual({ className = "" }) {
  const { usuario, recargarPerfil } = useAuth();
  const institucionId = usuario?.institucionId;

  const [nombre, setNombre] = useState("");
  const [abierto, setAbierto] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!institucionId) {
      setNombre("");
      return;
    }
    if (usuario?.institucionNombre) {
      setNombre(usuario.institucionNombre);
      return;
    }
    let vigente = true;
    obtenerMiInstitucion()
      .then((r) => vigente && setNombre(r.nombre || "Mi institución"))
      .catch((err) => {
        console.error("obtenerMiInstitucion:", err);
        if (vigente) setNombre("Mi institución");
      });
    return () => {
      vigente = false;
    };
  }, [institucionId, usuario?.institucionNombre]);
  
  useEffect(() => {
    if (!abierto) return;
    const onKey = (e) => e.key === "Escape" && !enviando && setAbierto(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [abierto, enviando]);

  if (!institucionId) return null;

  const cerrar = () => {
    if (enviando) return;
    setAbierto(false);
    setError("");
  };

  const confirmar = async () => {
    try {
      setEnviando(true);
      setError("");
      await abandonarInstitucion();
      await recargarPerfil(); // sin institucionId el chip desaparece solo
      setAbierto(false);
    } catch (err) {
      console.error(err);
      setError(err.message || "No se pudo abandonar la institución.");
    } finally {
      setEnviando(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        title="Tu institución"
        className={`max-w-[12rem] truncate rounded-full bg-emerald-100 px-3 py-1 text-sm font-medium text-emerald-800 transition hover:bg-emerald-200 ${className}`}
      >
        🏫 {nombre || "…"}
      </button>

      {abierto && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={cerrar}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="titulo-abandonar-institucion"
            className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2
              id="titulo-abandonar-institucion"
              className="text-xl font-semibold text-gray-900"
            >
              {nombre}
            </h2>
            <p className="mt-2 text-sm text-gray-600">
              Estás unido a esta institución. Si la abandonás, dejás de formar parte
              de ella y para volver vas a necesitar un código nuevo.
              {usuario?.rol === "alumno" &&
                " Tu cuenta pasará a ser individual y te sacaremos de las aulas en las que estás inscripto."}
            </p>

            {error && (
              <div className="mt-3 rounded-lg bg-red-100 p-3 text-sm text-red-700">
                {error}
              </div>
            )}

            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={cerrar}
                disabled={enviando}
                className="flex-1 rounded-lg border border-gray-300 px-4 py-2 font-medium hover:bg-gray-50 disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={confirmar}
                disabled={enviando}
                className="flex-1 rounded-lg bg-red-600 px-4 py-2 font-medium text-white hover:bg-red-700 disabled:opacity-50"
              >
                {enviando ? "Saliendo…" : "Abandonar institución"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}