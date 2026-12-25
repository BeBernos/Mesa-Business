// Hoje: um dia = uma linha do tempo. Anéis, garrafa, macros, avisos do dia, refeições (tocar no corpo abre a ficha,
// tocar no círculo marca, segurar abre as ações), preparo e regras. Grava pelas regras de js/acoes.js.
import { S, hoje, agoraMin, minDe, resumoDia, diaAberto, planoDe, comeu, marcada, metaAguaDe, rerender, futuro, AVISO_FUTURO } from "../../js/state.js";
import { log, LS } from "../../js/sync.js";
import { md, negrito } from "../../js/ui.js";
import { foto, restaurar, alternarComi, alternarPulei, somarAgua } from "../../js/acoes.js";
import { DONA, DIAS_PARA_SOLTAR, cobertas, sequencia, corte } from "../../js/trava.js";
import { extraDoCartao, aceiteBotoes } from "./ficha.js";
import { urso, boneco, ceu } from "../desenhos.js";
import { dosesDoDia, diaDoTratamento, lerSintoma, alertasRecentes, REFEICOES } from "../../js/tratamento.js";
import { tratamentoAtivo, tratamentoDe, guardarTrat } from "./mais.js";
import { analisesComFamilia, semanaAFechar, cartaoTeste } from "./diario.js";
import { api } from "../../js/sync.js";
import { DEGRAUS } from "../../js/metas.js";
import { diaDe, DIAS_SEMANA, DIAS_LONGOS, MESES, diaSemana, somaDias, difDias, fmtQtd, horaPeloPulse, testesDoDia, destaqueDe, slug } from "../../js/plan.js";
import { esc, icon, aneis, garrafa, litros, dias, refeicao, cartaoDaVez, linhaDoTempo, toast, topo, abrirFolha, fecharFolha, nota } from "../ui.js";
import { abrirFicha } from "./ficha.js";
import { cartaoCozinhar } from "./cozinha.js";
import { abrirOutra } from "./outra.js";
import { cartaoToque, actsToque } from "./toque.js";

const saudacao = () => { const h = agoraMin() / 60; return h < 5 ? "Boa noite" : h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite"; };
const cap = (t) => t.replace(/^./, (c) => c.toUpperCase());
const dataLonga = (d) => `${cap(DIAS_LONGOS[diaSemana(d)])}, ${+d.slice(8, 10)} ${MESES[+d.slice(5, 7) - 1]}`;
const MESES_LONGOS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/** A semana (seg–dom) do dia aberto, só com os dias que estão no plano. */
function semana() {
  const seg = somaDias(S.data, -((diaSemana(S.data) + 6) % 7));
  const h = hoje();
  return Array.from({ length: 7 }, (_, i) => somaDias(seg, i))
    .filter(diaAberto)
    .map((d) => ({ data: d, rotulo: cap(DIAS_SEMANA[diaSemana(d)].slice(0, 3).toLowerCase()), n: +d.slice(8, 10), past: d < h }));
}

/** Dias seguidos com a água na meta do dia, até o dia aberto (ele conta se já bateu). */
function sequenciaAgua() {
  const bateu = (d) => Number(log.get("water", d, S.pessoa)?.v || 0) >= metaAguaDe(S.pessoa, d).ml;
  let n = bateu(S.data) ? 1 : 0;
  for (let i = 1; i < 90 && bateu(somaDias(S.data, -i)); i++) n++;
  return n;
}

/** Tira os vazios e o texto que outro já diz (sem ligar para maiúscula, acento e pontuação). */
function semRepetir(textos) {
  const l = textos.filter(Boolean), nu = (t) => ` ${slug(t).replaceAll("-", " ")} `;
  return l.filter((t, i) => !l.some((o, j) => j !== i && nu(o).includes(nu(t)) && (nu(o) !== nu(t) || j < i)));
}

const aviso = (corpo, tom = "") => `<div class="glass card aviso-dia ${tom}">${corpo}</div>`;

/** Próximo plano já publicado (dá para ver antes de começar), ou o atual acabando. */
function proximoPlano() {
  if (!S.planoInfo || !S.meta?.history) return "";
  const h = hoje();
  const prox = S.meta.history.filter((p) => p.kind === "v2" && p.from > h && p.id !== S.planoInfo.id).sort((a, b) => (a.from < b.from ? -1 : 1))[0];
  if (prox) {
    const n = difDias(h, prox.from);
    return aviso(`<b>O plano de ${MESES_LONGOS[+prox.from.slice(5, 7) - 1]} já chegou.</b> Começa ${n === 1 ? "amanhã" : `em ${n} dias`} (${+prox.from.slice(8, 10)}/${prox.from.slice(5, 7)}).
      <button class="btn txt" data-act="ver-plano" data-id="${esc(prox.id)}">Ver o plano</button>`);
  }
  const faltam = S.planoInfo.to ? difDias(h, S.planoInfo.to) : 99;
  return faltam >= 0 && faltam <= 3 ? aviso(`<b>O plano acaba ${faltam === 0 ? "hoje" : faltam === 1 ? "amanhã" : `em ${faltam} dias`}.</b> Peça o próximo ao Claude pelo conector.`, "alerta") : "";
}

/** Sinal de alerta anotado nos últimos 14 dias: não bloqueia nada, só diz com clareza para procurar um médico. */
function alertaMedico() {
  const a = alertasRecentes(log.all("symptom", (x) => x.person === S.pessoa), hoje())[0];
  return a ? aviso(`<b>${esc(a.rotulo)} em ${a.dia.slice(8, 10)}/${a.dia.slice(5, 7)}.</b> Isso pede avaliação: procure um médico. A dieta e o tratamento não substituem a consulta.`, "alerta medico") : "";
}

/** Análise do Claude ainda não lida: cartão na Hoje até abrir. */
function cartaoAnalise() {
  const a = analisesComFamilia(S.pessoa).find((x) => !x.lida);
  return a ? aviso(`<div class="lado-a-lado"><span><b>${esc(a.titulo)}</b><br>O Claude deixou uma análise ${a.dono === "familia" ? "da família" : "para você"}.</span><button class="btn cta" data-act="ler-analise" data-dono="${esc(a.dono)}" data-id="${esc(a.id)}">Ler</button></div>`) : "";
}

/** A partir das 21:30: "Como foi o dia?"; domingo a partir das 20:00: "Como foi a semana?" (adultos). */
function fecharDiaOuSemana(p, futuro) {
  if (p.crianca || futuro || S.data !== hoje()) return "";
  const agora = agoraMin(), out = [];
  if (agora >= 21 * 60 + 30 && !log.get("day", S.data, S.pessoa)) out.push(aviso(`<div class="lado-a-lado"><b>Como foi o dia?</b><button class="btn cta" data-act="fechar-dia">Fechar o dia</button></div>`));
  const sem = semanaAFechar(S.pessoa);
  const horaDaSemana = (diaSemana(S.data) === 0 && agora >= 20 * 60) || sem.ate < S.data; // domingo à noite, ou segunda de manhã com a anterior aberta
  if (horaDaSemana && !log.get("week", sem.ate, S.pessoa)) out.push(aviso(`<div class="lado-a-lado"><b>Como foi a semana?</b><button class="btn" data-act="fechar-semana">Fechar a semana</button></div>`));
  return out.join("");
}

/** Cartão "Tratamento · dia X de N"; nos 3 últimos dias pergunta o que fazer. */
function cartaoTratamento() {
  const t = tratamentoAtivo(S.pessoa);
  if (!t) return "";
  const d = diaDoTratamento(t, S.data);
  const berberina = /berberina/i.test(t.nome) ? `<details class="info"><summary>Sobre a berberina</summary>Tomar junto com comida; usar por prazo definido; interage com remédios de uso contínuo (diabetes, pressão, anticoagulantes, entre outros) — se usa algum, confirme com o médico ou farmacêutico.</details>` : "";
  const pergunta = d.ultimos ? `<p style="margin:.625rem 0 .375rem">Faltam ${d.total - d.n + 1} dia(s). Como estão os sintomas? O que fazer depois?</p>
    <div class="go"><button class="btn" data-act="trat-estender">Estender 2 semanas</button><button class="btn" data-act="trat-parar">Parar no fim</button><button class="btn" data-act="trat-reintro">Começar a reintrodução</button></div>` : "";
  return `<div class="glass card trat"><div class="lado-a-lado"><b>Tratamento · dia ${d.n} de ${d.total}</b><span class="muted">${esc(t.nome)}</span></div>
    <i class="barra" style="--p:${Math.min(1, d.n / d.total)}"></i>${pergunta}${berberina}</div>`;
}

function avisosDoDia(r, p, futuro) {
  const out = [alertaMedico(), cartaoAnalise(), fecharDiaOuSemana(p, futuro), cartaoTratamento(), S.data === hoje() ? cartaoTeste(S.pessoa, 7) : "", proximoPlano()];
  if (p.crianca && p.restricoes.length) out.push(`<div class="balao-urso">${urso("oi", 44)}<div class="balao"><b>${esc(p.restricoes.join(" · "))}</b><br>Vale para tudo o que ${esc(p.nome)} comer, também fora do plano.</div></div>`);
  const agua = p.crianca || futuro ? {} : metaAguaDe(S.pessoa, S.data);
  if (agua.subiu) out.push(aviso(`<b>A meta de água subiu para ${litros(agua.ml)} L.</b> Você bateu a anterior em ${DEGRAUS.precisa} de ${DEGRAUS.dias} dias. O caminho vai até ${litros(agua.final)} L.`));
  // o que o plano diz do dia vai num cartão só; uma frase que já está dentro da outra ("Natal" em "Natal · férias") não repete
  const curtos = semRepetir([r.dia.contexto[S.pessoa], destaqueDe(r.dia.destaque, testesDoDia(S.plano, S.data, S.pessoa).length > 0)]);
  const doDia = r.dia.avisos.filter((a) => !a.pessoa || a.pessoa === S.pessoa);
  if (curtos.length || doDia.length) out.push(aviso([curtos.length ? `<div>${esc(curtos.join(" · "))}</div>` : "",
    ...doDia.map((a) => `<div>${a.titulo ? `<b>${esc(a.titulo)}</b>` : ""}${md(a.texto)}</div>`)].join(""), doDia.some((a) => a.tom === "alerta") ? "alerta" : ""));
  if (!r.dia.avisos.length) for (const { teste, dose } of testesDoDia(S.plano, S.data, S.pessoa)) {
    out.push(aviso(`<b>Teste · ${esc(teste.alimento || teste.grupo)} · dose ${dose.n}/${teste.doses.length}</b><br>${negrito(dose.texto || dose.quantidade)}`, "alerta"));
  }
  // sem resposta vale "treinou" (a meta do dia de treino); respondeu "sim" → o cartão sai; "não" → fica só a orientação do plano
  const resposta = log.get("trained", S.data, S.pessoa)?.v;
  if (r.dia.seNaoTreinar[S.pessoa] && !futuro && resposta !== "1") {
    out.push(resposta === "0"
      ? aviso(`<div class="lado-a-lado"><b>Sem treino hoje</b><button class="btn txt" data-act="treino" data-t="1">Treinei</button></div>${md(r.dia.seNaoTreinar[S.pessoa])}`)
      : aviso(`<div class="lado-a-lado"><b>Treinou hoje?</b><span class="go"><button class="btn" data-act="treino" data-t="1">Sim</button>
      <button class="btn" data-act="treino" data-t="0">Não</button></span></div>`));
  }
  const gasto = Number(log.get("burn", S.data, S.pessoa)?.v || 0);
  if (gasto > 0) out.push(aviso(`<div class="lado-a-lado"><b>Cardio no Pulse</b><span class="num">${Math.round(gasto)} kcal</span></div>`));
  return out.filter(Boolean).join("");
}

// ---------- trava da marcação (regras em js/trava.js): só no celular que abre na Marina ----------
const CTX = {
  refeicoes: (d, pid) => diaDe(planoDe(d), d)?.refeicoes[pid] || [],
  marcada,
};
/** null = sem trava aqui; { solta, seq, hora?, dia?, falta? } (sem hora = o dia está livre). */
function estadoTrava() {
  const ps = S.cfg?.viewPerson === DONA ? cobertas(S.plano) : [];
  if (!ps.includes(S.pessoa)) return null;
  const seq = sequencia(CTX, ps, hoje());
  return seq >= DIAS_PARA_SOLTAR ? { solta: true, seq } : { seq, ...corte(CTX, ps, S.data, hoje()) };
}
/** A trava esconde as próximas refeições. */
const visiveis = (tv, refs) => (tv?.hora != null ? refs.filter((m) => m.hora <= tv.hora) : refs);
const nomeDe = (pid) => S.plano.pessoas.find((x) => x.id === pid)?.nome || pid;

function cartaoTrava(tv, escondidas) {
  if (!tv) return "";
  const regra = `A trava sai sozinha depois de ${DIAS_PARA_SOLTAR} dias seguidos com tudo marcado, seu e do Theo, e volta se um dia ficar sem marcar.`;
  if (tv.solta) return S.data === hoje() ? nota(`Trava solta: ${DIAS_PARA_SOLTAR} dias seguidos marcando. Se um dia ficar sem marcar, ela volta.`, "var(--carb)") : "";
  if (tv.hora == null || (!escondidas && tv.dia === S.data)) return "";
  const de = tv.dia === S.data ? "" : ` de ${tv.dia === somaDias(hoje(), -1) ? "ontem" : tv.dia === hoje() ? "hoje" : `${+tv.dia.slice(8, 10)}/${tv.dia.slice(5, 7)}`}`;
  return `<div class="glass card aviso-dia trava"><b>${icon("lock", "sm")} ${escondidas ? `${escondidas === 1 ? "A próxima refeição aparece" : `As próximas ${escondidas} refeições aparecem`}` : "O dia aparece"} quando ${tv.falta.length === 1 ? "esta estiver marcada" : "estas estiverem marcadas"}${de}:</b>
    <div class="rows">${tv.falta.map((m) => `<div class="row"><span class="num muted" style="width:3rem">${esc(m.hora)}</span><span class="grow">${esc(nomeDe(m.pessoa))} · ${esc(m.nome)}</span>
      <span class="go">${tv.dia > hoje() ? "" : ["comi", "pulei"].map((a) => `<button class="btn${a === "comi" ? " cta" : ""}" data-act="trava-${a}" data-d="${tv.dia}" data-p="${esc(m.pessoa)}" data-m="${esc(m.id)}">${a === "comi" ? "Comi" : "Pulei"}</button>`).join("")}</span></div>`).join("")}</div>
    <p class="muted">${regra} Agora: ${tv.seq} de ${DIAS_PARA_SOLTAR}.</p></div>`;
}

export function render() {
  const p = S.plano.pessoas.find((x) => x.id === S.pessoa);
  const r = resumoDia(S.data, S.pessoa);
  const crianca = !!p.crianca;
  const ehHoje = S.data === hoje();
  const futuro = S.data > hoje();
  const treino = r.pulse?.treino && r.pulse.hora && !r.naoTreinou ? ` · treino ${r.pulse.hora}` : "";
  const titulo = ehHoje ? (crianca ? `Oi, ${p.nome}!` : `${saudacao()}, ${p.nome}`) : dataLonga(S.data);
  const sub = ehHoje ? dataLonga(S.data) + treino : (futuro ? "Planejado" : "Dia anterior") + treino;
  if (!r.dia) return `<div class="page">${topo(titulo, sub)}${dias(semana(), S.data)}<p class="muted">Sem cardápio para este dia.</p></div>`;

  const ml = Number(log.get("water", S.data, S.pessoa)?.v || 0);
  const agua = metaAguaDe(S.pessoa, S.data);
  const base = futuro ? r.plano : r.feito;
  const painel = crianca ? "" : `${aneis({ kcal: base.kcal, metaKcal: r.meta.kcal, prot: base.proteina, metaProt: r.meta.proteina,
      carbo: base.carbo, metaCarbo: r.plano.carbo, gord: base.gordura, metaGord: r.plano.gordura, rotulo: futuro ? "kcal no plano" : "", agua: futuro ? "" : garrafa({ ml, meta: agua.ml }) })}
    ${(() => { const n = futuro ? 0 : sequenciaAgua(); return n >= 3 ? `<div class="hoje-agua">${icon("droplet", "sm")}${n} dias seguidos na meta da água</div>` : ""; })()}
    ${!futuro && r.incompleto.length ? `<p class="muted">Total incompleto: falta a caloria de ${esc(r.incompleto.join(", "))}.</p>` : ""}`;

  const tv = estadoTrava();
  const refs = visiveis(tv, r.refeicoes);
  const agora = agoraMin();
  // o horário que a tela mostra (o treino do Pulse pode adiantar ou atrasar o pré/pós-treino) também decide o "agora"
  const horas = refs.map((m) => (!r.naoTreinou && r.pulse?.treino && horaPeloPulse(m, r.pulse.hora)) || m.hora);
  const vez = ehHoje ? refs.find((m, i) => !marcada(S.data, S.pessoa, m.id) && minDe(horas[i]) >= agora - 45) : null;
  const feitas = r.refeicoes.filter((m) => comeu(S.data, S.pessoa, m.id)).length;
  const itens = refs.map((m, i) => {
    const v = { id: m.id, hora: horas[i], nome: m.nome, titulo: m.titulo, kcal: m.kcal, desc: m.titulo || m.itens.map((it) => it.nome.toLowerCase()).join(", "), extra: extraDoCartao(m),
      itens: m.itens.map((it) => [it.nome, fmtQtd(it.qtd, it.unid)]) };
    if (crianca) return m === vez ? cartaoDaVez(v, { semKcal: true, go: aceiteBotoes(m.id) })
      : refeicao(v, { feita: comeu(S.data, S.pessoa, m.id), semKcal: true, antes: boneco(m.tipo), depois: aceiteBotoes(m.id) });
    return m === vez ? cartaoDaVez(v, { semKcal: crianca, acoes: [{ rotulo: "Só parte", act: "ficha" }, ...(m.alternativas?.length ? [{ rotulo: "Trocar", act: "ficha" }] : [])] })
      : refeicao(v, { feita: comeu(S.data, S.pessoa, m.id), semKcal: crianca });
  });
  // linha do tempo: refeições + doses do tratamento (junto da refeição) + sintomas anotados (no horário)
  const linha = refs.map((m, i) => ({ hora: horas[i], ordem: 0, html: itens[i] }));
  const t = tratamentoAtivo(S.pessoa);
  for (const d of dosesDoDia(t, S.data, refs.map((m, i) => ({ ...m, hora: horas[i] })))) {
    const tomada = log.get("dose", S.data, S.pessoa, d.id)?.v === "1";
    const quando = d.refeicao ? "" : /^\d/.test(d.quando) ? ` · ${d.quando}` : ` · ${REFEICOES[d.quando]} (sem essa refeição hoje)`;
    linha.push({ hora: d.hora, ordem: 1, html: `<div class="nota dose" style="--c:var(--fat)">💊 <span class="grow">${esc(d.nome)}${esc(quando)}</span>
      ${futuro ? "" : `<button class="btn txt" data-act="dose" data-k="${esc(d.id)}" aria-pressed="${tomada}">${tomada ? "✓ tomada" : "Tomei"}</button>`}</div>` });
  }
  for (const x of log.all("symptom", (y) => y.day === S.data && y.person === S.pessoa)) {
    const s = lerSintoma(x.v);
    linha.push({ hora: s.hora || "23:58", ordem: 2, html: nota(`${s.alerta ? "⚠️ " : ""}${s.hora ? `${s.hora} · ` : ""}${esc(s.rotulo)}`, s.alerta ? "var(--prot)" : "var(--carb)") });
  }
  for (const x of log.all("sideeffect", (y) => y.day === S.data && y.person === S.pessoa)) {
    let e = {}; try { e = JSON.parse(x.v); } catch (err) {}
    linha.push({ hora: e.hora || "23:58", ordem: 2, html: nota(`${e.hora ? `${esc(e.hora)} · ` : ""}efeito: ${esc(e.texto || "")}`, "var(--fat)") });
  }
  linha.sort((a, b) => (a.hora < b.hora ? -1 : a.hora > b.hora ? 1 : a.ordem - b.ordem));
  const preparo = r.dia.preparo.length ? `<button class="row glass" data-act="preparo" style="margin-top:.75rem;border-radius:1rem">${icon("chef-hat")}<span class="grow"><div>Preparo de hoje</div><div class="sub">${r.dia.preparo.length} passos · modo cozinha</div></span>${icon("chevron-right")}</button>` : "";
  const regras = !crianca && S.plano.regras.length ? `<details class="nota-plano regras-dia"><summary>Regras do plano (${S.plano.regras.length})</summary><div class="regras">${S.plano.regras.map((t) => `<div class="nota-regra">${md(t)}</div>`).join("")}</div></details>` : "";

  // no computador: duas colunas (painel e avisos | linha do tempo); no celular, uma embaixo da outra
  return `${crianca ? ceu() : ""}<div class="page hoje-pc"><div class="col-a">${topo(titulo, sub, crianca ? urso("oi", 52) : "")}${dias(semana(), S.data)}${painel}
    <div class="avisos">${ehHoje ? cartaoCozinhar() : ""}${tv && ehHoje ? cartaoToque(CTX) : ""}${avisosDoDia(r, p, futuro)}</div></div>
    <div class="col-b"><div class="sec"><span>Refeições</span><span>${futuro ? `${r.refeicoes.length} no plano` : `${feitas} de ${r.refeicoes.length}`}</span></div>
    ${linha.length ? linhaDoTempo(linha.map((x) => x.html)) : tv?.hora != null ? "" : `<p class="muted">Nada planejado para ${esc(p.nome)} neste dia.</p>`}${cartaoTrava(tv, r.refeicoes.length - refs.length)}${preparo}${regras}</div></div>
    ${!ehHoje ? "" : `<button class="fab" data-act="mais" aria-label="Anotar sintoma, água ou efeito">${icon("plus")}</button>${botaoRapido(tv, refs, horas)}`}`;
}

// ---------- "Comi" sempre à vista: uma barra no pé da tela enquanto o botão da refeição está fora dela ----------
/** A refeição que se marca agora: a última sem marcar das últimas 4 h (ou que começa em até 30 min). Com a trava, a que ela espera. */
function botaoRapido(tv, refs, horas) {
  const agora = agoraMin(), perto = (h) => minDe(h) <= agora + 30;
  let m, pid = S.pessoa, hora;
  if (tv?.falta) {
    if (tv.dia !== hoje() || !perto(tv.falta[0].hora)) return ""; // ontem se fecha no cartão "o dia num toque"
    [m] = tv.falta; pid = m.pessoa; hora = m.hora;
  } else {
    const i = refs.findLastIndex((x, k) => !marcada(S.data, S.pessoa, x.id) && perto(horas[k]) && minDe(horas[k]) >= agora - 240);
    if (i < 0) return "";
    m = refs[i]; hora = horas[i];
  }
  const p = S.plano.pessoas.find((x) => x.id === pid);
  return `<div class="rapido" hidden data-m="${esc(m.id)}" data-p="${esc(pid)}"><span class="grow"><small>${pid === S.pessoa ? "" : `${esc(p.nome)} · `}${esc(m.nome)} · ${esc(hora)}</small><span>${esc(m.titulo || m.itens.map((it) => it.nome).join(", "))}</span></span>
    <button class="btn cta" data-act="rapido" data-d="${S.data}" data-p="${esc(pid)}" data-m="${esc(m.id)}">${p.crianca ? "Comeu bem" : "Comi"}</button></div>`;
}
let olho = null;
/** Depois de cada desenho: mostra a barra só enquanto o botão da própria refeição não aparece na tela. */
export function vigiarRapido() {
  olho?.disconnect();
  const barra = document.querySelector(".rapido");
  if (!barra) return;
  const { m, p } = barra.dataset;
  const alvo = [...document.querySelectorAll(".page [data-act=comi], .page [data-act=aceite], .page [data-act=trava-comi]")].find((b) => b.dataset.m === m && (b.dataset.p || S.pessoa) === p);
  if (!alvo) { barra.hidden = false; return; }
  olho = new IntersectionObserver(([e]) => { barra.hidden = e.isIntersecting; }, { rootMargin: "0px 0px -80px 0px", threshold: 0.9 }); // 80 px: o menu de baixo
  olho.observe(alvo);
}

// ---------- "comi" com desfazer (regras em js/acoes.js) ----------
export function marcarComi(id) {
  const { data, pessoa } = S;
  if (futuro(data)) return toast(AVISO_FUTURO);
  const antes = foto(data, pessoa, id);
  const on = alternarComi(data, pessoa, id, !!S.plano.pessoas.find((x) => x.id === pessoa)?.crianca);
  toast(on ? "Boa! Marcado" : "Desmarcado", () => restaurar(data, pessoa, id, antes));
}

/** "Comi" de um botão que diz o dia e a pessoa (a trava e a barra do pé da tela). */
function comiDe(b) {
  const { d, p, m } = b.dataset, antes = foto(d, p, m);
  alternarComi(d, p, m, !!S.plano.pessoas.find((x) => x.id === p)?.crianca);
  toast("Boa! Marcado", () => restaurar(d, p, m, antes));
}

function marcarPulei(data, pessoa, id) {
  if (futuro(data)) return toast(AVISO_FUTURO);
  const antes = foto(data, pessoa, id);
  toast(alternarPulei(data, pessoa, id) ? "Anotado: pulou essa" : "Desfeito", () => restaurar(data, pessoa, id, antes));
}

// ---------- antes de ir para amanhã: como foi hoje? (uma vez por dia, por pessoa; nunca trava) ----------
let PA = null;
/** Refeições de hoje que já passaram do horário e estão sem marcar (comi ou pulei). */
export const pendentesDeHoje = (pid = S.pessoa) => {
  const agora = agoraMin();
  return resumoDia(hoje(), pid).refeicoes.filter((m) => minDe(m.hora) <= agora && !marcada(hoje(), pid, m.id));
};
function irPara(d, depois) {
  const h = hoje(), chave = `mesa.perguntouAmanha.${S.pessoa}`;
  const pend = d > h && S.data <= h && LS.get(chave, "") !== h ? pendentesDeHoje() : [];
  if (!pend.length) { S.data = d; rerender(); return depois?.(); }
  LS.set(chave, h);
  PA = { alvo: d, pend };
  const vem = resumoDia(h, S.pessoa).refeicoes.filter((m) => minDe(m.hora) > agoraMin() && !marcada(h, S.pessoa, m.id));
  const n = pend.length;
  abrirFolha(`<small class="muted">${esc(dataLonga(h))} · ${esc(S.plano.pessoas.find((x) => x.id === S.pessoa)?.nome || "")}</small>
    <h2 class="h2">Antes de ver amanhã: como foi hoje?</h2>
    <p class="muted">${n === 1 ? "Uma refeição que já passou ainda está" : `${n} refeições que já passaram ainda estão`} sem marcar. Um toque resolve.</p>
    <div class="sec"><span>Já passou, sem marcar</span></div>
    <div class="glass card" style="padding:0"><div class="rows">${pend.map((m) => `<div class="row"><span class="num muted" style="width:3rem">${esc(m.hora)}</span>
      <span class="grow"><div>${esc(m.nome)}</div><div class="sub">${esc(m.itens.map((it) => it.nome).join(", "))}</div></span></div>`).join("")}</div></div>
    ${vem.length ? `<div class="sec"><span>Ainda vem hoje</span></div><p class="muted">${vem.map((m) => `${esc(m.nome)} ${esc(m.hora)}`).join(" · ")} (você marca quando comer)</p>` : ""}
    <div style="display:grid;gap:.5rem;margin-top:1.25rem">
      <button class="btn cta block" data-act="amanha-comi">${icon("check", "sm")}${n === 1 ? "Comi como o plano" : n === 2 ? "Comi essas duas como o plano" : "Comi essas como o plano"}</button>
      <button class="btn block" data-act="amanha-ajustar">${icon("notebook-pen", "sm")}Foi diferente, ajustar hoje</button>
      <button class="btn txt block" data-act="amanha-espiar">Só quero espiar amanhã</button></div>
    <p class="muted" style="font-size:.75rem;text-align:center;margin-top:.75rem">A Mesa pergunta no máximo uma vez por dia, para cada pessoa.</p>`);
}

/** Folha de ações ao segurar uma refeição (sem abrir a ficha). */
export function abrirAcoes(id) {
  const m = resumoDia(S.data, S.pessoa).refeicoes.find((x) => x.id === id);
  if (!m) return;
  const feito = comeu(S.data, S.pessoa, id);
  const linha = (act, ic, t, extra = "") => `<button class="row" data-act="${act}" data-m="${esc(id)}" ${extra}>${icon(ic)}<span class="grow">${t}</span></button>`;
  abrirFolha(`<small class="muted">${esc(m.hora)}</small><h2 class="h2">${esc(m.nome)}</h2><div class="rows" style="margin-top:.75rem">
    ${linha("comi-ficha", "check", feito ? "Desmarcar" : "Comi")}${feito ? "" : linha("pulei", "x", log.get("skip", S.data, S.pessoa, id) ? "Desfazer “pulei”" : "Pulei (não comi)")}${linha("ficha", "notebook-pen", "Só parte")}
    ${m.alternativas?.length ? linha("ficha", "refresh-cw", "Trocar", 'data-foco="opcoes"') : ""}${S.plano.pessoas.find((x) => x.id === S.pessoa)?.crianca ? "" : linha("outra", "utensils", "Outra coisa") + linha("tambem", "plus", "Comi também")}
    ${linha("ficha", "list-checks", "Ver a ficha")}</div>`);
}

/** Decisão do fim do tratamento: grava a escolha (o Claude vê em respostasDasPerguntas) e ajusta o cadastro. */
async function decidir(v, mudar) {
  const t = tratamentoDe(S.pessoa);
  if (!t) return;
  if (mudar) {
    try { guardarTrat(S.pessoa, await api(`/api/tratamento/${encodeURIComponent(S.pessoa)}`, { method: "PUT", body: JSON.stringify({ ...t, ...mudar }) })); }
    catch (e) { return toast("Não consegui salvar (sem internet?)"); }
  }
  log.set("checkin", S.data, S.pessoa, "tratamento", v); // só depois de valer no servidor
  rerender();
  toast(v === "estender" ? "Tratamento estendido por 2 semanas" : v === "parar" ? "Combinado: para no fim" : "Anotado — peça ao Claude o plano de reintrodução");
}

export const acts = {
  ...actsToque(CTX),
  "trat-estender": () => decidir("estender", { dias: tratamentoDe(S.pessoa).dias + 14, fim: null }),
  "trat-parar": () => { const t = tratamentoDe(S.pessoa); decidir("parar", { fim: somaDias(t.inicio, t.dias - 1) }); },
  "trat-reintro": () => decidir("reintroducao"),
  comi: (b) => marcarComi(b.dataset.m),
  pulei: (b) => { fecharFolha(); marcarPulei(S.data, S.pessoa, b.dataset.m); },
  "trava-comi": comiDe,
  rapido: comiDe,
  "trava-pulei": (b) => marcarPulei(b.dataset.d, b.dataset.p, b.dataset.m),
  dia: (b) => irPara(b.dataset.d),
  // "Comemos fora": começa na refeição mais perto de agora
  "mais-fora": () => {
    const refs = visiveis(estadoTrava(), resumoDia(S.data, S.pessoa).refeicoes), longe = (m) => Math.abs(minDe(m.hora) - agoraMin());
    if (!refs.length) return toast("Marque primeiro as refeições de ontem");
    abrirOutra([...refs].sort((a, b) => longe(a) - longe(b))[0].id, false, refs);
  },
  "amanha-comi": () => {
    const { pessoa } = S, h = hoje(), kid = !!S.plano.pessoas.find((x) => x.id === pessoa)?.crianca;
    const fotos = PA.pend.map((m) => [m.id, foto(h, pessoa, m.id)]);
    PA.pend.forEach((m) => { if (!marcada(h, pessoa, m.id)) alternarComi(h, pessoa, m.id, kid); });
    const alvo = PA.alvo; fecharFolha(); S.data = alvo; rerender();
    toast(`${fotos.length === 1 ? "Marcada" : `${fotos.length} marcadas`}. Agora, amanhã`, () => fotos.forEach(([id, f]) => restaurar(h, pessoa, id, f)));
  },
  "amanha-ajustar": () => { const id = PA.pend[0].id; fecharFolha(); S.data = hoje(); rerender(); abrirFicha(id); },
  "amanha-espiar": () => { const alvo = PA.alvo; fecharFolha(); S.data = alvo; rerender(); },
  agua: (b) => {
    const { data, pessoa } = S, n = Number(b.dataset.v);
    somarAgua(data, pessoa, n);
    toast(`+${n} ml de água`, () => somarAgua(data, pessoa, -n));
  },
  treino: (b) => {
    const { data, pessoa } = S, antes = log.get("trained", data, pessoa)?.v;
    log.set("trained", data, pessoa, "", b.dataset.t);
    const voltar = () => (antes == null ? log.del("trained", data, pessoa) : log.set("trained", data, pessoa, "", antes));
    toast(b.dataset.t === "1" ? "Treino anotado 💪" : "Anotado: sem treino hoje", voltar);
  },
};

// ---------- segurar = ações (o clique que vem depois não marca nem abre a ficha) ----------
let seg = null, engolirClique = false;
addEventListener("pointerdown", (e) => {
  engolirClique = false; // no toque, segurar não gera clique: a sobra não pode comer o próximo toque
  const c = e.target.closest(".tl .corpo");
  if (!c) return;
  seg = { x: e.clientX, y: e.clientY, t: setTimeout(() => { engolirClique = true; seg = null; navigator.vibrate?.(15); abrirAcoes(c.dataset.m); }, 500) };
});
const cancelar = () => { if (seg) { clearTimeout(seg.t); seg = null; } };
addEventListener("pointerup", cancelar);
addEventListener("pointercancel", cancelar);
addEventListener("pointermove", (e) => { if (seg && Math.hypot(e.clientX - seg.x, e.clientY - seg.y) > 10) cancelar(); });
addEventListener("click", (e) => { if (engolirClique) { engolirClique = false; e.stopPropagation(); e.preventDefault(); } }, true);
addEventListener("contextmenu", (e) => { if (e.target.closest(".tl .corpo")) e.preventDefault(); });

// ---------- gestos: deslizar troca o dia (70 px); puxar do topo atualiza (90 px) ----------
let g = null;
addEventListener("touchstart", (e) => {
  g = null;
  if (location.hash.slice(1) && location.hash !== "#hoje") return;
  if (!S.plano || e.touches.length !== 1 || document.querySelector("dialog.folha[open], .cozinha") || e.target.closest(".days, .who, input, textarea, .nav")) return;
  g = { x: e.touches[0].clientX, y: e.touches[0].clientY, topo: scrollY <= 0, dx: 0, dy: 0 };
}, { passive: true });
addEventListener("touchmove", (e) => { if (g) { g.dx = e.touches[0].clientX - g.x; g.dy = e.touches[0].clientY - g.y; } }, { passive: true });
addEventListener("touchend", () => {
  const x = g; g = null;
  if (!x) return;
  if (x.topo && x.dy > 90 && Math.abs(x.dy) > Math.abs(x.dx) * 1.5) return dispatchEvent(new Event("mesa:atualizar"));
  if (Math.abs(x.dx) > 70 && Math.abs(x.dy) < 45) {
    // o dia vizinho com cardápio (dias de folga no meio do plano são pulados)
    const d = Array.from({ length: 7 }, (_, i) => somaDias(S.data, (x.dx < 0 ? 1 : -1) * (i + 1))).find(diaAberto);
    if (!d) return;
    irPara(d, () => document.querySelector(".tl")?.animate([{ opacity: 0, transform: `translateX(${x.dx < 0 ? 24 : -24}px)` }, { opacity: 1, transform: "none" }], { duration: 180, easing: "ease-out" }));
  }
});
