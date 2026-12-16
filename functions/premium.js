// Cloud Functions de Premium en MODO DEMOSTRACIÓN (sin cobro real). Agregar al index.js de /functions.
// Despliegue: firebase deploy --only functions:activarPremiumDemo,functions:cancelarPremiumDemo,functions:vencerPremium
//
// Para activar la demo, crear en Firestore (consola) el documento  config/premium  con el campo  demo: true.
// Con demo en false (o sin el documento) estas funciones responden "modo demostración desactivado".
// Cuando haya cobro real con Google Play, la compra se valida en el servidor y esto se apaga.
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const admin = require("firebase-admin");
if (!admin.apps.length) admin.initializeApp();

const REGION = "southamerica-east1";
const DIAS = { mensual: 30, anual: 365 };
const DIA_MS = 24 * 3600 * 1000;

async function exigirDemoActivo(db) {
  const cfg = await db.collection("config").doc("premium").get();
  if (!cfg.exists || cfg.get("demo") !== true) {
    throw new HttpsError("failed-precondition", "El modo demostración de Premium está desactivado.");
  }
}

async function perfilDelUsuario(db, uid) {
  const ref = db.collection("users").doc(uid);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError("not-found", "No se encontró tu perfil.");
  if (snap.get("rol") !== "usuario") {
    throw new HttpsError("failed-precondition", "Esta cuenta no necesita Premium.");
  }
  return { ref, snap };
}

exports.activarPremiumDemo = onCall({ region: REGION }, async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Iniciá sesión.");
  const plan = request.data && request.data.plan;
  if (!DIAS[plan]) throw new HttpsError("invalid-argument", "Plan inválido.");

  const db = admin.firestore();
  await exigirDemoActivo(db);
  const { ref } = await perfilDelUsuario(db, request.auth.uid);

  const hasta = admin.firestore.Timestamp.fromMillis(Date.now() + DIAS[plan] * DIA_MS);
  await ref.update({
    plan: "premium",
    premium_plan: plan,
    premium_hasta: hasta,
    premium_renueva: true,
    premium_origen: "demo",
  });
  return { ok: true };
});

// Deja de renovar: conserva Premium hasta que termina el período (lo baja vencerPremium)
exports.cancelarPremiumDemo = onCall({ region: REGION }, async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Iniciá sesión.");
  const db = admin.firestore();
  await exigirDemoActivo(db);
  const { ref, snap } = await perfilDelUsuario(db, request.auth.uid);
  if (snap.get("plan") !== "premium") throw new HttpsError("failed-precondition", "No tenés Premium.");
  await ref.update({ premium_renueva: false });
  return { ok: true };
});

// Todos los días: quien venció y no renueva vuelve al plan gratis; quien renueva suma otro período.
exports.vencerPremium = onSchedule(
  { schedule: "every day 03:00", timeZone: "America/Argentina/Buenos_Aires", region: REGION },
  async () => {
    const db = admin.firestore();
    const ahora = admin.firestore.Timestamp.now();
    // Un solo campo con desigualdad: no necesita índice compuesto
    const vencidos = await db.collection("users").where("premium_hasta", "<=", ahora).get();
    for (const doc of vencidos.docs) {
      if (doc.get("plan") !== "premium") continue;
      if (doc.get("premium_renueva") !== false) {
        const dias = DIAS[doc.get("premium_plan")] || 30;
        const base = doc.get("premium_hasta").toMillis();
        await doc.ref.update({ premium_hasta: admin.firestore.Timestamp.fromMillis(base + dias * DIA_MS) });
      } else {
        await doc.ref.update({
          plan: "gratis",
          premium_plan: admin.firestore.FieldValue.delete(),
          premium_hasta: admin.firestore.FieldValue.delete(),
          premium_renueva: admin.firestore.FieldValue.delete(),
          premium_origen: admin.firestore.FieldValue.delete(),
        });
      }
    }
  }
);