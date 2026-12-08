// Capa de datos compartidos. Firestore guarda planes y recuerdos; las FOTOS
// viven en Supabase Storage (js/fotos.js) porque su capa gratuita no exige
// tarjeta — este archivo solo guarda las URLs que ese módulo le devuelve.
// Si algún día cambiáis de backend de datos, es aquí donde hay que tocar.
//
// Modelo de datos (colecciones de Firestore):
//
//   planes/{id}
//     titulo        string   (obligatorio)
//     nota          string   ("" si vacío)
//     categoria     string|null   ver CATEGORIAS en config.js
//     fechaObjetivo string|null   "YYYY-MM-DD"
//     fotoRef       string|null   URL de la foto en Supabase (ver fotos.js)
//     estado        "pendiente" | "hecho"
//     creadoPor     "ander" | "pareja"
//     completadoPor "ander" | "pareja" | null
//     recuerdoId    string|null   recuerdo asociado al completarlo
//     creadoEn      Timestamp (servidor)
//     completadoEn  Timestamp|null
//
//   recuerdos/{id}
//     planId     string|null   plan de origen
//     titulo     string
//     nota       string
//     fotos      string[]      URLs de las fotos en Supabase (ver fotos.js)
//     ubicacion  { texto: string, lat: number|null, lng: number|null } | null
//     creadoPor  "ander" | "pareja"
//     creadoEn   Timestamp (servidor)
//     reacciones { [personaId]: true }   quién le ha dado ❤️ (opcional)
//
// Fotos (bucket "fotos" de Supabase):
//   planes/{planId}/ref_{ts}.jpg
//   recuerdos/{recuerdoId}/{ts}_{i}.jpg

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  terminate,
  clearIndexedDbPersistence,
  collection,
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";
import {
  initializeAuth,
  indexedDBLocalPersistence,
  browserLocalPersistence,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import { firebaseConfig, supabaseConfig } from "./config.js";
import { subirImagen, borrarImagen, borrarCarpeta, cliente, firmarFotos, crudo, olvidarFirmas, urlMini, faltaMini, fabricarMinis } from "./fotos.js";

const app = initializeApp(firebaseConfig);
// Planes y recuerdos guardados también en el móvil (IndexedDB): la app abre
// al instante con lo último que vio y funciona sin red; lo que hagáis sin
// conexión se sube solo al volver. Si el navegador no lo permite (modo
// privado muy estricto), se sigue como antes, solo en memoria.
let db;
try {
  db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
} catch (e) {
  console.warn("Firestore sin caché local", e);
  db = getFirestore(app);
}
// initializeAuth en vez de getAuth: sin el código de las ventanas de
// "Entrar con Google" (aquí solo hay correo y contraseña), que pesa y en la
// app de la pantalla de inicio del iPhone no hace falta.
const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });

function sinPlaceholders(obj) {
  return !Object.values(obj).some((v) => String(v).startsWith("PEGA_AQUI"));
}

export function firebaseListo() {
  return sinPlaceholders(firebaseConfig);
}
export function supabaseListo() {
  return sinPlaceholders(supabaseConfig);
}
export function isConfigured() {
  return firebaseListo() && supabaseListo();
}

// ---- Sesión ---------------------------------------------------------------
// Una sola cuenta (correo + contraseña) por persona, creada a mano en
// Firebase Y en Supabase con los mismos datos (ver README.md). Al entrar se
// abre sesión en los dos a la vez: Firestore solo deja leer y escribir a
// vuestras cuentas, y el bucket de fotos solo a quien tiene sesión (el
// registro de cuentas nuevas está cerrado). Se entra una vez por móvil.

export function haySesion() {
  return new Promise((ok) => {
    const off = onAuthStateChanged(auth, async (usuario) => {
      off();
      if (!usuario) return ok(false);
      try {
        const { data, error } = await cliente().auth.getSession();
        // sin red no puede renovar la sesión de Supabase, pero sigue ahí
        ok(!!data.session || (!!error && Object.keys(localStorage).some((k) => /^sb-.+-auth-token$/.test(k))));
      } catch (_) {
        ok(false);
      }
    });
  });
}

export async function entrar(correo, clave) {
  correo = correo.trim().toLowerCase();
  const [fb, sb] = await Promise.allSettled([
    signInWithEmailAndPassword(auth, correo, clave),
    cliente().auth.signInWithPassword({ email: correo, password: clave }),
  ]);
  const errFb = fb.status === "rejected" ? fb.reason : null;
  const errSb = sb.status === "rejected" ? sb.reason : sb.value.error;
  if (!errFb && !errSb) return;
  await salir();
  const sinRed = (e) => e && (e.code === "auth/network-request-failed" || /fetch|network/i.test(e.message || ""));
  if (sinRed(errFb) || sinRed(errSb)) throw new Error("No hay conexión. Prueba otra vez en un momento.");
  if (errFb?.code === "auth/too-many-requests") throw new Error("Demasiados intentos. Espera un poco y vuelve a probar.");
  if (errFb && errSb) throw new Error("Correo o contraseña incorrectos.");
  // solo ha fallado uno: la cuenta está creada en un sitio y no en el otro
  console.error("Entrar:", errFb || errSb);
  throw new Error(`Esta cuenta no está bien creada en ${errFb ? "Firebase" : "Supabase"} (tiene que tener el mismo correo y contraseña en los dos).`);
}

// Cierra la sesión en los dos sitios y borra del móvil lo guardado (datos,
// enlaces y fotos). Después hay que recargar la página.
export async function salir() {
  olvidarFirmas();
  await Promise.allSettled([signOut(auth), cliente().auth.signOut()]);
  try {
    await terminate(db);
    await clearIndexedDbPersistence(db);
  } catch (_) {}
}

// ---- Lectura en vivo -------------------------------------------------------

// Ordenamos en el cliente (por `creadoEn`, más nuevo primero) en vez de con
// orderBy: así un documento recién creado, cuyo serverTimestamp aún no ha
// resuelto, también aparece de inmediato en la lista.
function ordenados(snap) {
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => ms(b.creadoEn) - ms(a.creadoEn));
}
function ms(ts) {
  if (!ts) return Date.now(); // pendiente de servidor → tratar como "ahora mismo"
  return ts.toMillis ? ts.toMillis() : new Date(ts).getTime();
}

// El callback recibe (lista, cambios). `cambios` son los documentos que han
// llegado/cambiado desde la ultima vez — vacio en la primera carga, y sin
// los cambios que acaba de hacer este mismo movil (aun "pendientes" de
// subir). Sirve para los avisos en directo de js/avisos.js.
//
// Antes de entregar la lista se cambian las URLs de las fotos por enlaces
// firmados (el bucket es privado). Va en cola: si llega otra lista mientras
// se firman, espera su turno, para no pisar una nueva con una vieja ni
// perder los avisos de ninguna.
function escuchar(nombre, callback, alFallar) {
  let primera = true;
  let cola = Promise.resolve();
  return onSnapshot(collection(db, nombre), (snap) => {
    const cambios = primera
      ? []
      : snap.docChanges()
          .filter((c) => !c.doc.metadata.hasPendingWrites)
          .map((c) => ({ tipo: c.type, id: c.doc.id, datos: c.doc.data() }));
    // Lo primero suele llegar de la copia del móvil y luego lo del servidor:
    // hasta tener lo del servidor no se avisa de nada (si no, al abrir la
    // app saldría un aviso por cada cosa cambiada desde la última vez).
    if (!snap.metadata.fromCache) primera = false;
    const lista = ordenados(snap);
    cola = cola.then(async () => callback(await conFotosFirmadas(lista), cambios)).catch(console.error);
  }, (err) => {
    console.error(`Firestore (${nombre}):`, err);
    alFallar?.(err);
  });
}

// Además de `fotos` y `fotoRef` (grandes), cada documento sale con
// `minis` y `fotoRefMini`: las miniaturas, o la grande si aún no tiene.
async function conFotosFirmadas(lista) {
  const grandes = lista.flatMap((d) => [...(d.fotos || []), ...(d.fotoRef ? [d.fotoRef] : [])]);
  if (!grandes.length) return lista;
  const firmada = await firmarFotos([...grandes, ...grandes.map(urlMini)]);
  const f = (u) => firmada.get(u) || u;
  const faltan = [];
  const mini = (u) => {
    const m = firmada.get(urlMini(u));
    if (m && m !== urlMini(u)) return m;
    if (faltaMini(u)) faltan.push({ original: u, firmada: f(u) });
    return f(u);
  };
  const res = lista.map((d) => ({
    ...d,
    ...(d.fotos ? { fotos: d.fotos.map(f), minis: d.fotos.map(mini) } : {}),
    ...(d.fotoRef ? { fotoRef: f(d.fotoRef), fotoRefMini: mini(d.fotoRef) } : {}),
  }));
  if (faltan.length) fabricarMinis(faltan);
  return res;
}

export function subscribePlanes(callback, alFallar) {
  return escuchar("planes", callback, alFallar);
}

export function subscribeRecuerdos(callback, alFallar) {
  return escuchar("recuerdos", callback, alFallar);
}

export function subscribeRetos(callback, alFallar) {
  return escuchar("retos", callback, alFallar);
}

// ---- Retos: "La vuelta al mundo en 12 cenas" -----------------------------
//
//   retos/{id}
//     tipo       "paises"
//     titulo     string
//     anio       number          el año del pasaporte (enero a diciembre)
//     meses      { "0".."11": { pais, nombre?, planId, valoraciones?: { [personaId]: 1..5 },
//                               plato?: string, repetir?: "si" | "quiza" | "no" } }
//     creadoPor  "ander" | "pareja"
//     creadoEn   Timestamp
//
// Cada mes con país tiene su plan normal en "planes" (con retoId, retoMes y
// retoPais): sale en la Lista, se completa como siempre y su recuerdo va al
// mapa. El pasaporte solo lo agrupa y le pone el sello.

export async function crearReto({ titulo, anio }, personaId) {
  const ref = await addDoc(collection(db, "retos"), {
    tipo: "paises", titulo, anio, meses: {}, creadoPor: personaId, creadoEn: serverTimestamp(),
  });
  return ref.id;
}

// Pone (o cambia) el país de un mes. Crea su plan, o lo renombra si ya había
// uno pendiente. `plan` = { titulo, nota, fechaObjetivo }
export async function elegirPaisDelMes(reto, mes, entrada, plan, personaId) {
  const actual = reto.meses?.[mes];
  let planId = actual?.planId || null;
  if (planId && plan.existe) {
    await updateDoc(doc(db, "planes", planId), {
      titulo: plan.titulo, nota: plan.nota, retoPais: entrada.pais,
    });
  } else {
    const ref = await addDoc(collection(db, "planes"), {
      titulo: plan.titulo,
      nota: plan.nota,
      categoria: "cita",
      fechaObjetivo: plan.fechaObjetivo,
      fotoRef: null,
      estado: "pendiente",
      creadoPor: personaId,
      completadoPor: null,
      recuerdoId: null,
      creadoEn: serverTimestamp(),
      completadoEn: null,
      retoId: reto.id,
      retoMes: mes,
      retoPais: entrada.pais,
    });
    planId = ref.id;
  }
  await updateDoc(doc(db, "retos", reto.id), {
    [`meses.${mes}`]: { ...(actual || {}), ...entrada, planId },
  });
}

// Valoración, plato estrella o "¿repetiríamos?" de un mes ya sellado
export async function apuntarEnMes(retoId, mes, cambios) {
  const campos = {};
  for (const [k, v] of Object.entries(cambios)) campos[`meses.${mes}.${k}`] = v;
  await updateDoc(doc(db, "retos", retoId), campos);
}

// ---- Planes ---------------------------------------------------------------

export async function crearPlan(datos, personaId) {
  const ref = await addDoc(collection(db, "planes"), {
    titulo: datos.titulo.trim(),
    nota: (datos.nota || "").trim(),
    categoria: datos.categoria || null,
    fechaObjetivo: datos.fechaObjetivo || null,
    fotoRef: null,
    estado: "pendiente",
    creadoPor: personaId,
    completadoPor: null,
    recuerdoId: null,
    creadoEn: serverTimestamp(),
    completadoEn: null,
  });
  if (datos.fotoBlob) {
    const url = await subirImagen(datos.fotoBlob, `planes/${ref.id}/ref_${Date.now()}.jpg`);
    await updateDoc(ref, { fotoRef: url });
  }
  return ref.id;
}

export async function editarPlan(id, datos) {
  const cambios = {
    titulo: datos.titulo.trim(),
    nota: (datos.nota || "").trim(),
    categoria: datos.categoria || null,
    fechaObjetivo: datos.fechaObjetivo || null,
  };
  if (datos.fotoBlob) {
    cambios.fotoRef = await subirImagen(datos.fotoBlob, `planes/${id}/ref_${Date.now()}.jpg`);
  } else if (datos.quitarFoto) {
    cambios.fotoRef = null;
  }
  await updateDoc(doc(db, "planes", id), cambios);
}

export async function marcarPendiente(id) {
  await updateDoc(doc(db, "planes", id), {
    estado: "pendiente",
    completadoPor: null,
    completadoEn: null,
  });
}

export async function borrarPlan(id) {
  await borrarCarpeta(`planes/${id}`);
  await deleteDoc(doc(db, "planes", id));
}

// ---- Completar un plan → crear su recuerdo -------------------------------

// Sube las fotos, crea el doc del recuerdo y marca el plan como hecho.
export async function completarPlan(plan, recuerdo, personaId) {
  const ref = await addDoc(collection(db, "recuerdos"), {
    planId: plan.id,
    titulo: recuerdo.titulo?.trim() || plan.titulo,
    nota: (recuerdo.nota || "").trim(),
    fotos: [],
    ubicacion: recuerdo.ubicacion || null,
    creadoPor: personaId,
    creadoEn: serverTimestamp(),
  });

  const urls = [];
  for (let i = 0; i < (recuerdo.fotosBlobs || []).length; i++) {
    urls.push(await subirImagen(recuerdo.fotosBlobs[i], `recuerdos/${ref.id}/${Date.now()}_${i}.jpg`));
  }
  if (urls.length) await updateDoc(ref, { fotos: urls });

  await updateDoc(doc(db, "planes", plan.id), {
    estado: "hecho",
    completadoPor: personaId,
    completadoEn: serverTimestamp(),
    recuerdoId: ref.id,
  });
  return ref.id;
}

// ---- Recuerdos ----------------------------------------------------------

// Añadir fotos/nota a un recuerdo ya existente.
export async function editarRecuerdo(id, datos, fotosActuales) {
  const cambios = {};
  if (datos.titulo !== undefined) cambios.titulo = datos.titulo.trim();
  if (datos.nota !== undefined) cambios.nota = datos.nota.trim();
  if (datos.ubicacion !== undefined) cambios.ubicacion = datos.ubicacion;

  const nuevas = [];
  for (let i = 0; i < (datos.fotosBlobs || []).length; i++) {
    nuevas.push(await subirImagen(datos.fotosBlobs[i], `recuerdos/${id}/${Date.now()}_${i}.jpg`));
  }
  // las de la app llegan firmadas: se guardan con su URL de siempre
  if (nuevas.length) cambios.fotos = [...(fotosActuales || []).map(crudo), ...nuevas];

  await updateDoc(doc(db, "recuerdos", id), cambios);
}

export async function borrarFotoDeRecuerdo(id, url, fotosActuales) {
  await borrarImagen(url);
  const quitar = crudo(url);
  await updateDoc(doc(db, "recuerdos", id), {
    fotos: (fotosActuales || []).map(crudo).filter((u) => u !== quitar),
  });
}

// Alterna el ❤️ de `personaId` en un recuerdo (like/quitar like).
export async function alternarReaccion(id, personaId, yaLeGusta) {
  await updateDoc(doc(db, "recuerdos", id), {
    [`reacciones.${personaId}`]: yaLeGusta ? false : true,
  });
}

export async function borrarRecuerdo(recuerdo) {
  await borrarCarpeta(`recuerdos/${recuerdo.id}`);
  if (recuerdo.planId) {
    // deja el plan marcado como hecho pero sin recuerdo enlazado
    try {
      await updateDoc(doc(db, "planes", recuerdo.planId), { recuerdoId: null });
    } catch (_) {}
  }
  await deleteDoc(doc(db, "recuerdos", recuerdo.id));
}
