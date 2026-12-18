// "☀️ Resumen del verano": el álbum UDA 2026 (la web de los imanes NFC,
// anderbasa.github.io/webapp-nfc) visto desde dentro de Brochi.
//
// Esa web publica TODO cifrado (AES-256-GCM, clave derivada con PBKDF2 de la
// contraseña del grupo). Aquí se descargan los mismos ficheros cifrados y se
// descifran en el móvil: no se copia ni se sube nada a Brochi. La contraseña
// no está en el código (este repo es público): se escribe una vez y se
// recuerda la clave derivada en este móvil (localStorage).

import { el, limpiar, aviso, abrirModal, menuContextual } from "./ui.js";
import { abrirVisor } from "./visor.js";

const BASE = "https://anderbasa.github.io/webapp-nfc/";
const LS_CLAVE = "brochi.verano-clave";
const LS_PORTADA = "brochi.verano-portada"; // miniatura elegida como portada (este móvil)
const LS_PW = "brochi.verano-pw"; // para abrir la web real sin teclearla

const te = new TextEncoder();
const td = new TextDecoder();
const aB64 = (u8) => btoa(String.fromCharCode(...u8));
const deB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

// ---------------------------------------------------------------------------
// Descarga + descifrado
// ---------------------------------------------------------------------------

const crudos = new Map();
function bajar(ruta) {
  if (!crudos.has(ruta)) {
    const p = fetch(BASE + ruta, { mode: "cors", credentials: "omit" }).then((r) => {
      if (!r.ok) throw new Error(`${ruta}: ${r.status}`);
      return r.arrayBuffer();
    });
    p.catch(() => crudos.delete(ruta));
    crudos.set(ruta, p);
  }
  return crudos.get(ruta);
}

let clave = null; // CryptoKey AES-GCM, ya comprobada

async function descifrar(buf) {
  const u8 = new Uint8Array(buf);
  return crypto.subtle.decrypt({ name: "AES-GCM", iv: u8.subarray(0, 12) }, clave, u8.subarray(12));
}

async function comprobar(claveCruda, puerta) {
  try {
    const k = await crypto.subtle.importKey("raw", claveCruda, "AES-GCM", false, ["decrypt"]);
    const u8 = deB64(puerta.check);
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: u8.subarray(0, 12) }, k, u8.subarray(12));
    return td.decode(pt) === "ok" ? { k, cruda: claveCruda } : null;
  } catch {
    return null;
  }
}

// Misma normalización que la web del verano (sin espacios, minúsculas).
async function probarContrasena(texto, puerta) {
  const pw = texto.replace(/\s+/g, "").toLowerCase();
  if (!pw) return null;
  const base = await crypto.subtle.importKey("raw", te.encode(pw), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: deB64(puerta.salt), iterations: puerta.iter, hash: "SHA-256" },
    base,
    256
  );
  return comprobar(new Uint8Array(bits), puerta);
}

// Ficheros sueltos (b/xxxx.bin) -> URL blob, con tope de descargas a la vez.
const blobs = new Map();
let activas = 0;
const cola = [];
const hueco = (urgente) =>
  activas < 6
    ? (activas++, Promise.resolve())
    : new Promise((res) => (urgente ? cola.unshift(res) : cola.push(res)));
const liberar = () => {
  const s = cola.shift();
  if (s) s();
  else activas--;
};

function blobUrl(ruta, mime, urgente = false) {
  if (!blobs.has(ruta)) {
    const p = (async () => {
      await hueco(urgente);
      try {
        const claro = await descifrar(await bajar(ruta));
        return URL.createObjectURL(new Blob([claro], { type: mime }));
      } finally {
        liberar();
      }
    })();
    p.catch(() => blobs.delete(ruta));
    blobs.set(ruta, p);
  }
  return blobs.get(ruta);
}

// <img data-enc="b/xx.bin"> se descifra al acercarse a la pantalla
const observador =
  "IntersectionObserver" in window
    ? new IntersectionObserver(
        (entradas) => {
          for (const e of entradas) {
            if (!e.isIntersecting) continue;
            observador.unobserve(e.target);
            cargarImg(e.target);
          }
        },
        { rootMargin: "600px 0px" }
      )
    : null;

function cargarImg(img) {
  blobUrl(img.dataset.enc, "image/webp")
    .then((u) => {
      img.src = u;
    })
    .catch(() => img.parentElement?.classList.add("vr-rota"));
}
const hidratar = (raiz) =>
  raiz.querySelectorAll("img[data-enc]").forEach((i) => (observador ? observador.observe(i) : cargarImg(i)));

// ---------------------------------------------------------------------------
// Datos: catálogo + textos de los viajes
// ---------------------------------------------------------------------------

let datos = null; // { albums, paises }

async function cargarDatos() {
  if (datos) return datos;
  const catalogo = JSON.parse(td.decode(await descifrar(await bajar("data/catalog.enc"))));
  const codigo = td.decode(await descifrar(await bajar("data/countries.enc")));
  // countries.js define `const COUNTRIES = [...]`; solo es texto cifrado con
  // NUESTRA clave (no puede venir de un tercero).
  const paises = new Function(`${codigo}\n;return COUNTRIES;`)();
  datos = { albums: catalogo.albums, paises };
  return datos;
}

async function desbloquear(contrasena) {
  const puerta = JSON.parse(td.decode(await bajar("data/gate.json")));
  let hallada = null;
  if (contrasena != null) {
    hallada = await probarContrasena(contrasena, puerta);
  } else {
    try {
      const guardada = localStorage.getItem(LS_CLAVE);
      if (guardada) {
        hallada = await comprobar(deB64(guardada), puerta);
        if (!hallada) localStorage.removeItem(LS_CLAVE); // contraseña cambiada
      }
    } catch {
      /* sin localStorage */
    }
  }
  if (!hallada) return false;
  clave = hallada.k;
  if (contrasena != null) {
    try {
      localStorage.setItem(LS_PW, contrasena.replace(/\s+/g, "").toLowerCase());
    } catch {
      /* sin localStorage */
    }
  }
  try {
    localStorage.setItem(LS_CLAVE, aB64(hallada.cruda));
  } catch {
    /* modo privado */
  }
  await cargarDatos();
  return true;
}

const plural = (n, s, p = s + "s") => `${n} ${n === 1 ? s : p}`;

// ---------------------------------------------------------------------------
// Pantalla (superposición, como el pasaporte)
// ---------------------------------------------------------------------------

let capa = null;
let cuerpo = null;
let alPulsarEsc = null;

// Tarjeta con aspecto de recuerdo para la cuadrícula de Recuerdos. La foto
// se descifra por detrás (si este móvil ya tiene la clave); mientras tanto,
// o si aún no se ha entrado, sale un sol.
export function tarjetaVerano(i = 0) {
  const marco = el("div", { class: "sin-foto", text: "☀️" });
  const tarjeta = el("button", { type: "button", class: "cr cr-verano", style: `--i:${i}`, onclick: () => abrirVerano() },
    marco,
    el("div", { class: "cr-txt" },
      el("strong", { text: "Verano 2026" }),
      el("span", { text: "UDA · Ahaztezina" }),
      el("span", { class: "cr-lugar", text: "🌊 Las fotos del grupo" })
    )
  );
  ponerPortada(marco);
  return tarjeta;
}

async function ponerPortada(marco) {
  try {
    if (!clave && !(await desbloquear(null))) return;
    const d = await cargarDatos();
    let ruta = null;
    try {
      ruta = localStorage.getItem(LS_PORTADA);
    } catch {
      /* sin localStorage */
    }
    ruta = ruta || d.albums.paellas?.cover || Object.values(d.albums).find((a) => a.cover)?.cover;
    if (!ruta) return;
    const url = await blobUrl(ruta, "image/webp");
    if (marco.isConnected) marco.replaceWith(el("img", { src: url, alt: "", loading: "lazy" }));
  } catch {
    /* sin red o sin clave: se queda el sol */
  }
}

export async function abrirVerano() {
  if (capa) return;
  cuerpo = el("div", { class: "pp-cuerpo vr" });
  capa = el("div", { class: "pp vr-capa", role: "dialog", "aria-modal": "true", "aria-label": "Resumen del verano" },
    el("button", { type: "button", class: "pp-cerrar", "aria-label": "Cerrar", onclick: cerrarVerano }, "✕"),
    cuerpo
  );
  const esta = capa;
  document.body.append(esta);
  document.documentElement.classList.add("con-pasaporte");
  esta.getBoundingClientRect();
  esta.classList.add("visible");
  const tapar = () => { if (capa === esta) document.documentElement.classList.add("pp-tapado"); };
  esta.addEventListener("transitionend", (e) => e.target === esta && tapar());
  setTimeout(tapar, 650);
  alPulsarEsc = (e) =>
    e.key === "Escape" && !document.querySelector(".modal-fondo, .visor") && cerrarVerano();
  document.addEventListener("keydown", alPulsarEsc);

  pintarCargando("Abriendo el verano…");
  try {
    if (!clave) {
      const ok = await desbloquear(null);
      if (!ok) return capa === esta && pintarClave("");
    }
    if (capa === esta) pintarInicio();
  } catch (err) {
    if (capa === esta) pintarError(err);
  }
}

export function cerrarVerano() {
  if (!capa) return;
  const vieja = capa;
  capa = null;
  cuerpo = null;
  document.removeEventListener("keydown", alPulsarEsc);
  document.documentElement.classList.remove("con-pasaporte", "pp-tapado");
  vieja.classList.remove("visible");
  setTimeout(() => vieja.remove(), 420);
}

function pintarCargando(texto) {
  limpiar(cuerpo).append(el("p", { class: "vr-cargando", text: texto }));
}

function pintarError(err) {
  limpiar(cuerpo).append(
    el("div", { class: "vacio" },
      el("p", { text: "No he podido abrir el verano." }),
      el("p", { class: "sub", text: "Comprueba la conexión e inténtalo de nuevo." }),
      el("button", { type: "button", class: "btn-primario", onclick: () => { cerrarVerano(); abrirVerano(); } }, "Reintentar")
    )
  );
  console.warn("verano:", err);
}

function pintarClave(error) {
  const input = el("input", {
    type: "password", name: "password", autocomplete: "current-password", autocapitalize: "none",
    autocorrect: "off", spellcheck: "false", enterkeyhint: "go", placeholder: "contraseña", "aria-label": "Contraseña",
    class: "vr-clave", required: "true",
  });
  const err = el("p", { class: "vr-error", role: "alert", text: error || "" });
  const boton = el("button", { type: "submit", class: "btn-primario", text: "Entrar" });
  const form = el("form", { class: "vr-form", autocomplete: "on" },
    el("p", { class: "pp-eti", text: "UDA 2026" }),
    el("h2", { class: "pp-titulo", text: "El verano" }),
    el("p", { class: "sub", text: "Es el álbum privado del grupo. Escribe su contraseña una vez; este móvil la recordará." }),
    input, err, boton
  );
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    boton.disabled = true;
    boton.textContent = "Abriendo…";
    try {
      const ok = await desbloquear(input.value);
      if (!ok) {
        err.textContent = "Esa contraseña no es correcta.";
        boton.disabled = false;
        boton.textContent = "Entrar";
        return;
      }
      if (capa) pintarInicio();
    } catch (ex) {
      pintarError(ex);
    }
  });
  limpiar(cuerpo).append(form);
  input.focus();
}

// ---- Inicio: los álbumes ----

function enlaceWeb() {
  let pw = "";
  try {
    pw = localStorage.getItem(LS_PW) || "";
  } catch {
    /* sin localStorage */
  }
  return el("a", { class: "btn-plano vr-web", href: BASE + (pw ? `#p=${encodeURIComponent(pw)}` : ""), target: "_blank", rel: "noopener" },
    "Abrir la web del verano ↗");
}

function pintarInicio() {
  capa.scrollTop = 0;
  const tarjetas = datos.paises.map((p) => {
    const al = datos.albums[p.id];
    const n = al?.count || 0;
    return el("button", { type: "button", class: "vr-viaje", onclick: () => pintarAlbum(p) },
      el("span", { class: "vr-portada" },
        al?.cover ? el("img", { "data-enc": al.cover, alt: "", decoding: "async" }) : el("span", { class: "vr-vacia", text: "📷" })
      ),
      el("span", { class: "vr-viaje-txt" },
        el("strong", { text: `${p.bandera || ""} ${p.nombre}`.trim() }),
        el("span", { text: `${p.fecha || ""}${n ? ` · ${plural(n, "foto")}` : ""}` })
      )
    );
  });

  limpiar(cuerpo).append(
    el("p", { class: "pp-eti", text: "UDA 2026 · Ahaztezina" }),
    el("h2", { class: "pp-titulo", text: "Los álbumes del verano" }),
    el("div", { class: "vr-viajes" }, ...tarjetas),
    el("div", { class: "vr-pie" }, enlaceWeb()),
    el("p", { class: "vr-firma", text: "Ahaztezina — ez zaitut ahaztuko." })
  );
  hidratar(cuerpo);
}

// ---- Un álbum ----

function pintarAlbum(p) {
  capa.scrollTop = 0;
  const al = datos.albums[p.id] || { entries: [] };
  const fotos = al.entries.filter((e) => e.type !== "video");
  let k = -1;
  const celdas = al.entries.map((e) => {
    if (e.type === "video") {
      return el("button", { type: "button", class: "vr-celda vr-video", "aria-label": "Reproducir vídeo", onclick: () => reproducir(e) },
        e.poster ? el("img", { "data-enc": e.poster, alt: "", decoding: "async" }) : null,
        el("span", { class: "vr-play", text: "▶" })
      );
    }
    k++;
    const i = k;
    const img = el("img", { "data-enc": e.thumb, alt: e.caption || `Foto ${i + 1} de ${p.nombre}`, decoding: "async" });
    const celda = el("button", { type: "button", class: "vr-celda", "aria-label": `Ampliar foto ${i + 1}`, onclick: () => abrirFoto(fotos, i, img, p) }, img);
    menuContextual(celda, () => [
      { texto: "Usar de portada del verano", icono: "⭐", accion: () => {
        try {
          localStorage.setItem(LS_PORTADA, e.thumb);
          aviso("Portada del verano cambiada ⭐");
        } catch {
          aviso("No se pudo guardar la portada", "error");
        }
      } },
    ]);
    return celda;
  });

  limpiar(cuerpo).append(
    el("button", { type: "button", class: "vr-atras", onclick: pintarInicio }, "‹ El verano"),
    el("p", { class: "pp-eti", text: p.fecha || "" }),
    el("h2", { class: "pp-titulo", text: `${p.bandera || ""} ${p.nombre}`.trim() }),
    p.nota ? el("p", { class: "pp-lema", text: p.nota }) : null,
    el("p", { class: "vr-cuenta", text: "Mantén pulsada una foto para usarla de portada · " + plural(fotos.length, "foto") + (al.entries.length > fotos.length ? ` · ${plural(al.entries.length - fotos.length, "vídeo")}` : "") }),
    fotos.length || al.entries.length
      ? el("div", { class: "vr-rejilla" }, ...celdas)
      : el("p", { class: "sub", text: "Todavía no hay fotos aquí." })
  );
  hidratar(cuerpo);
}

async function abrirFoto(fotos, i, img, p) {
  try {
    // El visor necesita una URL por foto: las miniaturas (ya pequeñas) valen
    // para abrir al instante y la versión grande se descifra al llegar.
    const miniaturas = await Promise.all(fotos.map((f) => blobUrl(f.thumb, "image/webp", true)));
    abrirVisor(miniaturas, i, {
      titulo: p.nombre,
      origen: img,
      mejorar: (j) => blobUrl(fotos[j].large, "image/webp", true),
    });
  } catch (err) {
    aviso("No se pudo abrir la foto", "error");
    console.warn("verano:", err);
  }
}

async function reproducir(e) {
  try {
    aviso("Descifrando el vídeo…");
    const url = await blobUrl(e.src, "video/mp4", true);
    abrirModal(el("div", { class: "vr-modal-video" },
      el("video", { src: url, controls: "true", autoplay: "true", playsinline: "true" })
    ));
  } catch (err) {
    aviso("No se pudo abrir el vídeo", "error");
    console.warn("verano:", err);
  }
}
