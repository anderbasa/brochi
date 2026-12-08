// Países (y sus cocinas) para el reto "La vuelta al mundo en 12 cenas".
// `id` es el código ISO de dos letras: de ahí sale la bandera (emoji).
// `cocina` va en femenino para "Cocina italiana", "cocina japonesa"...
// Si queréis uno que no está, se puede escribir a mano ("Otro país").

export const PAISES = [
  { id: "ES", nombre: "España", cocina: "española" },
  { id: "IT", nombre: "Italia", cocina: "italiana" },
  { id: "FR", nombre: "Francia", cocina: "francesa" },
  { id: "GR", nombre: "Grecia", cocina: "griega" },
  { id: "PT", nombre: "Portugal", cocina: "portuguesa" },
  { id: "JP", nombre: "Japón", cocina: "japonesa" },
  { id: "CN", nombre: "China", cocina: "china" },
  { id: "KR", nombre: "Corea", cocina: "coreana" },
  { id: "TH", nombre: "Tailandia", cocina: "tailandesa" },
  { id: "VN", nombre: "Vietnam", cocina: "vietnamita" },
  { id: "IN", nombre: "India", cocina: "india" },
  { id: "NP", nombre: "Nepal", cocina: "nepalí" },
  { id: "PK", nombre: "Pakistán", cocina: "pakistaní" },
  { id: "ID", nombre: "Indonesia", cocina: "indonesia" },
  { id: "MY", nombre: "Malasia", cocina: "malaya" },
  { id: "PH", nombre: "Filipinas", cocina: "filipina" },
  { id: "LB", nombre: "Líbano", cocina: "libanesa" },
  { id: "SY", nombre: "Siria", cocina: "siria" },
  { id: "TR", nombre: "Turquía", cocina: "turca" },
  { id: "IR", nombre: "Irán", cocina: "persa" },
  { id: "IL", nombre: "Israel", cocina: "israelí" },
  { id: "GE", nombre: "Georgia", cocina: "georgiana" },
  { id: "MA", nombre: "Marruecos", cocina: "marroquí" },
  { id: "EG", nombre: "Egipto", cocina: "egipcia" },
  { id: "ET", nombre: "Etiopía", cocina: "etíope" },
  { id: "SN", nombre: "Senegal", cocina: "senegalesa" },
  { id: "NG", nombre: "Nigeria", cocina: "nigeriana" },
  { id: "MX", nombre: "México", cocina: "mexicana" },
  { id: "PE", nombre: "Perú", cocina: "peruana" },
  { id: "AR", nombre: "Argentina", cocina: "argentina" },
  { id: "BR", nombre: "Brasil", cocina: "brasileña" },
  { id: "VE", nombre: "Venezuela", cocina: "venezolana" },
  { id: "CO", nombre: "Colombia", cocina: "colombiana" },
  { id: "CL", nombre: "Chile", cocina: "chilena" },
  { id: "CU", nombre: "Cuba", cocina: "cubana" },
  { id: "DO", nombre: "República Dominicana", cocina: "dominicana" },
  { id: "JM", nombre: "Jamaica", cocina: "jamaicana" },
  { id: "US", nombre: "Estados Unidos", cocina: "americana" },
  { id: "GB", nombre: "Reino Unido", cocina: "británica" },
  { id: "IE", nombre: "Irlanda", cocina: "irlandesa" },
  { id: "DE", nombre: "Alemania", cocina: "alemana" },
  { id: "AT", nombre: "Austria", cocina: "austriaca" },
  { id: "CH", nombre: "Suiza", cocina: "suiza" },
  { id: "BE", nombre: "Bélgica", cocina: "belga" },
  { id: "HU", nombre: "Hungría", cocina: "húngara" },
  { id: "PL", nombre: "Polonia", cocina: "polaca" },
  { id: "UA", nombre: "Ucrania", cocina: "ucraniana" },
  { id: "RU", nombre: "Rusia", cocina: "rusa" },
  { id: "SE", nombre: "Suecia", cocina: "sueca" },
];

const POR_ID = new Map(PAISES.map((p) => [p.id, p]));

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
