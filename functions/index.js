// Punto de entrada de Cloud Functions: solo junta las funciones de cada archivo.
// admin.js va primero: inicializa Firebase y define la región antes que todo lo demás.
require("./admin");

const vidas = require("./vidas");
const nodos = require("./nodos");
const aulas = require("./aulas");
const instituciones = require("./instituciones");
const mantenimiento = require("./mantenimiento");

// Vidas
exports.sincronizarVidas = vidas.sincronizarVidas;
exports.registrarFallo = vidas.registrarFallo;

// Nodos
exports.completarNodo = nodos.completarNodo;

// Aulas
exports.unirseAula = aulas.unirseAula;

// Instituciones
exports.unirseInstitucion = instituciones.unirseInstitucion;
exports.obtenerCodigosInstitucion = instituciones.obtenerCodigosInstitucion;
exports.generarCodigoInstitucion = instituciones.generarCodigoInstitucion;
exports.desactivarCodigoInstitucion = instituciones.desactivarCodigoInstitucion;
exports.obtenerMiInstitucion = instituciones.obtenerMiInstitucion;
exports.abandonarInstitucion = instituciones.abandonarInstitucion;

// Mantenimiento de nodos (triggers de Firestore)
exports.mantenerNodos = mantenimiento.mantenerNodos;
exports.mantenerUnidades = mantenimiento.mantenerUnidades;

// Otros archivos
Object.assign(exports, require("./eliminarCuenta"));
Object.assign(exports, require("./premium"));
Object.assign(exports, require("./ranking"));
