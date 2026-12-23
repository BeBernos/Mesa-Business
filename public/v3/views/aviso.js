// Tocou no aviso: abre uma folha com as mesmas respostas dos botões. O iPhone não mostra botões em notificação de app
// da web, então é por aqui que ele responde. O service worker deixa o aviso guardado em "/__aviso" e abre o app.
// Funciona com a Mesa travada, como os botões do Android: só mostra o que já estava na notificação.
import { S, marcada } from "../../js/state.js";
import { log, api } from "../../js/sync.js";
import { foto, restaurar, alternarComi, alternarPulei } from "../../js/acoes.js";
import { esc, abrirFolha, fecharFolha, toast } from "../ui.js";

const VALE = 15 * 60e3; // tocou e só abriu o app muito depois: não faz mais sentido perguntar
let A = null, irPara = null;

function opcoes() {
  const { eat } = A, falta = eat && !marcada(eat.day, eat.person, eat.k);
  return [
    falta && ["comi", "Comi"], falta && ["pulei", "Pulei"],
    A.doses?.some((o) => !log.get(o.kind, o.day, o.person, o.k)) && ["tomei", "💊 Tomei"],
    ...(A.respostas || []).map((r, i) => [`r${i}`, r.titulo.replace(/^✅ /, "")]) /* nada de verde na tela */,
    A.snooze && (!eat || falta) && ["adiar", "⏰ Lembrar em 15 min"],
  ].filter(Boolean);
}
const html = (l) => `<h2 class="h2">${esc(A.title || "Mesa")}</h2>${A.body ? `<p class="muted" style="white-space:pre-line">${esc(A.body)}</p>` : ""}
  <div class="aviso-respostas">${l.map(([v, t], i) => `<button class="btn block ${i ? "" : "cta"}" data-act="aviso-resp" data-v="${v}">${esc(t)}</button>`).join("")}
    <button class="btn txt block" data-act="aviso-fechar">Agora não</button></div>`;

/** Abre a folha do aviso tocado, se houver um. `navegar` recebe o "?aba=…" das respostas que abrem uma tela. */
export async function abrirAviso(navegar) {
  try {
    const c = await caches.open("pf-meta"), r = await c.match("/__aviso");
    if (!r || !(await c.delete("/__aviso"))) return false; // o delete garante uma folha só, mesmo chamado duas vezes
    A = await r.json(); irPara = navegar;
  } catch (e) { return false; }
  const l = Date.now() - A.tocado < VALE ? opcoes() : [];
  if (l.length) abrirFolha(html(l));
  return !!l.length;
}

/** Grava as respostas de uma pergunta; o que já foi marcado no app nesse meio-tempo fica como está. */
function gravar(ops = []) {
  const valem = ops.filter((o) => !((o.kind === "eaten" || o.kind === "aceite") && marcada(o.day, o.person, o.k)));
  for (const o of valem) o.add !== undefined ? log.add(o.kind, o.day, o.person, o.k, o.add) : log.set(o.kind, o.day, o.person, o.k, o.v);
}

async function responder(v) {
  const { eat } = A;
  if (v === "comi" || v === "pulei") {
    const antes = foto(eat.day, eat.person, eat.k);
    if (v === "comi") alternarComi(eat.day, eat.person, eat.k, S.plano?.pessoas.find((p) => p.id === eat.person)?.crianca);
    else alternarPulei(eat.day, eat.person, eat.k);
    if (v === "comi" && opcoes().length) { document.querySelector("dialog.folha[open]").innerHTML = html(opcoes()); return; } // ainda falta a dose
    fecharFolha();
    return toast(v === "comi" ? "Boa! Marcado" : "Anotado: pulou", () => restaurar(eat.day, eat.person, eat.k, antes));
  }
  if (v === "adiar") {
    fecharFolha();
    try {
      await api("/api/snooze", { method: "POST", body: JSON.stringify({ deviceId: S.deviceId, minutes: 15, payload: { ...A, title: `⏰ ${A.title.replace(/^⏰ /, "")}` } }) });
      return toast("Lembro em 15 min");
    } catch (e) { return toast("Não consegui adiar (sem internet?)"); }
  }
  const r = v === "tomei" ? { ops: A.doses } : A.respostas[+v.slice(1)];
  gravar(r.ops);
  fecharFolha();
  if (r.abrir) irPara?.(r.abrir.replace(/^\/?/, "")); else toast("Anotado");
}

export const acts = {
  "aviso-resp": (b) => responder(b.dataset.v),
  "aviso-fechar": () => fecharFolha(),
};
