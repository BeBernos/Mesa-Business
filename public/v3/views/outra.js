// Comi outra coisa (spec §7.3): buscar numa tabela offline (comuns no Brasil + redes) ou estimar por tipo × tamanho.
// Grava no lugar da refeição pelo salvarParte de sempre, marcado como estimativa (o Claude vê no contexto e refina).
import { S, resumoDia, rerender, parcial, semCaloria, minDe, futuro, AVISO_FUTURO } from "../../js/state.js";
import { salvarParte, foto, restaurar } from "../../js/acoes.js";
import { ACEITE } from "./ficha.js";
import { esc, fmt, icon, abrirFolha, fecharFolha, toast } from "../ui.js";
import { log } from "../../js/sync.js";
import { estimarTexto, semValor, acharFaltas } from "../../js/comida.js";
import { temAlergeno } from "../../js/alergia.js";

// faixa de kcal e proteína (g) por tipo × tamanho; grava a média
export const ESTIMATIVAS = {
  lanche: { rotulo: "Lanche", leve: [300, 450, 15], normal: [500, 700, 25], exagerei: [800, 1200, 40] },
  prato: { rotulo: "Prato", leve: [400, 550, 25], normal: [600, 850, 35], exagerei: [900, 1400, 50] },
  doce: { rotulo: "Doce", leve: [150, 250, 3], normal: [300, 450, 6], exagerei: [500, 800, 10] },
  bebida: { rotulo: "Bebida", leve: [80, 150, 0], normal: [150, 250, 1], exagerei: [300, 500, 2] },
  petisco: { rotulo: "Petisco", leve: [150, 250, 6], normal: [300, 500, 12], exagerei: [600, 900, 20] },
};
const TAMANHOS = [["leve", "Leve"], ["normal", "Normal"], ["exagerei", "Exagerei"]];

const ehCrianca = (pid) => !!S.plano?.pessoas.find((x) => x.id === pid)?.crianca;
let tabela = null; // [{ nome, porcao, kcal, proteina, carbo, gordura, grupo, chave }]
const semAcento = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
let falhouTabela = false;
export async function carregarTabela() {
  if (tabela) return tabela;
  try {
    const r = await fetch("/v3/data/alimentos.json");
    if (!r.ok) throw new Error(r.status);
    const j = await r.json();
    tabela = j.itens.map(([nome, porcao, kcal, proteina, carbo, gordura, grupo]) => ({ nome, porcao, kcal, proteina, carbo, gordura, grupo, chave: semAcento(`${nome} ${grupo}`) }));
    falhouTabela = false;
  } catch (e) { falhouTabela = true; } // não guarda a falha: tenta de novo na próxima vez; o Estimar continua valendo
  return tabela;
}
export const buscar = (termo, lista = tabela || []) => {
  const t = semAcento(termo).trim().split(/\s+/).filter(Boolean);
  return t.length ? lista.filter((x) => t.every((p) => x.chave.includes(p))).slice(0, 12) : [];
};

/** Registros com só o nome (sem kcal), inclusive os antigos: estima pelo texto e grava uma vez, para os anéis e o Claude contarem.
 *  Os de antes da 3.0.12 (com kcal, sem carbo e gordura) ganham os dois pelo texto, na proporção das kcal que já tinham.
 *  Os de antes da 3.0.15 que somaram só parte das comidas ganham a lista do que ficou sem valor (`faltaKcal`), e o que está
 *  nessa lista entra na conta quando a tabela ganha a comida. */
export async function completarSemKcal() {
  const t = await carregarTabela();
  let n = 0;
  for (const r of t ? log.all("partial", (x) => String(x.v).includes('"outra"')) : []) {
    if (ehCrianca(r.person)) continue; // criança não conta caloria
    let p; try { p = JSON.parse(r.v); } catch (e) { continue; }
    const est = p.outra && estimarTexto(p.outra, t);
    if (!p.outra) continue;
    if (p.faltaKcal?.length) {
      const { soma, falta } = acharFaltas(p.outra, p.faltaKcal, t);
      if (falta.length === p.faltaKcal.length) continue;
      const { faltaKcal, ...resto } = p, mais = (k, v) => (Number(p[k]) || 0) + v;
      log.set("partial", r.day, r.person, r.k, JSON.stringify({ ...resto, outraKcal: mais("outraKcal", soma.kcal), outraProt: mais("outraProt", soma.proteina), outraCarb: mais("outraCarb", soma.carbo), outraGord: mais("outraGord", soma.gordura), ...faltando(falta) }));
      n++;
      continue;
    }
    if (p.semKcal || !p.outraKcal) {
      if (!est || (!est.kcal && !p.semKcal)) continue;
      const { semKcal, ...resto } = p;
      log.set("partial", r.day, r.person, r.k, JSON.stringify({ ...resto, outraKcal: est.kcal, outraProt: est.proteina, outraCarb: est.carbo, outraGord: est.gordura, estimativa: true, fonte: "texto", ...faltando(est.faltou) }));
    } else if (p.outraCarb != null) {
      const falta = semValor(p.outra, t);
      if (!falta.length) continue;
      log.set("partial", r.day, r.person, r.k, JSON.stringify({ ...p, ...faltando(falta) }));
    } else {
      if (!est?.kcal || !p.outraKcal) continue;
      const f = p.outraKcal / est.kcal;
      log.set("partial", r.day, r.person, r.k, JSON.stringify({ ...p, outraCarb: Math.round(est.carbo * f), outraGord: Math.round(est.gordura * f) }));
    }
    n++;
  }
  return n;
}

/** Lista curta (o registro tem limite de tamanho) do que não entrou na conta. */
const faltando = (nomes) => (nomes?.length ? { faltaKcal: [...new Set(nomes)].slice(0, 6).map((n) => n.slice(0, 60)) } : {});

let E = null; // estado da folha aberta

/** "Comi também": a refeição continua como estava (inteira, em parte ou trocada) e o novo soma por cima. */
export function somarTambem(antes, novo) {
  if (!antes?.outra) return { ...novo, fora: antes?.fora || [], tambem: true };
  const { faixa, porcao, semKcal, faltaKcal, estimativa, ...resto } = antes; // faixa e porção não valem mais para a soma
  const soma = (k) => (Number(antes[k]) || 0) + (Number(novo[k]) || 0);
  return { ...resto, outra: `${antes.outra} + ${novo.outra}`.slice(0, 400), outraKcal: soma("outraKcal"), outraProt: soma("outraProt"),
    outraCarb: soma("outraCarb"), outraGord: soma("outraGord"), ...(semKcal && novo.semKcal ? { semKcal: true } : { estimativa: true, ...faltando([...semCaloria(antes), ...semCaloria(novo)]) }) };
}
const fmtQ = (q) => `${Math.floor(q) || ""}${{ 0.25: "¼", 0.5: "½", 0.75: "¾" }[q % 1] || ""}`;

/** O que vai para o registro, na porção de cada um: `f` = 1 é a de quem anota; ½ e 1½ são as dos outros. */
function escolha(f = 1) {
  const vezes = f === 1 ? "" : `${fmtQ(f)}× `, x = (n) => Math.round(n * f);
  if (E.modo === "estimar") {
    const e = E.tipo && E.tam && ESTIMATIVAS[E.tipo][E.tam];
    const tipo = `${ESTIMATIVAS[E.tipo]?.rotulo.toLowerCase()}, ${TAMANHOS.find((t) => t[0] === E.tam)?.[1].toLowerCase()}`;
    return e ? { outra: vezes + (E.termo.trim() ? `${E.termo.trim().slice(0, 90)} (${tipo})` : tipo.replace(/^./, (c) => c.toUpperCase())), outraKcal: x((e[0] + e[1]) / 2), outraProt: x(e[2]), faixa: [x(e[0]), x(e[1])], fonte: "estimar" } : null;
  }
  // com itens achados, é preciso escolher; sem nada na tabela, dá para registrar só o nome (sem kcal)
  if (!E.itens.length) {
    const t = E.termo.trim(), est = t && tabela && estimarTexto(t, tabela);
    if (!t || buscar(E.termo).length) return null;
    return est ? { outra: vezes + t.slice(0, 120), outraKcal: x(est.kcal), outraProt: x(est.proteina), outraCarb: x(est.carbo), outraGord: x(est.gordura), fonte: "texto", ...faltando(est.faltou) } : { outra: vezes + t.slice(0, 120), semKcal: true };
  }
  const outra = E.itens.map((i) => `${i.qtd * f === 1 ? "" : `${fmtQ(i.qtd * f)}× `}${i.nome}`).join(" + ").slice(0, 300);
  const comKcal = E.itens.filter((x) => x.kcal != null);
  if (!comKcal.length) return { outra, semKcal: true };
  const soma = (k) => x(comKcal.reduce((s, i) => s + (i[k] || 0) * i.qtd, 0));
  return { outra, outraKcal: soma("kcal"), outraProt: soma("proteina"), outraCarb: soma("carbo"), outraGord: soma("gordura"), fonte: "tabela", ...faltando(E.itens.flatMap((i) => (i.kcal == null ? [i.nome] : i.faltou || []))),
    ...(E.itens.length === 1 ? { porcao: E.itens[0].porcao } : {}) };
}

const PORCOES = [["0.5", "metade"], ["1", "igual"], ["1.5", "1½"]];
/** A refeição de outra pessoa que combina com a minha: do mesmo tipo e mais perto no horário (até 2h30 de diferença). */
export const parDe = (m, delas) => delas.map((x) => ({ x, d: Math.abs(minDe(x.hora) - minDe(m.hora)), outro: x.tipo !== m.tipo }))
  .filter((y) => y.d <= 150).sort((a, b) => a.outro - b.outro || a.d - b.d)[0]?.x;
const daqui = () => resumoDia(S.data, S.pessoa).refeicoes.find((x) => x.id === E.id);

/** "Comemos fora": qual refeição e quem estava junto, com a porção de cada um comparada com a de quem anota. */
function juntos() {
  const m = daqui();
  return `<div class="sec"><span>Quem comeu junto?</span></div>${S.plano.pessoas.filter((p) => p.id !== S.pessoa).map((p) => {
    const par = parDe(m, resumoDia(S.data, p.id).refeicoes), ja = par && parcial(S.data, p.id, par.id)?.outra;
    const sub = !par ? "sem refeição nesse horário" : ja ? "já tem outra coisa anotada" : p.crianca ? "" : "comparado com você";
    return `<div class="junto"><span>${esc(p.nome)}${sub ? ` <span class="muted">· ${sub}</span>` : ""}</span>${!par || ja ? "" : `<div class="chips">${(p.crianca ? ACEITE : PORCOES).map(([k, l]) =>
      `<button class="chip ${E.juntos[p.id] === k ? "on" : ""}" data-act="outra-junto" data-p="${esc(p.id)}" data-v="${k}" aria-pressed="${E.juntos[p.id] === k}" aria-label="${esc(p.nome)}: ${l}">${l}</button>`).join("")}</div>`}</div>`;
  }).join("")}`;
}
const qualRefeicao = () => (E.refs.length < 2 ? "" : `<div class="chips" style="margin-bottom:.75rem">${E.refs.map((m) =>
  `<button class="chip ${E.id === m.id ? "on" : ""}" data-act="outra-ref" data-m="${esc(m.id)}" aria-pressed="${E.id === m.id}">${esc(m.nome)}</button>`).join("")}</div>`);

/** O que já foi adicionado, cada um com a sua quantidade. */
const carrinho = () => (E.itens.length ? `<div class="sec" style="margin-top:.75rem"><span>Você comeu</span><span>quantidade</span></div><div class="rows">${E.itens.map((x, i) => `<div class="row">
    <span class="grow"><div>${esc(x.nome)}</div><div class="sub">${x.kcal == null ? "sem kcal" : `${esc(x.porcao)} · ~${fmt(x.kcal * x.qtd)} kcal`}</div></span>
    <span class="go"><button class="btn" data-act="outra-menos" data-i="${i}" aria-label="Menos ${esc(x.nome)}">−</button><b class="num" style="min-width:2rem;text-align:center">${fmtQ(x.qtd)}</b>
    <button class="btn" data-act="outra-mais" data-i="${i}" aria-label="Mais ${esc(x.nome)}">+</button><button class="btn txt" data-act="outra-tirar" data-i="${i}" aria-label="Tirar ${esc(x.nome)}">${icon("x", "sm")}</button></span></div>`).join("")}</div>` : "");

function lista() {
  const r = buscar(E.termo);
  if (!E.termo.trim()) return `<p class="muted">${E.itens.length ? "Comeu mais alguma coisa? Busque e toque para somar." : "Ex.: big mac, coxinha, açaí, pizza, marmita…"}</p>`;
  const est = tabela && estimarTexto(E.termo, tabela);
  const livre = `<button class="row" data-act="outra-livre">${icon("plus", "sm")}<span class="grow">Adicionar “${esc(E.termo.trim().slice(0, 90))}” ${est ? `<span class="muted">(~${fmt(est.kcal)} kcal, pelo texto)</span>` : "sem kcal"}</span></button>`;
  if (!tabela && falhouTabela) return `<p class="muted">A lista não carregou agora (sem internet?). Use <b>Estimar</b>.</p><div class="rows">${livre}</div>`;
  if (!tabela) return `<p class="muted">Carregando a lista…</p>`;
  if (!r.length) return `<p class="muted">${est ? `Não achei igual na tabela, mas pelo texto dá ~${fmt(est.kcal)} kcal (${esc(est.reconhecidos.join(" + ").toLowerCase())}).` : "Não achei na tabela. Use <b>Estimar</b> (guarda o nome que você digitou) ou adicione só o nome, sem kcal."}</p><div class="rows">${livre}</div>`;
  const tem = (x) => E.itens.some((y) => y.ref === x);
  return `<div class="rows">${r.map((x) => `<button class="row ${tem(x) ? "on" : ""}" data-act="outra-item" data-i="${(tabela || []).indexOf(x)}" aria-pressed="${tem(x)}">
    <span class="grow"><div>${esc(x.nome)}</div><div class="sub">${esc(x.porcao)}</div></span><span class="end num">~${fmt(x.kcal)} kcal</span></button>`).join("")}</div>`;
}

// caloria de uma refeição que pede confirmação: quase sempre é quantidade ou item trocado ("6 costelas" = 6 porções)
const MUITA_KCAL = 2000;
/** O que precisa de um segundo toque antes de gravar: caloria alta demais e alergia de quem comeu junto. */
function alertas(e) {
  if (!e) return [];
  const m = daqui(), antes = E.tambem ? parcial(S.data, S.pessoa, m.id)?.outraKcal || 0 : 0, total = antes + (e.outraKcal || 0);
  return [...(total > MUITA_KCAL ? [`São ~${fmt(total)} kcal numa refeição só. A quantidade está certa? Se não, toque em − ou em Cancelar.`] : []),
    ...S.plano.pessoas.filter((p) => E.juntos[p.id] && E.juntos[p.id] !== "recusou").flatMap((p) => p.alergias.map((a) => [p, a, temAlergeno(a, e.outra)]).filter((x) => x[2])
      .map(([, a, r]) => `${p.nome} tem alergia a ${a}, e “${r.termo}” ${r.certo ? `tem ${a}` : `costuma levar ${a}`}. Confira antes de anotar.`))];
}
const confirmado = (al) => !al.length || E.confirmou === al.join("|");

function resumoDe(e) {
  if (!e) return E.modo === "buscar" && E.termo.trim() && buscar(E.termo).length ? "Toque no item da lista (ou use Estimar)" : "Escolha o que comeu";
  const semConta = e.faltaKcal ? ` <span class="muted">(ou mais: falta a caloria de ${esc(e.faltaKcal.join(", "))}; use Estimar)</span>` : "";
  return e.semKcal ? `${esc(e.outra)} · sem kcal (use Estimar para contar no anel)` : `${esc(e.outra)} · ~${fmt(e.outraKcal)} kcal · ${fmt(e.outraProt)} g prot${e.outraCarb != null ? ` · ${fmt(e.outraCarb)} g carbo · ${fmt(e.outraGord)} g gord.` : ""}${e.faixa ? ` <span class="muted">(${e.faixa[0]}–${e.faixa[1]})</span>` : ""}${semConta}`;
}

function corpo() {
  const e = escolha(), al = alertas(e), pede = al.length && confirmado(al);
  const resumo = resumoDe(e);
  const busca = `<input class="input" name="busca" type="search" placeholder="O que você comeu?" autocomplete="off" value="${esc(E.termo)}" aria-label="Buscar alimento">
    <div id="outra-lista" style="margin-top:.5rem">${lista()}</div>
    <div id="outra-qtd">${carrinho()}</div>`;
  const estimar = `<div class="sec"><span>Tipo</span></div><div class="chips">${Object.entries(ESTIMATIVAS).map(([k, v]) =>
      `<button class="chip ${E.tipo === k ? "on" : ""}" data-act="outra-tipo" data-v="${k}" aria-pressed="${E.tipo === k}">${v.rotulo}</button>`).join("")}</div>
    <div class="sec"><span>Tamanho</span></div><div class="chips">${TAMANHOS.map(([k, l]) =>
      `<button class="chip ${E.tam === k ? "on" : ""}" data-act="outra-tam" data-v="${k}" aria-pressed="${E.tam === k}">${l}</button>`).join("")}</div>`;
  return `<small class="muted">${esc(E.nome)} · ${E.tambem ? "além desta refeição" : "no lugar desta refeição"}</small><h2 class="h2">${E.tambem ? "Comi também" : E.refs ? "Comemos fora" : "Comi outra coisa"}</h2>
    ${E.refs ? qualRefeicao() : ""}
    <div class="chips" role="tablist">${[["buscar", "Buscar"], ["estimar", "Estimar"]].map(([k, l]) =>
      `<button class="chip ${E.modo === k ? "on" : ""}" role="tab" aria-selected="${E.modo === k}" data-act="outra-modo" data-modo="${k}">${l}</button>`).join("")}</div>
    <div style="margin-top:.75rem">${E.modo === "estimar" ? estimar : busca}</div>
    ${E.refs ? juntos() : ""}
    <p class="muted" style="margin-top:1rem">Valores aproximados — a Mesa marca como estimativa e o Claude ajusta quando analisar.</p>
    <p class="outra-resumo" aria-live="polite">${resumo}</p>
    ${pede ? `<div role="alert">${al.map((a) => `<div class="glass card aviso-dia alerta" style="margin-top:.5rem">${esc(a)}</div>`).join("")}</div>` : ""}
    <div class="foot"><button class="btn" data-act="outra-fechar">Cancelar</button><button class="btn cta" data-act="outra-salvar" ${e ? "" : "disabled"}>${pede ? "Está certo, registrar" : "Registrar"}</button></div>`;
}

function repintar() {
  const d = document.querySelector("dialog.folha[open]");
  if (!d) return;
  const t = d.querySelector("#toast");
  d.innerHTML = corpo();
  if (t) d.append(t);
}

/** `refs` (só em "Comemos fora") = as refeições do dia que dá para escolher. */
export function abrirOutra(id, tambem = false, refs = null) {
  const m = resumoDia(S.data, S.pessoa).refeicoes.find((x) => x.id === id);
  if (!m || ehCrianca(S.pessoa)) return; // criança não conta caloria
  if (futuro(S.data)) return toast(AVISO_FUTURO);
  const este = (E = { id, nome: m.nome, tambem, refs, juntos: {}, modo: "buscar", termo: "", itens: [], tipo: null, tam: null });
  abrirFolha(corpo(), { aoFechar: () => { if (E === este) E = null; rerender(); } }); // abre na hora; a lista chega depois
  document.querySelector("dialog.folha [name=busca]")?.focus();
  if (!tabela) carregarTabela().then(() => { if (E === este) atualizarLista(); });
}

function atualizarLista() {
  const l = document.getElementById("outra-lista");
  if (l) l.innerHTML = lista();
  const e = escolha();
  const r = document.querySelector("dialog.folha .outra-resumo");
  const b = document.querySelector("dialog.folha [data-act=outra-salvar]");
  if (r) r.innerHTML = resumoDe(e);
  if (b) b.disabled = !e;
}

// digitar só troca a lista (o campo não é redesenhado e não perde o foco)
addEventListener("input", (e) => {
  if (!E || e.target.name !== "busca" || !e.target.closest("dialog.folha")) return;
  E.termo = e.target.value;
  atualizarLista();
});

export const acts = {
  outra: (b) => abrirOutra(b.dataset.m),
  tambem: (b) => abrirOutra(b.dataset.m, true),
  "outra-modo": (b) => { E.modo = b.dataset.modo; repintar(); },
  // tocar num item soma (de novo = +1) e limpa a busca para o próximo
  "outra-item": (b) => {
    const x = tabela[+b.dataset.i], ja = E.itens.find((y) => y.ref === x);
    if (ja) ja.qtd = Math.min(20, ja.qtd + 1); else E.itens.push({ ref: x, nome: x.nome, porcao: x.porcao, kcal: x.kcal, proteina: x.proteina, carbo: x.carbo, gordura: x.gordura, qtd: 1 });
    E.termo = ""; repintar();
  },
  "outra-livre": () => {
    const est = tabela && estimarTexto(E.termo, tabela);
    E.itens.push({ nome: E.termo.trim().slice(0, 90), porcao: est ? "estimado pelo texto" : "", kcal: est?.kcal ?? null, proteina: est?.proteina ?? null, carbo: est?.carbo ?? null, gordura: est?.gordura ?? null, faltou: est?.faltou, qtd: 1 });
    E.termo = ""; repintar();
  },
  "outra-mais": (b) => { const x = E.itens[+b.dataset.i]; x.qtd = Math.min(20, x.qtd + 0.5); repintar(); },
  "outra-menos": (b) => { const x = E.itens[+b.dataset.i]; x.qtd = Math.max(0.5, x.qtd - 0.5); repintar(); },
  "outra-tirar": (b) => { E.itens.splice(+b.dataset.i, 1); repintar(); },
  "outra-ref": (b) => { E.id = b.dataset.m; E.nome = daqui().nome; E.juntos = {}; repintar(); },
  "outra-junto": (b) => { const { p, v } = b.dataset; E.juntos[p] = E.juntos[p] === v ? null : v; repintar(); },
  "outra-tipo": (b) => { E.tipo = b.dataset.v; repintar(); },
  "outra-tam": (b) => { E.tam = b.dataset.v; repintar(); },
  "outra-fechar": () => fecharFolha(),
  "outra-salvar": () => {
    const e = escolha(), m = daqui();
    if (!e || !m) return;
    const al = alertas(e);
    if (!confirmado(al)) { E.confirmou = al.join("|"); repintar(); document.querySelector("dialog.folha [role=alert]")?.scrollIntoView({ block: "center" }); return; }
    const { data, pessoa } = S, antes = [];
    // só o nome (sem kcal) fica marcado "semKcal" — o Claude não lê como zero exato
    const registro = (ref, { semKcal, ...resto }) => ({ fora: ref.itens.map((it) => it.nome), ...resto, outraKcal: resto.outraKcal || 0, ...(semKcal ? { semKcal: true } : { estimativa: true }) });
    const gravar = (pid, ref, p) => { antes.push([pid, ref.id, foto(data, pid, ref.id)]); salvarParte(data, pid, ref, p); };
    const novo = registro(m, e);
    gravar(pessoa, m, E.tambem ? somarTambem(parcial(data, pessoa, m.id), novo) : novo);
    for (const [pid, v] of Object.entries(E.juntos)) {
      const ref = v && parDe(m, resumoDia(data, pid).refeicoes);
      if (!ref) continue;
      if (ehCrianca(pid)) { gravar(pid, ref, registro(ref, { outra: e.outra.replace(/[\d½¼¾]+× /g, ""), semKcal: true })); log.set("aceite", data, pid, ref.id, v); } // sem caloria nem quantidade: só como comeu
      else gravar(pid, ref, registro(ref, escolha(Number(v))));
    }
    fecharFolha();
    toast(`Anotado${antes.length > 1 ? ` para ${antes.length}` : ""}: ${e.outra}`, () => antes.forEach(([pid, id, x]) => restaurar(data, pid, id, x)));
  },
};
