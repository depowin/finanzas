// Qué icono le va a cada categoría por su nombre. Solo propone: lo pone la persona al editar la categoría o al revisar la lista entera.
import { AppError } from '../data/errors.js';
import { categoryTree } from '../domain/categories.js';
import { storedCategory, withIcon } from '../domain/icons.js';
import { plain } from '../import/values.js';

/** Por orden: manda lo primero que encaje. Emoticonos de 2019 o anteriores, para que los tengan también los móviles con algunos años. */
const WORDS = [
  [/compras? (por|en) internet|\bonline\b/, '📦 🛍️'], [/\bsueldos?\b|nomina|salario|paga extra/, '💼 💶 💰'], [/\bseguros?\b/, '🛡️ ☂️'], [/\bimpuestos?\b|hacienda/, '🧾 🏛️'], [/iglesia|diezmo|ofrenda|donativo|donacion/, '⛪ 🙏 💝'],
  [/violin|chelo/, '🎻'], [/guitarra/, '🎸'], [/piano/, '🎹'], [/musica|flauta|\bcoro\b/, '🎵 🎶 🎼'],
  [/restaurante|fuera de casa|\bfuera\b|\bbares\b/, '🍽️ 🍕 🍔'], [/\bcafes?\b|cafeteria/, '☕ 🍰'], [/panaderia/, '🥖 🥐'], [/domicilio/, '🛵 🍕'], [/super|comida|aliment|mercado|\bcompra\b/, '🛒 🍎 🥦'],
  [/limpieza/, '🧹 🧽'], [/drogueria|higiene|cosmetic|personal(es)?\b/, '🧴 🧼 💅'], [/peluquer/, '💇 ✂️'],
  [/gasolin|combustible|diesel|carburante/, '⛽'], [/aparcamiento|parking/, '🅿️'], [/autobus|\b(bus|tren|metro)\b|transporte publico/, '🚌 🚆 🚇'], [/\btaxi\b/, '🚕'], [/\bbici/, '🚲'], [/\bmoto\b/, '🏍️'], [/taller|reparacion|mantenimiento/, '🔧 🛠️'], [/coche|\bauto\b|vehiculo|transporte/, '🚗 🚙'], [/vacacion|viaje|hotel/, '🏖️ ✈️ 🧳'],
  [/mejora|reforma|bricolaje|\bobras?\b/, '🔨 🛠️ 🎨'], [/mueble|decoracion/, '🛋️ 🛏️'], [/electrodomestico|electronica|\baparatos?\b|tecnologia/, '🔌 💻'], [/alquiler|hipoteca/, '🔑 🏠'], [/\bcomunidad\b/, '🏢'],
  [/calefaccion|\bgas\b/, '🔥 🌡️'], [/\bluz\b|electric|suministro|energia/, '💡 ⚡'], [/\bagua\b|alcantarillado/, '💧 🚿'], [/basura/, '🗑️ ♻️'], [/internet|\bfibra\b/, '🌐 📶'], [/\bmovil|celular|telefono/, '📱 ☎️'], [/television|\btv\b|netflix|streaming|suscripcion|\bseries\b/, '📺 🍿'], [/\bradio\b/, '📻'],
  [/guarderia|\bhort\b|\bkita\b|juguete/, '🧸 🎠'], [/\butiles\b|papeleria/, '✏️ 🖍️'], [/escuela|colegio|\bclases?\b|educacion|formacion|\bcursos?\b|universidad/, '🎒 🏫 🎓'], [/\blibros?\b|revista|prensa/, '📚 📖'], [/juegos?\b/, '🎮 🎲 🧩'], [/\bpaga\b|taschengeld/, '👛 🐷'],
  [/farmacia|medicinas?\b|medicamento/, '💊'], [/dentista|dental/, '🦷'], [/\boptica\b|gafas/, '👓'], [/salud|medico|hospital/, '🩺 ❤️ 🏥'], [/calzado|zapato/, '👟 👞'], [/\bropa\b/, '👕 👗 🧥'],
  [/\bcine\b|teatro|pelicula|\bvideos?\b/, '🎬 🎭'], [/deporte|gimnasio/, '⚽ 🏋️ 🏊'], [/paseo|excursion|parque/, '🌳 🥾 🎡'], [/ocio|entretenimiento|cultura/, '🎉 🎭 🎨'], [/mascota|\b(perro|gato)\b|veterinari/, '🐶 🐱 🐾'], [/regalo/, '🎁 🎂'], [/jardin|planta/, '🌱 🌷'],
  [/\bhij|\bnin[oa]s?\b|\bbebes?\b|familia/, '🧒 👶 👧'], [/comision|\bbanco\b/, '🏦'], [/prestamo|credito|deuda/, '💳'], [/efectivo|cajero/, '💵'], [/\bgiros?\b|\benvios?\b/, '💸'], [/ayuda|subsidio|prestacion/, '🤝'], [/interes|dividend/, '📈'], [/reintegro|reembolso|devolucion/, '↩️'], [/\bventas?\b/, '🏷️'], [/\bingresos?\b/, '💰'], [/casa|vivienda|hogar/, '🏠 🏡'], [/^(otr[oa]s?|vari[oa]s)\b/, '📦 ✨']
].map(([find, icons]) => [find, icons.split(' ')]);
/** Los que se enseñan si el nombre no dice nada. */
const FIRST = '🏠 🛒 🍽️ 🚗 💡 📱 👕 💊 🎒 🎁 🎉'.split(' '), MORE = '☀️ ⭐ 🌙 🔔 🔒 📅 📷 🎤 🎧 🏆 🎯 🚀 ⛺ 🏔️ 🚴 🧘 🐟 🍷 🍺 🍦 🍓 🌍 👵 👴 👩 👨 👧 👦 💍 🕯️ 🎄'.split(' ');
export const ICONS = [...new Set([...FIRST, ...WORDS.flatMap(([, icons]) => icons), ...MORE])];
/** Los que van con ese nombre, del más propio al menos. */
export const iconsFor = name => { const t = plain(name); return [...new Set(WORDS.filter(([find]) => find.test(t)).flatMap(([, icons]) => icons))]; };

const MAX = 80;
/** Categorías que aún no tienen icono y el que se propone para cada una: [{ category, icon }]. */
export function proposeIcons({ data: { categories } }) {
  const tree = categoryTree(categories); return ['expense', 'income'].flatMap(tree.list).filter(c => !c.icon).map(category => ({ category, icon: iconsFor(category.name)[0] })).filter(({ category, icon }) => icon && withIcon(icon, category.name).length <= MAX);
}
/** picked: [{ id, icon }]. Solo cambia el icono. */
export function setIcons({ data: { categories } }, picked) {
  if (!picked.length) throw new AppError('Marca al menos una categoría.');
  return picked.map(({ id, icon }) => { const c = categories.find(x => x.id === id); if (!c) throw new AppError('Una de esas categorías ya no existe. Cierra y vuelve a abrir la lista.'); return { table: 'Categories', op: 'update', record: storedCategory({ ...c, icon }) }; });
}
