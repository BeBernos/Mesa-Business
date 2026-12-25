import { lerDia, sintomaDoFechamento } from "../public/js/diario.js";
import { VEREDITOS, comidaXSintoma, custoDaLista, feitoNoDia, historicoTestes, lerAgendaPulse, listaDeCompras, metaAgua, metaDoDia, normalizarPlano, planoDoDia, semanas, tendenciaPeso, totais } from "../public/js/plan.js";
import { gastoReal, metaAguaNoDia } from "../public/js/metas.js";
import { cfgTratamento, lerSintoma } from "../public/js/tratamento.js";
import { avisosDoAprendizado } from "./aprendizado.js";
import { STATUS_IDEIA, cleanStr, db, gravarChave, idAnalise, lerAnalises, lerChave, lerIdeias, lerItens, lerMeta, lerPlanoBruto, tzOf } from "./banco.js";
import { REGRAS, exemploDoFormato } from "./mcp.js";
import { publicar } from "./planos.js";
import { precosCesta } from "./pontes.js";
import { pushMany } from "./push.js";
import { addDays, localDate } from "./schedule.js";
import { b64u } from "./webpush.js";

// ---------- conector do Claude (MCP) ----------
// URL secreta: /mcp/<token>. Quem tem a URL lê e publica o plano — ela fica só nos Conectores do Claude do Rafael.
// shortcut: segredo na URL em vez de OAuth; se um dia a URL precisar circular, trocar por OAuth (workers-oauth-provider).

export async function tokenMcp(env, novo = false) {
  let t = novo ? null : await lerChave(env, "mcp_token");
  if (!t) { t = b64u(crypto.getRandomValues(new Uint8Array(24))); await gravarChave(env, "mcp_token", t); }
  return t;
}

const lerJsonSeguro = (v) => { try { return JSON.parse(v); } catch (e) { return v; } };

/** O plano em vigor hoje (ou o mais novo), já normalizado. */
export async function planoVigente(env, hoje) {
  const meta = await lerMeta(env);
  const v2 = meta.history.filter((h) => h.kind === "v2");
  const info = v2.find((h) => h.from <= hoje && hoje <= h.to) || v2[0];
  if (!info) return { info: null, bruto: null, plano: null, historico: meta.history };
  const bruto = await lerPlanoBruto(env, info.id);
  return { info, bruto, plano: bruto && normalizarPlano(bruto).plano, historico: meta.history };
}

/** Itens que a pessoa tirou 3 vezes ou mais das refeições que comeu ("só parte"), para o próximo plano trocar.
 *  `dias` = dias do plano que valia em cada data; valor(kind, dia, pessoa, refeicao) → v do registro. Trocar a refeição toda não conta. */
export function itensTirados(dias, valor) {
  const conta = {};
  for (const d of dias) for (const [pid, refs] of Object.entries(d.refeicoes)) for (const m of refs) {
    if (valor("eaten", d.data, pid, m.id) == null || Number(valor("swap", d.data, pid, m.id))) continue; // opção trocada: os itens são outros
    const p = lerJsonSeguro(valor("partial", d.data, pid, m.id)) || {};
    if (p.outra && !p.tambem) continue;
    for (const nome of new Set(m.itens.map((it) => it.nome))) {
      const x = ((conta[pid] ||= {})[nome] ||= { item: nome, tirou: 0, de: 0 });
      x.de++;
      if (p.fora?.includes(nome)) x.tirou++;
    }
  }
  return Object.fromEntries(Object.entries(conta).map(([pid, itens]) => [pid, Object.values(itens).filter((x) => x.tirou >= 3).sort((a, b) => b.tirou - a.tirou)]).filter(([, l]) => l.length));
}

/** plano_atual em partes: o plano inteiro passa de 200 KB e não cabe numa leitura do Claude. */
export function planoEmPartes(bruto, { de, ate, sem_dias } = {}) {
  if (!bruto) return "Nenhum plano publicado ainda.";
  if (!de && !ate && !sem_dias && bruto.length <= 60000) return bruto;
  const { dias = [], ...cabecalho } = JSON.parse(bruto);
  const datas = dias.map((d) => d.data);
  if (sem_dias || (!de && !ate)) return { ...cabecalho, datas, proximo: "Peça os dias com de/ate (até 7 por vez)." };
  const parte = dias.filter((d) => (!de || d.data >= de) && (!ate || d.data <= ate));
  if (parte.length > 10) throw new Error(`São ${parte.length} dias: peça no máximo 10 por vez (de/ate).`);
  return { dias: parte, datas };
}

const REGISTRO_DO_DIA = new Set(["eaten", "skip", "partial", "swap", "water", "day", "symptom", "aceite", "dose", "sideeffect", "checkin", "feedback"]);
const ehData = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || "");

/** Período pedido: de/ate (semana passada, mês…) ou os últimos `dias`. Futuro vira hoje; no máximo 1 ano para trás. */
export function periodoDoContexto(hoje, { dias, de, ate } = {}) {
  const fim = ehData(ate) && ate < hoje ? ate : hoje;
  let desde = ehData(de) ? de : addDays(hoje, -Math.max(7, Math.min(120, Number(dias) || 45)));
  if (desde < addDays(hoje, -365)) desde = addDays(hoje, -365);
  if (desde > fim) throw new Error(`Período vazio: de (${de}) depois de ate (${fim}).`);
  return { desde, fim };
}

/** Listas registro a registro: um mês passa de 40 KB. Sem pedir, vem só o nome e quantos são; o dia já vem resumido em resumoPorDia. */
const DETALHES = ["pesos", "feedbackDiario", "fechamentosSemanais", "diarioDeSintomas", "resultadosDeTestes", "respostasDasPerguntas", "refeicoesComidasEmParte", "refeicoesPuladas",
  "trocasDeOpcao", "naoTreinou", "aguaMl", "dosesTomadas", "efeitosColaterais", "fechamentosDoDia", "analisesAnteriores", "agendaDeTreinoDoPulse", "aceitacaoCrianca", "custoDaDieta"];

/** O contexto inteiro → o que vai para o Claude: resumo + só as listas pedidas em `detalhes` (["tudo"] = todas). */
export function enxugar(tudo, detalhes) {
  const quer = new Set(Array.isArray(detalhes) ? detalhes : []), erradas = [...quer].filter((x) => x !== "tudo" && !DETALHES.includes(x));
  if (erradas.length) throw new Error(`detalhes desconhecidos: ${erradas.join(", ")}. Use ${DETALHES.join(", ")} ou tudo.`);
  if (quer.has("tudo")) return tudo;
  const out = {}, ha = {};
  for (const [k, v] of Object.entries(tudo)) {
    if (!DETALHES.includes(k) || quer.has(k)) { out[k] = v; continue; }
    const n = Array.isArray(v) ? v.length : Object.values(v || {}).reduce((t, x) => t + (Array.isArray(x) ? x.length : 1), 0);
    if (n) ha[k] = n;
  }
  if (!quer.has("pesos")) out.ultimosPesos = Object.fromEntries(Object.entries(tudo.pesos).map(([pid, l]) => [pid, l.slice(-6)]));
  if (!quer.has("analisesAnteriores")) out.ultimasAnalises = Object.fromEntries(Object.entries(tudo.analisesAnteriores).filter(([, l]) => l.length).map(([pid, l]) => [pid, l.map(({ data, titulo }) => `${data} · ${titulo}`)]));
  return { ...out, detalhesDisponiveis: ha, comoPedirDetalhes: 'Chame de novo com detalhes: ["nome", ...] (os nomes de detalhesDisponiveis, com quantos registros há) e, se puder, um período menor com de/ate. Peça só o que for usar; antes de escrever uma análise, leia analisesAnteriores.' };
}

/** Um objeto curto por dia com registro, só com o que aconteceu. `registros`: as linhas daquele dia e daquela pessoa. */
function resumoDoDia(dia, { refs, feito, incompleto, feitas, marcadas }, registros, crianca) {
  const de = (kind) => registros.filter((x) => x.kind === kind), partes = de("partial").map((x) => lerJsonSeguro(x.v)).filter((p) => p && typeof p === "object");
  const f = de("day")[0] && lerDia(de("day")[0].v), sint = f && Object.fromEntries(Object.entries(f.sintomas).filter(([, n]) => n)), conta = (v) => de("aceite").filter((x) => x.v === v).length;
  const o = {
    dia, refeicoes: refs.length ? `${feitas} comidas, ${marcadas} marcadas de ${refs.length}` : null,
    ...(crianca ? { comeuBem: conta("bem"), comeuPouco: conta("pouco"), recusou: conta("recusou") } : { kcal: feito.kcal, proteina: feito.proteina }),
    faltaCaloriaDe: incompleto, foraDoPlano: partes.filter((p) => p.outra).map((p) => `${p.outra}${p.outraKcal ? ` (${Math.round(p.outraKcal)} kcal)` : ""}`), tirou: [...new Set(partes.filter((p) => !p.outra || p.tambem).flatMap((p) => p.fora || []))],
    trocas: de("swap").filter((x) => Number(x.v)).length, aguaMl: Number(de("water")[0]?.v) || 0, naoTreinou: de("trained")[0]?.v === "0",
    humor: f?.humor, energia: f?.energia, fome: f?.fome, bristol: f?.bristol, sintomas0a3: sint && Object.keys(sint).length ? sint : f?.perguntou ? "nenhum" : null, comentario: f?.texto,
    sintomasAnotados: de("symptom").map((x) => lerSintoma(x.v).rotulo), efeitos: de("sideeffect").map((x) => lerJsonSeguro(x.v)?.texto), doses: de("dose").filter((x) => x.v === "1").length,
    respostas: de("checkin").map((x) => `${x.k}: ${x.v}`),
  };
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v && (!Array.isArray(v) || v.length)));
}

async function contextoFamilia(env, a = {}) {
  const hoje = localDate(Date.now(), tzOf(env));
  const { desde, fim } = periodoDoContexto(hoje, a);
  const { info, plano, historico } = await planoVigente(env, hoje);
  const { results } = await (await db(env))
    .prepare(`SELECT kind, day, person, k, v, updated FROM log WHERE deleted = 0 AND day >= ? AND kind IN ('weight','feedback','symptom','test','eaten','skip','swap','trained','partial','checkin','water','aceite','pulse','dose','sideeffect','day','week') ORDER BY day`)
    .bind(addDays(hoje, -365)).all();
  const r = results.filter((x) => x.kind === "weight" || x.kind === "test" || (x.day >= desde && x.day <= fim)); // peso e testes: o ano todo
  const valor = new Map(results.map((x) => [`${x.kind}|${x.day}|${x.person}|${x.k}`, x.v]));
  const por = (kind) => r.filter((x) => x.kind === kind);

  // cada dia do período pelo plano que valia nele (mês passado, ou antes de um plano novo, é de outro plano)
  const tz = tzOf(env), abertos = new Map([[info?.id, plano]]), vividos = [];
  const enviadoEm = new Map(historico.map((h) => [h.uploadedAt || 0, localDate(h.uploadedAt || 0, tz)]));
  for (let d = desde; d <= fim; d = addDays(d, 1)) {
    const h = planoDoDia(historico, d, (ms) => enviadoEm.get(ms));
    if (!h) continue;
    if (!abertos.has(h.id)) abertos.set(h.id, await lerPlanoBruto(env, h.id).then((b) => b && normalizarPlano(b).plano).catch(() => null));
    const dia = abertos.get(h.id)?.dias.find((x) => x.data === d);
    if (dia) vividos.push(dia);
  }
  const agoraHm = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
  const adesao = {}, naoQuis = new Set(por("aceite").filter((x) => x.v === "recusou").map((x) => `${x.day}|${x.person}|${x.k}`));
  const feitosEm = new Set(por("eaten").filter((x) => !naoQuis.has(`${x.day}|${x.person}|${x.k}`)).map((x) => `${x.day}|${x.person}|${x.k}`));
  // dia "com registro" = a pessoa anotou qualquer coisa nele (comida, pulei, água, fechamento, sintoma…): separa "não seguiu" de "não abriu o app"
  const comRegistro = new Set(r.filter((x) => REGISTRO_DO_DIA.has(x.kind)).map((x) => `${x.day}|${x.person}`));
  const respondidas = new Set([...feitosEm, ...naoQuis, ...por("skip").map((x) => `${x.day}|${x.person}|${x.k}`)]);
  for (const d of vividos) {
    for (const [pid, todas] of Object.entries(d.refeicoes)) {
      // hoje só conta o que já passou (ou já foi respondido): a refeição que ainda vem não é falta
      const refs = todas.filter((m) => d.data < hoje || m.hora <= agoraHm || respondidas.has(`${d.data}|${pid}|${m.id}`));
      const a = (adesao[pid] ||= { refeicoesPlanejadas: 0, marcadasComoFeitas: 0, diasDoPlano: 0, diasComRegistro: 0, planejadasNosDiasComRegistro: 0, feitasNosDiasComRegistro: 0 });
      const feitas = refs.filter((m) => feitosEm.has(`${d.data}|${pid}|${m.id}`)).length;
      a.refeicoesPlanejadas += refs.length;
      a.marcadasComoFeitas += feitas;
      a.diasDoPlano++;
      if (comRegistro.has(`${d.data}|${pid}`)) { a.diasComRegistro++; a.planejadasNosDiasComRegistro += refs.length; a.feitasNosDiasComRegistro += feitas; }
    }
  }
  for (const [pid, a] of Object.entries(adesao)) {
    const pct = (x, y) => (y ? Math.round((x / y) * 100) : null);
    a.percentual = pct(a.marcadasComoFeitas, a.refeicoesPlanejadas);
    a.percentualNosDiasComRegistro = pct(a.feitasNosDiasComRegistro, a.planejadasNosDiasComRegistro);
    // marcações que podem ter sido feitas só para cumprir tabela: num dia depois do dia da refeição, ou 3+ em 2 minutos
    const comi = por("eaten").filter((x) => x.person === pid && x.updated);
    a.marcadasDepoisDoDia = comi.filter((x) => localDate(x.updated, tz) > x.day).length;
    a.marcadasEmLote = comi.filter((x) => comi.filter((y) => Math.abs(y.updated - x.updated) <= 120e3).length >= 3).length;
  }
  const pesos = {};
  for (const x of por("weight")) (pesos[x.person] ||= []).push([x.day, Number(x.v)]);

  // o dia de cada um, resumido: a média de calorias só vale junto da parte das refeições que foi marcada
  const doDia = new Map(), resumoPorDia = {}, consumo = {}, paraGasto = {};
  for (const x of r) { const k = `${x.day}|${x.person}`; if (!doDia.has(k)) doDia.set(k, []); doDia.get(k).push(x); }
  for (const d of vividos) for (const p of plano?.pessoas || []) {
    const refs = d.refeicoes[p.id] || [], ler = (kind, id) => valor.get(`${kind}|${d.data}|${p.id}|${id}`);
    const c = feitoNoDia(refs, ler), marcadas = refs.filter((m) => respondidas.has(`${d.data}|${p.id}|${m.id}`)).length, feitas = refs.filter((m) => feitosEm.has(`${d.data}|${p.id}|${m.id}`)).length;
    if (comRegistro.has(`${d.data}|${p.id}`)) (resumoPorDia[p.id] ||= []).push(resumoDoDia(d.data, { refs, ...c, feitas, marcadas }, doDia.get(`${d.data}|${p.id}`), p.crianca));
    if (p.crianca || d.data >= hoje || !refs.length) continue; // hoje está pela metade
    const s = (consumo[p.id] ||= { dias: 0, kcal: 0, proteina: 0, marcadas: 0, total: 0, incompletos: 0 });
    s.dias++; s.kcal += c.feito.kcal; s.proteina += c.feito.proteina; s.marcadas += marcadas; s.total += refs.length; s.incompletos += c.incompleto.length ? 1 : 0;
    (paraGasto[p.id] ||= []).push({ data: d.data, kcal: c.feito.kcal, bom: marcadas === refs.length && !c.incompleto.length && ler("checkin", "fuga") == null });
  }
  const mediaDeConsumo = Object.fromEntries(Object.entries(consumo).map(([pid, s]) => [pid, { kcalPorDia: Math.round(s.kcal / s.dias), proteinaPorDia: Math.round(s.proteina / s.dias),
    refeicoesMarcadas: `${Math.round((s.marcadas / s.total) * 100)}%`, dias: s.dias, diasComCaloriaFaltando: s.incompletos }]));
  const aguaDe = Object.fromEntries((plano?.pessoas || []).filter((p) => !p.crianca).map((p) => {
    const m = metaAguaNoDia(metaAgua(plano, p.id, pesos[p.id]?.at(-1)?.[1]), hoje, (d) => Number(valor.get(`water|${d}|${p.id}|`)) || 0);
    return [p.id, { metaDeHojeMl: m.ml, metaFinalMl: m.final }];
  }));
  return enxugar({
    hoje, periodoAnalisado: { de: desde, ate: fim },
    planoAtual: info && plano ? { id: info.id, titulo: plano.titulo, de: plano.inicio, ate: plano.fim, publicadoPor: info.by || "",
      pessoas: plano.pessoas.map((p) => ({ id: p.id, nome: p.nome, resumo: p.resumo, metas: p.metas, restricoes: p.restricoes, alergias: p.alergias, suplementos: p.suplementos })) } : null,
    planosAnteriores: historico.slice(0, 6).map((h) => ({ titulo: h.title, de: h.from, ate: h.to })),
    pesos,
    tendenciaDePeso: Object.fromEntries((plano?.pessoas || []).filter((p) => !p.crianca && pesos[p.id]).map((p) => { const t = tendenciaPeso(pesos[p.id].sort(([a], [b]) => (a < b ? -1 : 1))); return [p.id, { mediaDe7Dias: t.media, kgPorSemana: t.porSemana }]; })),
    feedbackDiario: por("feedback").filter((x) => x.k === "dia").map((x) => ({ dia: x.day, pessoa: x.person, ...lerJsonSeguro(x.v) })),
    fechamentosSemanais: por("feedback").filter((x) => x.k === "semana").map((x) => ({ semanaDesde: x.day, pessoa: x.person, ...lerJsonSeguro(x.v) })),
    diarioDeSintomas: por("symptom").map((x) => ({ dia: x.day, pessoa: x.person, ...lerJsonSeguro(x.v) })),
    resultadosDeTestes: por("test").map((x) => ({ dia: x.day, pessoa: x.person, teste: x.k, resultado: x.v })),
    respostasDasPerguntas: por("checkin").map((x) => ({ dia: x.day, pessoa: x.person, pergunta: x.k, resposta: x.v })),
    refeicoesComidasEmParte: por("partial").map((x) => ({ dia: x.day, pessoa: x.person, refeicao: x.k, ...lerJsonSeguro(x.v) })),
    itensTirados: itensTirados(vividos, (kind, dia, pid, id) => valor.get(`${kind}|${dia}|${pid}|${id}`)),
    refeicoesPuladas: por("skip").filter((x) => !valor.has(`eaten|${x.day}|${x.person}|${x.k}`)).map((x) => ({ dia: x.day, pessoa: x.person, refeicao: x.k })),
    trocasDeOpcao: por("swap").map((x) => ({ dia: x.day, pessoa: x.person, refeicao: x.k, opcaoEscolhida: Number(x.v) + 1 })),
    naoTreinou: por("trained").filter((x) => x.v === "0").map((x) => ({ dia: x.day, pessoa: x.person })),
    aguaMl: por("water").map((x) => ({ dia: x.day, pessoa: x.person, ml: Number(x.v) })),
    tratamentos: Object.fromEntries((await Promise.all((plano?.pessoas || []).map(async (p) => [p.id, cfgTratamento(lerJsonSeguro(await lerChave(env, `tratamento:${p.id}`)))]))).filter(([, t]) => t)),
    dosesTomadas: await (async () => { const nomes = {}; for (const p of plano?.pessoas || []) for (const d of cfgTratamento(lerJsonSeguro(await lerChave(env, `tratamento:${p.id}`)))?.doses || []) nomes[`${p.id}|${d.id}`] = d.nome;
      return por("dose").filter((x) => x.v === "1").map((x) => ({ dia: x.day, pessoa: x.person, dose: x.k, nome: nomes[`${x.person}|${x.k}`] || null })); })(),
    efeitosColaterais: por("sideeffect").map((x) => ({ dia: x.day, pessoa: x.person, ...lerJsonSeguro(x.v) })),
    fechamentosDoDia: por("day").map((x) => ({ dia: x.day, pessoa: x.person, ...lerDia(x.v) })),
    fechamentosDaSemana: por("week").map((x) => ({ semanaAte: x.day, pessoa: x.person, ...lerJsonSeguro(x.v) })),
    analisesAnteriores: Object.fromEntries(await Promise.all([...(plano?.pessoas || []).map((p) => p.id), "familia"].map(async (id) => [id, (await lerAnalises(env, id)).slice(0, 3).map(({ data, titulo, texto }) => ({ data, titulo, texto }))]))),
    custoDaDieta: await (async () => {
      const pc = await precosCesta(env);
      if (!pc || !plano) return null;
      return { precosDaCestaEm: new Date(pc.quando).toISOString().slice(0, 10), porSemana: semanas(plano).map((w) => ({ semana: w.n, de: w.de, ate: w.ate, ...custoDaLista(listaDeCompras(plano, w.de, w.ate), pc.precos) })),
        observacao: "R$ estimados com os menores preços anotados na Cesta; só os itens que a Cesta ligou a um produto com preço (comPreco de itens)." };
    })(),
    agendaDeTreinoDoPulse: por("pulse").map((x) => ({ dia: x.day, pessoa: x.person, ...(lerAgendaPulse(x.v) || {}) })),
    aceitacaoCrianca: por("aceite").map((x) => ({ dia: x.day, pessoa: x.person, refeicao: x.k, comeu: x.v })),
    testesPorAlimento: Object.fromEntries((plano?.pessoas || []).map((p) => [p.id, historicoTestes(por("test").filter((x) => x.person === p.id))
      .map((t) => ({ alimento: t.alimento, resultado: VEREDITOS[t.veredito], doses: t.doses.map((d) => `${d.dia}: ${d.v}`) }))])),
    comidaXSintoma: Object.fromEntries((plano?.pessoas || []).map((p) => [p.id, comidaXSintoma({ dias: vividos }, p.id, (k, dia, id) => valor.get(`${k}|${dia}|${p.id}|${id}`) ?? null,
      [...por("symptom").filter((x) => x.person === p.id).map((x) => ({ day: x.day, ...lerJsonSeguro(x.v) })),
        ...por("day").filter((x) => x.person === p.id).map((x) => sintomaDoFechamento(x.day, x.v)).filter(Boolean)], hoje, por("day").filter((x) => x.person === p.id && lerDia(x.v).perguntou).map((x) => x.day))])),
    adesao, mediaDeConsumo, metaDeAgua: aguaDe, resumoPorDia,
    // sempre as últimas 4 semanas: um período menor não tem dias para a conta
    gastoRealDeCalorias: desde <= addDays(hoje, -28) && fim === hoje ? Object.fromEntries(Object.entries(paraGasto).filter(([pid]) => pesos[pid]).map(([pid, l]) => [pid, gastoReal(l, pesos[pid], hoje)])) : "peça com dias: 28 ou mais, sem ate",
    comoLerConsumo: "mediaDeConsumo: média por dia do que foi marcado, sem contar hoje. Refeição sem marcar soma 0: com menos de ~90% das refeições marcadas, a média é um piso, não o consumo de verdade. Diga sempre as duas juntas (\"2.100 kcal, com 80% das refeições marcadas\").",
    comoLerGasto: "gastoRealDeCalorias: média do que a pessoa comeu menos o que o peso mudou em 4 semanas (margem em kcal). pronto=false: ainda não há registro bom o bastante; não estime o gasto por conta própria com esses dados.",
    comoLerAgua: "metaDeAgua: a meta do plano (metaFinalMl) é alcançada em degraus. Começa em 2.250 ml e sobe 250 ml quando a pessoa bate a meta em 5 de 7 dias. Cobre a metaDeHojeMl, não a final.",
    comoLerAdesao: "percentual = refeições marcadas ÷ planejadas no período. percentualNosDiasComRegistro conta só os dias em que a pessoa anotou algo: a diferença entre os dois é app esquecido, não dieta furada. marcadasEmLote (3+ em 2 min: o 'comi o resto' das 21h30 ou a trava) e marcadasDepoisDoDia são marcações de memória: valem menos que as feitas na hora.",
    comoLerPeso: "tendenciaDePeso: média das pesagens dos últimos 7 dias e inclinação das últimas 6 semanas (null = poucas pesagens). Decida calorias pela tendência, nunca pela diferença entre duas pesagens.",
    comoLerItensTirados: "itensTirados: vezes em que a pessoa comeu a refeição sem o item ('tirou') e vezes em que ele veio numa refeição que ela comeu ('de'). Tirado em um terço das vezes ou mais: não repita no próximo plano; troque por outro que cumpra o mesmo papel ou refaça a conta sem ele, e diga ao Rafael o que saiu.",
    comoLerFugas: "respostasDasPerguntas com pergunta 'fuga': a pessoa fechou o dia de uma vez e contou por alto o que comeu fora do plano ou por que não comeu. As refeições desligadas entram como puladas; a caloria do que foi comido no lugar não é conhecida, então não trate esse dia como déficit.",
    comoLerSintomas: "fechamentosDoDia: cada sintoma vai de 0 a 3 (soma até 15) e o Bristol de 1 a 7. perguntou=false quer dizer que o app não perguntou naquele dia: não leia como 'sem sintomas'. Ao pedir registro, use essas escalas.",
  }, a.detalhes);
}

/** O que a família já mostrou nos últimos 60 dias, conferido contra o plano novo (só avisa: quem decide é o Rafael). */
async function aprendizado(env, plano) {
  const hoje = localDate(Date.now(), tzOf(env)), c = await contextoFamilia(env, { dias: 60, detalhes: ["aceitacaoCrianca"] });
  // a refeição que a criança recusou, pelo nome do prato do dia
  const { historico } = await planoVigente(env, hoje), dias = new Map(), recusados = [];
  for (const id of new Set(historico.filter((h) => h.kind === "v2").slice(0, 6).map((h) => h.id))) {
    const p = await lerPlanoBruto(env, id).then((b) => b && normalizarPlano(b).plano).catch(() => null);
    for (const d of p?.dias || []) if (!dias.has(d.data)) dias.set(d.data, d);
  }
  for (const x of c.aceitacaoCrianca || []) if (x.comeu === "recusou") {
    const m = dias.get(x.dia)?.refeicoes[x.pessoa]?.find((y) => y.id === x.refeicao);
    if (m?.titulo) recusados.push({ pessoa: x.pessoa, titulo: m.titulo });
  }
  return avisosDoAprendizado(plano, c.itensTirados, recusados);
}

function resumoDoPlano(plano, avisos) {
  const porPessoa = plano.pessoas.map((p) => {
    const ds = plano.dias.filter((d) => d.refeicoes[p.id]?.length);
    const media = (f) => Math.round(ds.reduce((n, d) => n + f(d), 0) / (ds.length || 1));
    return { pessoa: p.nome, diasComCardapio: ds.length, kcalMedia: media((d) => totais(d.refeicoes[p.id]).kcal),
      metaMedia: media((d) => metaDoDia(plano, p.id, d.tipo[p.id]).kcal || 0), proteinaMedia: media((d) => totais(d.refeicoes[p.id]).proteina) };
  });
  return { titulo: plano.titulo, de: plano.inicio, ate: plano.fim, dias: plano.dias.length, porPessoa, avisos };
}

export function ferramentasMcp(env, ctx) {
  const leitura = { readOnlyHint: true, openWorldHint: false };
  const rascunho = async () => {
    const r = await lerChave(env, "rascunho");
    if (!r) throw new Error("Não há rascunho. Chame iniciar_rascunho primeiro.");
    return JSON.parse(r);
  };
  return [
    { name: "contexto_da_familia", title: "Contexto da família",
      description: "Plano atual (pessoas e metas), um resumo por dia e por pessoa (resumoPorDia), média de consumo com a parte das refeições marcada, adesão, peso, gasto real, meta de água, tratamentos, testes por alimento, itens que a pessoa sempre tira e alimentos que mais aparecem nos dias com sintoma (comidaXSintoma: padrão, não prova). As listas registro a registro só vêm se pedidas em detalhes; em refeicoesComidasEmParte, outra = comeu no lugar, com tambem=true comeu além da refeição, e faltaKcal = comidas fora da conta (leia outraKcal como 'pelo menos'). Use antes de montar o plano novo.",
      inputSchema: { type: "object", properties: { detalhes: { type: "array", items: { type: "string", enum: [...DETALHES, "tudo"] }, description: "Listas completas a trazer junto do resumo. Peça só o que for usar." },
         dias: { type: "integer", description: "Quantos dias para trás analisar (padrão 45)." },
        de: { type: "string", description: "Início do período (AAAA-MM-DD), para analisar uma semana ou mês fechado; usa no lugar de dias." },
        ate: { type: "string", description: "Fim do período (AAAA-MM-DD); padrão hoje." } } },
      annotations: leitura, run: (a) => contextoFamilia(env, a) },
    { name: "plano_atual", title: "Plano atual (JSON)",
      description: "O plano em vigor (formato plano-familia/2), para continuar ou ajustar. Plano grande vem em partes: sem filtro e acima de 60 KB, vem o cabeçalho com a lista de datas; peça os dias com de/ate (até 7 dias por vez).",
      inputSchema: { type: "object", properties: {
        de: { type: "string", description: "Primeiro dia (AAAA-MM-DD) dos dias a trazer." },
        ate: { type: "string", description: "Último dia (AAAA-MM-DD) dos dias a trazer." },
        sem_dias: { type: "boolean", description: "Só o cabeçalho (pessoas, modelos, compras, regras…) e a lista de datas." } } },
      annotations: leitura, run: async (a) => planoEmPartes((await planoVigente(env, localDate(Date.now(), tzOf(env)))).bruto, a) },
    { name: "formato_do_plano", title: "Formato do plano",
      description: "Regras do formato plano-familia/2 e um exemplo completo válido.",
      inputSchema: { type: "object", properties: {} }, annotations: leitura,
      run: () => `${REGRAS}

Exemplo válido:
${JSON.stringify(exemploDoFormato())}` },
    { name: "iniciar_rascunho", title: "Iniciar rascunho",
      description: "Começa um plano novo com o cabeçalho (formato, titulo, subtitulo, inicio, fim, pessoas, tiposDeDia, conversoes, modelos, lotes, compras, testes, regras, notas). Os dias vêm depois, em adicionar_dias. Substitui um rascunho anterior. Para corrigir o plano em vigor, do_plano_atual=true: o rascunho começa igual a ele, o cabecalho só leva os campos que mudam, e adicionar_dias só os dias que mudam (cada dia inteiro).",
      inputSchema: { type: "object", properties: { cabecalho: { type: "object" }, do_plano_atual: { type: "boolean", description: "Começar com uma cópia do plano em vigor, para corrigir só uma parte." } } },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      run: async (a) => {
        // também dentro do cabecalho: conversas abertas antes de o parâmetro existir só mandam o que conheciam
        const { do_plano_atual: copiar = a.do_plano_atual, ...cabecalho } = a.cabecalho || {};
        if (copiar === true) {
          const { bruto } = await planoVigente(env, localDate(Date.now(), tzOf(env)));
          if (!bruto) throw new Error("Nenhum plano publicado ainda.");
          const r = { ...JSON.parse(bruto), ...cabecalho };
          await gravarChave(env, "rascunho", JSON.stringify(r));
          return { ok: true, diasNoRascunho: r.dias.length, proximo: "adicionar_dias só com os dias que mudam (cada dia inteiro)" };
        }
        if (!a.cabecalho || typeof a.cabecalho !== "object") throw new Error("Envie { cabecalho: { ... } }");
        await gravarChave(env, "rascunho", JSON.stringify({ ...a.cabecalho, formato: "plano-familia/2", dias: Array.isArray(a.cabecalho.dias) ? a.cabecalho.dias : [] }));
        return { ok: true, proximo: "adicionar_dias em blocos de até 7 dias" };
      } },
    { name: "adicionar_dias", title: "Adicionar dias ao rascunho",
      description: "Acrescenta (ou substitui, pela data) dias ao rascunho. Mande até 7–10 dias por vez. Devolve os erros desses dias e as datas que ainda faltam.",
      inputSchema: { type: "object", properties: { dias: { type: "array", items: { type: "object" } } }, required: ["dias"] },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      run: async (a) => {
        const r = await rascunho();
        if (!Array.isArray(a.dias) || !a.dias.length) throw new Error("Envie { dias: [ ... ] }");
        if (a.dias.length > 31) throw new Error("No máximo 31 dias por chamada");
        const porData = new Map(r.dias.map((d) => [d.data, d]));
        for (const d of a.dias) porData.set(d?.data, d);
        r.dias = [...porData.values()].sort((x, y) => String(x.data).localeCompare(String(y.data)));
        await gravarChave(env, "rascunho", JSON.stringify(r));
        const { erros } = normalizarPlano({ ...r, dias: a.dias, inicio: undefined, fim: undefined });
        const faltam = [];
        if (/^\d{4}-\d{2}-\d{2}$/.test(r.inicio || "") && /^\d{4}-\d{2}-\d{2}$/.test(r.fim || ""))
          for (let d = r.inicio; d <= r.fim && faltam.length < 40; d = addDays(d, 1)) if (!porData.has(d)) faltam.push(d);
        return { diasNoRascunho: r.dias.length, faltam, erros };
      } },
    { name: "publicar_rascunho", title: "Validar ou publicar o rascunho",
      description: "Com so_validar=true, confere o plano inteiro e devolve o resumo (médias de kcal contra a meta, avisos). Com so_validar=false, publica: vira o plano da família e os celulares são avisados. Publique só depois de o Rafael confirmar.",
      inputSchema: { type: "object", properties: { so_validar: { type: "boolean" } }, required: ["so_validar"] },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      run: async (a) => {
        const bruto = JSON.stringify(await rascunho());
        const { plano, erros, avisos } = normalizarPlano(bruto);
        if (erros.length) throw new Error(`O plano tem erros:
- ${erros.join("\n- ")}`);
        if (a.so_validar !== false) return { valido: true, ...resumoDoPlano(plano, [...avisos, ...(await aprendizado(env, plano))]) };
        const { status, resposta } = await publicar(env, ctx, bruto, "", "Claude");
        if (status !== 200) throw new Error(resposta.error + (resposta.erros ? `:
- ${resposta.erros.join("\n- ")}` : ""));
        await gravarChave(env, "rascunho", null);
        return { publicado: true, id: resposta.id, celularesAvisados: resposta.notified, ...resumoDoPlano(plano, avisos) };
      } },
    { name: "gravar_analise", title: "Gravar a análise no app",
      description: "Grava a sua análise (da semana, do mês ou do tratamento) no Diário da Mesa; enquanto não for lida, aparece como cartão na Hoje da pessoa. Com so_validar=true só confere e devolve como vai ficar; grave (so_validar=false) depois que o Rafael confirmar: os celulares da pessoa recebem um aviso. pessoa = id do plano (rafael, marina, theo) ou familia para a análise da família toda (aparece no Diário e na Hoje de todos).",
      inputSchema: { type: "object", properties: { pessoa: { type: "string" }, titulo: { type: "string" }, texto: { type: "string" }, so_validar: { type: "boolean" } }, required: ["pessoa", "titulo", "texto", "so_validar"] },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      run: async (a) => {
        const hoje = localDate(Date.now(), tzOf(env));
        const { plano } = await planoVigente(env, hoje);
        const pessoas = (plano?.pessoas || []).map((p) => p.id);
        if (a.pessoa !== "familia" && !pessoas.includes(a.pessoa)) throw new Error(`Pessoa desconhecida: use ${pessoas.join(", ")} ou familia (a família toda).`);
        const titulo = cleanStr(String(a.titulo || "").trim(), 80), texto = cleanStr(String(a.texto || "").trim(), 8000);
        if (!titulo || !texto) throw new Error("Precisa de título e texto.");
        const analise = { id: idAnalise(), data: hoje, titulo, texto, lida: false, ...(a.pessoa === "familia" ? { lidaPor: [] } : {}) };
        if (a.so_validar !== false) return { valido: true, vaiGravar: analise };
        const lista = await lerAnalises(env, a.pessoa);
        await gravarChave(env, `analises:${a.pessoa}`, JSON.stringify([analise, ...lista].slice(0, 30)));
        // a análise vai até a pessoa: aviso nos celulares que abrem nela (a da família não avisa, como a janela do app)
        const devices = a.pessoa === "familia" ? {} : await lerItens(env, "dev:");
        const targets = Object.values(devices).filter((d) => d.sub && (d.viewPerson || d.persons?.[0]) === a.pessoa)
          .map((device) => ({ device, payload: { kind: "analise", title: "O Claude deixou uma análise ✨", body: `${titulo}. Toque para ler.`, tag: `analise-${a.pessoa}`, url: "/" } }));
        if (targets.length) ctx.waitUntil(pushMany(env, targets, { ttl: 86400, urgency: "normal" }));
        return { gravado: true, celularesAvisados: targets.length, ...analise };
      } },
    { name: "ideias_do_app", title: "Ideias e feedbacks do app",
      description: "Ideias e problemas que a família escreveu em Ajustes → Ideias e feedback (mais nova primeiro): id, data, pessoa, aparelho, tipo (ideia|problema), texto, status (nova|vista|feita|nao_vai) e a resposta, se houver.",
      inputSchema: { type: "object", properties: { so_abertas: { type: "boolean", description: "Só as que ainda não foram feitas nem descartadas." } } },
      annotations: leitura, run: async (a) => (await lerIdeias(env)).filter((x) => !a.so_abertas || x.status === "nova" || x.status === "vista") },
    { name: "responder_ideia", title: "Responder uma ideia do app",
      description: "Grava uma resposta curta e o status (vista|feita|nao_vai) numa ideia; a família vê em Ajustes → Ideias e feedback. Com so_validar=true só confere; grave (so_validar=false) depois que o Rafael confirmar.",
      inputSchema: { type: "object", properties: { id: { type: "string" }, status: { type: "string", enum: STATUS_IDEIA.slice(1) }, resposta: { type: "string" }, so_validar: { type: "boolean" } }, required: ["id", "status", "so_validar"] },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      run: async (a) => {
        const lista = await lerIdeias(env), x = lista.find((y) => y.id === a.id);
        if (!x) throw new Error("Ideia não encontrada: veja os ids em ideias_do_app.");
        if (!STATUS_IDEIA.slice(1).includes(a.status)) throw new Error("status: vista, feita ou nao_vai.");
        const nova = { ...x, status: a.status, ...(a.resposta ? { resposta: cleanStr(String(a.resposta).trim(), 600) } : {}) };
        if (a.so_validar !== false) return { valido: true, vaiGravar: nova };
        await gravarChave(env, "ideias", JSON.stringify(lista.map((y) => (y.id === x.id ? nova : y))));
        return { gravado: true, ...nova };
      } },
  ];
}
