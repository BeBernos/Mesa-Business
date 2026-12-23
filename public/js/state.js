// Estado compartilhado entre as telas.
import { LS, log } from "./sync.js";
import { pessoaDe, diaDe, metaDoDia, totais, somaDias, consumido, lerAgendaPulse, tipoPeloPulse, planoDoDia } from "./plan.js";

export const S = {
  tz: LS.get("app_tz", "America/Sao_Paulo"),
  deviceId: null,
  cfg: LS.get("app_cfg", null), // configuração deste celular
  meta: LS.get("app_meta", null), // histórico de planos vindo do servidor
  plano: null, // plano normalizado em exibição
  planoInfo: null, // entrada do histórico do plano em exibição
  planos: {}, // id → plano normalizado: o em exibição e os que valeram nos últimos DIAS_ATRAS dias
  viewing: null, // id de um plano antigo sendo visto
  tab: "hoje",
  pessoa: null,
  data: null,
  online: true,
  installPrompt: null,
  devices: null,
  upcoming: null,
  theme: LS.get("app_theme", "auto"),
};

let renderFn = () => {};
export const setRender = (f) => { renderFn = f; };
export const rerender = () => renderFn();

export const hoje = () => new Date().toLocaleDateString("en-CA", { timeZone: S.tz });
/** Dia que ainda não chegou: dá para ver o plano, mas não marcar o que a pessoa comeu. */
export const futuro = (data) => data > hoje();
export const AVISO_FUTURO = "Esse dia ainda não chegou. Dá para ver o plano, mas marcar só no dia.";
export function agoraMin() {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: S.tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
  const [h, m] = p.split(":").map(Number);
  return h * 60 + m;
}
export const minDe = (hm) => { const [h, m] = hm.split(":").map(Number); return h * 60 + m; };

export const pessoa = () => (S.plano ? pessoaDe(S.plano, S.pessoa) : null);
export const dia = () => (S.plano ? diaDe(S.plano, S.data) : null);

// ---------- o plano de cada dia: um dia passado usa o plano que valia nele, não o que está em vigor hoje ----------
export const DIAS_ATRAS = 62; // cobre o "Mês passado" do Diário
const diaLocal = (ms) => new Date(ms).toLocaleDateString("en-CA", { timeZone: S.tz });
let memo = { h: null, m: new Map() };
function infoDoDia(data) {
  const h = S.meta?.history;
  if (memo.h !== h) memo = { h, m: new Map() };
  if (!memo.m.has(data)) memo.m.set(data, planoDoDia(h, data, diaLocal));
  return memo.m.get(data);
}
export const planoDe = (data) => (data < hoje() && S.planos[infoDoDia(data)?.id]) || S.plano;
/** Vendo outro plano (histórico ou o próximo), a tela mostra os dias dele. */
export const planoAberto = (data) => (S.viewing ? S.plano : planoDe(data));
export const diaAberto = (data) => diaDe(planoAberto(data), data);
/** Dias com cardápio dos últimos DIAS_ATRAS dias, cada um pelo plano que valia nele. */
export const diasVividos = () => Array.from({ length: DIAS_ATRAS + 1 }, (_, i) => somaDias(hoje(), -i)).map((d) => diaDe(planoDe(d), d)).filter(Boolean);
/** Ids dos planos que valeram nos últimos dias e ainda não foram abertos. */
export const planosQueFaltam = () => [...new Set(Array.from({ length: DIAS_ATRAS }, (_, i) => infoDoDia(somaDias(hoje(), -i - 1))?.id))].filter((id) => id && !S.planos[id]);
// Rafael, Marina e Theo têm cores afinadas para claro/escuro no CSS; outras pessoas usam a cor do plano.
export const cor = (pid) => (["rafael", "marina", "theo"].includes(pid) ? `var(--${pid})` : S.plano?.pessoas.find((p) => p.id === pid)?.cor || "var(--rafael)");

export const comeu = (data, pid, mealId) => !!log.get("eaten", data, pid, mealId);
/** Marcou "pulei" (não comeu, mas marcou). */
export const pulou = (data, pid, mealId) => !comeu(data, pid, mealId) && !!log.get("skip", data, pid, mealId);
/** Já respondeu por essa refeição: comi ou pulei. */
export const marcada = (data, pid, mealId) => comeu(data, pid, mealId) || pulou(data, pid, mealId);
/** A Mesa pergunta do intestino (Bristol e sintomas) ao fechar o dia? Padrão: sim, para adultos.
 *  shortcut: fica no registro numa data fixa para sincronizar sozinho; celular novo depois de 400 dias volta ao padrão. */
export const acompanhaIntestino = (pid) => !S.plano?.pessoas.find((p) => p.id === pid)?.crianca && log.get("cfg", "2000-01-01", pid, "intestino")?.v !== "0";
/** O que ficou de fora da refeição (registro "partial"): { fora: [nomes], outra: texto, outraKcal }. */
export function parcial(data, pid, mealId) {
  const r = log.get("partial", data, pid, mealId);
  try { return r ? JSON.parse(r.v) : null; } catch (e) { return null; }
}
/** Peso mais recente registrado (kg) — o espelho do Pulse — ou null. */
export function pesoRecente(pid) {
  const r = log.all("weight", (x) => x.person === pid && Number(x.v) > 0).sort((a, b) => (a.day < b.day ? 1 : -1))[0];
  return r ? Number(r.v) : null;
}
/** Agenda de treino que o Pulse mandou para o dia (treino com horário, descanso) ou null. */
export const agendaPulse = (data, pid) => lerAgendaPulse(log.get("pulse", data, pid)?.v);
export function treinou(data, pid) {
  const r = log.get("trained", data, pid);
  return r ? r.v !== "0" : true;
}

/** A opção escolhida para a refeição naquele dia (0 = a do plano). Mantém o id para o "comi" continuar valendo. */
export function escolhida(data, pid, m) {
  const i = +(log.get("swap", data, pid, m.id)?.v || 0);
  const alt = i > 0 && m.alternativas?.[i - 1];
  return alt ? { ...alt, id: m.id, alternativas: m.alternativas, escolha: i } : { ...m, escolha: 0 };
}

/** Comidas anotadas sem caloria conhecida: o total com elas está incompleto. */
export const semCaloria = (p) => (!p?.outra ? [] : p.semKcal ? [p.outra] : p.faltaKcal || []);

/** Resumo de um dia para uma pessoa: refeições, metas, consumido. */
export function resumoDia(data, pid) {
  const plano = planoAberto(data);
  const d = diaDe(plano, data);
  const ms = ((d && d.refeicoes[pid]) || []).map((m) => escolhida(data, pid, m));
  const pulse = agendaPulse(data, pid);
  const tipo = tipoPeloPulse(d ? d.tipo[pid] : "T", pulse);
  const naoTreinou = d && d.seNaoTreinar[pid] && !treinou(data, pid);
  const meta = metaDoDia(plano, pid, naoTreinou ? "D" : tipo);
  const feito = totais(ms.filter((m) => comeu(data, pid, m.id)).map((m) => {
    const p = parcial(data, pid, m.id);
    return p ? consumido(m, p.fora || [], p.outraKcal, p.outraProt, p.outraCarb, p.outraGord) : m;
  }));
  const incompleto = ms.filter((m) => comeu(data, pid, m.id)).flatMap((m) => semCaloria(parcial(data, pid, m.id)));
  return { dia: d, refeicoes: ms, tipo, meta, plano: totais(ms), feito, incompleto, naoTreinou, pulse };
}

/** Data inicial: hoje se estiver no plano, senão o dia mais próximo. */
export function dataInicial(plano) {
  const h = hoje();
  if (!plano || !plano.dias.length) return h;
  if (h < plano.dias[0].data) return plano.dias[0].data;
  if (h > plano.dias[plano.dias.length - 1].data) return plano.dias[plano.dias.length - 1].data;
  return plano.dias.some((d) => d.data === h) ? h : somaDias(h, 0);
}
