// Diário (spec §7.4–7.6): fechar o dia e a semana, os dias recentes, sintomas por semana (com o tratamento ao fundo),
// as análises do Claude e o "Pedir análise" (link do claude.ai com o pedido escrito; sem conector, copiar e colar).
import { S, rerender, hoje, resumoDia, diaAberto, marcada, acompanhaIntestino, pesoRecente, agoraMin, minDe } from "../../js/state.js";
import { log, api, LS } from "../../js/sync.js";
import { md } from "../../js/ui.js";
import { lerDia, notaSintomasDia, mediasPorSemana, piorouTresSemanas, segundaDe, semanaParaFechar, periodosDeAnalise, pedidoDeAnalise, linkClaude, podeComecarTeste, HUMORES, FOMES } from "../../js/diario.js";
import { SINTOMAS, lerSintoma, diaDoTratamento } from "../../js/tratamento.js";
import { metaAgua, somaDias, difDias, diaSemana, DIAS_SEMANA } from "../../js/plan.js";
import { esc, icon, fmt, litros, topo, abrirFolha, fecharFolha, folhaAberta, toast } from "../ui.js";
import { tratamentoDe, tratamentoAtivo } from "./mais.js";
import { secoesSaude } from "./saude.js";

const ddmm = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const pessoa = () => S.plano.pessoas.find((x) => x.id === S.pessoa);
const BRISTOL = ["bolinhas duras", "salsicha encaroçada", "salsicha com rachaduras", "lisa e macia", "pedaços macios", "pastosa", "líquida"];

// ---------- análises do Claude (servidor, cache na memória) ----------
const anls = new Map(), buscadoEm = new Map();
export function analisesDe(pid) {
  if (Date.now() - (buscadoEm.get(pid) || 0) > 120e3) {
    buscadoEm.set(pid, Date.now());
    api(`/api/analises/${encodeURIComponent(pid)}`).then((l) => {
      const nova = Array.isArray(l) ? l : [];
      if (JSON.stringify(nova) === JSON.stringify(anls.get(pid))) return; // nada mudou: não redesenha
      anls.set(pid, nova);
      rerender();
    }).catch(() => {});
  }
  return anls.get(pid) || [];
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { buscadoEm.clear(); rerender(); avisarAnalise(); } });

/** A da família ("familia") fica lida por pessoa (`lidaPor`); a de uma pessoa, com `lida`. */
const lidaPor = (a, dono, pid) => (dono === "familia" ? (a.lidaPor || []).includes(pid) : !!a.lida);
/** As análises da pessoa e as da família, mais novas primeiro; `dono` diz onde estão guardadas e `lida` vale para quem está vendo. */
export const analisesComFamilia = (pid) => [
  ...analisesDe(pid).map((a) => ({ ...a, dono: pid })),
  ...analisesDe("familia").map((a) => ({ ...a, dono: "familia", lida: lidaPor(a, "familia", pid) })),
].sort((a, b) => b.data.localeCompare(a.data));

function abrirAnalise(dono, id) {
  const a = (anls.get(dono) || []).find((x) => x.id === id), pid = S.pessoa;
  if (!a) return;
  abrirFolha(`<small class="muted">Análise do Claude${dono === "familia" ? " da família" : ""} · ${ddmm(a.data)}</small><h2 class="h2">${esc(a.titulo)}</h2><div class="md analise">${md(a.texto)}</div>
    <div class="foot"><button class="btn cta" data-act="mais-fechar">Fechar</button></div>`, { aoFechar: rerender });
  if (lidaPor(a, dono, pid)) return;
  if (dono === "familia") a.lidaPor = [...(a.lidaPor || []), pid]; else a.lida = true;
  api(`/api/analises/${encodeURIComponent(dono)}/${encodeURIComponent(id)}/lida${dono === "familia" ? `?por=${encodeURIComponent(pid)}` : ""}`, { method: "PUT" }).catch(() => {});
}

/** Análise nova vai até a pessoa: ao abrir o app, uma folha com o começo dela, uma vez por dia, até 3 dias ou até ler.
 *  Só a individual (pedido do Rafael): a da família fica no Diário e no cartão da Hoje. */
export async function avisarAnalise() {
  const pid = S.pessoa;
  if (!pid || S.plano?.pessoas.find((x) => x.id === pid)?.crianca) return;
  try {
    const l = await api(`/api/analises/${encodeURIComponent(pid)}`); anls.set(pid, Array.isArray(l) ? l : []); buscadoEm.set(pid, Date.now());
  } catch (e) { return; }
  const a = (anls.get(pid) || []).map((x) => ({ ...x, dono: pid })).find((x) => !x.lida);
  if (!a || folhaAberta() || S.pessoa !== pid) return;
  const chave = `mesa.analiseAvisada.${pid}.${a.id}`, v = LS.get(chave, { n: 0, dia: "" });
  if (v.n >= 3 || v.dia === hoje()) return;
  LS.set(chave, { n: v.n + 1, dia: hoje() });
  abrirFolha(`<small class="muted">${icon("sparkles", "sm")} O Claude deixou uma análise para você</small><h2 class="h2">${esc(a.titulo)}</h2>
    <div class="md analise">${md(a.texto.length > 420 ? a.texto.slice(0, 420) + "…" : a.texto)}</div>
    <div class="foot"><button class="btn" data-act="mais-fechar">Depois</button><button class="btn cta" data-act="ler-analise" data-dono="${esc(a.dono)}" data-id="${esc(a.id)}">Ler tudo</button></div>`);
}

// ---------- dados dos dias ----------
function dia(d, pid) {
  const r = diaAberto(d) ? resumoDia(d, pid) : null;
  // "não quis" da criança fica marcada, mas não foi comida
  const feitas = r ? r.refeicoes.filter((m) => log.get("eaten", d, pid, m.id) && log.get("aceite", d, pid, m.id)?.v !== "recusou").length : null;
  return {
    data: d, fechamento: log.get("day", d, pid) ? lerDia(log.get("day", d, pid).v) : null,
    // na adesão, o dia de hoje só conta as refeições que já passaram (ou já foram marcadas)
    feitas, marcadas: r ? r.refeicoes.filter((m) => marcada(d, pid, m.id)).length : 0, total: r ? r.refeicoes.length : null, devidas: r ? r.refeicoes.filter((m) => d < hoje() || minDe(m.hora) <= agoraMin() || marcada(d, pid, m.id)).length : 0, kcal: r?.feito.kcal ?? null, prot: r?.feito.proteina ?? null, metaKcal: r?.meta.kcal ?? null, incompleto: !!r?.incompleto.length,
    agua: Number(log.get("water", d, pid)?.v || 0),
    sintomas: log.all("symptom", (x) => x.day === d && x.person === pid).map((x) => lerSintoma(x.v)),
  };
}
const ultimosDias = (n, pid) => Array.from({ length: n }, (_, i) => dia(somaDias(hoje(), -i), pid));

export const semanaAFechar = (pid = S.pessoa) => semanaParaFechar(hoje(), agoraMin(), (ate) => !!log.get("week", ate, pid));

/** Período escolhido no cartão do Claude; o padrão é a semana a fechar (na segunda de manhã, a passada). */
let periodoEscolhido = null;
function periodoAtual(pid) {
  const ps = periodosDeAnalise(hoje());
  return ps.find((x) => x.id === periodoEscolhido) || ps[semanaAFechar(pid).de < ps[0].de ? 1 : 0];
}
/** Quem entra na análise: a pessoa aberta (padrão), outra pessoa ou a família toda ("familia"). Vale até trocar de pessoa. */
let quemEscolhido = { pid: null, id: null };
const opcoesDeQuem = () => [...S.plano.pessoas.map((x) => ({ id: x.id, nome: x.nome })), { id: "familia", nome: "família" }];
function quemAtual(pid) {
  const os = opcoesDeQuem();
  return (quemEscolhido.pid === pid && os.find((x) => x.id === quemEscolhido.id)) || os.find((x) => x.id === pid);
}
function diasDoPeriodo(de, ate, pid) {
  const out = [];
  for (let d = de; d <= ate && d <= hoje(); d = somaDias(d, 1)) out.push(dia(d, pid));
  return out;
}

/** Resumo de um período (até hoje, sem dias futuros) para o fechamento da semana, o cartão do Claude e o relatório. */
function resumoSemana(pid, { de: seg, ate: dom } = semanaAFechar(pid)) {
  const ds = diasDoPeriodo(seg, dom, pid);
  const comPlano = ds.filter((d) => d.total);
  // o dia de hoje pela metade puxaria a média para baixo: entra quando a última refeição já passou (ou se só tem ele)
  const inteiros = comPlano.filter((d) => d.devidas === d.total), paraMedia = inteiros.length ? inteiros : comPlano;
  const soma = (k, l = comPlano) => l.reduce((a, d) => a + (d[k] || 0), 0);
  const media = (k) => (paraMedia.length ? Math.round(soma(k, paraMedia) / paraMedia.length) : null);
  const metas = paraMedia.filter((d) => d.metaKcal);
  const fechados = ds.filter((d) => d.fechamento?.perguntou);
  return {
    de: seg, ate: dom, dias: ds.length,
    adesao: soma("devidas") ? Math.round((soma("feitas") / soma("devidas")) * 100) : null,
    // quanto da média é registro de verdade: refeição sem marcar soma 0 kcal
    cobertura: soma("devidas", paraMedia) ? Math.round((soma("marcadas", paraMedia) / soma("devidas", paraMedia)) * 100) : null,
    // criança não conta caloria (a Mesa só anota se comeu bem, pouco ou recusou)
    ...(S.plano?.pessoas.find((x) => x.id === pid)?.crianca ? { kcal: null, prot: null, metaKcal: null } : { kcal: media("kcal"), prot: media("prot"), metaKcal: metas.length ? Math.round(soma("metaKcal", metas) / metas.length) : null }),
    agua: ds.length ? Math.round(ds.reduce((a, d) => a + d.agua, 0) / ds.length) : 0,
    peso: pesoRecente(pid), sintomas: fechados.length ? Math.round((fechados.reduce((a, d) => a + notaSintomasDia(d.fechamento), 0) / fechados.length) * 10) / 10 : null,
    anotados: ds.reduce((a, d) => a + d.sintomas.length, 0), incompletos: ds.filter((d) => d.incompleto).length,
  };
}
function textoResumo(s) {
  return [s.adesao != null ? `adesão ${s.adesao}%` : null, s.kcal != null ? `${fmt(s.kcal)} kcal/dia${s.metaKcal ? ` (meta ${fmt(s.metaKcal)})` : ""}${s.cobertura != null && s.cobertura < 100 ? `, com ${s.cobertura}% das refeições marcadas` : ""}${s.incompletos ? `, com caloria faltando em ${s.incompletos} dia${s.incompletos > 1 ? "s" : ""}` : ""}` : null,
    s.prot != null ? `${fmt(s.prot)} g de proteína/dia` : null, `água ${litros(s.agua)} L/dia`, s.peso ? `peso ${String(s.peso).replace(".", ",")} kg` : null,
    s.sintomas != null ? `sintomas ${String(s.sintomas).replace(".", ",")} de 15 (média dos dias fechados)` : s.anotados ? `${s.anotados} sintoma(s) anotado(s)` : "sintomas: não perguntado"].filter(Boolean).join(" · ");
}
function relatorioDe(pid, per) {
  const p = S.plano.pessoas.find((x) => x.id === pid), s = resumoSemana(pid, per);
  const linhas = diasDoPeriodo(per.de, per.ate, pid).map((d) => {
    const f = d.fechamento;
    return `${ddmm(d.data)}: ${d.total ? `${d.feitas}/${d.total} refeições` : "sem plano"}, água ${litros(d.agua)} L` +
      (d.sintomas.length ? `, sintomas: ${d.sintomas.map((x) => x.rotulo).join("; ")}` : "") +
      (f ? `, fechamento: ${[f.humor && `humor ${f.humor}`, f.energia && `energia ${f.energia}/5`, f.bristol && `Bristol ${f.bristol}`, notaSintomasDia(f) && `sintomas ${notaSintomasDia(f)}/15`, f.texto].filter(Boolean).join(", ")}` : "");
  });
  return `Mesa · ${per.oque} de ${p.nome} (${ddmm(s.de)} a ${ddmm(s.ate)})\n${textoResumo(s)}\n\n${linhas.join("\n")}`;
}
function relatorio(pid) {
  const per = periodoAtual(pid), q = quemAtual(pid), familia = q.id === "familia";
  return `${(familia ? S.plano.pessoas.map((x) => x.id) : [q.id]).map((id) => relatorioDe(id, per)).join("\n\n")}\n\n` +
    `Analise ${per.oque}${familia ? " da família (cada pessoa e a casa toda)" : ""}: o que funcionou, o que não funcionou e o que mudar ${per.mes ? "no próximo mês" : "na próxima semana"}. Linguagem simples.`;
}

/** O próximo teste de reintrodução da pessoa (1ª dose de hoje a `dias` dias, ainda sem resultado) já pode começar? */
export function cartaoTeste(pid, dias) {
  const h = hoje();
  const t = S.plano.testes.filter((x) => (!x.pessoa || x.pessoa === pid) && x.doses[0]?.data >= h && difDias(h, x.doses[0].data) <= dias && !log.all("test", (r) => r.day === x.doses[0].data && r.person === pid).length)
    .sort((a, b) => (a.doses[0].data < b.doses[0].data ? -1 : 1))[0];
  if (!t || S.plano.pessoas.find((x) => x.id === pid)?.crianca) return "";
  const r = podeComecarTeste(ultimosDias(14, pid)), nome = `${esc(t.alimento || t.grupo)} (${ddmm(t.doses[0].data)})`;
  const [titulo, texto] = r.pode ? [`Pode começar o teste de ${nome}`, "O inchaço ficou em 0 ou 1 nos últimos 5 fechamentos."]
    : r.pode === false ? [`Melhor esperar para o teste de ${nome}`, `O inchaço passou de 1 em ${r.altos.map(ddmm).join(", ")}. Comece depois de 5 fechamentos seguidos com 0 ou 1, e peça ao Claude para mudar as datas.`]
      : [`Pode começar o teste de ${nome}? Ainda não dá para dizer`, `${r.faltam === 1 ? "Falta 1 fechamento" : `Faltam ${r.faltam} fechamentos`} do dia com a pergunta do inchaço.${acompanhaIntestino(pid) ? " Feche o dia toda noite até lá." : " Ligue em Ajustes → Intestino e tratamento."}`];
  return `<div class="glass card aviso-dia ${r.pode ? "" : "alerta"}"><b>${titulo}</b><p>${texto}</p></div>`;
}

// ---------- tela ----------
function grafico(pid) {
  const ms = mediasPorSemana(ultimosDias(56, pid)).slice(-8);
  if (!ms.length) return `<p class="muted">Feche os dias (botão acima) para ver os sintomas por semana.</p>`;
  const t = tratamentoDe(pid);
  const max = Math.max(3, ...ms.map((s) => s.media));
  return `<div class="sint-grafico" role="img" aria-label="Sintomas por semana: ${ms.map((s) => `${ddmm(s.semana)} ${s.media}`).join(", ")}">${ms.map((s) => {
    const tr = t && !diaDoTratamento(t, somaDias(s.semana, 6)).antes && !diaDoTratamento(t, s.semana).acabou;
    return `<div class="col ${tr ? "trat" : ""}"><i style="--h:${Math.max(0.04, s.media / max)}"></i><small>${ddmm(s.semana)}</small></div>`;
  }).join("")}</div>${t ? `<p class="muted legenda"><i class="faixa"></i> semanas do tratamento</p>` : ""}`;
}

export function render() {
  const p = pessoa(), pid = p.id;
  const kid = !!p.crianca;
  const piora = !kid && piorouTresSemanas(mediasPorSemana(ultimosDias(56, pid)), hoje());
  const as = analisesComFamilia(pid);
  const per = periodoAtual(pid), q = quemAtual(pid);
  const resumo = q.id === "familia"
    ? S.plano.pessoas.map((x) => { const a = resumoSemana(x.id, per).adesao; return `${x.nome}: ${a != null ? `adesão ${a}%` : "sem plano"}`; }).join(" · ")
    : textoResumo(resumoSemana(q.id, per));
  return `<div class="page diario">${topo("Diário", p.nome)}
    ${piora ? `<div class="glass card aviso-dia alerta medico"><b>Os sintomas pioraram 3 semanas seguidas.</b> Isso pede avaliação: procure um médico.</div><div class="gap"></div>` : ""}
    <div class="go"><button class="btn cta" data-act="fechar-dia">${icon("notebook-pen", "sm")}Fechar o dia</button>${kid ? "" : `<button class="btn" data-act="fechar-semana">Fechar a semana</button>`}</div>
    <div class="sec" style="margin-top:1.25rem"><span>Claude</span></div>
    <div class="glass card"><div class="chips" role="group" aria-label="Quem entra na análise">${opcoesDeQuem().map((x) =>
      `<button class="chip ${x.id === q.id ? "on" : ""}" data-act="analise-quem" data-v="${x.id}" aria-pressed="${x.id === q.id}">${esc(x.id === "familia" ? "Família" : x.nome)}</button>`).join("")}</div>
      <div class="chips" role="group" aria-label="Período da análise" style="margin-top:.5rem">${periodosDeAnalise(hoje()).map((x) =>
      `<button class="chip ${x.id === per.id ? "on" : ""}" data-act="analise-periodo" data-v="${x.id}" aria-pressed="${x.id === per.id}">${x.rotulo}</button>`).join("")}</div>
      <p class="muted" style="margin:.625rem 0">${ddmm(per.de)} a ${ddmm(per.ate)} · ${esc(resumo)}</p>
      <div class="go"><a class="btn cta" href="${esc(linkClaude(pedidoDeAnalise({ nome: q.nome, pessoa: q.id, ...per })))}" target="_blank" rel="noopener">${icon("sparkles", "sm")}Pedir análise</a>
        <button class="btn" data-act="copiar-relatorio">Copiar relatório</button><button class="btn txt" data-act="colar-analise">Colar resposta</button></div></div>
    ${as.length ? `<div class="sec" style="margin-top:1.25rem"><span>Análises</span></div><div class="regras">${as.slice(0, 6).map((a) => `<button class="glass card analise-item" data-act="ler-analise" data-dono="${esc(a.dono)}" data-id="${esc(a.id)}">
      <div class="lado-a-lado"><b>${esc(a.titulo)}</b><small class="muted">${a.dono === "familia" ? "família · " : ""}${ddmm(a.data)}${a.lida ? "" : " · nova"}</small></div><div class="md">${md(a.texto.length > 220 ? a.texto.slice(0, 220) + "…" : a.texto)}</div></button>`).join("")}</div>` : ""}
    ${kid ? "" : `<div class="sec" style="margin-top:1.25rem"><span>Sintomas por semana</span><span>0 = nada</span></div>${grafico(pid)}`}
    ${(() => { const c = cartaoTeste(pid, 14); return c && `<div class="sec" style="margin-top:1.25rem"><span>Próximo teste</span></div>${c}`; })()}
    ${secoesSaude(p)}
    <div class="sec" style="margin-top:1.25rem"><span>Dias</span></div>
    <div class="rows">${ultimosDias(14, pid).map((d) => {
      const f = d.fechamento;
      const partes = [d.total ? `${d.feitas}/${d.total} refeições` : null, d.agua ? `${litros(d.agua)} L` : null, d.sintomas.length ? d.sintomas.map((x) => x.rotulo).join("; ") : null].filter(Boolean);
      const podeFechar = !f && d.data < hoje() && d.data >= somaDias(hoje(), -2);
      return `<div class="row diario-dia"><button class="corpo-dia" data-act="ir-dia" data-d="${d.data}"><div>${cap(DIAS_SEMANA[diaSemana(d.data)].slice(0, 3).toLowerCase())} ${ddmm(d.data)} ${f?.humor ? HUMORES[f.humor] : ""}</div>
        <div class="sub">${esc(partes.join(" · ") || "nada anotado")}${f?.texto ? ` — “${esc(f.texto)}”` : ""}</div></button>${f ? `<small class="muted">fechado</small>` : podeFechar ? `<button class="btn txt" data-act="fechar-dia" data-d="${d.data}">Fechar</button>` : ""}</div>`;
    }).join("")}</div></div>`;
}
const cap = (t) => t.replace(/^./, (c) => c.toUpperCase());

// ---------- folhas: fechar o dia e a semana, colar resposta ----------
let FD = null;
function pintar(html) { const d = document.querySelector("dialog.folha[open]"); if (!d) return; const t = d.querySelector("#toast"); d.innerHTML = html; if (t) d.append(t); }
/** Bristol e sintomas entram no fechamento de quem acompanha o intestino (Ajustes → Intestino e tratamento) ou está em tratamento. */
const perguntaIntestino = () => acompanhaIntestino(FD.pessoa) || !!tratamentoAtivo(FD.pessoa, FD.data);
function folhaDia() {
  const kid = !!pessoa().crianca, comSintomas = perguntaIntestino();
  const chips = (act, opcoes, atual, extra = "") => `<div class="chips">${opcoes.map(([v, l]) => `<button class="chip ${String(atual) === String(v) ? "on" : ""}" data-act="${act}" data-v="${v}" ${extra} aria-pressed="${String(atual) === String(v)}">${l}</button>`).join("")}</div>`;
  return `<small class="muted">${ddmm(FD.data)} · ${esc(pessoa().nome)}</small><h2 class="h2">Como foi o dia?</h2>
    <div class="sec"><span>Humor</span></div>${chips("dia-humor", Object.entries(HUMORES).map(([k, e]) => [k, `${e} ${k === "bem" ? "bem" : k === "mal" ? "mal" : "mais ou menos"}`]), FD.humor)}
    <div class="sec"><span>Fome</span></div>${chips("dia-fome", Object.entries(FOMES), FD.fome)}
    ${kid ? "" : `<div class="sec"><span>Energia</span><span>1 = sem energia · 5 = ótima</span></div>${chips("dia-energia", [1, 2, 3, 4, 5].map((n) => [n, n]), FD.energia)}`}
    ${!comSintomas ? "" : `<div class="sec"><span>Bristol (como foi o intestino)</span></div>${chips("dia-bristol", BRISTOL.map((l, i) => [i + 1, `${i + 1} · ${l}`]), FD.bristol)}
    <div class="sec"><span>Sintomas hoje</span><span>0 nada · 3 forte</span></div>
    <div class="sint-notas">${Object.entries(SINTOMAS).filter(([k]) => k !== "outro").map(([k, l]) => `<div class="lado-a-lado"><span>${l}</span><span class="chips">${[0, 1, 2, 3].map((n) =>
      `<button class="chip ${(FD.sintomas[k] ?? 0) === n ? "on" : ""}" data-act="dia-sint" data-s="${k}" data-v="${n}" aria-pressed="${(FD.sintomas[k] ?? 0) === n}" aria-label="${l}: ${n}">${n}</button>`).join("")}</span></div>`).join("")}</div>`}
    <div class="sec"><span>Uma frase (opcional)</span></div><input class="input" name="dia-texto" maxlength="280" value="${esc(FD.texto)}" placeholder="O que marcou o dia?" aria-label="Uma frase sobre o dia">
    <div class="foot"><button class="btn" data-act="mais-fechar">Cancelar</button><button class="btn cta" data-act="dia-salvar">Salvar</button></div>`;
}
addEventListener("input", (e) => { if (FD && e.target.name === "dia-texto") FD.texto = e.target.value; });

export function abrirFecharDia(data = hoje()) {
  const f = log.get("day", data, S.pessoa) ? lerDia(log.get("day", data, S.pessoa).v) : null;
  FD = { data, pessoa: S.pessoa, humor: f?.humor || null, fome: f?.fome || null, energia: f?.energia || null, bristol: f?.bristol || null, sintomas: { ...(f?.sintomas || {}) }, texto: f?.texto || "" };
  abrirFolha(folhaDia(), { aoFechar: () => { FD = null; rerender(); } });
}
export function abrirFecharSemana() {
  const pid = S.pessoa, s = resumoSemana(pid);
  abrirFolha(`<small class="muted">${ddmm(s.de)} a ${ddmm(s.ate)} · ${esc(pessoa().nome)}</small><h2 class="h2">Como foi a semana?</h2>
    <p class="muted">${esc(textoResumo(s))}</p>
    <textarea class="input" name="semana" rows="3" maxlength="280" placeholder="O que funcionou, o que não funcionou, o que mudar?" aria-label="Como foi a semana"></textarea>
    <div class="foot"><button class="btn" data-act="mais-fechar">Cancelar</button><button class="btn cta" data-act="semana-salvar">Salvar</button></div>`, { aoFechar: rerender });
}

export const acts = {
  "fechar-dia": (b) => abrirFecharDia(b.dataset.d || hoje()),
  "fechar-semana": () => abrirFecharSemana(),
  "dia-humor": (b) => { FD.humor = b.dataset.v; pintar(folhaDia()); },
  "dia-fome": (b) => { FD.fome = b.dataset.v; pintar(folhaDia()); },
  "dia-energia": (b) => { FD.energia = +b.dataset.v; pintar(folhaDia()); },
  "dia-bristol": (b) => { FD.bristol = +b.dataset.v; pintar(folhaDia()); },
  "dia-sint": (b) => { FD.sintomas[b.dataset.s] = +b.dataset.v; pintar(folhaDia()); },
  "dia-salvar": () => {
    if (!FD) return;
    const { data, pessoa: pid } = FD;
    const antes = log.get("day", data, pid)?.v;
    const sintomas = Object.fromEntries(Object.entries(FD.sintomas).filter(([, n]) => n > 0));
    log.set("day", data, pid, "", JSON.stringify(lerDia({ ...FD, sintomas, perguntou: perguntaIntestino() })));
    fecharFolha();
    toast("Dia fechado", () => (antes == null ? log.del("day", data, pid) : log.set("day", data, pid, "", antes)));
  },
  "semana-salvar": () => {
    const t = document.querySelector("dialog.folha [name=semana]")?.value.trim() || "";
    const pid = S.pessoa, s = resumoSemana(pid);
    log.set("week", s.ate, pid, "", JSON.stringify({ texto: t.slice(0, 280), resumo: textoResumo(s) })); // no domingo que termina a semana
    pintar(`<h2 class="h2">Semana fechada ✓</h2><p class="muted">Quer a análise do Claude? Ele lê a semana pelo conector e grava a resposta aqui no Diário.</p>
      <div class="go" style="margin-top:.75rem"><a class="btn cta" href="${esc(linkClaude(pedidoDeAnalise({ nome: pessoa().nome, pessoa: pid, de: s.de, ate: s.ate })))}" target="_blank" rel="noopener">${icon("sparkles", "sm")}Pedir análise</a>
      <button class="btn" data-act="copiar-relatorio">Copiar relatório</button></div>
      <div class="foot"><button class="btn" data-act="mais-fechar">Agora não</button></div>`);
  },
  "copiar-relatorio": async () => {
    try { await navigator.clipboard.writeText(relatorio(S.pessoa)); toast("Relatório copiado — cole no Claude"); }
    catch (e) { abrirFolha(`<h2 class="h2">Copie o relatório</h2><p class="muted">Selecione tudo e copie; depois cole no Claude.</p><textarea class="input" rows="12" readonly aria-label="Relatório">${esc(relatorio(S.pessoa))}</textarea><div class="foot"><button class="btn cta" data-act="mais-fechar">Fechar</button></div>`); document.querySelector("dialog.folha textarea")?.select(); }
  },
  "colar-analise": () => abrirFolha(`<h2 class="h2">Colar a resposta do Claude</h2><p class="muted">Sem o conector: cole aqui o que o Claude respondeu e ela fica no Diário.</p>
    <textarea class="input" name="resposta" rows="8" maxlength="8000" aria-label="Resposta do Claude"></textarea>
    <div class="foot"><button class="btn" data-act="mais-fechar">Cancelar</button><button class="btn cta" data-act="colar-salvar">Guardar</button></div>`, { aoFechar: rerender }),
  "colar-salvar": async () => {
    const texto = document.querySelector("dialog.folha [name=resposta]")?.value.trim();
    if (!texto) return toast("Cole a resposta primeiro");
    try {
      const dono = quemAtual(S.pessoa).id;
      const a = await api(`/api/analises/${encodeURIComponent(dono)}`, { method: "POST", body: JSON.stringify({ titulo: `Análise de ${ddmm(hoje())}`, texto, por: S.pessoa }) });
      anls.set(dono, [a, ...(anls.get(dono) || [])]);
      fecharFolha();
      toast("Guardado no Diário");
    } catch (e) { toast("Não consegui guardar (sem internet?)"); }
  },
  "ler-analise": (b) => abrirAnalise(b.dataset.dono || S.pessoa, b.dataset.id),
  "analise-periodo": (b) => { periodoEscolhido = b.dataset.v; rerender(); },
  "analise-quem": (b) => { quemEscolhido = { pid: S.pessoa, id: b.dataset.v }; rerender(); },
  "ir-dia": (b) => { if (diaAberto(b.dataset.d)) { S.data = b.dataset.d; location.hash = "hoje"; } },
};
