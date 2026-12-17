// Reemplaza tu PLANES y tu función Planes.
// Usa tus componentes Titulo, Reveal y Check, y tus clases de Tailwind (azul, azul-claro, font-display).
// Nuevo: el ícono X. Si Check viene de lucide-react, importalo de ahí:
//   import { Check, X } from "lucide-react";


export const PLANES = [
  {
    id: "profesor",
    publico: "profesor",
    nombre: "Profesor",
    descripcion: "Uso individual del docente",
    porAlumno: "ARS 100",
    cupo: "con tus 100 alumnos",
    anual: { porAlumno: "ARS 75", descuento: "−25%" },
    resumen: ["Aulas ilimitadas", "Hasta 100 alumnos en total", "Cursos oficiales y contenido propio", "Las aulas y los datos son tuyos"],
    cta: "Elegir Profesor",
  },
  {
    id: "escuela",
    publico: "institucion",
    nombre: "Escuela",
    descripcion: "Para toda la escuela",
    porAlumno: "ARS 825",
    cupo: "con el cupo completo de 400 alumnos",
    pago: "10 cuotas, de marzo a diciembre",
    resumen: ["Hasta 20 profesores y 400 alumnos", "La escuela es dueña de los datos", "Reportes para la dirección y factura"],
    cta: "Elegir Escuela",
  },
  {
    id: "colegio",
    publico: "institucion",
    nombre: "Colegio",
    descripcion: "Para instituciones grandes",
    porAlumno: "ARS 825",
    cupo: "con el cupo completo de 800 alumnos",
    pago: "10 cuotas, de marzo a diciembre",
    destacado: true,
    resumen: ["Profesores ilimitados, hasta 800 alumnos", "El colegio es dueño de los datos", "Reportes para la dirección y factura"],
    cta: "Elegir Colegio",
  },
  {
    id: "red",
    publico: "institucion",
    nombre: "Red",
    descripcion: "Para varias instituciones",
    porAlumno: null,
    cupo: "según la cantidad de instituciones",
    resumen: ["Varias instituciones en una cuenta", "Todo lo del plan Colegio"],
    cta: "Contactanos",
  },
];