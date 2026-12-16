import { useEffect, useState } from "react";

import { useAuth } from "../../auth/useAuth";
import { unirseInstitucion } from "../../services/institucionService";

// Modal para ingresar el código de una institución (profesor, desde la web).
// El rol no se elige: la Function usa el de la cuenta.
const FORMATO_CODIGO = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/;

export default function UnirseInstitucion({ onCerrar }) {
  const { recargarPerfil } = useAuth();

  const [codigo, setCodigo] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");
  const [resultado, setResultado] = useState(null);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && !enviando && onCerrar();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enviando, onCerrar]);

  const enviar = async (e) => {
    e.preventDefault();
    const limpio = codigo.trim().toUpperCase();
    if (!FORMATO_CODIGO.test(limpio)) {
      setError("El código tiene 6 caracteres (letras y números, sin 0, O, 1, I ni L).");
      return;
    }

    try {
      setEnviando(true);
      setError("");
      const res = await unirseInstitucion(limpio);
      setResultado(res);
      // Refresca el perfil para que figure la institución (y se oculte el botón)
      await recargarPerfil();
    } catch (err) {
      console.error(err);
      setError(err.message || "No se pudo unir a la institución.");
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={() => !enviando && onCerrar()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="titulo-unirse-institucion"
        className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2
          id="titulo-unirse-institucion"
          className="text-xl font-semibold text-gray-900"
        >
          Unirme a una institución
        </h2>

        {resultado ? (
          <>
            <p className="mt-3 text-gray-700">
              Te uniste a{" "}
              <strong>{resultado.nombre || "la institución"}</strong>.
            </p>
            <button
              type="button"
              onClick={onCerrar}
              className="mt-5 w-full rounded-lg bg-blue-600 px-4 py-2 font-medium text-white hover:bg-blue-700"
            >
              Listo
            </button>
          </>
        ) : (
          <form onSubmit={enviar}>
            <p className="mt-1 text-sm text-gray-500">
              Pedile el código de 6 caracteres a tu institución.
            </p>

            {error && (
              <div className="mt-3 rounded-lg bg-red-100 p-3 text-sm text-red-700">
                {error}
              </div>
            )}

            <input
              type="text"
              value={codigo}
              onChange={(e) => setCodigo(e.target.value.toUpperCase())}
              maxLength={6}
              autoFocus
              autoComplete="off"
              spellCheck={false}
              placeholder="CÓDIGO"
              className="mt-4 w-full rounded-lg border border-gray-300 px-3 py-2 text-center font-mono text-xl tracking-widest"
            />

            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={onCerrar}
                disabled={enviando}
                className="flex-1 rounded-lg border border-gray-300 px-4 py-2 font-medium hover:bg-gray-50 disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={enviando || codigo.trim().length !== 6}
                className="flex-1 rounded-lg bg-blue-600 px-4 py-2 font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {enviando ? "Uniéndome…" : "Unirme"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
