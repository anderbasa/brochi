// "☀️ Resumen del verano": el álbum UDA 2026 (la web de los imanes NFC,
// anderbasa.github.io/webapp-nfc) visto desde dentro de Brochi.
//
// Esa web publica TODO cifrado (AES-256-GCM, clave derivada con PBKDF2 de la
// contraseña del grupo). Aquí se descargan los mismos ficheros cifrados y se
// descifran en el móvil: no se copia ni se sube nada a Brochi. La contraseña
// no está en el código (este repo es público): se escribe una vez y se
// recuerda la clave derivada en este móvil (localStorage).

import { el, limpiar, aviso, abrirModal } from "./ui.js";
import { abrirVisor } from "./visor.js";

const BASE = "https://anderbasa.github.io/webapp-nfc/";
const LS_CLAVE = "brochi.verano-clave";
const ANIO = 2026;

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
  try {
    localStorage.setItem(LS_CLAVE, aB64(hallada.cruda));
  } catch {
    /* modo privado */
  }
  await cargarDatos();
  return true;
}

// ---------------------------------------------------------------------------
// Estadísticas del resumen (mismo cálculo que resumen.js de la web del verano)
// ---------------------------------------------------------------------------

const MESES_EU = {
  urtarrilak: 1, otsailak: 2, martxoak: 3, apirilak: 4, maiatzak: 5, ekainak: 6,
  uztailak: 7, abuztuak: 8, abustuak: 8, irailak: 9, urriak: 10, azaroak: 11, abenduak: 12,
};

function rangoFecha(fecha) {
  if (!fecha) return null;
  const cruce = fecha.match(/^Uzt-Abst\s+(\d{1,2})-(\d{1,2})$/i);
  if (cruce) return { ini: new Date(ANIO, 6, +cruce[1]), fin: new Date(ANIO, 7, +cruce[2]) };
  const m = fecha.match(/^([A-Za-zÀ-ÿ]+)\s+(\d{1,2})(?:-(\d{1,2}))?$/);
  if (!m) return null;
  const mes = MESES_EU[m[1].toLowerCase()];
  if (!mes) return null;
  const ini = new Date(ANIO, mes - 1, +m[2]);
  return { ini, fin: m[3] ? new Date(ANIO, mes - 1, +m[3]) : ini };
}

function estadisticas({ albums, paises }) {
  let fotos = 0, notas = 0, minF = null, maxF = null, top = null, menos = null;
  const porDia = {};
  const linea = [];
  const conNota = [];
  for (const p of paises) {
    if (p.nota && p.nota.trim()) { notas++; conNota.push(p); }
    const r = rangoFecha(p.fecha);
    if (r) {
      if (!minF || r.ini < minF) minF = r.ini;
      if (!maxF || r.fin > maxF) maxF = r.fin;
      linea.push({ p, ...r });
    }
  }
  linea.sort((a, b) => a.ini - b.ini);
  let hueco = null;
  for (let i = 1; i < linea.length; i++) {
    const dias = Math.round((linea[i].ini - linea[i - 1].fin) / 86400000);
    if (dias > 0 && (!hueco || dias > hueco.dias)) hueco = { dias, de: linea[i - 1].p, a: linea[i].p };
  }
  const buscar = (id) => paises.find((c) => c.id === id);
  for (const [id, al] of Object.entries(albums)) {
    const n = al.count || 0;
    fotos += n;
    if (n > 0) {
      if (!top || n > top.n) top = { n, p: buscar(id) };
      if (!menos || n < menos.n) menos = { n, p: buscar(id) };
    }
    for (const e of al.entries || []) {
      if (e.type === "video" || !e.date) continue;
      const k = e.date.slice(0, 10);
      porDia[k] = (porDia[k] || 0) + 1;
    }
  }
  let dia = null;
  for (const [k, n] of Object.entries(porDia)) if (!dia || n > dia.n) dia = { fecha: new Date(k), n };
  const frase = conNota.length ? conNota[Math.floor(Math.random() * conNota.length)] : null;
  const dias = minF && maxF ? Math.round((maxF - minF) / 86400000) + 1 : null;
  return { fotos, notas, minF, maxF, dias, top, menos, dia, hueco, frase, viajes: paises.length };
}

const fechaCorta = (d) => new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "long" }).format(d);
const plural = (n, s, p = s + "s") => `${n} ${n === 1 ? s : p}`;

// ---------------------------------------------------------------------------
// Pantalla (superposición, como el pasaporte)
// ---------------------------------------------------------------------------

let capa = null;
let cuerpo = null;
let alPulsarEsc = null;

export function tarjetaVerano() {
  return el("button", { type: "button", class: "album-reto album-verano", onclick: () => abrirVerano() },
    el("span", { class: "av-sol", "aria-hidden": "true", text: "☀️" }),
    el("span", { class: "ar-txt" },
      el("strong", { text: "Resumen del verano" }),
      el("span", { text: "UDA 2026 · las fotos y las cifras" })
    ),
    el("span", { class: "tr-flecha", "aria-hidden": "true", text: "›" })
  );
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

// ---- Inicio: cifras + álbumes ----

function pintarInicio() {
  capa.scrollTop = 0;
  const s = estadisticas(datos);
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

  const filas = [];
  if (s.top?.p) filas.push(["🏆", "El más fotografiado", `${s.top.p.bandera || ""} ${s.top.p.nombre}`.trim(), `${s.top.n} fotos`]);
  if (s.dia) filas.push(["🔥", "El día más intenso", fechaCorta(s.dia.fecha), `${s.dia.n} fotos`]);
  if (s.menos?.p && s.menos.p !== s.top?.p) filas.push(["🤏", "El más discreto", `${s.menos.p.bandera || ""} ${s.menos.p.nombre}`.trim(), `${s.menos.n} fotos`]);
  if (s.hueco) filas.push(["😴", "El hueco más largo", `${plural(s.hueco.dias, "día")} entre ${s.hueco.de.nombre} y ${s.hueco.a.nombre}`, "se os echaba de menos"]);

  limpiar(cuerpo).append(
    el("p", { class: "pp-eti", text: "UDA 2026 · Ahaztezina" }),
    el("h2", { class: "pp-titulo", text: "El verano en cifras" }),
    s.minF && s.maxF
      ? el("p", { class: "pp-lema", text: `Del ${fechaCorta(s.minF)} al ${fechaCorta(s.maxF)} · ${plural(s.dias, "día")} de aventuras` })
      : null,
    el("div", { class: "vr-cifras" },
      cifra(s.fotos, "fotos"), cifra(s.viajes, "planes"), cifra(s.notas, "recuerdos anotados")
    ),
    filas.length
      ? el("ul", { class: "vr-destacados" },
          ...filas.map(([ico, eti, valor, extra]) =>
            el("li", {}, el("span", { class: "vr-ico", text: ico }),
              el("span", {}, el("small", { text: eti }), el("strong", { text: valor }), el("em", { text: extra }))
            ))
        )
      : null,
    s.frase
      ? el("blockquote", { class: "vr-frase" },
          el("p", { text: `“${s.frase.nota}”` }),
          el("cite", { text: `— ${s.frase.nombre} ${s.frase.bandera || ""}`.trim() })
        )
      : null,
    el("h3", { class: "vr-sub", text: "Los álbumes" }),
    el("div", { class: "vr-viajes" }, ...tarjetas),
    el("p", { class: "vr-firma", text: "Ahaztezina — ez zaitut ahaztuko." })
  );
  hidratar(cuerpo);
}

const cifra = (n, texto) => el("div", { class: "vr-cifra" }, el("b", { text: String(n) }), el("span", { text: texto }));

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
    return el("button", { type: "button", class: "vr-celda", "aria-label": `Ampliar foto ${i + 1}`, onclick: () => abrirFoto(fotos, i, img, p) }, img);
  });

  limpiar(cuerpo).append(
    el("button", { type: "button", class: "vr-atras", onclick: pintarInicio }, "‹ El verano"),
    el("p", { class: "pp-eti", text: p.fecha || "" }),
    el("h2", { class: "pp-titulo", text: `${p.bandera || ""} ${p.nombre}`.trim() }),
    p.nota ? el("p", { class: "pp-lema", text: p.nota }) : null,
    el("p", { class: "vr-cuenta", text: plural(fotos.length, "foto") + (al.entries.length > fotos.length ? ` · ${plural(al.entries.length - fotos.length, "vídeo")}` : "") }),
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
