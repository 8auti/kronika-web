import { GraduationCap, User } from "lucide-react";

import { ROL_PROFESOR, ROL_ALUMNO } from "../services/usuariosService";

const OPCIONES = [
  {
    rol: ROL_PROFESOR,
    titulo: "Soy profesor",
    descripcion: "Creá aulas, armá cursos y seguí el progreso de tus alumnos.",
    icono: GraduationCap,
  },
  {
    rol: ROL_ALUMNO,
    titulo: "Soy alumno",
    descripcion: "Sumate a las aulas de tu escuela o profesor.",
    icono: User,
  },
];

/**
 * Opciones de registro para los roles que no son "usuario".
 * Se muestra debajo del formulario principal de Registro y devuelve
 * el rol elegido con onElegir(rol).
 */
export default function SelectorTipoCuenta({ onElegir, disabled = false }) {
  return (
    <div className="mt-6 border-t border-gray-200 pt-6">
      <p className="mb-3 text-sm font-medium text-gray-700">
        ¿Te registrás de otra forma?
      </p>

      <div className="flex flex-col gap-3">
        {OPCIONES.map(({ rol, titulo, descripcion, icono: Icono }) => (
          <button
            key={rol}
            type="button"
            onClick={() => onElegir(rol)}
            disabled={disabled}
            className="flex items-center gap-4 rounded-lg border border-gray-300 p-4 text-left transition hover:border-indigo-500 hover:bg-indigo-50 focus:border-indigo-500 focus:outline-none disabled:opacity-50"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-indigo-600">
              <Icono className="h-5 w-5" aria-hidden="true" />
            </span>

            <span>
              <span className="block font-semibold text-gray-900">
                {titulo}
              </span>

              <span className="block text-sm text-gray-600">
                {descripcion}
              </span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}