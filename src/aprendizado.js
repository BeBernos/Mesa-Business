import { ddmm, difDias, slug } from "../public/js/plan.js";

// Plano que aprende: confere o plano novo contra o que a família já mostrou. Só avisa, nunca barra. Função pura, testada.
const DIAS_SEM_AJUSTE = 21;

/** itensTirados: { pessoa: [{ item, tirou, de }] } (do contexto); recusados: [{ pessoa, titulo }] que a criança não quis. → [avisos] */
export function avisosDoAprendizado(plano, itensTirados, recusados) {
  const out = [], nome = (pid) => plano.pessoas.find((p) => p.id === pid)?.nome || pid;
  const refs = (pid) => plano.dias.flatMap((d) => (d.refeicoes[pid] || []).map((m) => ({ data: d.data, m })));

  for (const [pid, itens] of Object.entries(itensTirados)) for (const x of itens) {
    if (x.tirou / x.de < 1 / 3) continue;
    const n = refs(pid).filter(({ m }) => m.itens.some((it) => slug(it.nome) === slug(x.item))).length;
    if (n) out.push(`${nome(pid)} tirou "${x.item}" em ${x.tirou} de ${x.de} refeições, e ele volta em ${n} refeições deste plano. Troque ou tire, refazendo a conta do dia`);
  }

  const vezes = new Map();
  for (const r of recusados) { const k = `${r.pessoa}|${slug(r.titulo)}`; vezes.set(k, { ...r, n: (vezes.get(k)?.n || 0) + 1 }); }
  for (const r of vezes.values()) {
    const n = refs(r.pessoa).filter(({ m }) => slug(m.titulo) === slug(r.titulo)).length;
    if (r.n >= 2 && n) out.push(`${nome(r.pessoa)} não quis "${r.titulo}" ${r.n} vezes, e o prato volta ${n} vezes neste plano. Troque`);
  }

  // mesmo prato, na mesma refeição, para duas pessoas ou mais, sem familia: true (é o que mostra a porção dos outros na ficha)
  const semMarca = new Set();
  for (const d of plano.dias) {
    const pratos = new Map();
    for (const ms of Object.values(d.refeicoes)) for (const m of ms) {
      if (!["almoco", "jantar"].includes(m.tipo) || !m.titulo) continue;
      const k = `${m.tipo}|${slug(m.titulo.replace(/\(.*?\)/g, ""))}`;
      pratos.set(k, [...(pratos.get(k) || []), m]);
    }
    for (const l of pratos.values()) if (l.length > 1 && !l.some((m) => m.familia)) semMarca.add(d.data);
  }
  if (semMarca.size) out.push(`Falta "familia": true em almoços ou jantares com o mesmo prato para mais de uma pessoa, em ${semMarca.size} dia(s) (${[...semMarca].slice(0, 4).map(ddmm).join(", ")}${semMarca.size > 4 ? "…" : ""})`);

  const total = difDias(plano.inicio, plano.fim) + 1;
  if (total > DIAS_SEM_AJUSTE) out.push(`Plano de ${total} dias: passe do meio só com um ajuste. Combine com o Rafael uma revisão por volta de ${ddmm(plano.dias[Math.floor(plano.dias.length / 2)].data)} (peso, itens tirados e adesão) ou faça o plano mais curto`);
  return out;
}
