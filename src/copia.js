// Cópia semanal dos dados da família: sai do D1 e fica no KV (outro lugar), porque o D1 só volta atrás 7 dias.
//   KV  copia:<AAAA-MM-DD>   a cópia inteira (o mesmo arquivo do botão "Baixar meus dados")
//   D1  copia:ultima         { dia, at, registros, tamanho }  — o que Ajustes → Segurança mostra
// Para voltar os dados: scripts/restaurar-copia.mjs (passo a passo no README, "Cópia dos dados").
import { db, gravarItem, lerItem, lerMeta, tzOf } from "./banco.js";
import { addDays, localDate } from "./schedule.js";

const HORA = "04:00", GUARDA = 12; // de madrugada, sem avisos para enviar; 12 semanas

// não vão: segredos (conector e digitais) e o que só vale na hora (rascunho, avisos adiados e já enviados)
const FORA = `k NOT IN ('mcp_token', 'rascunho', 'copia:ultima') AND k NOT LIKE 'pk:%' AND k NOT LIKE 'soneca:%' AND k NOT LIKE 'envio:%' AND k NOT LIKE 'avisos:%'`;

export const ultimaCopia = (env) => lerItem(env, "copia:ultima");

/** Tudo o que a família anotou, os planos e as análises, num arquivo só. */
export async function montarCopia(env, agora) {
  const d = await db(env);
  const [{ results: log }, { results: chaves }, meta] = await Promise.all([
    d.prepare(`SELECT kind, day, person, k, v, deleted, updated, by FROM log ORDER BY updated`).all(),
    d.prepare(`SELECT k, v FROM chaves WHERE ${FORA} ORDER BY k`).all(),
    lerMeta(env),
  ]);
  // planos antigos ainda moram no KV
  const tem = new Set(chaves.map((c) => c.k));
  for (const k of meta.history.map((h) => `plan:${h.id}`)) {
    const v = tem.has(k) ? null : await env.KV.get(k);
    if (v) chaves.push({ k, v });
  }
  const dia = localDate(agora, tzOf(env));
  return { dia, registros: log.length, texto: JSON.stringify({ formato: "mesa-copia/1", dia, log, chaves }) };
}

/** Chamada a cada minuto; faz a cópia às 4h quando a última tem 7 dias ou mais. Se falhar, tenta de novo no dia seguinte. */
export async function copiaDaSemana(env, agora) {
  const tz = tzOf(env);
  if (new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(agora)) !== HORA) return;
  if ((await ultimaCopia(env))?.dia > addDays(localDate(agora, tz), -7)) return;
  // shortcut: a cópia vai inteira de uma vez (~1,5 MB, uns 7 ms de processamento); perto de 20 MB, dividir (o KV aceita 25 MB)
  const { dia, registros, texto } = await montarCopia(env, agora);
  await env.KV.put(`copia:${dia}`, texto);
  await gravarItem(env, "copia:ultima", { dia, at: agora, registros, tamanho: texto.length });
  // só depois da nova estar guardada: apaga as que passam de 12 (o KV devolve em ordem de data)
  const { keys } = await env.KV.list({ prefix: "copia:" });
  for (const { name } of keys.slice(0, -GUARDA)) await env.KV.delete(name);
}
