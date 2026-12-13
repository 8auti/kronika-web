# Kronika — Panel web

Panel de administración y herramientas de gestión de **Kronika**, una aplicación para aprender historia y mitología con mecánicas de juego (rachas, ligas, coleccionables, jefes históricos). Este repositorio contiene la parte **web**; la app Android (Kotlin + Jetpack Compose) y las Cloud Functions viven en repositorios aparte.

Proyecto de Trabajo Final de Carrera — Escuela Da Vinci, Analista de Sistemas.

## Qué hace el panel

| Rol | Qué puede hacer |
| --- | --- |
| **Administrador** | Métricas de uso con filtros por fecha, curso o institución; gestión de instituciones, profesores y usuarios (activar/suspender); configuración de ligas, logros y parámetros del juego; reportes de uso. |
| **Editor** | Crear y editar cursos, unidades y nodos oficiales (lectura, trivia, ordenar, emparejar y jefe); gestionar el catálogo de coleccionables; importar unidades y nodos por JSON. |
| **Institución** | Generar y desactivar códigos de registro para profesores y alumnos (con vencimiento y máximo de usos opcionales); consultar los cupos del plan contratado. |
| **Profesor** | Crear y gestionar aulas; generar y regenerar el código de invitación; abrir o cerrar inscripciones; asignar cursos de Kronika o crear contenido propio; ver el progreso individual y grupal, el ranking del aula y reportes exportables; foro de consultas del aula. |

Los usuarios con rol **usuario** y **alumno** no tienen acceso al panel: usan la app móvil.

## Stack

| Tecnología | Uso |
| --- | --- |
| **React 19** | Interfaz |
| **Vite 8** (con `@vitejs/plugin-react`) | Servidor de desarrollo y build |
| **Tailwind CSS 4** (con `@tailwindcss/vite`) | Estilos |
| **React Router 7** (`react-router-dom`) | Navegación entre pantallas |
| **Recharts** | Gráficos de métricas y reportes |
| **Lucide React** | Íconos |
| **Firebase 12** | Authentication, Firestore, Storage y llamadas a Cloud Functions |
| **oxlint** | Análisis estático del código |

Las **Cloud Functions** (Node.js) resuelven la lógica sensible y viven en otro repositorio; el panel las consume pero no las contiene.

## Requisitos previos

- Node.js LTS y npm. Vite 8 exige una versión reciente de Node: verificá el mínimo en la [documentación de Vite](https://vite.dev/guide/) y completá acá la versión que usa el equipo.
- Acceso al proyecto de Firebase de Kronika (o un proyecto propio, ver [Entorno local](#entorno-local))
- Firebase CLI, solo si vas a usar el emulador o desplegar: `npm install -g firebase-tools`

## Instalación

```bash
git clone <URL-del-repositorio>
cd <carpeta-del-repositorio>
npm install
cp .env.example .env     # completar con los datos de tu proyecto de Firebase
npm run dev
```

La app queda disponible en `http://localhost:5173` (puerto por defecto de Vite).

### Variables de entorno

Vite solo expone las variables que empiezan con `VITE_`. Los nombres de abajo son los habituales de la configuración web de Firebase; ajustalos si el código usa otros.

```env
VITE_FIREBASE_API_KEY=
VITE_FIREBASE_AUTH_DOMAIN=
VITE_FIREBASE_PROJECT_ID=
VITE_FIREBASE_STORAGE_BUCKET=
VITE_FIREBASE_MESSAGING_SENDER_ID=
VITE_FIREBASE_APP_ID=
```

No subas el archivo `.env` al repositorio.

## Scripts

| Comando | Descripción |
| --- | --- |
| `npm run dev` | Servidor de desarrollo con recarga en caliente |
| `npm run build` | Compila para producción en `dist/` |
| `npm run preview` | Sirve localmente el build de producción |
| `npm run lint` | Revisa el código con oxlint |

El proyecto no define un script de pruebas automatizadas.

## Estructura del proyecto

src/
  auth/          autenticación y control de acceso por rol
  components/    componentes reutilizables
  config/        configuración de la aplicación
  data/          datos y constantes de la aplicación
  pages/         pantallas por módulo (cursos, aulas, usuarios, métricas…)
  services/      acceso a Firestore, Storage y Cloud Functions
  utils/         validaciones y funciones de apoyo
  App.jsx        rutas y estructura principal
  firebase.js    inicialización de Firebase
  index.css      estilos globales (Tailwind)
  main.jsx       punto de entrada

## Entorno local

Para no trabajar sobre datos reales, usá el emulador de Firebase:

```bash
firebase emulators:start
```

Con el emulador podés probar Authentication, Firestore y las Cloud Functions, y correr las pruebas de reglas de seguridad. Si el código no apunta al emulador en modo desarrollo, hay que conectarlo (`connectAuthEmulator`, `connectFirestoreEmulator`, `connectFunctionsEmulator`).

Las cuentas de prueba (administrador, editor, institución y profesor) se entregan por separado. No las incluyas en este repositorio.

## Modelo de datos (resumen)

Colecciones principales de Firestore con las que trabaja el panel:

- `users`: cuentas con rol (`usuario`, `alumno`, `profesor`, `institucion`, `editor`, `admin`) y estado (`activo` o `suspendido`)
- `cursos` y su subcolección `nodos`: contenido oficial y de aula; los nodos pueden ser de tipo lectura, trivia, ordenar, emparejar o jefe
- `aulas`, `inscripcion_aula` y `mensajes`: aulas, inscripciones y foro
- `coleccionables`, `logros` y `ligas`: catálogos de gamificación
- `config_juego`: parámetros del juego (por ejemplo, horas de regeneración de vidas)
- `progreso`: subcolección de cada usuario, con el avance por curso

El detalle está en el esquema de Firebase de la documentación del proyecto.

## Seguridad

- Las contraseñas las gestiona Firebase Authentication; el panel no guarda contraseñas ni datos de tarjeta.
- El acceso a cada pantalla y a cada colección depende del rol, y se hace cumplir con **Firestore Security Rules**. Ocultar un botón en la interfaz no reemplaza una regla.
- La corrección de respuestas, el XP, las vidas, las rachas, los puntos de liga, los logros, los coleccionables y el cierre semanal de ligas los resuelve el servidor (Cloud Functions). El panel no debe escribir esos datos.
- La creación de usuarios y el canje de códigos pasan por Cloud Functions.
- Todo el tráfico va por HTTPS (TLS 1.2 o superior).

## Requisitos que afectan al desarrollo web

- **RNF-22:** soportar al menos 100 administradores y profesores conectados a la vez, con respuesta menor a 2 segundos en el 95% de las acciones.
- **RNF-23:** usable sin desplazamiento horizontal entre 768 y 2560 píxeles de ancho.
- **RNF-19:** comentar los módulos para que quien llegue nuevo pueda correr el proyecto en menos de un día con este README.

## Pruebas

Los casos de prueba funcionales del panel están en `Casos de prueba Kronika_.xlsx` (hoja **Web**) dentro de la documentación del proyecto. El panel no tiene pruebas automatizadas propias: las verificaciones se hacen manualmente con esos casos. Antes de entregar, corré `npm run lint` y `npm run build` para detectar errores.

## Despliegue

1. Generar el build: `npm run build`
2. Publicar el contenido de `dist/` en el hosting elegido (por ejemplo Firebase Hosting: `firebase deploy --only hosting`)
3. Verificar que las variables de entorno apunten al proyecto de Firebase correcto

## Documentación relacionada

Requisitos del sistema, propuesta de proyecto, análisis de viabilidad, diagramas, esquema de Firebase, casos de prueba y manual de usuario del panel.

## Equipo

- Bautista Silva — app móvil
- Manuel Figna — Cloud Functions y base de datos
- Franco Yañuk — panel web