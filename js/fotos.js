// Almacenamiento de fotos: Supabase Storage (capa gratuita sin tarjeta,
// a diferencia de Firebase Storage). Si algún día cambia el proveedor de
// fotos, es este el único archivo que hay que tocar.
//
// El bucket "fotos" es PRIVADO: solo se puede ver, subir o borrar con la
// sesión iniciada (políticas "solo nosotros", ver README.md). Para enseñar
// una foto se pide un enlace firmado que caduca a los 7 días.
//
// En Firestore se sigue guardando la URL "pública" de cada foto
// (…/object/public/fotos/<ruta>). Ya no abre nada por sí sola: sirve de
// nombre estable de la foto. firmarFotos() la cambia por el enlace firmado
// antes de pintar, y crudo() hace el camino de vuelta antes de guardar.

import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { supabaseConfig } from "./config.js";
import { comprimirImagen } from "./imagenes.js";

const BUCKET = "fotos";
const MAX_BYTES = 5 * 1024 * 1024; // coincide con el límite de tamaño del bucket

// Se crea al primer uso, no al cargar el módulo: mientras `config.js` tenga
// los placeholders "PEGA_AQUI_...", `createClient` lanzaría un error de URL
// inválida y rompería toda la app (fotos.js lo importa firebase.js).
let supabase;
export function cliente() {
  if (!supabase) supabase = createClient(urlBase(supabaseConfig.url), supabaseConfig.anonKey);
  return supabase;
}

// El panel "Data API" de Supabase a veces muestra la URL del endpoint REST
// (con "/rest/v1/" al final) en vez de la URL base del proyecto que pide
// `createClient`. Aceptamos las dos formas para no depender de cuál se copió.
function urlBase(url) {
  return String(url).replace(/\/rest\/v1\/?$/, "").replace(/\/+$/, "");
}

export async function subirImagen(blob, path) {
  if (blob.size > MAX_BYTES) {
    throw new Error("La foto sigue pesando demasiado incluso comprimida (máx. 5 MB).");
  }
  const subir = (b, p) => cliente().storage.from(BUCKET).upload(p, b, { contentType: "image/jpeg", upsert: true });
  // la foto y su miniatura a la vez; si la miniatura falla, no pasa nada:
  // se fabricará luego sola (ver fabricarMinis)
  const [{ error }] = await Promise.all([
    subir(blob, path),
    comprimirImagen(blob, MINI).then((m) => subir(m, rutaMini(path))).catch(() => {}),
  ]);
  if (error) throw error;
  const { data } = cliente().storage.from(BUCKET).getPublicUrl(path);
  return data.publicUrl;
}

export async function borrarImagen(url) {
  const path = pathDesdeUrl(url);
  if (!path) return;
  try {
    await cliente().storage.from(BUCKET).remove([path, rutaMini(path)]);
  } catch (_) {
    // si la foto ya no existe, no pasa nada
  }
}

// ---- Miniaturas ----
// Cada foto tiene al lado una versión pequeña ("….mini.jpg", 512 px, unas
// 10 veces más ligera) para las listas, el mapa e Inicio. La grande solo se
// descarga al verla en grande (visor, compartir, resumen, copia).
const MINI = { maxLado: 512, calidad: 0.74 };
function rutaMini(path) {
  return /\.jpe?g$/i.test(path) ? path.replace(/\.jpe?g$/i, ".mini.jpg") : path + ".mini.jpg";
}
export function urlMini(url) {
  const path = pathDesdeUrl(url);
  return path ? cliente().storage.from(BUCKET).getPublicUrl(rutaMini(path)).data.publicUrl : url;
}

// Las fotos subidas antes de existir las miniaturas no tienen la suya: al
// pedir su enlace, Supabase dice que no existe (se apunta en sinMini, para
// no volver a preguntar en cada cambio). Entonces se enseña la grande y,
// por detrás y de una en una, se fabrica la miniatura y se sube. La próxima
// vez que se abra la app ya sale la pequeña.
const sinMini = new Set();
export function faltaMini(url) {
  const path = pathDesdeUrl(url);
  return !!path && sinMini.has(rutaMini(path));
}
const enCola = new Map(); // ruta de la miniatura → enlace de la grande
let fabricando = false;
export function fabricarMinis(pares) {
  for (const { original, firmada } of pares) {
    const path = pathDesdeUrl(original);
    if (path && firmada !== original) enCola.set(rutaMini(path), firmada);
  }
  if (fabricando || !enCola.size) return;
  fabricando = true;
  setTimeout(async () => {
    try {
      for (const [mini, firmada] of enCola) {
        enCola.delete(mini);
        if (!navigator.onLine) break;
        const resp = await fetch(firmada, { mode: "cors" });
        if (!resp.ok) continue;
        const blob = await comprimirImagen(await resp.blob(), MINI);
        const { error } = await cliente().storage.from(BUCKET).upload(mini, blob, { contentType: "image/jpeg", upsert: true });
        if (error) { console.warn("Miniatura", mini, error); break; }
        sinMini.delete(mini);
      }
    } catch (e) {
      console.warn("No se pudieron hacer las miniaturas", e);
    } finally {
      fabricando = false;
    }
  }, 3000); // que primero se pinte la app
}

// Borra todos los archivos directamente dentro de un "prefijo" (carpeta),
// p. ej. "recuerdos/abc123".
export async function borrarCarpeta(prefijo) {
  try {
    const { data, error } = await cliente().storage.from(BUCKET).list(prefijo);
    if (error || !data || !data.length) return;
    await cliente().storage.from(BUCKET).remove(data.map((f) => `${prefijo}/${f.name}`));
  } catch (_) {}
}

// Ruta dentro del bucket, venga la URL guardada o la firmada
const RUTA = new RegExp(`/object/(?:public|sign)/${BUCKET}/([^?#]+)`);
export { pathDesdeUrl as rutaFoto };
function pathDesdeUrl(url) {
  const m = RUTA.exec(String(url || ""));
  return m ? decodeURIComponent(m[1]) : null;
}

// Enlace firmado → la URL que se guarda en Firestore
export function crudo(url) {
  const path = pathDesdeUrl(url);
  if (!path || !String(url).includes("/object/sign/")) return url;
  return cliente().storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

// ---- Enlaces firmados ----
// Se guardan en el móvil (localStorage) y se reutilizan mientras les quede
// más de un día: así la foto tiene siempre la misma dirección, la caché del
// navegador la sirve sin volver a descargarla y abrir la app no espera a
// nadie. Solo se piden a Supabase las que faltan, todas de una vez.
const VIDA = 7 * 24 * 3600; // segundos
const MARGEN = 24 * 3600 * 1000; // renovar si caduca en menos de un día
const CLAVE = "brochi.fotos-firmadas";
let firmadas;
try { firmadas = new Map(JSON.parse(localStorage.getItem(CLAVE) || "[]")); }
catch (_) { firmadas = new Map(); }

function vigente(path) {
  const f = firmadas.get(path);
  return f && f.hasta - Date.now() > MARGEN ? f.url : null;
}

// Devuelve un Map url guardada → enlace firmado (o la misma URL si no se
// pudo firmar, p. ej. sin red: la app sigue funcionando sin esas fotos).
export async function firmarFotos(urls) {
  const paths = new Map();
  for (const u of urls) {
    const p = pathDesdeUrl(u);
    if (p) paths.set(u, p);
  }
  const faltan = [...new Set(paths.values())].filter((p) => !vigente(p) && !sinMini.has(p));
  if (faltan.length) {
    try {
      const hasta = Date.now() + VIDA * 1000;
      for (let i = 0; i < faltan.length; i += 100) {
        const { data, error } = await cliente().storage.from(BUCKET).createSignedUrls(faltan.slice(i, i + 100), VIDA);
        if (error) throw error;
        for (const x of data || []) {
          if (x.signedUrl && !x.error) firmadas.set(x.path, { url: x.signedUrl, hasta });
          else if (x.path && x.path.endsWith(".mini.jpg")) sinMini.add(x.path);
        }
      }
      // las caducadas que ya no se usan, fuera; y a guardar
      for (const [p, f] of firmadas) if (f.hasta < Date.now()) firmadas.delete(p);
      localStorage.setItem(CLAVE, JSON.stringify([...firmadas]));
    } catch (e) {
      console.warn("No se pudieron firmar las fotos", e);
    }
  }
  const res = new Map();
  for (const [u, p] of paths) res.set(u, firmadas.get(p)?.url || u);
  return res;
}

export function olvidarFirmas() {
  firmadas.clear();
  localStorage.removeItem(CLAVE);
  // y las fotos guardadas en el movil por el service worker (sw.js)
  if ("caches" in window) caches.delete("brochi-fotos").catch(() => {});
}
