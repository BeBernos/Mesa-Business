// Carrinho (Compras): uma marca vale para um período e uma pessoa ("" = a família). Semana, mês e plano inteiro conversam
// porque a conta é feita por dia e por pessoa: cada pedaço (dia × pessoa) segue a marca mais nova que o cobre.
// Função pura, testada.

/** Marca que vale num pedaço. marcas: [{ de, ate, person, v, updated }]; empate: a do período menor. */
function vale(marcas, data, pid) {
  let r = null;
  for (const m of marcas) {
    if (data < m.de || data > m.ate || (m.person && m.person !== pid)) continue;
    if (!r || m.updated > r.updated || (m.updated === r.updated && m.de >= r.de && m.ate <= r.ate)) r = m;
  }
  return r && r.v !== "0" ? r.v : "";
}

/** Como está o item no que a tela mostra: { v: "1" (no carrinho) | "casa" (já tem) | "" (falta), falta: quanto falta comprar }.
 *  pedacos: [{ data, pid, qtd }] = em que dia e para quem ele vai. */
export function estadoDoItem(pedacos, marcas) {
  const vs = pedacos.map((x) => vale(marcas, x.data, x.pid));
  if (!vs.length || vs.some((v) => !v)) return { v: "", falta: pedacos.reduce((a, x, i) => a + (vs[i] ? 0 : x.qtd || 0), 0) };
  return { v: vs.every((v) => v === "casa") ? "casa" : "1", falta: 0 };
}
