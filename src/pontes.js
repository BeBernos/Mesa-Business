import { listaDeCompras, normalizarPlano, slug } from "../public/js/plan.js";
import { cleanStr, db, gravarChave, lerChave, lerMeta, lerPlanoBruto } from "./banco.js";
import { addDays } from "./schedule.js";

// ---------- ponte com o Pulse (app de treino): peso único, "treinou hoje?" e gasto do cardio (kcal) ----------
// Só o Worker do Pulse chama isto, pela ligação interna entre Workers (src/index.js → classe Ponte).
// Não existe rota pública: pela internet ninguém lê nem grava por aqui.

const PONTE_KINDS = new Set(["weight", "trained", "burn", "pulse"]); // pulse = agenda de treino ("1|HH:MM|Nome" ou "0")

/** Pesos de uma pessoa alterados depois de `since` (ms). Inclui apagados (deleted = 1). */
export async function ponteLer(env, person, since = 0) {
  const d = await db(env);
  const { results } = await d
    .prepare(`SELECT day, v, deleted, updated FROM log WHERE kind = 'weight' AND person = ? AND updated > ? ORDER BY updated LIMIT 2000`)
    .bind(cleanStr(person, 24), Number(since) || 0)
    .all();
  return { now: Date.now(), rows: results.map((r) => ({ day: r.day, kg: r.v == null ? null : Number(r.v), deleted: !!r.deleted, updated: r.updated })) };
}

/** Grava peso/treino/gasto vindos do Pulse. ops: [{ kind: "weight"|"trained"|"burn", person, day, v, deleted }]. */
export async function ponteGravar(env, ops) {
  if (!Array.isArray(ops) || !ops.length) return { written: 0 };
  const d = await db(env);
  const now = Date.now();
  const stmts = [];
  for (const [i, o] of ops.slice(0, 200).entries()) {
    if (!o || !PONTE_KINDS.has(o.kind) || !/^\d{4}-\d{2}-\d{2}$/.test(o.day || "")) continue;
    const person = cleanStr(o.person, 24);
    if (!person) continue;
    stmts.push(d.prepare(`INSERT INTO log (kind, day, person, k, v, deleted, updated, by) VALUES (?, ?, ?, '', ?, ?, ?, 'Pulse')
      ON CONFLICT(kind, day, person, k) DO UPDATE SET v = excluded.v, deleted = excluded.deleted, updated = excluded.updated, by = excluded.by`)
      .bind(o.kind, o.day, person, o.v == null ? null : cleanStr(String(o.v), 40), o.deleted ? 1 : 0, now + i));
  }
  if (stmts.length) await d.batch(stmts);
  return { written: stmts.length, now: now + stmts.length };
}

// ---------- ponte com a Cesta: preços dos itens da dieta (item 4.2 do roadmap) ----------
// A Cesta manda, ao trazer a lista da dieta, o preço por g/ml/un de cada item que ela ligou a um produto com preço.
// Aqui fica só isso (nome, unidade, preço) — a Mesa soma o custo de qualquer período e o Claude vê no contexto.

/** itens: [{ nome, unid: "g"|"ml"|"un", preco (R$ por g/ml/un) }]. Substitui os preços anteriores dos mesmos itens. */
export async function ponteGuardarPrecos(env, itens) {
  if (!Array.isArray(itens)) return { gravados: 0 };
  const atual = await precosCesta(env);
  const precos = { ...(atual?.precos || {}) };
  let n = 0;
  for (const i of itens.slice(0, 500)) {
    const nome = cleanStr(i?.nome, 80), preco = Number(i?.preco);
    if (!nome || !["g", "ml", "un"].includes(i.unid) || !(preco > 0 && preco < 1000)) continue;
    precos[`${slug(nome)}|${i.unid}`] = Math.round(preco * 1e6) / 1e6;
    n++;
  }
  if (n) await gravarChave(env, "precos-cesta", JSON.stringify({ quando: Date.now(), precos }));
  return { gravados: n };
}
export async function precosCesta(env) {
  const v = await lerChave(env, "precos-cesta");
  return v ? JSON.parse(v) : null;
}

// ---------- ponte com a Cesta (app do mercado): lista de compras da dieta ----------
// Só o Worker da Cesta chama isto, pela ligação interna entre Workers (classe Ponte). Devolve só o que vai para o
// carrinho (nome, quantidade, unidade, seção) — nada de refeições, peso ou saúde.

/** Lista de compras somada entre `de` e `ate` (AAAA-MM-DD, até 62 dias). Cada dia usa o plano mais novo que o cobre. */
export async function ponteCompras(env, de, ate) {
  const data = /^\d{4}-\d{2}-\d{2}$/;
  if (!data.test(de || "") || !data.test(ate || "") || de > ate) return { erro: "Período inválido", itens: [], planos: [] };
  if (addDays(de, 61) < ate) ate = addDays(de, 61);
  const meta = await lerMeta(env);
  const planos = meta.history.filter((h) => h.kind === "v2");
  // trechos seguidos de dias com o mesmo plano (somar por trecho evita arredondar dia a dia)
  const trechos = [];
  let semPlano = 0;
  for (let d = de; d <= ate; d = addDays(d, 1)) {
    const h = planos.find((x) => x.from <= d && d <= x.to);
    if (!h) { semPlano++; continue; }
    const ult = trechos[trechos.length - 1];
    if (ult && ult.id === h.id && addDays(ult.ate, 1) === d) ult.ate = d;
    else trechos.push({ id: h.id, titulo: h.title, de: d, ate: d });
  }
  // a opção que a pessoa trocou no app vale também para o mercado
  const { results } = await (await db(env)).prepare(`SELECT day, person, k, v FROM log WHERE kind = 'swap' AND deleted = 0 AND day >= ? AND day <= ?`).bind(de, ate).all();
  const trocas = new Map(results.map((r) => [`${r.day}|${r.person}|${r.k}`, r.v]));
  const acc = new Map();
  const cache = new Map();
  for (const t of trechos) {
    if (!cache.has(t.id)) cache.set(t.id, normalizarPlano((await lerPlanoBruto(env, t.id)) || "").plano);
    const plano = cache.get(t.id);
    if (!plano) continue;
    for (const { categoria, itens } of listaDeCompras(plano, t.de, t.ate, undefined, (d, pid, id) => trocas.get(`${d}|${pid}|${id}`))) {
      for (const it of itens) {
        const k = `${it.nome}|${it.unid}`;
        const cur = acc.get(k) || { categoria, nome: it.nome, unid: it.unid, qtd: null };
        if (it.qtd != null) cur.qtd = (cur.qtd || 0) + it.qtd;
        acc.set(k, cur);
      }
    }
  }
  return { de, ate, semPlano, planos: [...new Set(trechos.map((t) => t.titulo))], itens: [...acc.values()] };
}

// exportado para os testes
