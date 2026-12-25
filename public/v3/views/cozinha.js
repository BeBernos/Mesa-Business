// Preparo do dia e modo cozinha (letra grande, tela sempre acesa, temporizador nos passos que falam em minutos).
import { S, resumoDia, cor, diaAberto, hoje, agoraMin, minDe, marcada, pulou } from "../../js/state.js";
import { fmtQtd, cozido, juntarPorcoes, passosDe, DIAS_LONGOS, diaSemana } from "../../js/plan.js";
import { passo, negrito, alternarTimer, buzz } from "../../js/ui.js";
import { esc, icon, abrirFolha, fecharFolha } from "../ui.js";

const diaDoPlano = () => diaAberto(S.data);

export function abrirPreparo() {
  const d = diaDoPlano();
  abrirFolha(`<h2 class="h2">Preparo de hoje</h2><p class="muted">${esc(DIAS_LONGOS[diaSemana(S.data)])} · toque no passo feito</p>
    <div class="steps">${d.preparo.map((s, i) => passo(negrito(s), s, `dia-${i}`, `data-act="passo"`)).join("")}</div>
    <div class="foot"><button class="btn cta" data-act="cozinha">${icon("chef-hat", "sm")}Abrir modo cozinha</button></div>`);
}

const passos = (lista) => (lista.length ? `<div class="sec" style="margin-top:1.5rem"><span>Modo de preparo</span></div>
      <div class="steps">${lista.map((s, i) => passo(negrito(s), s, `cz-${i}`, `data-k="passo"`)).join("")}</div>` : "");

/** O próximo almoço ou jantar de hoje, com todos que vão comer: { tipo, gente: [{ p, m }], pularam } ou null.
 *  Casa pelo tipo da refeição (os planos nem sempre marcam `familia`). */
export function refeicaoDaFamilia() {
  for (const tipo of ["almoco", "jantar"]) {
    const todos = S.plano.pessoas.map((p) => ({ p, m: resumoDia(hoje(), p.id).refeicoes.find((m) => m.tipo === tipo) })).filter((x) => x.m);
    const gente = todos.filter(({ p, m }) => !pulou(hoje(), p.id, m.id));
    if (!gente.some(({ p, m }) => !marcada(hoje(), p.id, m.id) && minDe(m.hora) + 45 >= agoraMin())) continue;
    return { tipo, gente, pularam: todos.filter((x) => !gente.includes(x)).map((x) => x.p.nome) };
  }
  return null;
}
const pratoDe = ({ gente }) => { const { m } = gente.find((x) => !x.p.crianca) || gente[0]; return m.titulo || m.nome; };
const NOME_TIPO = { almoco: "Almoço", jantar: "Jantar" };

/** Cartão da Hoje. Aparece também com a trava: é a única parte do cardápio que ela deixa ver (decisão do Rafael, 23/12/2026). */
export function cartaoCozinhar() {
  const f = refeicaoDaFamilia();
  if (!f) return "";
  const primeira = f.gente.map((x) => x.m.hora).sort()[0];
  return `<button class="row glass cozinhar" data-act="cozinhar">${icon("chef-hat")}<span class="grow"><div>Cozinhar agora</div>
    <div class="sub">${NOME_TIPO[f.tipo]} às ${esc(primeira)} · ${esc(pratoDe(f))}</div><div class="sub">${f.gente.map(({ p }) => `<span style="color:${cor(p.id)}">${esc(p.nome)}</span>`).join(" · ")}</div></span>${icon("chevron-right")}</button>`;
}

/** A refeição da família no modo cozinha: o total de cada ingrediente (cru) e a porção de cada um. */
function abrirCozinhar() {
  const f = refeicaoDaFamilia();
  if (!f) return;
  const suplemento = (nome) => S.plano.compras.categorias[nome] === "Suplementos"; // não vai para a panela
  const linhas = juntarPorcoes(f.gente.map(({ p, m }) => ({ pessoa: p, itens: m.itens.filter((it) => !suplemento(it.nome)) })));
  const porcao = (nome, d) => cozido(S.plano, { nome, ...d }).replace(" pronto", "") || fmtQtd(d.qtd, d.unid); // no prato vale o peso pronto
  const obs = (x) => [...new Set(x.de.map((d) => d.obs).filter(Boolean))].map((o) => {
    const quem = x.de.filter((d) => d.obs === o);
    return esc(o) + (quem.length < x.de.length ? ` (${quem.map((d) => esc(d.pessoa.nome)).join(", ")})` : "");
  }).join(" · ");
  const kit = (x) => {
    const ck = cozido(S.plano, x), semEle = f.gente.filter(({ p }) => p.crianca && !x.de.some((d) => d.pessoa === p));
    return `<button class="kit" data-k="item"><span>${esc(x.nome)}${obs(x) ? `<small>${obs(x)}</small>` : ""}
      <small class="porcao">${x.de.map((d) => `<span style="color:${cor(d.pessoa.id)}">${esc(d.pessoa.nome)} <b class="num">${esc(porcao(x.nome, d))}</b></span>`).join("")}${ck ? "<span>já pronto</span>" : ""}${semEle.map(({ p }) => `<span>${esc(p.nome)}: não</span>`).join("")}</small></span>
      <b class="num">${esc(fmtQtd(x.qtd, x.unid))}${ck ? `<small>${esc(ck)}</small>` : ""}</b></button>`;
  };
  const avulsos = f.gente.map(({ p, m }) => [p.nome, m.itens.filter((it) => suplemento(it.nome)).map((it) => `${it.nome} ${fmtQtd(it.qtd, it.unid)}`)]).filter((x) => x[1].length);
  const horas = [...f.gente].sort((a, b) => (a.m.hora < b.m.hora ? -1 : 1)).map(({ p, m }) => `${p.nome} ${m.hora}${m.escolha ? ` (trocou: ${m.titulo || m.nome})` : ""}`);
  mostrarCozinha(`${NOME_TIPO[f.tipo]} · ${[...horas, ...f.pularam.map((n) => `${n} pulou`)].join(" · ")}`, pratoDe(f), `
    ${f.gente.filter(({ p }) => p.crianca && p.restricoes.length).map(({ p }) => `<div class="glass card aviso-dia medico"><b>${esc(p.nome)}:</b> ${esc(p.restricoes.join(" · "))}</div>`).join("")}
    <div class="sec" style="margin-top:1rem"><span>Total cru · porção de cada um</span><span>toque no que já separou</span></div>
    ${linhas.map(kit).join("")}
    ${avulsos.length ? `<p class="muted">Fora da panela: ${avulsos.map(([n, l]) => `${esc(n)}, ${esc(l.join(" e "))}`).join("; ")}.</p>` : ""}
    ${passos(passosDe(diaDoPlano().preparo, f.tipo))}`);
}

export function abrirCozinha(id) {
  fecharFolha();
  const d = diaDoPlano();
  const m = id ? resumoDia(S.data, S.pessoa).refeicoes.find((x) => x.id === id) : null;
  mostrarCozinha(m ? `${m.nome} · ${m.hora}` : "Preparo do dia", m ? m.titulo || m.nome : "Modo cozinha",
    `${m ? m.itens.map((it) => `<button class="kit" data-k="item"><span>${esc(it.nome)}</span><b class="num">${esc(fmtQtd(it.qtd, it.unid))}</b></button>`).join("") : ""}
    ${!m || ["almoco", "jantar"].includes(m.tipo) ? passos(d.preparo) : ""}`);
}

let wake = null;
const acender = async () => { try { wake = await navigator.wakeLock.request("screen"); } catch (e) {} };
// sair do app solta a tela acesa: pede de novo na volta
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && document.querySelector("body > .cozinha")) acender(); });
function mostrarCozinha(sub, titulo, corpo) {
  const el = document.createElement("div");
  el.className = "cozinha";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", "Modo cozinha");
  el.style.setProperty("--ac", cor(S.pessoa));
  el.innerHTML = `<header class="hi"><div><small>${esc(sub)}</small><h1>${esc(titulo)}</h1></div>
      <button class="btn txt" data-k="fechar" aria-label="Fechar">${icon("x")}</button></header>
    ${corpo}`;
  // o "voltar" do Android e o Esc fecham (CloseWatcher); onde ele não existe, só o Esc
  const vigia = window.CloseWatcher ? new CloseWatcher() : null;
  const esc27 = (e) => { if (e.key === "Escape") fechar(); };
  const fechar = () => { el.remove(); vigia?.destroy(); removeEventListener("keydown", esc27); wake?.release().catch(() => {}); wake = null; };
  if (vigia) vigia.onclose = fechar; else addEventListener("keydown", esc27);
  el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-k]");
    if (!b) return;
    if (b.dataset.k === "fechar") fechar();
    else if (b.dataset.k === "item") { b.classList.toggle("got"); buzz(); }
    else b.classList.toggle("done");
  });
  document.body.append(el);
  acender();
}

export const acts = {
  preparo: () => abrirPreparo(),
  passo: (b) => b.classList.toggle("done"),
  cozinhar: () => abrirCozinhar(),
  cozinha: (b) => abrirCozinha(b.dataset.m),
  timer: (b) => alternarTimer(b, +b.dataset.min, b.dataset.rotulo || "temporizador"),
};
