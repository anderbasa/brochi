// Países (y sus cocinas) para el reto "La vuelta al mundo en 12 cenas".
// Solo están los que se pueden comer cerca de casa: buscado en diciembre de
// 2026 en guías y webs de restaurantes de Bilbao y Bizkaia (sin nombres de
// sitios: eso lo elegís vosotros).
//
// `id`     código ISO de dos letras: de ahí sale la bandera (emoji)
// `cocina` en femenino, para "Cocina italiana", "cocina japonesa"...
// `zona`   dónde hay: "bilbao", "bizkaia" (fuera de Bilbao) o "euskadi"
//          (habría que ir a Vitoria o Donostia; la ruleta no los saca)
// `donde`  pista del pueblo o ciudad, si no es Bilbao
// `pocos`  solo se encontraron uno o dos sitios: mejor mirar antes si siguen
//
// Si queréis uno que no está, se puede escribir a mano ("Otro país").

export const PAISES = [
  // En Bilbao
  { id: "DE", nombre: "Alemania", cocina: "alemana", zona: "bilbao", pocos: true },
  { id: "BO", nombre: "Bolivia", cocina: "boliviana", zona: "bilbao", pocos: true },
  { id: "CN", nombre: "China", cocina: "china", zona: "bilbao" },
  { id: "CO", nombre: "Colombia", cocina: "colombiana", zona: "bilbao" },
  { id: "KR", nombre: "Corea", cocina: "coreana", zona: "bilbao", pocos: true },
  { id: "CU", nombre: "Cuba", cocina: "cubana", zona: "bilbao", pocos: true },
  { id: "EG", nombre: "Egipto", cocina: "egipcia", zona: "bilbao", pocos: true },
  { id: "ES", nombre: "España", cocina: "española", zona: "bilbao" },
  { id: "US", nombre: "Estados Unidos", cocina: "americana", zona: "bilbao" },
  { id: "FR", nombre: "Francia", cocina: "francesa", zona: "bilbao" },
  { id: "GE", nombre: "Georgia", cocina: "georgiana", zona: "bilbao", pocos: true },
  { id: "GR", nombre: "Grecia", cocina: "griega", zona: "bilbao" },
  { id: "IN", nombre: "India", cocina: "india", zona: "bilbao" },
  { id: "IE", nombre: "Irlanda", cocina: "irlandesa", zona: "bilbao", pocos: true },
  { id: "IT", nombre: "Italia", cocina: "italiana", zona: "bilbao" },
  { id: "JP", nombre: "Japón", cocina: "japonesa", zona: "bilbao" },
  { id: "LB", nombre: "Líbano", cocina: "libanesa", zona: "bilbao" },
  { id: "MA", nombre: "Marruecos", cocina: "marroquí", zona: "bilbao" },
  { id: "MX", nombre: "México", cocina: "mexicana", zona: "bilbao" },
  { id: "NP", nombre: "Nepal", cocina: "nepalí", zona: "bilbao" },
  { id: "PE", nombre: "Perú", cocina: "peruana", zona: "bilbao" },
  { id: "PT", nombre: "Portugal", cocina: "portuguesa", zona: "bilbao", pocos: true },
  { id: "GB", nombre: "Reino Unido", cocina: "británica", zona: "bilbao", pocos: true },
  { id: "TH", nombre: "Tailandia", cocina: "tailandesa", zona: "bilbao" },
  { id: "TR", nombre: "Turquía", cocina: "turca", zona: "bilbao" },
  { id: "VE", nombre: "Venezuela", cocina: "venezolana", zona: "bilbao" },
  { id: "VN", nombre: "Vietnam", cocina: "vietnamita", zona: "bilbao" },
  // En Bizkaia, fuera de Bilbao
  { id: "AR", nombre: "Argentina", cocina: "argentina", zona: "bizkaia" },
  { id: "BR", nombre: "Brasil", cocina: "brasileña", zona: "bizkaia", donde: "Barakaldo" },
  // En Euskadi (excursión)
  { id: "IR", nombre: "Irán", cocina: "persa", zona: "euskadi", donde: "Vitoria" },
];

// Lo que puede salir en la ruleta: lo que hay en Bilbao y en Bizkaia
export const PAISES_RULETA = PAISES.filter((p) => p.zona !== "euskadi");

const POR_ID = new Map(PAISES.map((p) => [p.id, p]));

// "en Bilbao", "en Bizkaia (Barakaldo)", "en Euskadi (Vitoria)"...
export function dondeHay(p) {
  const zona = { bilbao: "en Bilbao", bizkaia: "en Bizkaia", euskadi: "en Euskadi" }[p.zona] || "";
  return zona + (p.donde ? ` (${p.donde})` : "") + (p.pocos ? " · pocos sitios" : "");
}

// Bandera a partir del código (dos "letras regionales" de Unicode)
export function bandera(id) {
  if (!/^[A-Z]{2}$/.test(id || "") || id === "XX") return "🌍";
  return String.fromCodePoint(...[...id].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

// Datos de un país tal como se guarda en el reto: { pais: "IT" } o, si se
// escribió a mano, { pais: "XX", nombre: "Hawái" }
export function datosPais(entrada) {
  if (!entrada?.pais) return null;
  const p = POR_ID.get(entrada.pais);
  if (p) return { ...p, bandera: bandera(p.id), titulo: `Cocina ${p.cocina}` };
  const nombre = (entrada.nombre || "Otro país").trim();
  return { id: "XX", nombre, cocina: null, bandera: "🌍", titulo: `Cocina de ${nombre}` };
}
