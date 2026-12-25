// Compras (spec §7.7): por seção do mercado, no carrinho / já tenho em casa, extras, seguir as trocas de opção e o custo
// pelos preços da Cesta. Registro "shop"/"shopx" por período: sincroniza entre os celulares e dá para dividir no mercado.
import { S, rerender, hoje, cor } from "../../js/state.js";
import { semanas, listaDeCompras, fmtQtd, slug, custoDaLista, ddmm, somaDias } from "../../js/plan.js";
import { naSwift } from "../../js/swift.js";
import { log, LS } from "../../js/sync.js";
import { estadoDoItem } from "../../js/carrinho.js";
import { md } from "../../js/ui.js";
import { esc, icon, topo, toast } from "../ui.js";

let sel = null; // número da semana, "tudo" ou "m:AAAA-MM" (mês do calendário)
let filtro = ""; // "" = família
let seguirTrocas = LS.get("app_cmp_trocas", true); // preferência deste celular
const trocada = (d, pid, id) => log.get("swap", d, pid, id)?.v || 0;
const opcaoDaLista = () => (seguirTrocas ? trocada : null);

/** Meses do calendário que o plano cobre (o primeiro e o último podem vir pela metade). */
function meses() {
  const prox = (m) => { const [a, n] = m.split("-").map(Number); return n === 12 ? `${a + 1}-01` : `${a}-${String(n + 1).padStart(2, "0")}`; };
  const out = [];
  for (let m = S.plano.inicio.slice(0, 7); m <= S.plano.fim.slice(0, 7); m = prox(m)) {
    const nome = new Date(`${m}-15T12:00`).toLocaleDateString("pt-BR", { month: "long" }).replace(/^./, (c) => c.toUpperCase());
    const fimMes = somaDias(`${prox(m)}-01`, -1);
    out.push({ id: `m:${m}`, nome, de: S.plano.inicio > `${m}-01` ? S.plano.inicio : `${m}-01`, ate: S.plano.fim < fimMes ? S.plano.fim : fimMes });
  }
  return out;
}

function periodo() {
  const ws = semanas(S.plano);
  if (sel === "tudo") return { chave: `tudo-${S.plano.inicio}`, de: S.plano.inicio, ate: S.plano.fim, nome: "Plano inteiro", custo: "no plano inteiro" };
  const mes = typeof sel === "string" && meses().find((x) => x.id === sel);
  if (mes) return { chave: `mes-${mes.id.slice(2)}`, de: mes.de, ate: mes.ate, nome: mes.nome, custo: "no mês", m: mes.id };
  const w = ws.find((x) => x.n === sel) || ws.find((x) => hoje() >= x.de && hoje() <= x.ate) || ws.find((x) => hoje() < x.de) || ws[0];
  return { chave: w.de, de: w.de, ate: w.ate, nome: `Semana ${w.n}`, n: w.n, custo: "nesta semana" };
}
/** Todos os períodos deste plano (a chave é o "dia" do registro "shop"). */
const periodos = () => [...semanas(S.plano).map((w) => ({ chave: w.de, de: w.de, ate: w.ate })), ...meses().map((m) => ({ chave: `mes-${m.id.slice(2)}`, de: m.de, ate: m.ate })),
  { chave: `tudo-${S.plano.inicio}`, de: S.plano.inicio, ate: S.plano.fim }];
const dentro = (a, b) => a.de >= b.de && a.ate <= b.ate;

// registro "shop": dia = período, pessoa = o filtro da hora ("" = família), v "1" = no carrinho, "casa" = já tem em casa,
// "0" = voltou para a lista (quando outra marca ainda cobre o item). Regras em js/carrinho.js
function marcas() {
  const ps = new Map(periodos().map((x) => [x.chave, x])), out = new Map();
  for (const r of log.all("shop", (x) => ps.has(x.day))) out.set(r.k, [...(out.get(r.k) || []), { ...ps.get(r.day), ...r }]);
  return out;
}
const marcasDe = (k) => marcas().get(k) || [];
/** Em que dia e para quem vai cada item da lista: chave → [{ data, pid, qtd }]. */
let memo = { chave: "", plano: null, m: null }; // a tela redesenha a cada toque: só refaz se mudou o plano, o período, o filtro ou uma troca
function pedacosDe(per) {
  const chave = JSON.stringify([per.chave, filtro, seguirTrocas && log.all("swap").map((r) => [r.day, r.person, r.k, r.v])]);
  if (memo.plano === S.plano && memo.chave === chave) return memo.m;
  const out = new Map();
  for (let d = per.de; d <= per.ate; d = somaDias(d, 1)) for (const p of S.plano.pessoas) {
    if (filtro && filtro !== p.id) continue;
    for (const c of listaDeCompras(S.plano, d, d, p.id, opcaoDaLista())) for (const it of c.itens) {
      if (!out.has(it.chave)) out.set(it.chave, []);
      out.get(it.chave).push({ data: d, pid: p.id, qtd: it.qtd });
    }
  }
  memo = { chave, plano: S.plano, m: out };
  return out;
}
// item extra não tem dia nem pessoa: vale o período em que foi escrito
const ehExtra = (k) => k.startsWith("x-");
const extrasDe = (per) => { const ps = new Map(periodos().filter((x) => dentro(x, per)).map((x) => [x.chave, x])); return log.all("shopx", (r) => ps.has(r.day)); };
const estadoExtra = (r) => ({ v: log.get("shop", r.day, "", `x-${r.k}`)?.v || "", falta: 0 });

/** Marca (v "1" | "casa") ou devolve para a lista (v ""), no período e na pessoa da tela. Devolve o Desfazer. */
function marcar(k, v) {
  const per = periodo();
  if (ehExtra(k)) {
    const r = extrasDe(per).find((x) => `x-${x.k}` === k), antes = r && log.get("shop", r.day, "", k)?.v;
    if (!r) return () => {};
    v ? log.set("shop", r.day, "", k, v) : log.del("shop", r.day, "", k);
    return () => (antes ? log.set("shop", r.day, "", k, antes) : log.del("shop", r.day, "", k));
  }
  // o que esta tela cobre inteiro sai; se ainda sobrar marca de um período ou pessoa maior, uma marca daqui vale por cima
  const saem = marcasDe(k).filter((m) => dentro(m, per) && (!filtro || m.person === filtro)), antes = log.get("shop", per.chave, filtro, k)?.v;
  for (const m of saem) log.del("shop", m.day, m.person, k);
  const pedacos = pedacosDe(per).get(k) || [], resto = marcasDe(k), sobra = pedacos.some((x) => estadoDoItem([x], resto).v);
  if (v || sobra) log.set("shop", per.chave, filtro, k, v || "0");
  const pid = filtro;
  return () => {
    if (!antes) log.del("shop", per.chave, pid, k);
    for (const m of saem) log.set("shop", m.day, m.person, k, m.v);
  };
}
const real = (v) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

export function render() {
  const ws = semanas(S.plano);
  const per = periodo();
  const trocas = log.all("swap", (r) => r.day >= per.de && r.day <= per.ate && Number(r.v) > 0 && (!filtro || r.person === filtro)).length;
  const cats = listaDeCompras(S.plano, per.de, per.ate, filtro, opcaoDaLista());
  const extras = extrasDe(per).map((r) => { try { return { ...JSON.parse(r.v), k: r.k, r }; } catch (e) { return null; } }).filter(Boolean);
  if (extras.length) cats.push({ categoria: "Extras", itens: extras.map((x) => ({ nome: x.nome, qtd: null, unid: "", chave: `x-${x.k}`, extra: x.r })) });
  const pedacos = pedacosDe(per), todas = marcas();
  const estados = new Map(cats.flatMap((c) => c.itens).map((it) => { const ms = todas.get(it.chave) || []; return [it.chave, it.extra ? estadoExtra(it.extra) : ms.length ? estadoDoItem(pedacos.get(it.chave) || [], ms) : { v: "", falta: it.qtd }]; }));

  let total = 0, pegos = 0;
  const emCasa = [];
  for (const c of cats) for (const it of c.itens) {
    const e = estados.get(it.chave).v;
    if (e === "casa") { emCasa.push(it); continue; }
    total++;
    if (e) pegos++;
  }
  const pc = S.meta?.precosCesta;
  const custo = pc && custoDaLista(cats.filter((c) => c.categoria !== "Extras"), pc.precos);
  const qtd = (it) => (it.qtd != null ? esc(fmtQtd(it.qtd, it.unid)) : it.extra ? "" : "a gosto");

  // a embalagem vale para a compra da família: separado por pessoa, a conta de pacotes não serve
  const embalagem = (c, it) => { const e = !filtro && c.categoria === "Açougue" && it.unid === "g" && naSwift(it.nome, it.qtd); return e ? `<div class="sub">Swift: ${e.texto}${e.sobra >= 50 ? ` · sobram ~${Math.round(e.sobra / 10) * 10} g` : ""}</div>` : ""; };

  const secoes = cats.map((c) => {
    const its = c.itens.map((it) => ({ ...it, e: estados.get(it.chave).v, falta: estados.get(it.chave).falta })).filter((it) => it.e !== "casa").sort((a, b) => !!a.e - !!b.e);
    if (!its.length) return "";
    return `<div class="sec" style="margin-top:1.25rem"><span>${esc(c.categoria)}</span><span>${its.filter((x) => x.e).length}/${its.length}</span></div>
      <div class="rows">${its.map((it) => `<div class="row item-c ${it.e ? "pego" : ""}">
        <button class="pegar" data-act="pegar" data-k="${esc(it.chave)}" aria-pressed="${!!it.e}"><span class="box">${icon("check", "sm")}</span><span class="grow"><div>${esc(it.nome)}</div>${!it.e && it.qtd && it.falta < it.qtd * 0.99 ? `<div class="sub">já comprou parte · faltam ${esc(fmtQtd(Math.round(it.falta), it.unid))}</div>` : ""}${embalagem(c, it)}</span><span class="end num">${qtd(it)}</span></button>
        ${it.e ? "" : `<button class="btn txt" data-act="casa" data-k="${esc(it.chave)}" aria-label="Já tenho ${esc(it.nome)} em casa">${icon("archive", "sm")}</button>`}</div>`).join("")}</div>`;
  }).join("") + (emCasa.length ? `<div class="sec" style="margin-top:1.25rem"><span>Já tem em casa</span><span>${emCasa.length}</span></div>
      <div class="rows">${emCasa.map((it) => `<div class="row item-c casa"><span class="grow">${esc(it.nome)}</span><span class="end num">${qtd(it)}</span>
        <button class="btn txt" data-act="casa" data-k="${esc(it.chave)}" data-v="tem" aria-label="Comprar ${esc(it.nome)}">Comprar</button></div>`).join("")}</div>` : "");

  const filtros = [["", "Família"], ...S.plano.pessoas.map((p) => [p.id, p.nome])];
  return `<div class="page compras">${topo("Compras", `${per.nome} · ${ddmm(per.de)} a ${ddmm(per.ate)}`)}
    <div class="chips"><button class="chip ${sel === "tudo" ? "on" : ""}" data-act="cmp-semana" data-n="tudo" aria-pressed="${sel === "tudo"}">Tudo</button>${meses().map((m) => `<button class="chip ${per.m === m.id ? "on" : ""}" data-act="cmp-semana" data-n="${m.id}" aria-pressed="${per.m === m.id}" aria-label="${m.nome}">${m.nome.slice(0, 3)}</button>`).join("")}${ws.map((w) => `<button class="chip ${per.n === w.n ? "on" : ""}" data-act="cmp-semana" data-n="${w.n}" aria-pressed="${per.n === w.n}">Sem ${w.n}</button>`).join("")}</div>
    <div class="chips">${filtros.map(([id, nome]) => `<button class="chip ${filtro === id ? "on" : ""}" style="${id ? `--ac:${cor(id)}` : ""}" data-act="cmp-filtro" data-p="${esc(id)}" aria-pressed="${filtro === id}">${esc(nome)}</button>`).join("")}</div>
    <div class="glass card" style="margin-top:.75rem">
      <div class="lado-a-lado"><b>${pegos === total && total ? "Tudo no carrinho 🎉" : "No carrinho"}</b><span class="num muted">${pegos} de ${total}</span></div>
      <i class="barra-c" style="--p:${total ? pegos / total : 0}"></i>
      ${custo?.comPreco ? `<p style="margin:.625rem 0 0">${icon("wallet", "sm")} <b>${real(custo.total)}</b> ${per.custo} <span class="muted">· ${custo.comPreco} de ${custo.itens} itens com preço da Cesta</span></p>` : ""}
      <p class="muted" style="margin:.625rem 0 0">Sincroniza entre os celulares — dá para dividir a lista no mercado. ${icon("archive", "sm")} = já tenho em casa.</p>
      <label class="lado-a-lado" style="margin-top:.75rem"><span><div>Seguir as trocas de opção</div><small class="muted">${trocas ? `${trocas} troca${trocas > 1 ? "s" : ""} neste período` : "Nenhuma troca neste período"}</small></span>
        <input type="checkbox" data-act="cmp-trocas" ${seguirTrocas ? "checked" : ""} aria-label="Seguir as trocas de opção"></label></div>
    ${secoes}
    <form class="lado2" data-form="extra" style="margin-top:1.25rem"><input class="input" name="extra" placeholder="Adicionar item (ex.: papel-toalha)" autocomplete="off" aria-label="Item extra">
      <button class="btn cta" type="submit">${icon("plus", "sm")}Adicionar</button></form>
    ${S.plano.compras.observacoes.length ? `<div class="regras" style="margin-top:1rem">${S.plano.compras.observacoes.map((o) => `<div class="glass card md">${md(o)}</div>`).join("")}</div>` : ""}
    ${pegos ? `<div style="text-align:center;margin-top:1rem"><button class="btn txt" data-act="cmp-limpar">Desmarcar tudo</button></div>` : ""}</div>`;
}

export const acts = {
  "cmp-semana": (b) => { const n = b.dataset.n; sel = n === "tudo" || n.startsWith("m:") ? n : +n; rerender(); },
  "cmp-filtro": (b) => { filtro = b.dataset.p; rerender(); },
  pegar: (b) => { marcar(b.dataset.k, b.getAttribute("aria-pressed") === "true" ? "" : "1"); },
  casa: (b) => {
    if (b.dataset.v) return void marcar(b.dataset.k, "");
    toast("Fora da lista: já tem em casa", marcar(b.dataset.k, "casa"));
  },
  "cmp-trocas": () => { seguirTrocas = !seguirTrocas; LS.set("app_cmp_trocas", seguirTrocas); rerender(); }, // o clique global cancela o padrão: o valor vira aqui
  "cmp-limpar": () => {
    const voltar = [...document.querySelectorAll('.compras [data-act=pegar][aria-pressed="true"]')].map((b) => marcar(b.dataset.k, ""));
    toast("Lista desmarcada", () => voltar.forEach((f) => f()));
  },
};

// formulário (o Enter do teclado do celular também adiciona)
export const forms = {
  extra: (f) => {
    const nome = f.extra.value.trim();
    if (!nome) return;
    log.set("shopx", periodo().chave, "", `${slug(nome)}-${Date.now().toString(36).slice(-4)}`, JSON.stringify({ nome: nome.slice(0, 60) }));
  },
};
