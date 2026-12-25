// Publicar e apagar planos, e a agenda dos avisos que sai deles.
import { agenda, normalizarPlano } from "../public/js/plan.js";
import { apagarPlanoBruto, getJSON, gravarMeta, gravarPlanoBruto, lerItens, lerMeta, lerPlanoBruto, putJSON, tzOf } from "./banco.js";
import { pushMany } from "./push.js";
import { addDays, localDate } from "./schedule.js";

const MAX_HISTORY = 18;

/** Recalcula a agenda consolidada a partir do histórico (mais novo vence). */
export async function rebuildSched(env, meta) {
  const today = localDate(Date.now(), tzOf(env));
  const keep = addDays(today, -2);
  const relevant = meta.history.filter((h) => h.to >= keep).reverse(); // do mais velho para o mais novo
  const merged = { persons: {}, days: {}, lastDate: null, agua: {} };
  for (const h of relevant) {
    const s = await getJSON(env, `sched:${h.id}`, null);
    if (!s) continue;
    if (!s.agua) {
      // agenda guardada antes da Fase 3: refaz a água a partir do plano bruto (uma vez; depois fica guardada)
      const { plano } = normalizarPlano((await lerPlanoBruto(env, h.id)) || "");
      if (plano) { s.agua = agenda(plano).agua; await putJSON(env, `sched:${h.id}`, s); }
    }
    Object.assign(merged.persons, s.persons);
    Object.assign(merged.agua, s.agua || {});
    for (const [date, d] of Object.entries(s.days)) if (date >= keep) merged.days[date] = { ...d, planId: h.id };
  }
  const dates = Object.keys(merged.days).sort();
  merged.lastDate = dates[dates.length - 1] || null;
  await putJSON(env, "sched", merged);
  return merged;
}

/** Valida, guarda e avisa os celulares. Usado pelo upload no app e pelo conector do Claude (deviceId vazio, por = "Claude"). */
export async function publicar(env, ctx, bruto, deviceId, por = "") {
  if (bruto.length > 3_000_000) return { status: 413, resposta: { error: "Plano grande demais (máx. 3 MB)" } };
  const { plano, erros, avisos } = normalizarPlano(bruto);
  if (erros.length) return { status: 422, resposta: { error: "O plano tem erros", erros, avisos } };

  const meta = await lerMeta(env);
  // o mesmo plano de novo (dois toques em publicar, ou o Claude repetindo): nada muda e ninguém é avisado
  if (meta.history[0]?.kind === "v2" && (await lerPlanoBruto(env, meta.history[0].id)) === bruto)
    return { status: 200, resposta: { ok: true, id: meta.history[0].id, notified: 0, avisos, repetido: true } };

  const devices = await lerItens(env, "dev:");
  const by = devices[deviceId]?.name || por;
  const id = `${plano.inicio.replace(/-/g, "")}-${Date.now().toString(36)}`;
  await gravarPlanoBruto(env, id, bruto);
  await putJSON(env, `sched:${id}`, agenda(plano));

  meta.history.unshift({ id, kind: "v2", title: plano.titulo, from: plano.inicio, to: plano.fim, uploadedAt: Date.now(), by });
  for (const old of meta.history.splice(MAX_HISTORY)) {
    ctx.waitUntil(apagarPlanoBruto(env, old.id));
    ctx.waitUntil(env.KV.delete(`sched:${old.id}`));
  }
  await gravarMeta(env, meta);
  await rebuildSched(env, meta);

  const br = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
  const targets = Object.values(devices)
    .filter((d) => d.sub && d.id !== deviceId && d.updates !== false)
    .map((device) => ({
      device,
      payload: {
        kind: "update",
        title: "Plano novo no ar ✨",
        body: `${plano.titulo} · ${br(plano.inicio)} a ${br(plano.fim)}${by ? ` · enviado por ${by}` : ""}. Toque para ver.`,
        tag: "plan-update",
        url: "/?atualizado=1",
      },
    }));
  ctx.waitUntil(pushMany(env, targets, { ttl: 86400, urgency: "normal" }));
  return { status: 200, resposta: { ok: true, id, notified: targets.length, avisos } };
}

export async function deletePlan(env, id) {
  const meta = await lerMeta(env);
  meta.history = meta.history.filter((h) => h.id !== id);
  await gravarMeta(env, meta);
  await apagarPlanoBruto(env, id);
  await env.KV.delete(`sched:${id}`);
  await rebuildSched(env, meta);
}
