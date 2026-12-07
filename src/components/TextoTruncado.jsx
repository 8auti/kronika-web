import { useState } from "react";

import { truncar } from "../utils/texto";

export default function TextoTruncado({
  texto,
  limite = 120,
  className = "",
}) {
  const [expandido, setExpandido] = useState(false);

  if (!texto) return null;

  const limpio = String(texto).trim();
  const hayCorte = limpio.length > limite;

  return (
    <div className={className}>
      <p>{expandido || !hayCorte ? limpio : truncar(limpio, limite)}</p>
      {hayCorte && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setExpandido((v) => !v);
          }}
          className="mt-1 text-sm font-medium text-indigo-600 hover:text-indigo-800 hover:underline"
        >
          {expandido ? "Ver menos" : "Ver texto completo"}
        </button>
      )}
    </div>
  );
}
