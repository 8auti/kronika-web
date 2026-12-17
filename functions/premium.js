// Cloud Functions de Premium en MODO DEMOSTRACIÓN (sin cobro real).
// Despliegue: firebase deploy --only functions:activarPremiumDemo,functions:cancelarPremiumDemo,functions:vencerPremium
//
// Para activar la demo, crear en Firestore (consola) el documento  config/premium  con el campo  demo: true.
// Con demo en false (o sin el documento) estas funciones responden "modo demostración desactivado".
// Cuando haya cobro real con Google Play, la compra se valida en el servidor y esto se apaga.
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { FieldValue, Timestamp } = require("firebase-admin/firestore");

const { db } = require("./admin");
const { ZONA, PLAN_ILIMITADO } = require("./config");

const DIAS = { mensual: 30, anual: 365 };
const DIA_MS = 24 * 3600 * 1000;

async function exigirDemoActivo() {
  const cfg = await db.collection("config").doc("premium").get();
  if (!cfg.exists || cfg.get("demo") !== true) {
    throw new HttpsError("failed-precondition", "El modo demostración de Premium está desactivado.");
  }
}

async function perfilDelUsuario(uid) {
  const ref = db.collection("users").doc(uid);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError("not-found", "No se encontró tu perfil.");
  if (snap.get("rol") !== "usuario") {
    throw new HttpsError("failed-precondition", "Esta cuenta no necesita Premium.");
  }
  return { ref, snap };
}

exports.activarPremiumDemo = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Iniciá sesión.");
  const plan = request.data && request.data.plan;
  if (!DIAS[plan]) throw new HttpsError("invalid-argument", "Plan inválido.");

  await exigirDemoActivo();
  const { ref } = await perfilDelUsuario(request.auth.uid);

  await ref.update({
    plan: PLAN_ILIMITADO,
    premium_plan: plan,
    premium_hasta: Timestamp.fromMillis(Date.now() + DIAS[plan] * DIA_MS),
    premium_renueva: true,
    premium_origen: "demo",
  });
  return { ok: true };
});

// Deja de renovar: conserva Premium hasta que termina el período (lo baja vencerPremium)
exports.cancelarPremiumDemo = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Iniciá sesión.");
  await exigirDemoActivo();
  const { ref, snap } = await perfilDelUsuario(request.auth.uid);
  if (snap.get("plan") !== PLAN_ILIMITADO) throw new HttpsError("failed-precondition", "No tenés Premium.");
  await ref.update({ premium_renueva: false });
  return { ok: true };
});

// Todos los días: quien venció y no renueva vuelve al plan gratis; quien renueva suma otro período.
exports.vencerPremium = onSchedule({ schedule: "every day 03:00", timeZone: ZONA }, async () => {
  const ahora = Timestamp.now();
  // Un solo campo con desigualdad: no necesita índice compuesto
  const vencidos = await db.collection("users").where("premium_hasta", "<=", ahora).get();
  for (const doc of vencidos.docs) {
    if (doc.get("plan") !== PLAN_ILIMITADO) continue;
    if (doc.get("premium_renueva") !== false) {
      const dias = DIAS[doc.get("premium_plan")] || 30;
      const base = doc.get("premium_hasta").toMillis();
      await doc.ref.update({ premium_hasta: Timestamp.fromMillis(base + dias * DIA_MS) });
    } else {
      await doc.ref.update({
        plan: "gratis",
        premium_plan: FieldValue.delete(),
        premium_hasta: FieldValue.delete(),
        premium_renueva: FieldValue.delete(),
        premium_origen: FieldValue.delete(),
      });
    }
  }
});
