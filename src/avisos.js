// Cron, a cada minuto: refeições, doses, perguntas, água e avisos adiados.
import { metaAgua, naAgenda, normalizarPlano } from "../public/js/plan.js";
import { cfgTratamento, dosesDoDia } from "../public/js/tratamento.js";
import { DONA } from "../public/js/trava.js";
import { DEGRAUS, metaAguaNoDia } from "../public/js/metas.js";
import { acordado, avisoDeAgua, cfgAgua } from "./agua.js";
import { db, getJSON, gravarChave, lerChave, lerItens, lerMeta, lerPlanoBruto, tzOf } from "./banco.js";
import { rebuildSched } from "./planos.js";
import { HORARIOS, TETO, insistir, perguntasDoMomento } from "./proativo.js";
import { pushMany } from "./push.js";
import { addDays, dueBetween, localDate, mealBody } from "./schedule.js";

export async function tick(env, scheduledTime) {
  const devices = await lerItens(env, "dev:");
  const list = Object.values(devices).filter((d) => d.sub);
  if (!list.length) return;
  // cada bloco por si: um erro na água, por exemplo, não derruba o lembrete da refeição
  const tentar = async (oque, f, senao) => { try { return await f(); } catch (e) { console.error(`cron, ${oque}:`, e); return senao; } };
  const [sched, sonecas] = await Promise.all([
    tentar("agenda", async () => {
      const s = await getJSON(env, "sched", {});
      return s.persons && !s.agua ? rebuildSched(env, await lerMeta(env)) : s; // agenda de antes da Fase 3
    }, {}),
    tentar("adiados", () => lerItens(env, "soneca:"), {}),
  ]);

  const tz = tzOf(env), to = scheduledTime, targets = [];
  for (const device of list) targets.push(...(await tentar("refeições", () => dueBetween(device, sched, to - 60000, to, tz), [])).map((e) => ({ device, payload: e.payload })));
  const vencidas = Object.entries(sonecas).filter(([, s]) => s.at <= to);
  for (const [, s] of vencidas) if (devices[s.deviceId]?.sub) targets.push({ device: devices[s.deviceId], payload: s.payload });

  await tentar("trocas", () => trocasNosLembretes(env, sched, targets)); // antes das doses, que entram na frente do texto
  await tentar("doses", () => dosesNosLembretes(env, sched, targets));
  targets.push(...(await tentar("perguntas", () => perguntas(env, list, sched, to), [])));
  targets.push(...(await tentar("água", () => avisosDeAgua(env, list, sched, to), [])));
  const enviar = await tentar("já marcadas", () => semRefeicoesFeitas(env, targets), targets);
  if (enviar.length) await pushMany(env, enviar, { ttl: 1800, urgency: "high" });
  // só saem depois do envio: se ele falhar inteiro, o adiado tenta de novo no minuto seguinte
  for (const [id] of vencidas) await gravarChave(env, `soneca:${id}`, null);
}

/** Tira os avisos de refeição (e os adiados) que alguém já marcou como "comi" ou "pulei" no app. */
async function semRefeicoesFeitas(env, targets) {
  const dias = [...new Set(targets.filter((t) => t.payload.eat).map((t) => t.payload.eat.day))];
  if (!dias.length) return targets;
  const { results } = await (await db(env)).prepare(`SELECT day, person, k FROM log WHERE kind IN ('eaten','skip') AND deleted = 0 AND day IN (${dias.map(() => "?").join(",")})`).bind(...dias).all();
  const feitas = new Set(results.map((r) => `${r.day}|${r.person}|${r.k}`));
  return targets.filter(({ payload: { eat } }) => !eat || !feitas.has(`${eat.day}|${eat.person}|${eat.k}`));
}

// ---------- Mesa proativa (src/proativo.js decide; aqui só junta os fatos e aplica os limites) ----------
// Pergunta para o dono do celular (a pessoa em que ele abre). O que já foi avisado fica numa linha por pessoa,
// "avisos:<pessoa>": { dia, enviados: ids de hoje, agua: último aviso de hoje, sumido: data, tipos: { <id>: estado de insistir() } }
export async function lerAvisos(env, pid, hoje) {
  const a = JSON.parse((await lerChave(env, `avisos:${pid}`)) || "{}");
  return a.dia === hoje ? a : { ...a, dia: hoje, enviados: [], agua: null };
}

const gravarAvisos = (env, pid, a) => gravarChave(env, `avisos:${pid}`, JSON.stringify(a));

const cabeMaisUm = (a) => a.enviados.filter((id) => id !== "noite").length < TETO;

/** Este tipo de aviso ainda vale a pena? `kinds`: o que a pessoa anota ao responder. Atualiza o estado em `a`. */
async function valeAvisar(env, pid, a, tipo, kinds, quando) {
  const antes = a.tipos?.[tipo];
  const respondeu = antes && (await (await db(env)).prepare(`SELECT 1 FROM log WHERE person = ? AND updated >= ? AND kind IN (${kinds.map(() => "?").join(",")}) LIMIT 1`).bind(pid, antes.at, ...kinds).first());
  const r = insistir(antes, !!respondeu, quando, a.dia);
  a.tipos = { ...a.tipos, [tipo]: r.e };
  return r.envia;
}

async function perguntas(env, aparelhos, sched, quando) {
  const tz = tzOf(env);
  const hm = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(quando));
  if (!HORARIOS.includes(hm)) return [];
  const hoje = localDate(quando, tz);
  const dow = new Date(`${hoje}T12:00:00Z`).getUTCDay();
  const porPessoa = new Map();
  for (const d of aparelhos) {
    const pid = d.viewPerson || d.persons?.[0];
    if (!pid || d.proativo === false) continue;
    if (!porPessoa.has(pid)) porPessoa.set(pid, []);
    porPessoa.get(pid).push(d);
  }
  const targets = [];
  const linhasDe = async (pid) => (await (await db(env)).prepare(`SELECT kind, day, k, v FROM log WHERE deleted = 0 AND person = ? AND day >= ?`).bind(pid, addDays(hoje, -7)).all()).results;
  const refeicoesDe = (pid) => sched.days?.[hoje]?.meals?.[pid] || [];
  for (const [pid, devs] of porPessoa) {
    const results = await linhasDe(pid);
    // quem marca pelas crianças (a mesma pessoa da trava) responde por elas na pergunta da noite
    const criancas = pid === DONA && hm === "21:30" ? Object.keys(sched.persons || {}).filter((id) => sched.agua?.[id]?.crianca) : [];
    const dependentes = await Promise.all(criancas.map(async (id) => ({ pid: id, nome: sched.persons[id], refeicoes: refeicoesDe(id), linhas: await linhasDe(id) })));
    const testes = [addDays(hoje, -1), addDays(hoje, -2)].flatMap((data) => (sched.days?.[data]?.testes || []).filter((t) => !t.pessoa || t.pessoa === pid).map((t) => ({ ...t, data })));
    const a = await lerAvisos(env, pid, hoje);
    const qs = perguntasDoMomento({
      hm, dow, hoje, pid, nome: sched.persons?.[pid] || pid, refeicoes: refeicoesDe(pid), linhas: results, dependentes, testes,
      testesHoje: (sched.days?.[hoje]?.testes || []).filter((t) => !t.pessoa || t.pessoa === pid),
      ultimaSumido: a.sumido || null,
    }).filter((q) => !a.enviados.includes(q.id));
    for (const q of qs) {
      if (q.id !== "noite") {
        if (!cabeMaisUm(a)) continue;
        // "eaten" responde também com "skip"; pergunta que só abre uma tela não tem como ser contada como ignorada
        const kinds = [...new Set(q.payload.respostas.flatMap((r) => (r.ops || []).flatMap((o) => (o.kind === "eaten" ? ["eaten", "skip"] : [o.kind]))))];
        if (kinds.length && !(await valeAvisar(env, pid, a, q.id, kinds, quando))) continue;
      }
      a.enviados.push(q.id);
      if (q.id === "sumido") a.sumido = hoje;
      for (const device of devs) targets.push({ device, payload: q.payload });
    }
    if (qs.length) await gravarAvisos(env, pid, a);
  }
  return targets;
}

// ---------- a pessoa trocou a opção: o lembrete diz o prato que ela escolheu, não o do plano ----------
async function trocasNosLembretes(env, sched, targets) {
  const refs = targets.map((t) => t.payload).filter((x) => x.kind === "meal" && x.eat);
  const dias = [...new Set(refs.map((x) => x.eat.day))];
  if (!dias.length) return;
  const { results } = await (await db(env)).prepare(`SELECT day, person, k, v FROM log WHERE kind = 'swap' AND deleted = 0 AND day IN (${dias.map(() => "?").join(",")})`).bind(...dias).all();
  const trocas = new Map(results.map((r) => [`${r.day}|${r.person}|${r.k}`, Number(r.v)])), planos = new Map();
  for (const x of refs) {
    const { day, person, k } = x.eat, i = trocas.get(`${day}|${person}|${k}`), id = sched.days?.[day]?.planId;
    if (!i || !id) continue;
    // as opções não ficam na agenda: abre o plano só quando alguém trocou (raro)
    if (!planos.has(id)) planos.set(id, normalizarPlano((await lerPlanoBruto(env, id)) || "").plano);
    const opcao = planos.get(id)?.dias.find((d) => d.data === day)?.refeicoes[person]?.find((m) => m.id === k)?.alternativas?.[i - 1];
    if (opcao) x.body = mealBody(naAgenda(opcao));
  }
}

// ---------- doses do tratamento: vão no mesmo lembrete da refeição (sem notificação extra), com o botão "Tomei" ----------
async function dosesNosLembretes(env, sched, targets) {
  const cache = new Map();
  for (const { payload } of targets) {
    const eat = payload.kind === "meal" && payload.eat;
    if (!eat) continue;
    if (!cache.has(eat.person)) cache.set(eat.person, cfgTratamento(JSON.parse((await lerChave(env, `tratamento:${eat.person}`)) || "null")));
    const t = cache.get(eat.person);
    if (!t) continue;
    const refs = (sched.days?.[eat.day]?.meals?.[eat.person] || []).map((m) => ({ id: m.key, nome: m.name, titulo: m.pre, tipo: m.tipo, hora: m.t }));
    const doses = dosesDoDia(t, eat.day, refs).filter((d) => d.refeicao === eat.k);
    if (!doses.length) continue;
    payload.body = `💊 ${doses.map((d) => d.nome).join(" + ")} · ${payload.body}`.slice(0, 260);
    payload.doses = doses.map((d) => ({ kind: "dose", day: eat.day, person: eat.person, k: d.id, v: "1" }));
  }
}

// ---------- água que cobra (src/agua.js decide; aqui junta os fatos e guarda quando avisou) ----------
// Vai para o celular do dono (a pessoa em que ele abre), dentro do TETO do dia junto com as perguntas. Criança não recebe.
async function avisosDeAgua(env, aparelhos, sched, quando) {
  const tz = tzOf(env);
  const hm = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(quando));
  const hoje = localDate(quando, tz);
  const porPessoa = new Map();
  for (const d of aparelhos) {
    const pid = d.viewPerson || d.persons?.[0];
    if (!pid || !sched.persons?.[pid]) continue;
    if (!porPessoa.has(pid)) porPessoa.set(pid, []);
    porPessoa.get(pid).push(d);
  }
  const targets = [];
  for (const [pid, devs] of porPessoa) {
    const info = sched.agua?.[pid];
    if (info ? info.crianca : pid === "theo") continue; // agenda antiga sem o campo: mesma regra de js/plan.js
    const cfg = cfgAgua(JSON.parse((await lerChave(env, `agua-cfg:${pid}`)) || "null"));
    if (!cfg.ligado || !acordado(cfg, hm)) continue;
    const a = await lerAvisos(env, pid, hoje);
    if (!cabeMaisUm(a)) continue;
    const d = await db(env);
    const agua = await d.prepare(`SELECT v, updated FROM log WHERE kind = 'water' AND day = ? AND person = ? AND deleted = 0`).bind(hoje, pid).first();
    const peso = await d.prepare(`SELECT v FROM log WHERE kind = 'weight' AND person = ? AND deleted = 0 ORDER BY day DESC LIMIT 1`).bind(pid).first();
    const final = metaAgua({ pessoas: [{ id: pid, metas: { agua: info?.meta || null }, peso: { atual: info?.peso || null } }] }, pid, Number(peso?.v) || null);
    const { results: bebidas } = final > DEGRAUS.de ? await d.prepare(`SELECT day, v FROM log WHERE kind = 'water' AND person = ? AND deleted = 0 AND day >= ?`).bind(pid, DEGRAUS.inicio).all() : { results: [] };
    const metaMl = metaAguaNoDia(final, hoje, (x) => Number(bebidas.find((b) => b.day === x)?.v) || 0).ml;
    const aviso = avisoDeAgua({ hm, agora: quando, metaMl, bebido: Number(agua?.v) || 0, cfg, ultimoRegistro: agua?.updated || null, ultimoAviso: a.agua });
    if (!aviso) continue;
    a.agua = { at: quando }; // vale também quando está em pausa: não recalcula a cada minuto
    const envia = await valeAvisar(env, pid, a, "agua", ["water"], quando);
    if (envia) a.enviados.push("agua");
    await gravarAvisos(env, pid, a);
    if (!envia) continue;
    const copo = (ml) => ({ titulo: `💧 +${ml}`, ops: [{ kind: "water", day: hoje, person: pid, k: "", add: ml }] });
    const payload = { kind: "agua", title: aviso.title, body: aviso.body, tag: `agua-${pid}-${hoje}`, url: `/?aba=hoje&pessoa=${encodeURIComponent(pid)}&dia=${hoje}`, respostas: [copo(250), copo(500)] };
    for (const device of devs) targets.push({ device, payload });
  }
  return targets;
}
