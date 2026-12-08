// Copia de seguridad: un .zip con todo lo vuestro, para guardarlo donde
// queráis (Archivos del iPhone, iCloud Drive, el ordenador...):
//   recuerdos.html → para abrirla y verla (funciona sin internet)
//   datos.json     → planes y recuerdos completos, por si hay que restaurar
//   fotos/…        → todas las fotos, a tamaño original de la app
//
// Se hace entera en el móvil, sin librerías: el .zip va "sin comprimir"
// (las fotos JPG ya vienen comprimidas, comprimir no ganaría casi nada).
//
// Como al compartir (compartir.js), va en dos pasos: primero se prepara y
// después el botón "Guardar" llama a navigator.share() en el mismo toque,
// que es lo que exige Safari.

import { el, abrirModal, cerrarModal, aviso, mensajeError, vibrar } from "./ui.js";
import { crudo, rutaFoto } from "./fotos.js";
import { PERSONAS } from "./config.js";

export function abrirCopia({ planes, recuerdos }) {
  const nFotos = recuerdos.reduce((n, r) => n + (r.fotos?.length || 0), 0) + planes.filter((p) => p.fotoRef).length;
  const estado = el("p", { class: "sub", text: `${planes.length} planes, ${recuerdos.length} recuerdos y ${nFotos} fotos.` });
  const barra = el("div", { class: "copia-barra" }, el("span"));
  const boton = el("button", { type: "button", class: "btn-primario" }, "Preparar la copia");
  let archivo = null;

  boton.addEventListener("click", async () => {
    if (archivo) return guardar(archivo);
    boton.disabled = true;
    boton.textContent = "Preparando…";
    barra.classList.add("visible");
    try {
      archivo = await crearCopia({ planes, recuerdos }, (hechas, total) => {
        estado.textContent = `Descargando fotos: ${hechas} de ${total}`;
        barra.firstChild.style.width = `${total ? (hechas / total) * 100 : 100}%`;
      });
      const mb = (archivo.size / 1048576).toFixed(1).replace(".", ",");
      estado.textContent = `Lista: ${archivo.name} (${mb} MB).`;
      boton.disabled = false;
      boton.textContent = navigator.canShare?.({ files: [archivo] }) ? "📤 Guardar la copia" : "💾 Descargar la copia";
      vibrar();
    } catch (e) {
      console.error(e);
      estado.textContent = mensajeError(e, "No se pudo preparar");
      boton.disabled = false;
      boton.textContent = "Probar otra vez";
      barra.classList.remove("visible");
    }
  });

  abrirModal(el("div", { class: "form copia" },
    el("h2", { text: "💾 Copia de seguridad" }),
    el("p", { class: "form-sub", text: "Un archivo con todos vuestros planes, recuerdos y fotos. Guárdalo en Archivos o en iCloud Drive: si algún día pasara algo, lo tendríais todo." }),
    estado,
    barra,
    boton,
    el("button", { type: "button", class: "btn-plano", onclick: cerrarModal }, "Cerrar")
  ));
}

async function guardar(archivo) {
  if (navigator.canShare?.({ files: [archivo] })) {
    try {
      await navigator.share({ files: [archivo], title: archivo.name });
      return;
    } catch (e) {
      if (e.name === "AbortError") return; // ha cancelado el menú
    }
  }
  const a = el("a", { href: URL.createObjectURL(archivo), download: archivo.name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  aviso("Copia descargada ✓");
}

// ---- Preparar el contenido ----

async function crearCopia({ planes, recuerdos }, progreso) {
  const fotos = new Map(); // url guardada → { nombre, url para descargar }
  const anotar = (url) => {
    const guardada = crudo(url);
    const ruta = rutaFoto(guardada);
    if (!ruta) return guardada; // no es nuestra: se deja la dirección tal cual
    if (!fotos.has(guardada)) fotos.set(guardada, { nombre: `fotos/${ruta}`, url });
    return fotos.get(guardada).nombre;
  };

  const datos = {
    app: "Nuestra lista",
    exportado: new Date().toISOString(),
    personas: Object.fromEntries(Object.values(PERSONAS).map((p) => [p.id, p.nombre])),
    planes: planes.map((p) => limpio({ ...p, fotoRef: p.fotoRef ? anotar(p.fotoRef) : null })),
    recuerdos: recuerdos.map((r) => limpio({ ...r, fotos: (r.fotos || []).map(anotar) })),
  };

  const archivos = [];
  const lista = [...fotos.values()];
  let hechas = 0;
  progreso(0, lista.length);
  // de 4 en 4: más rápido que de una en una sin saturar el móvil
  for (let i = 0; i < lista.length; i += 4) {
    await Promise.all(lista.slice(i, i + 4).map(async (f) => {
      try {
        const resp = await fetch(f.url, { mode: "cors" });
        if (!resp.ok) throw new Error(resp.status);
        archivos.push({ nombre: f.nombre, datos: new Uint8Array(await resp.arrayBuffer()) });
      } catch (e) {
        console.warn("Foto no incluida", f.nombre, e);
      }
      progreso(++hechas, lista.length);
    }));
  }

  const txt = (s) => new TextEncoder().encode(s);
  archivos.unshift(
    { nombre: "recuerdos.html", datos: txt(paginaHTML(datos)) },
    { nombre: "datos.json", datos: txt(JSON.stringify(datos, null, 2)) },
    { nombre: "LEEME.txt", datos: txt(LEEME) },
  );
  const hoy = new Date().toISOString().slice(0, 10);
  return new File([zip(archivos)], `nuestra-lista-copia-${hoy}.zip`, { type: "application/zip" });
}

// Fechas de Firestore → texto ISO; todo lo demás, tal cual
function limpio(v) {
  if (v && typeof v.toDate === "function") return v.toDate().toISOString();
  if (Array.isArray(v)) return v.map(limpio);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, limpio(x)]));
  return v;
}

const LEEME = `Nuestra lista: copia de seguridad
===================================

- recuerdos.html: ábrelo para ver vuestros recuerdos y planes con sus fotos.
  Funciona sin internet (las fotos están en la carpeta "fotos").
- datos.json: todos los datos completos (planes y recuerdos), por si algún
  día hay que restaurarlos en la app.
- fotos/: todas las fotos.

En el iPhone: Archivos → toca el .zip para descomprimirlo → abre recuerdos.html.
`;

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fecha = (iso) => (iso ? new Date(iso).toLocaleDateString("es", { day: "numeric", month: "long", year: "numeric" }) : "");

function paginaHTML(d) {
  const recuerdos = d.recuerdos.map((r) => `
  <article>
    <h2>${esc(r.titulo)}</h2>
    <p class="meta">${esc(fecha(r.creadoEn))}${r.ubicacion?.texto ? " · 📍 " + esc(r.ubicacion.texto) : ""}</p>
    ${r.nota ? `<p>${esc(r.nota).replace(/\n/g, "<br>")}</p>` : ""}
    ${r.fotos.length ? `<div class="fotos">${r.fotos.map((f) => `<a href="${esc(f)}"><img src="${esc(f)}" loading="lazy" alt=""></a>`).join("")}</div>` : ""}
  </article>`).join("");
  const pendientes = d.planes.filter((p) => p.estado === "pendiente");
  return `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Nuestra lista · copia del ${esc(fecha(d.exportado))}</title>
<style>
  body { font: 16px/1.5 -apple-system, system-ui, sans-serif; max-width: 720px; margin: 0 auto; padding: 24px 16px 60px; background: #fbf6ef; color: #3a322c; }
  h1 { font-family: Georgia, serif; font-style: italic; color: #a8492a; margin-bottom: 0; }
  h2 { margin: 0 0 2px; font-size: 20px; }
  .meta { color: #8a7d72; margin: 0 0 8px; font-size: 14px; }
  article { background: #fff; border-radius: 16px; padding: 16px; margin: 14px 0; box-shadow: 0 2px 10px rgba(60,30,10,.07); }
  .fotos { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 6px; }
  .fotos img { width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: 10px; display: block; }
  li { margin: 4px 0; }
</style></head><body>
<h1>Nuestra lista</h1>
<p class="meta">Copia del ${esc(fecha(d.exportado))} · ${d.recuerdos.length} recuerdos · ${d.planes.length} planes</p>
<h2 style="margin-top:28px">Recuerdos</h2>${recuerdos || "<p>Aún no hay recuerdos.</p>"}
${pendientes.length ? `<h2 style="margin-top:28px">Planes pendientes</h2><ul>${pendientes.map((p) => `<li>${esc(p.titulo)}${p.fechaObjetivo ? ` <span class="meta">(${esc(fecha(p.fechaObjetivo))})</span>` : ""}</li>`).join("")}</ul>` : ""}
</body></html>`;
}

// ---- ZIP mínimo (sin comprimir) ----
// Formato: cada archivo con su cabecera local, luego el directorio central
// y el registro final. Nombres en UTF-8 (bit 11) para las tildes.

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(datos) {
  let c = 0xffffffff;
  for (let i = 0; i < datos.length; i++) c = CRC[(c ^ datos[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zip(archivos) {
  const d = new Date();
  const hora = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const dia = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  const partes = [];
  const central = [];
  let pos = 0;
  for (const a of archivos) {
    const nombre = new TextEncoder().encode(a.nombre);
    const crc = crc32(a.datos);
    const cab = new DataView(new ArrayBuffer(30));
    cab.setUint32(0, 0x04034b50, true);
    cab.setUint16(4, 20, true);
    cab.setUint16(6, 0x0800, true);
    cab.setUint16(8, 0, true);
    cab.setUint16(10, hora, true);
    cab.setUint16(12, dia, true);
    cab.setUint32(14, crc, true);
    cab.setUint32(18, a.datos.length, true);
    cab.setUint32(22, a.datos.length, true);
    cab.setUint16(26, nombre.length, true);
    cab.setUint16(28, 0, true);
    partes.push(cab, nombre, a.datos);

    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true);
    cen.setUint16(4, 20, true);
    cen.setUint16(6, 20, true);
    cen.setUint16(8, 0x0800, true);
    cen.setUint16(10, 0, true);
    cen.setUint16(12, hora, true);
    cen.setUint16(14, dia, true);
    cen.setUint32(16, crc, true);
    cen.setUint32(20, a.datos.length, true);
    cen.setUint32(24, a.datos.length, true);
    cen.setUint16(28, nombre.length, true);
    cen.setUint32(42, pos, true);
    central.push(cen, nombre);
    pos += 30 + nombre.length + a.datos.length;
  }
  const tamCentral = central.reduce((n, x) => n + x.byteLength, 0);
  const fin = new DataView(new ArrayBuffer(22));
  fin.setUint32(0, 0x06054b50, true);
  fin.setUint16(8, archivos.length, true);
  fin.setUint16(10, archivos.length, true);
  fin.setUint32(12, tamCentral, true);
  fin.setUint32(16, pos, true);
  return new Blob([...partes, ...central, fin], { type: "application/zip" });
}
