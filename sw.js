// Cachea el "cascarón" (HTML/CSS/JS/iconos) para abrir rápido y offline,
// las librerías de fuera (Firebase, Supabase, Leaflet, fuentes) y las fotos.
// Los datos (Firestore) no pasan por aquí: Firestore guarda su propia copia
// en el móvil (ver firebase.js).
const CACHE = "brochi-v18";
const FOTOS = "brochi-fotos"; // aparte: no se borra al publicar otra versión
const LIBRERIAS = ["www.gstatic.com", "cdn.jsdelivr.net", "unpkg.com", "cdnjs.cloudflare.com", "fonts.googleapis.com", "fonts.gstatic.com"];
// Ojo: si un archivo de esta lista no existe, addAll() falla y el service
// worker entero no se instala. Mantenerla al dia al renombrar/borrar.
const ASSETS = [
  "./",
  "./index.html",
  "./css/estilo.css",
  "./js/app.js",
  "./js/avisos.js",
  "./js/compartir.js",
  "./js/copia.js",
  "./js/mapa-comun.js",
  "./js/paises.js",
  "./js/pasaporte.js",
  "./js/resumen-anual.js",
  "./js/selector-mapa.js",
  "./js/verano.js",
  "./js/visor.js",
  "./js/config.js",
  "./js/firebase.js",
  "./js/fotos.js",
  "./js/identidad.js",
  "./js/imagenes.js",
  "./js/ui.js",
  "./js/vista-lista.js",
  "./js/vista-recuerdos.js",
  "./js/vista-mapa.js",
  "./manifest.webmanifest",
  "./icons/favicon.png",
  "./icons/apple-touch-icon.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/monograma.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== FOTOS).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener("fetch", (e) => {
  const { request } = e;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  // Fotos (enlaces firmados de Supabase): primero las del móvil. Se guardan
  // por su ruta, sin el token del enlace, que cambia cada semana; así una
  // foto se descarga una sola vez. Se piden siempre en modo "cors" para que
  // también valgan para dibujarlas (compartir, resumen, copia).
  if (url.hostname.endsWith(".supabase.co") && url.pathname.includes("/storage/v1/object/sign/fotos/")) {
    const clave = url.origin + url.pathname;
    e.respondWith(
      caches.open(FOTOS).then(async (c) => {
        const guardada = await c.match(clave);
        if (guardada) return guardada;
        const resp = await fetch(request.url, { mode: "cors", credentials: "omit" });
        if (resp.ok) c.put(clave, resp.clone());
        return resp;
      })
    );
    return;
  }

  // Álbum del verano (otra web nuestra, ya cifrada): los ficheros b/xxxx.bin
  // llevan nombre por contenido, así que se guardan para siempre; los datos
  // (catálogo, puerta) se sirven del móvil y se refrescan por detrás.
  if (url.hostname === "anderbasa.github.io" && url.pathname.startsWith("/webapp-nfc/")) {
    const esFoto = /\/b\/[0-9a-f]+\.(bin|vid)$/.test(url.pathname);
    if (url.pathname.endsWith(".vid")) return;
    e.respondWith(
      caches.open(FOTOS).then(async (c) => {
        const guardada = await c.match(url.href);
        if (esFoto && guardada) return guardada;
        const deRed = fetch(url.href, { mode: "cors", credentials: "omit" }).then((resp) => {
          if (resp.ok) c.put(url.href, resp.clone());
          return resp;
        });
        if (guardada) {
          e.waitUntil(deRed.catch(() => {}));
          return guardada;
        }
        return deRed;
      })
    );
    return;
  }

  // Librerías de fuera: lo guardado al momento y, por detrás, se actualiza
  // para la próxima vez. Sin esto, sin red la app no podría arrancar.
  if (LIBRERIAS.includes(url.hostname)) {
    e.respondWith(
      caches.open(CACHE).then(async (c) => {
        const guardada = await c.match(request);
        const deRed = fetch(request).then((resp) => {
          if (resp.ok || resp.type === "opaque") c.put(request, resp.clone());
          return resp;
        });
        if (guardada) {
          e.waitUntil(deRed.catch(() => {}));
          return guardada;
        }
        return deRed;
      })
    );
    return;
  }

  if (url.origin !== location.origin) return; // el resto (Firebase, Supabase, mapas) va directo

  // Red primero (para recibir cambios), caché como respaldo sin conexión.
  // `cache: "no-store"` es importante: sin esto, un `fetch()` normal puede
  // devolver una respuesta ya guardada en la caché HTTP del propio
  // navegador (no la nuestra) aunque haya red, y entonces "red primero" no
  // seria realmente la versión más reciente publicada.
  e.respondWith(
    fetch(request.url, { cache: "no-store" })
      .then((resp) => {
        const copia = resp.clone();
        caches.open(CACHE).then((c) => c.put(request, copia));
        return resp;
      })
      .catch(() => caches.match(request).then((c) => c || caches.match("./index.html")))
  );
});
