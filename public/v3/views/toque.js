// O dia num toque: no celular da Marina, à noite (ou no dia seguinte, se ficou para trás), um cartão fecha de uma vez as
// refeições dela e do Theo que ainda estão sem marcar. Vale para a trava como qualquer marcação. Quando o dia fugiu do
// plano, pergunta por alto do quê, e o Claude lê a resposta no contexto (checkin "fuga").
import { S, hoje, agoraMin, marcada, rerender } from "../../js/state.js";
import { log } from "../../js/sync.js";
import { cobertas, diaParaFechar } from "../../js/trava.js";
import { foto, restaurar, alternarComi, alternarPulei, definirAceite } from "../../js/acoes.js";
import { ACEITE } from "./ficha.js";
import { esc, icon, abrirFolha, fecharFolha, toast } from "../ui.js";
import { urso } from "../desenhos.js";

const FUGAS = ["Doce", "Lanche ou fast-food", "Pizza", "Pão ou massa", "Belisquei", "Bebida", "Sem fome", "Sem tempo", "Não gostei"];
const pessoaDe = (pid) => S.plano.pessoas.find((x) => x.id === pid);

/** Cartão "Como foi o dia, num toque?" — `ctx` é o mesmo da trava. */
export function cartaoToque(ctx) {
  const ps = cobertas(S.plano), f = diaParaFechar(ctx, ps, hoje(), agoraMin());
  if (!f) return "";
  const ontem = f.dia !== hoje();
  return `<div class="glass card aviso-dia toque"><b>${ontem ? "Como foi ontem?" : "Como foi hoje?"} Um toque para cada um</b>${ps.map((pid) => {
    const n = f.falta.filter((m) => m.pessoa === pid).length, p = pessoaDe(pid);
    if (!n) return "";
    const dados = `data-d="${f.dia}" data-p="${esc(pid)}"`;
    return `<div class="toque-quem"><span>${esc(p.nome)} <span class="muted">· ${n === 1 ? "1 refeição" : `${n} refeições`} sem marcar</span></span>${p.crianca
      ? `<div class="aceite" role="group" aria-label="Como ${esc(p.nome)} comeu">${ACEITE.map(([k, l]) => `<button class="carinha" data-act="toque-crianca" ${dados} data-v="${k}">${urso(k, 30)}<span>${l}</span></button>`).join("")}</div>`
      : `<div class="go"><button class="btn cta" data-act="toque-segui" ${dados}>Segui</button><button class="btn" data-act="toque-parte" ${dados}>Em parte</button><button class="btn" data-act="toque-parte" data-fugi="1" ${dados}>Fugi</button></div>`}</div>`;
  }).join("")}</div>`;
}

const semMarcar = (ctx, d, pid) => ctx.refeicoes(d, pid).filter((m) => !marcada(d, pid, m.id));
/** Marca cada refeição com `f` e devolve o Desfazer de todas. */
function marcar(d, pid, refs, f) {
  const antes = refs.map((m) => [m.id, foto(d, pid, m.id)]);
  refs.forEach(f);
  return () => antes.forEach(([id, x]) => restaurar(d, pid, id, x));
}

let T = null; // folha "em parte" / "fugi": { d, pid, refs, comeu: Set, fugas: Set }
function folha() {
  const n = T.refs.length;
  return `<h2 class="h2">${T.comeu.size === n ? "O que saiu do plano?" : "O que você comeu do plano?"}</h2>
    <p class="muted">Desligue o que não comeu ou trocou por outra coisa.</p>
    <div class="rows">${T.refs.map((m) => { const on = T.comeu.has(m.id); return `<button class="row ${on ? "on" : ""}" data-act="toque-ref" data-m="${esc(m.id)}" aria-pressed="${on}"><span class="box">${icon("check", "sm")}</span>
      <span class="num muted" style="width:3rem">${esc(m.hora)}</span><span class="grow">${esc(m.nome)}</span></button>`; }).join("")}</div>
    <div class="sec"><span>O que foi? (se quiser)</span></div>
    <div class="chips">${FUGAS.map((t) => `<button class="chip ${T.fugas.has(t) ? "on" : ""}" data-act="toque-fuga" data-v="${esc(t)}" aria-pressed="${T.fugas.has(t)}">${esc(t)}</button>`).join("")}</div>
    <div class="go" style="margin-top:1.25rem"><button class="btn cta" data-act="toque-salvar">Salvar</button><button class="btn txt" data-act="toque-fechar">Cancelar</button></div>`;
}
const pintar = () => { const el = document.querySelector("dialog.folha[open]"); if (el) el.innerHTML = folha(); };
const alternar = (conj, v) => { if (!conj.delete(v)) conj.add(v); pintar(); };

/** `ctx`: refeições de um dia pelo plano que valia nele (o mesmo da trava). */
export const actsToque = (ctx) => ({
  "toque-segui": (b) => {
    const { d, p } = b.dataset, refs = semMarcar(ctx, d, p);
    toast(refs.length === 1 ? "Boa! Marcada" : `Boa! ${refs.length} marcadas`, marcar(d, p, refs, (m) => alternarComi(d, p, m.id, false)));
  },
  "toque-crianca": (b) => {
    const { d, p, v } = b.dataset, refs = semMarcar(ctx, d, p);
    toast(`${pessoaDe(p).nome}: ${ACEITE.find(([k]) => k === v)[1]}`, marcar(d, p, refs, (m) => definirAceite(d, p, m.id, v)));
  },
  "toque-parte": (b) => {
    const { d, p, fugi } = b.dataset, refs = semMarcar(ctx, d, p);
    T = { d, pid: p, refs, comeu: new Set(fugi ? [] : refs.map((m) => m.id)), fugas: new Set() };
    abrirFolha(folha(), { aoFechar: () => { T = null; rerender(); } });
  },
  "toque-ref": (b) => alternar(T.comeu, b.dataset.m),
  "toque-fuga": (b) => alternar(T.fugas, b.dataset.v),
  "toque-fechar": () => fecharFolha(),
  "toque-salvar": () => {
    const { d, pid, refs, comeu, fugas } = T, antes = log.get("checkin", d, pid, "fuga")?.v;
    const voltar = marcar(d, pid, refs.filter((m) => !marcada(d, pid, m.id)), (m) => (comeu.has(m.id) ? alternarComi(d, pid, m.id, false) : alternarPulei(d, pid, m.id)));
    if (fugas.size) log.set("checkin", d, pid, "fuga", [...fugas].join(", "));
    fecharFolha();
    toast("Anotado. Obrigado por contar", () => { voltar(); antes == null ? log.del("checkin", d, pid, "fuga") : log.set("checkin", d, pid, "fuga", antes); });
  },
});
