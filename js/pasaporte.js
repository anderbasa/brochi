// "Mundutik mahaira" (del mundo a la mesa): un reto de un año, un país distinto
// cada mes. Es un pasaporte con 12 sellos:
// - libre: aún no hay país para ese mes
// - elegido: ya hay país (y su plan en la Lista), falta ir
// - sellado: el plan está completado; su recuerdo (fotos, sitio, mapa) es
//   un recuerdo normal, el pasaporte solo le pone el sello
//
// Se abre desde la tarjeta de Inicio ("Próximo destino") y desde el álbum
// de arriba de Recuerdos. El país del mes se elige con una ruleta o a mano.

import { store } from "./app.js";
import { PERSONAS } from "./config.js";
import { el, limpiar, abrirModal, cerrarModal, aviso, mensajeError, vibrar, fechaTS, diasHasta } from "./ui.js";
import { crearReto, elegirPaisDelMes, apuntarEnMes } from "./firebase.js";
import { PAISES, PAISES_RULETA, bandera, datosPais, dondeHay } from "./paises.js";
import { formRecuerdo } from "./vista-lista.js";
import { verRecuerdo } from "./vista-recuerdos.js";
import { verEnMapa } from "./vista-mapa.js";

export const TITULO_RETO = "Mundutik mahaira"; // "del mundo a la mesa"
export const LEMA_RETO = "Del mundo a la mesa · 12 cenas, 12 países";
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const CORTOS = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const GIRO = [-8, 6, -4, 9, -6, 3, -9, 5, -3, 8, -5, 4]; // inclinación de cada sello
const mayus = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// ---- Estado ----

// En diciembre ya se mira al año que viene (para poder elegir enero)
function anioObjetivo() {
  const hoy = new Date();
  return hoy.getMonth() === 11 ? hoy.getFullYear() + 1 : hoy.getFullYear();
}

export function retoActual() {
  const retos = (store.retos || []).filter((r) => r.tipo === "paises");
  return retos.find((r) => r.anio === anioObjetivo())
    || retos.find((r) => r.anio === new Date().getFullYear())
    || null;
}

export function retoDelAnio(anio) {
  return (store.retos || []).find((r) => r.tipo === "paises" && r.anio === anio) || null;
}

export function estadoMes(reto, mes) {
  const entrada = reto.meses?.[mes];
  const plan = entrada?.planId ? store.planes.find((p) => p.id === entrada.planId) : null;
  const recuerdo = plan?.recuerdoId ? store.recuerdos.find((r) => r.id === plan.recuerdoId) : null;
  const notas = Object.values(entrada?.valoraciones || {}).filter((n) => n > 0);
  return {
    mes, entrada, plan, recuerdo,
    pais: plan ? datosPais(entrada) : null,
    estado: !plan ? "libre" : plan.estado === "hecho" ? "sellado" : "elegido",
    fecha: plan?.completadoEn ? fechaTS(plan.completadoEn) : null,
    media: notas.length ? notas.reduce((a, b) => a + b, 0) / notas.length : null,
  };
}

const meses = (reto) => Array.from({ length: 12 }, (_, m) => estadoMes(reto, m));
const sellados = (reto) => meses(reto).filter((s) => s.estado === "sellado");

// -1 = aún no ha empezado, 0..11 = el mes de hoy, 12 = ya terminó
function mesDeHoy(reto) {
  const hoy = new Date();
  if (hoy.getFullYear() < reto.anio) return -1;
  if (hoy.getFullYear() > reto.anio) return 12;
  return hoy.getMonth();
}

// El mes que toca: el primero desde hoy sin sellar (null si ya están todos)
function mesQueToca(reto) {
  for (let m = Math.max(0, Math.min(mesDeHoy(reto), 11)); m < 12; m++) {
    if (estadoMes(reto, m).estado !== "sellado") return m;
  }
  for (let m = 0; m < 12; m++) if (estadoMes(reto, m).estado !== "sellado") return m;
  return null;
}

function cuandoTexto(reto, mes) {
  const hoy = mesDeHoy(reto);
  if (hoy < mes) return `Para ${MESES[mes]}`;
  if (hoy > mes) return `Pendiente de ${MESES[mes]}`;
  // los mismos días que la cuenta atrás de Inicio (hasta el último día del mes)
  const fin = new Date(reto.anio, mes + 1, 0);
  const dias = diasHasta(`${fin.getFullYear()}-${fin.getMonth() + 1}-${fin.getDate()}`);
  if (dias <= 0) return `¡Hoy es el último día de ${MESES[mes]}!`;
  if (dias === 1) return `Mañana es el último día de ${MESES[mes]}`;
  return `Quedan ${dias} días de ${MESES[mes]}`;
}

// Países ya usados en el reto (para no repetir), menos el del propio mes
function usados(reto, salvoMes) {
  return new Set(meses(reto)
    .filter((s) => s.estado !== "libre" && s.mes !== salvoMes && s.entrada.pais !== "XX")
    .map((s) => s.entrada.pais));
}

// ---- Tarjeta de Inicio ----

export function tarjetaRetoInicio() {
  const reto = retoActual();
  if (!reto) {
    return el("button", { type: "button", class: "tarjeta-reto invitacion", onclick: () => abrirPasaporte() },
      el("span", { class: "tr-globo", text: "🌍" }),
      el("span", { class: "tr-txt" },
        el("span", { class: "tr-eti", text: "Nuevo reto" }),
        el("strong", { text: TITULO_RETO }),
        el("span", { class: "tr-sub", text: `12 cenas, 12 países en ${anioObjetivo()}` })
      ),
      el("span", { class: "tr-flecha", "aria-hidden": "true", text: "›" })
    );
  }
  const n = sellados(reto).length;
  const m = mesQueToca(reto);
  let eti, titulo, sub, icono = "🌍";
  if (m === null) {
    eti = `Pasaporte ${reto.anio}`;
    titulo = "¡12 de 12 países! 🎉";
    sub = "El mundo entero, a la mesa";
  } else {
    const s = estadoMes(reto, m);
    eti = mesDeHoy(reto) < 0 ? `Pasaporte ${reto.anio} · empieza en enero` : "Próximo destino";
    if (s.estado === "elegido") {
      icono = s.pais.bandera;
      titulo = `${mayus(MESES[m])}: ${s.pais.nombre}`;
      sub = cuandoTexto(reto, m);
    } else {
      titulo = `${mayus(MESES[m])}: ¿a qué país vamos?`;
      sub = "Tirad la ruleta o elegidlo vosotros";
    }
  }
  return el("button", { type: "button", class: "tarjeta-reto", onclick: () => abrirPasaporte() },
    el("span", { class: "tr-globo", text: icono }),
    el("span", { class: "tr-txt" },
      el("span", { class: "tr-eti", text: eti }),
      el("strong", { text: titulo }),
      el("span", { class: "tr-sub", text: sub })
    ),
    el("span", { class: "tr-cuenta" }, el("b", { text: String(n) }), "/12")
  );
}

// ---- Álbum de arriba de Recuerdos ----

export function albumReto() {
  const reto = retoActual();
  if (!reto) return null;
  const todos = meses(reto);
  const n = todos.filter((s) => s.estado === "sellado").length;
  return el("button", { type: "button", class: "album-reto", onclick: () => abrirPasaporte() },
    el("span", { class: "ar-sellos", "aria-hidden": "true" },
      ...todos.map((s) => el("span", { class: "ar-sello" + (s.estado === "sellado" ? " hecho" : ""), text: s.estado === "sellado" ? s.pais.bandera : "" }))
    ),
    el("span", { class: "ar-txt" },
      el("strong", { text: "🌍 " + TITULO_RETO }),
      el("span", { text: `${n} de 12 sellos · pasaporte ${reto.anio}` })
    ),
    el("span", { class: "tr-flecha", "aria-hidden": "true", text: "›" })
  );
}

// ---- El pasaporte (pantalla completa) ----

let capa = null;
let dejarDeEscuchar = null;
let alPulsarEsc = null;

export function abrirPasaporte() {
  if (capa) return;
  const cuerpo = el("div", { class: "pp-cuerpo" });
  capa = el("div", { class: "pp", role: "dialog", "aria-modal": "true", "aria-label": "Pasaporte" },
    el("button", { type: "button", class: "pp-cerrar", "aria-label": "Cerrar", onclick: cerrarPasaporte }, "✕"),
    cuerpo
  );
  const esta = capa;
  document.body.append(esta);
  document.documentElement.classList.add("con-pasaporte");
  esta.getBoundingClientRect();
  esta.classList.add("visible");
  // Ya arriba del todo, la app de detrás no se ve: se oculta para que el
  // móvil no la siga dibujando mientras se desliza el pasaporte
  const tapar = () => { if (capa === esta) document.documentElement.classList.add("pp-tapado"); };
  esta.addEventListener("transitionend", (e) => e.target === esta && tapar());
  setTimeout(tapar, 650);

  // Solo se repinta si cambia algo del reto (no con cualquier cambio de
  // planes o fotos), y nunca mientras se está deslizando: repintar a mitad
  // de gesto corta la inercia. Si llega algo, se espera a que pare.
  let primera = true, firma = null, pendiente = false, quieto = true, tQuieto = 0;
  const pintar = () => {
    const f = firmaPasaporte();
    if (f === firma) return;
    if (!quieto) { pendiente = true; return; }
    firma = f;
    pendiente = false;
    pintarPasaporte(cuerpo, primera);
    primera = false;
  };
  const moviendo = () => {
    quieto = false;
    clearTimeout(tQuieto);
    tQuieto = setTimeout(() => { quieto = true; if (pendiente) pintar(); }, 250);
  };
  esta.addEventListener("scroll", moviendo, { passive: true });
  esta.addEventListener("touchmove", moviendo, { passive: true });
  pintar();
  dejarDeEscuchar = store.onChange(pintar);
  alPulsarEsc = (e) => e.key === "Escape" && !document.querySelector(".modal-fondo") && cerrarPasaporte();
  document.addEventListener("keydown", alPulsarEsc);
}

export function cerrarPasaporte() {
  if (!capa) return;
  const vieja = capa;
  capa = null;
  dejarDeEscuchar?.();
  document.removeEventListener("keydown", alPulsarEsc);
  document.documentElement.classList.remove("con-pasaporte", "pp-tapado");
  vieja.classList.remove("visible");
  setTimeout(() => vieja.remove(), 420);
}

// Todo lo que se ve en el pasaporte, en una cadena: si no cambia, no se repinta
function firmaPasaporte() {
  const reto = retoActual();
  if (!reto) return "sin-reto";
  return JSON.stringify([
    reto.id, reto.anio, reto.meses,
    meses(reto).map((s) => [s.estado, s.plan?.titulo || null, s.fecha ? s.fecha.getTime() : null, s.recuerdo?.id || null]),
  ]);
}

// Sellos ya vistos en este móvil: los nuevos entran con la animación de sellar
const VISTOS = "brochi.sellos-vistos";
function vistos() {
  try { return new Set(JSON.parse(localStorage.getItem(VISTOS) || "[]")); } catch (_) { return new Set(); }
}

function pintarPasaporte(cuerpo, primera) {
  const scroll = capa?.scrollTop || 0;
  limpiar(cuerpo);
  const reto = retoActual();
  if (!reto) return pintarIntro(cuerpo);

  const todos = meses(reto);
  const n = todos.filter((s) => s.estado === "sellado").length;
  const hoy = mesDeHoy(reto);
  const toca = mesQueToca(reto);
  const yaVistos = vistos();
  let nuevos = 0;

  cuerpo.append(
    el("p", { class: "pp-eti", text: `Pasaporte ${reto.anio}` }),
    el("h1", { class: "pp-titulo", text: TITULO_RETO }),
    el("p", { class: "pp-lema", text: LEMA_RETO }),
    el("div", { class: "pp-progreso" },
      el("div", { class: "pp-barra" }, el("span", { style: `width:${(n / 12) * 100}%` })),
      el("span", { text: `${n} de 12 países` })
    ),
    el("div", { class: "pp-sellos" + (primera ? " entrando" : "") },
      ...todos.map((s) => {
        const clave = `${reto.id}:${s.mes}`;
        const sellando = s.estado === "sellado" && !yaVistos.has(clave);
        if (sellando) { yaVistos.add(clave); nuevos++; }
        const clases = ["sello", s.estado];
        if (s.mes === toca && s.estado !== "sellado") clases.push("toca");
        if (s.estado === "libre" && hoy > s.mes) clases.push("pasado");
        if (sellando) clases.push("sellando");
        return el("button", {
          type: "button", class: clases.join(" "),
          style: `--giro:${GIRO[s.mes]}deg;--i:${s.mes};--d:${0.25 + (nuevos - 1) * 0.35}s`,
          "aria-label": `${mayus(MESES[s.mes])}: ${s.pais ? s.pais.nombre : "sin país"}${s.estado === "sellado" ? ", sellado" : ""}`,
          onclick: () => { vibrar(10); abrirMes(reto, s.mes); },
        }, ...contenidoSello(s, reto));
      })
    )
  );
  if (nuevos) {
    localStorage.setItem(VISTOS, JSON.stringify([...yaVistos]));
    setTimeout(() => vibrar([20, 40, 30]), 450);
  }

  if (toca !== null) cuerpo.append(tarjetaQueToca(reto, toca));
  else cuerpo.append(el("div", { class: "pp-fin" },
    el("p", { class: "pp-fin-emoji", text: "🎉" }),
    el("strong", { text: "¡Pasaporte completo!" }),
    el("span", { text: "12 países en 12 meses. Menudo año." })
  ));

  const ranking = todos.filter((s) => s.estado === "sellado" && s.media).sort((a, b) => b.media - a.media);
  if (ranking.length >= 2) {
    cuerpo.append(el("section", { class: "pp-ranking" },
      el("h3", { text: "Vuestro ranking" }),
      ...ranking.map((s, i) => el("button", { type: "button", class: "pp-fila", onclick: () => abrirMes(reto, s.mes) },
        el("span", { class: "pp-pos", text: String(i + 1) }),
        el("span", { class: "pp-fila-pais", text: `${s.pais.bandera} ${s.pais.nombre}` }),
        el("span", { class: "pp-fila-nota", text: `${s.media.toFixed(1).replace(".", ",")} ★` })
      ))
    ));
  }
  if (capa) capa.scrollTop = scroll;
}

function contenidoSello(s, reto) {
  if (s.estado === "sellado") {
    return [
      el("span", { class: "s-bandera", text: s.pais.bandera }),
      el("span", { class: "s-nombre", text: s.pais.nombre }),
      el("span", { class: "s-fecha", text: s.fecha ? `${s.fecha.getDate()} ${CORTOS[s.fecha.getMonth()].toLowerCase()}` : CORTOS[s.mes] }),
    ];
  }
  if (s.estado === "elegido") {
    return [
      el("span", { class: "s-bandera", text: s.pais.bandera }),
      el("span", { class: "s-nombre", text: s.pais.nombre }),
      el("span", { class: "s-fecha", text: CORTOS[s.mes] }),
    ];
  }
  return [
    el("span", { class: "s-mes", text: CORTOS[s.mes] }),
    s.mes === mesQueToca(reto) && el("span", { class: "s-fecha", text: "próximo" }),
  ];
}

function tarjetaQueToca(reto, mes) {
  const s = estadoMes(reto, mes);
  if (s.estado === "elegido") {
    return el("div", { class: "pp-toca" },
      el("span", { class: "pp-toca-bandera", text: s.pais.bandera }),
      el("div", { class: "pp-toca-txt" },
        el("span", { class: "tr-eti", text: cuandoTexto(reto, mes) }),
        el("strong", { text: `${mayus(MESES[mes])}: ${s.pais.titulo.charAt(0).toLowerCase()}${s.pais.titulo.slice(1)}` })
      ),
      el("div", { class: "pp-toca-botones" },
        el("button", { type: "button", class: "btn-primario", onclick: () => { vibrar(); formRecuerdo(s.plan); } }, "✓ Hemos ido"),
        el("button", { type: "button", class: "btn-plano", onclick: () => abrirRuleta(reto, mes) }, "Cambiar país")
      )
    );
  }
  return el("div", { class: "pp-toca" },
    el("span", { class: "pp-toca-bandera", text: "🌍" }),
    el("div", { class: "pp-toca-txt" },
      el("span", { class: "tr-eti", text: mesDeHoy(reto) < 0 ? `Empieza en enero de ${reto.anio}` : cuandoTexto(reto, mes) }),
      el("strong", { text: `${mayus(MESES[mes])}: ¿a qué país vamos?` })
    ),
    el("div", { class: "pp-toca-botones" },
      el("button", { type: "button", class: "btn-primario", onclick: () => { vibrar(); abrirRuleta(reto, mes); } }, "🎲 Tirar la ruleta"),
      el("button", { type: "button", class: "btn-plano", onclick: () => abrirLista(reto, mes) }, "Elegir a mano")
    )
  );
}

function pintarIntro(cuerpo) {
  const anio = anioObjetivo();
  const boton = el("button", { type: "button", class: "btn-primario" }, `Ekin ${anio}ko pasaporteari!`);
  boton.addEventListener("click", async () => {
    vibrar();
    boton.disabled = true;
    boton.textContent = "Prestatzen…";
    try {
      await crearReto({ titulo: TITULO_RETO, anio }, store.persona.id);
    } catch (e) {
      aviso(mensajeError(e, "No se pudo crear"), "error");
      boton.disabled = false;
      boton.textContent = `Ekin ${anio}ko pasaporteari!`;
    }
  });
  cuerpo.append(el("div", { class: "pp-intro" },
    el("p", { class: "pp-intro-globo", text: "🌍" }),
    el("p", { class: "pp-eti", text: `Reto ${anio}` }),
    el("h1", { class: "pp-titulo", text: TITULO_RETO }),
    el("p", { class: "pp-lema", text: LEMA_RETO }),
    el("p", { class: "sub", text: "Un día al mes, a comer o a cenar a un sitio de un país distinto. Doce meses, doce países y un pasaporte que se va llenando de sellos." }),
    el("ul", { class: "pp-reglas" },
      el("li", { text: "🎲 Cada mes, el país sale de una ruleta (o lo elegís vosotros)." }),
      el("li", { text: "📍 Al ir, se guarda como un recuerdo normal: fotos, sitio y mapa." }),
      el("li", { text: "⭐ Cada uno puntúa la cena, y a final de año, ranking." }),
    ),
    boton
  ));
}

// ---- Un mes ----

function abrirMes(reto, mes) {
  const s = estadoMes(reto, mes);
  if (s.estado === "libre") {
    return abrirModal(el("div", { class: "form pp-mes" },
      el("div", { class: "pp-mes-cab" },
        el("span", { class: "sello libre grande", style: `--giro:${GIRO[mes]}deg` }, el("span", { class: "s-mes", text: CORTOS[mes] })),
        el("div", {}, el("h2", { text: mayus(MESES[mes]) }), el("p", { class: "form-sub", text: "Aún no hay país para este mes." }))
      ),
      el("button", { type: "button", class: "btn-primario", onclick: () => { vibrar(); abrirRuleta(reto, mes); } }, "🎲 Tirar la ruleta"),
      el("button", { type: "button", class: "btn-plano", onclick: () => abrirLista(reto, mes) }, "Elegir a mano")
    ));
  }
  if (s.estado === "elegido") {
    return abrirModal(el("div", { class: "form pp-mes" },
      el("div", { class: "pp-mes-cab" },
        el("span", { class: "sello elegido grande", style: `--giro:${GIRO[mes]}deg` }, el("span", { class: "s-bandera", text: s.pais.bandera })),
        el("div", {}, el("h2", { text: s.pais.nombre }), el("p", { class: "form-sub", text: `${mayus(MESES[mes])} · ${cuandoTexto(reto, mes)}` }))
      ),
      el("p", { class: "sub", text: `Está en vuestra lista como «${s.plan.titulo}». Cuando vayáis, completadlo y se sellará el pasaporte.` }),
      el("button", { type: "button", class: "btn-primario", onclick: () => { vibrar(); formRecuerdo(s.plan); } }, "✓ Ya hemos ido"),
      el("button", { type: "button", class: "btn-plano", onclick: () => abrirRuleta(reto, mes) }, "🎲 Cambiar de país"),
      el("button", { type: "button", class: "btn-plano", onclick: () => abrirLista(reto, mes) }, "Elegir otro a mano")
    ));
  }
  abrirModal(fichaSellado(reto, s));
}

function fichaSellado(reto, s) {
  const r = s.recuerdo;
  const e = s.entrada || {};
  const foto = r?.minis?.[0] || r?.fotos?.[0];
  const yo = store.persona.id;

  const filas = Object.values(PERSONAS).map((p) => {
    const nota = e.valoraciones?.[p.id] || 0;
    const mia = p.id === yo;
    return el("div", { class: "pp-nota" },
      el("span", { text: p.nombre }),
      el("span", { class: "estrellas" + (mia ? " mias" : ""), role: mia ? "radiogroup" : null, "aria-label": `Puntuación de ${p.nombre}` },
        ...[1, 2, 3, 4, 5].map((i) => mia
          ? el("button", {
              type: "button", class: "estrella" + (i <= nota ? " on" : ""), "aria-label": `${i} de 5`,
              onclick: () => { vibrar(10); guardarEnMes(reto, s.mes, { [`valoraciones.${yo}`]: i === nota ? 0 : i }); },
            }, "★")
          : el("span", { class: "estrella" + (i <= nota ? " on" : ""), text: "★" })),
        !mia && !nota && el("span", { class: "sin-nota", text: "sin puntuar" })
      )
    );
  });

  const plato = el("input", { type: "text", value: e.plato || "", placeholder: "La carbonara, el ramen…", maxlength: "80" });
  plato.addEventListener("change", () => guardarEnMes(reto, s.mes, { plato: plato.value.trim() }));

  const opciones = [["si", "Sí, sin duda"], ["quiza", "Quizá"], ["no", "No"]];
  const repetir = el("div", { class: "pp-segmento", role: "radiogroup", "aria-label": "¿Repetiríamos?" },
    ...opciones.map(([v, t]) => el("button", {
      type: "button", class: e.repetir === v ? "activo" : "", "aria-pressed": String(e.repetir === v),
      onclick: () => { vibrar(10); guardarEnMes(reto, s.mes, { repetir: e.repetir === v ? null : v }); },
    }, t))
  );

  const conSitio = r?.ubicacion?.lat != null;
  return el("div", { class: "form pp-mes" },
    el("div", { class: "pp-mes-cab" },
      el("span", { class: "sello sellado grande", style: `--giro:${GIRO[s.mes]}deg` }, el("span", { class: "s-bandera", text: s.pais.bandera })),
      el("div", {},
        el("h2", { text: s.pais.nombre }),
        el("p", { class: "form-sub", text: `${mayus(MESES[s.mes])} · ${s.mes + 1} de 12${s.fecha ? ` · ${s.fecha.getDate()} de ${MESES[s.fecha.getMonth()]}` : ""}` })
      )
    ),
    foto && el("button", { type: "button", class: "pp-foto", onclick: () => verRecuerdo(r.id) }, el("img", { src: foto, alt: "" })),
    r?.ubicacion?.texto && el("p", { class: "pp-sitio", text: "📍 " + r.ubicacion.texto }),
    el("div", { class: "pp-notas" }, ...filas),
    el("label", { class: "campo" }, el("span", { class: "campo-et", text: "Plato estrella" }), plato),
    el("div", { class: "campo" }, el("span", { class: "campo-et", text: "¿Repetiríamos?" }), repetir),
    r && el("button", { type: "button", class: "btn-primario", onclick: () => verRecuerdo(r.id) }, "Ver el recuerdo"),
    conSitio && el("button", { type: "button", class: "btn-plano", onclick: () => { cerrarPasaporte(); verEnMapa(r.id); } }, "🗺️ Ver en el mapa")
  );
}

async function guardarEnMes(reto, mes, cambios) {
  try {
    await apuntarEnMes(reto.id, mes, cambios);
    // la hoja se rehace con lo nuevo (las estrellas, el botón activo...)
    const actual = retoActual();
    if (actual && document.querySelector(".pp-mes")) abrirModal(fichaSellado(actual, estadoMes(actual, mes)));
  } catch (e) {
    aviso(mensajeError(e), "error");
  }
}

// ---- Elegir el país ----

const ALTO = 64; // px de cada casilla de la ruleta

function abrirRuleta(reto, mes) {
  const yaUsados = usados(reto, mes);
  const libres = PAISES_RULETA.filter((p) => !yaUsados.has(p.id));
  if (!libres.length) return abrirLista(reto, mes);

  const tira = el("div", { class: "ruleta-tira" });
  const ventana = el("div", { class: "ruleta-ventana" }, tira, el("div", { class: "ruleta-marco", "aria-hidden": "true" }));
  const resultado = el("p", { class: "ruleta-resultado", "aria-live": "polite" });
  const girar = el("button", { type: "button", class: "btn-primario" }, "🎲 ¡Girar!");
  const aceptar = el("button", { type: "button", class: "btn-primario oculto" }, "¡Vamos!");
  let elegido = null;

  const casilla = (p) => el("div", { class: "ruleta-casilla" }, el("span", { text: bandera(p.id) }), p.nombre);
  const relleno = () => libres[Math.floor(Math.random() * libres.length)];
  limpiar(tira);
  tira.append(casilla(relleno()));

  girar.addEventListener("click", () => {
    vibrar();
    elegido = relleno();
    const vueltas = 34 + Math.floor(Math.random() * 8);
    limpiar(tira);
    for (let i = 0; i < vueltas; i++) tira.append(casilla(relleno()));
    tira.append(casilla(elegido));
    tira.style.transition = "none";
    tira.style.transform = "translateY(0)";
    tira.getBoundingClientRect();
    tira.style.transition = "";
    tira.style.transform = `translateY(${-vueltas * ALTO}px)`;
    ventana.classList.add("girando");
    resultado.textContent = "";
    girar.disabled = true;
    aceptar.classList.add("oculto");
  });
  tira.addEventListener("transitionend", () => {
    if (!elegido) return;
    ventana.classList.remove("girando");
    ventana.classList.add("aterriza");
    setTimeout(() => ventana.classList.remove("aterriza"), 600);
    resultado.textContent = `${bandera(elegido.id)} ¡${elegido.nombre}! Toca cocina ${elegido.cocina}.`;
    girar.disabled = false;
    girar.textContent = "🎲 Otra vez";
    girar.classList.replace("btn-primario", "btn-plano");
    aceptar.textContent = `¡Vamos a por ${elegido.nombre}!`;
    aceptar.classList.remove("oculto");
  });
  aceptar.addEventListener("click", () => { vibrar(); guardarPais(reto, mes, { pais: elegido.id }, aceptar); });

  abrirModal(el("div", { class: "form pp-ruleta" },
    el("h2", { text: `🎲 ${mayus(MESES[mes])}: la ruleta` }),
    el("p", { class: "form-sub", text: `Sale una de las ${libres.length} cocinas que hay en Bilbao o Bizkaia y aún no habéis hecho.` }),
    ventana,
    resultado,
    aceptar,
    girar,
    el("button", { type: "button", class: "btn-plano", onclick: () => abrirLista(reto, mes) }, "Mejor lo elijo a mano")
  ));
}

function abrirLista(reto, mes) {
  const yaUsados = usados(reto, mes);
  const buscar = el("input", { type: "search", class: "buscador", placeholder: "Buscar país o cocina", autocomplete: "off" });
  const lista = el("div", { class: "pp-paises" });
  const otro = el("input", { type: "text", placeholder: "Otro que encontréis por aquí", maxlength: "40" });

  const pintar = () => {
    const q = buscar.value.trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
    limpiar(lista);
    PAISES
      .filter((p) => !q || `${p.nombre} ${p.cocina}`.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").includes(q))
      .forEach((p) => {
        const hecho = yaUsados.has(p.id);
        const b = el("button", { type: "button", class: "pp-pais" + (hecho ? " hecho" : ""), disabled: hecho || null },
          el("span", { class: "pp-pais-bandera", text: bandera(p.id) }),
          el("span", { class: "pp-pais-txt" }, el("strong", { text: p.nombre }), el("span", { text: hecho ? "ya está en el pasaporte" : `cocina ${p.cocina} · ${dondeHay(p)}` }))
        );
        b.addEventListener("click", () => { vibrar(); guardarPais(reto, mes, { pais: p.id }, b); });
        lista.append(b);
      });
  };
  buscar.addEventListener("input", pintar);
  pintar();

  const usarOtro = el("button", { type: "button", class: "btn-plano" }, "Usar");
  usarOtro.addEventListener("click", () => {
    const nombre = otro.value.trim();
    if (!nombre) { otro.focus(); return; }
    vibrar();
    guardarPais(reto, mes, { pais: "XX", nombre }, usarOtro);
  });

  abrirModal(el("div", { class: "form pp-elegir" },
    el("h2", { text: `${mayus(MESES[mes])}: ¿qué país?` }),
    buscar,
    lista,
    el("div", { class: "pp-otro" }, otro, usarOtro)
  ));
}

async function guardarPais(reto, mes, entrada, boton) {
  const p = datosPais(entrada);
  const s = estadoMes(reto, mes);
  const fin = new Date(reto.anio, mes + 1, 0);
  const fechaObjetivo = `${fin.getFullYear()}-${String(fin.getMonth() + 1).padStart(2, "0")}-${String(fin.getDate()).padStart(2, "0")}`;
  if (boton) boton.disabled = true;
  try {
    await elegirPaisDelMes(reto, mes, entrada, {
      titulo: `${p.bandera} ${p.titulo}`,
      nota: `${TITULO_RETO} · ${MESES[mes]} de ${reto.anio}`,
      fechaObjetivo,
      existe: s.estado === "elegido",
    }, store.persona.id);
    cerrarModal();
    aviso(`${p.bandera} ${mayus(MESES[mes])}: ${p.nombre}. ¡A buscar sitio!`);
  } catch (e) {
    console.error(e);
    aviso(mensajeError(e), "error");
    if (boton) boton.disabled = false;
  }
}
