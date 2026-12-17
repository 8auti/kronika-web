import { Check } from "lucide-react";

export function TarjetaPlan({ plan }) {
  return (
    <div
      className={`relative flex h-full flex-col rounded-xl bg-white p-6 shadow-sm ${
        plan.destacado ? "border-2 border-azul" : "border border-gray-200"
      }`}
    >
      {plan.destacado && (
        <span className="absolute -top-3 left-4 rounded-full bg-azul px-3 py-0.5 text-xs font-bold text-white">
          Recomendado
        </span>
      )}
 
      <h3 className="font-display text-lg font-bold text-gray-900">{plan.nombre}</h3>
      <p className="text-sm text-gray-500">{plan.descripcion}</p>
 
      {/* Precio grande: por alumno al mes */}
      {plan.porAlumno ? (
        <>
          <p className="mt-5 flex flex-wrap items-baseline gap-x-1.5">
            <span className="whitespace-nowrap font-display text-3xl font-bold text-gray-900 xl:text-4xl">
              {plan.porAlumno}
            </span>
            <span className="text-sm text-gray-500">por alumno al mes</span>
          </p>
          <p className="mt-1 text-xs text-gray-500">{plan.cupo}</p>
        </>
      ) : (
        <>
          <p className="mt-5 font-display text-3xl font-bold text-gray-900 xl:text-4xl">A medida</p>
          <p className="mt-1 text-xs text-gray-500">{plan.cupo}</p>
        </>
      )}
 
      {plan.anual && (
        <p className="mt-3 text-sm text-gray-600">
          o {plan.anual.porAlumno} con el plan anual{" "}
          <span className="ml-1 inline-block whitespace-nowrap rounded-full bg-azul-claro px-2 py-0.5 text-xs font-bold text-azul">
            {plan.anual.descuento}
          </span>
        </p>
      )}
      {plan.pago && <p className="mt-3 text-sm text-gray-600">{plan.pago}</p>}
 
      <ul className="mb-6 mt-5 divide-y divide-gray-100 border-t border-gray-100">
        {plan.resumen.map((texto) => (
          <li key={texto} className="flex items-start gap-3 py-2 text-sm text-gray-600">
            <Check className="mt-0.5 size-4 shrink-0 text-azul" aria-hidden="true" />
            {texto}
          </li>
        ))}
      </ul>
 
      <button
        type="button"
        className={`mt-auto w-full rounded-md border px-4 py-2.5 text-sm font-semibold transition-colors ${
          plan.destacado
            ? "border-gray-900 bg-gray-900 text-white hover:bg-gray-800"
            : "border-gray-200 bg-white text-gray-900 hover:bg-gray-50"
        }`}
      >
        {plan.cta}
      </button>
    </div>
  );
}