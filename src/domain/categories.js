// Categorías en dos niveles: principales y subcategorías. Una subcategoría es una categoría con parentId.
export function categoryTree(categories) {
  const byId = new Map(categories.map(c => [c.id, c])), above = id => { const p = byId.get(id)?.parentId; return p && p !== id && byId.has(p) ? p : null; };
  // Solo hay dos niveles: si alguien escribe un tercero a mano en la hoja, se muestra como principal.
  const parent = id => { const p = above(id); return p && !above(p) ? p : null; };
  const root = id => parent(id) ?? id ?? null, subs = new Map(); for (const c of [...categories].sort((a, b) => a.name.localeCompare(b.name, 'es'))) if (parent(c.id)) subs.set(c.parentId, [...(subs.get(c.parentId) ?? []), c]);
  return {
    root, parent, isRoot: c => !parent(c.id), subs: id => subs.get(id) ?? [],
    /** ¿Está cat en esa categoría o en una de sus subcategorías? */
    within: (id, cat) => cat === id || (Boolean(cat) && parent(cat) === id),
    /** Las de un tipo en orden: cada principal seguida de sus subcategorías. */
    list: kind => categories.filter(c => c.kind === kind && !parent(c.id)).sort((a, b) => a.name.localeCompare(b.name, 'es')).flatMap(c => [c, ...(subs.get(c.id) ?? [])]),
    /** «Ocio › Restaurantes» */
    label: id => { const c = byId.get(id), p = byId.get(parent(id)); return c ? p ? `${p.name} › ${c.name}` : c.name : null; }
  };
}
/**
 * Lo que costarán las categorías: en cada una, el mayor entre su límite y lo ya conocido. El límite de una subcategoría
 * está dentro del de su categoría, así que no se suman los dos. limits y known: Map de categoría a céntimos.
 */
export function costOf(tree, limits, known = new Map()) {
  const roots = new Map(), at = r => { if (!roots.has(r)) roots.set(r, 0); return r; };
  for (const id of new Set([...limits.keys(), ...known.keys()])) { const r = at(tree.root(id)); roots.set(r, roots.get(r) + (id === r ? known.get(id) || 0 : Math.max(limits.get(id) || 0, known.get(id) || 0))); }
  return [...roots].reduce((n, [r, inside]) => n + Math.max(limits.get(r) || 0, inside), 0);
}
