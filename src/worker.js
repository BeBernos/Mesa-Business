// O app da Mesa no servidor: entrada (senha e digital), rotas de /api e o que o cron e o conector chamam.
import { cfgTratamento } from "../public/js/tratamento.js";
import { cfgAgua } from "./agua.js";
import { lerAvisos, tick } from "./avisos.js";
import { cleanStr, db, getJSON, gravarChave, gravarItem, idAnalise, lerAnalises, lerChave, lerIdeias, lerItem, lerItens, lerMeta, lerPlanoBruto, tzOf } from "./banco.js";
import { copiaDaSemana, montarCopia, ultimaCopia } from "./copia.js";
import { ferramentasMcp, planoVigente, tokenMcp } from "./conector.js";
import { responderMcp } from "./mcp.js";
import { deletePlan, publicar } from "./planos.js";
import { precosCesta } from "./pontes.js";
import { pushMany, vapidOf } from "./push.js";
import { localDate, upcoming } from "./schedule.js";
import { algSuportado, importarChave, verificarAssercao } from "./webauthn.js";
import { b64u, unb64u } from "./webpush.js";

const COOKIE = "pf_auth";
const enc = new TextEncoder();

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });

// ---------- autenticação ----------
// Dois cookies: pf_auth (este celular já entrou com a senha; ~1 ano) e pf_sess (sessão desbloqueada; vence após
// IDLE sem uso e se renova a cada chamada). Sem pf_sess o app pede a digital (passkey) ou a senha.
// SameSite=None + Partitioned: o cookie também funciona com a Mesa aberta dentro do Pulse (iframe), cada um no seu
// "pote" (Partitioned), e um site estranho não consegue usar o cookie de outro pote.

const SESS = "pf_sess";
const IDLE_MS = 4 * 3600e3; // "algumas horas" sem uso
const ATTR = "Path=/; HttpOnly; Secure; SameSite=None; Partitioned";

async function tokenFor(secret, msg = "plano-familia:v1") {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64u(await crypto.subtle.sign("HMAC", key, enc.encode(msg)));
}

function sameString(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const lerCookie = (req, nome) => (req.headers.get("cookie") || "").match(new RegExp(`(?:^|;\\s*)${nome}=([^;]+)`))?.[1] || "";

async function cookieSessao(env) {
  const exp = Date.now() + IDLE_MS;
  return `${SESS}=${exp}.${await tokenFor(env.APP_PASSWORD, `sess:${exp}`)}; Max-Age=${IDLE_MS / 1000}; ${ATTR}`;
}

/** 0 = ninguém · 1 = celular cadastrado, mas bloqueado · 2 = desbloqueado */
async function nivel(req, env) {
  if (!env.APP_PASSWORD) return 0;
  if (!sameString(lerCookie(req, COOKIE), await tokenFor(env.APP_PASSWORD))) return 0;
  const [exp, sig] = lerCookie(req, SESS).split(".");
  if (+exp > Date.now() && sig && sameString(sig, await tokenFor(env.APP_PASSWORD, `sess:${exp}`))) return 2;
  return 1;
}

async function login(req, env) {
  if (!env.APP_PASSWORD) return json({ error: "APP_PASSWORD não configurada no Cloudflare (veja o README)." }, 500);
  // 10 tentativas por minuto por endereço de internet, em cada região da Cloudflare (ligação "LOGIN" no wrangler.jsonc)
  if (env.LOGIN && !(await env.LOGIN.limit({ key: req.headers.get("cf-connecting-ip") || "local" })).success)
    return json({ error: "Muitas tentativas. Espere um minuto e tente de novo." }, 429);
  const { password } = await req.json().catch(() => ({}));
  const ok = typeof password === "string" && sameString(await tokenFor(password), await tokenFor(env.APP_PASSWORD));
  if (!ok) {
    await new Promise((r) => setTimeout(r, 600));
    return json({ error: "Senha incorreta" }, 401);
  }
  const r = json({ ok: true });
  r.headers.append("set-cookie", `${COOKIE}=${await tokenFor(env.APP_PASSWORD)}; Max-Age=34560000; ${ATTR}`);
  r.headers.append("set-cookie", await cookieSessao(env));
  return r;
}

// ---------- digital (passkey) ----------
// Desafio sem estado: "<vence>.<aleatório>.<hmac>" — vale 2 minutos.
// shortcut: o mesmo desafio pode ser reusado dentro desses 2 min; se um dia importar, guardar os usados no KV.

async function novoDesafio(env) {
  const exp = Date.now() + 120e3;
  const r = b64u(crypto.getRandomValues(new Uint8Array(16)));
  return b64u(enc.encode(`${exp}.${r}.${await tokenFor(env.APP_PASSWORD, `chal:${exp}.${r}`)}`));
}

async function desafioValido(env, ch) {
  try {
    const [exp, r, sig] = new TextDecoder().decode(unb64u(ch)).split(".");
    return +exp > Date.now() && !!sig && sameString(sig, await tokenFor(env.APP_PASSWORD, `chal:${exp}.${r}`));
  } catch (e) {
    return false;
  }
}

async function passkeyRegistrar(req, env) {
  const b = await req.json().catch(() => ({}));
  if (typeof b.id !== "string" || !/^[\w-]{16,400}$/.test(b.id) || typeof b.pub !== "string" || b.pub.length > 2000 || !algSuportado(b.alg))
    return json({ error: "Passkey inválida" }, 400);
  try { await importarChave(b.pub, b.alg); } catch (e) { return json({ error: "Chave pública inválida" }, 400); }
  await gravarItem(env, `pk:${b.id}`, { pub: b.pub, alg: +b.alg, device: cleanStr(b.device, 64), name: cleanStr(b.name, 40), created: Date.now() });
  return json({ ok: true });
}

async function passkeyVerificar(req, env, url) {
  const b = await req.json().catch(() => ({}));
  const cred = await lerItem(env, `pk:${b.id}`);
  if (!cred) return json({ error: "Digital não cadastrada neste app. Entre com a senha." }, 404);
  try {
    await verificarAssercao({ ...cred, ...b, origem: url.origin, rpId: url.hostname, desafioOk: (c) => desafioValido(env, c) });
  } catch (e) {
    return json({ error: "Não deu para confirmar a digital: " + e.message }, 401);
  }
  const r = json({ ok: true });
  r.headers.append("set-cookie", await cookieSessao(env));
  return r;
}

// ---------- planos ----------

/** Celulares com "Eu atualizo o plano" ligado. */
const quemAtualiza = async (env) => Object.values(await lerItens(env, "dev:")).filter((d) => d.uploader);
/** Só eles trocam o plano da família; sem nenhum ligado, qualquer um troca. É contra toque sem querer, não contra má-fé. */
async function barrarTroca(env, deviceId) {
  const donos = await quemAtualiza(env);
  return !donos.length || donos.some((d) => d.id === deviceId) ? null
    : json({ error: `Só ${donos.map((d) => d.name).join(" ou ")} troca o plano da família. Para trocar por aqui, ligue “Eu atualizo o plano” em Ajustes → Notificações.` }, 403);
}

async function uploadPlan(req, env, ctx) {
  const body = await req.json().catch(() => null);
  if (!body || !body.plano) return json({ error: "Plano ausente" }, 400);
  const barrado = await barrarTroca(env, body.deviceId);
  if (barrado) return barrado;
  const { status, resposta } = await publicar(env, ctx, typeof body.plano === "string" ? body.plano : JSON.stringify(body.plano), body.deviceId);
  return json(resposta, status);
}

// ---------- registro compartilhado (D1): comi, compras, peso, sintomas, testes ----------
// Uma linha por fato; o celular manda "ops" e puxa o que mudou desde o último "since".

const KINDS = new Set(["eaten", "skip", "shop", "shopx", "weight", "symptom", "test", "trained", "swap", "feedback", "partial", "checkin", "burn", "water", "aceite", "dose", "sideeffect", "day", "week", "cfg"]);

/** Apaga as digitais cadastradas por um aparelho. */
async function apagarDigitais(env, device) {
  for (const [id, c] of Object.entries(await lerItens(env, "pk:"))) if (c.device === device) await gravarChave(env, `pk:${id}`, null);
}

async function readLog(env, since) {
  const d = await db(env);
  const floor = since > 0 ? since : Date.now() - 400 * 864e5;
  const { results } = await d.prepare(`SELECT kind, day, person, k, v, deleted, updated, by FROM log WHERE updated >= ?${since > 0 ? "" : " AND deleted = 0"} ORDER BY updated LIMIT 5000`).bind(floor).all();
  return json({ now: Date.now(), rows: results });
}

async function writeLog(req, env) {
  const { ops, device } = await req.json().catch(() => ({}));
  if (!Array.isArray(ops) || !ops.length) return json({ error: "sem operações" }, 400);
  const d = await db(env);
  const now = Date.now();
  const stmts = [];
  for (const [i, o] of ops.slice(0, 200).entries()) {
    // a lista de compras também guarda por período: "tudo-AAAA-MM-DD" (plano inteiro) e "mes-AAAA-MM" (mês do calendário)
    const compras = o?.kind === "shop" || o?.kind === "shopx";
    if (!o || !KINDS.has(o.kind) || !(/^\d{4}-\d{2}-\d{2}$/.test(o.day || "") || (compras && /^(tudo-\d{4}-\d{2}-\d{2}|mes-\d{4}-\d{2})$/.test(o.day || "")))) continue;
    if (o.kind === "water" && o.add !== undefined) {
      // "+250" da notificação: soma no servidor, para não sobrescrever um copo anotado no app nesse meio-tempo
      const add = Math.round(Number(o.add));
      if (!Number.isFinite(add) || Math.abs(add) > 8000) continue;
      const soma = cleanStr(o.id, 40);
      stmts.push(d.prepare(`INSERT INTO log (kind, day, person, k, v, deleted, updated, by)
        SELECT 'water', ?, ?, '', CAST(CAST(MIN(8000, MAX(0, ?)) AS INTEGER) AS TEXT), 0, ?, ? WHERE NOT EXISTS (SELECT 1 FROM somas WHERE id = ?)
        ON CONFLICT(kind, day, person, k) DO UPDATE SET v = CAST(CAST(MIN(8000, MAX(0, (CASE WHEN log.deleted = 1 THEN 0 ELSE COALESCE(CAST(log.v AS INTEGER), 0) END) + ?)) AS INTEGER) AS TEXT),
        deleted = 0, updated = excluded.updated, by = excluded.by`).bind(o.day, cleanStr(o.person, 24), add, now + i, cleanStr(device, 40), soma, add));
      if (soma) stmts.push(d.prepare(`INSERT OR IGNORE INTO somas (id, at) VALUES (?, ?)`).bind(soma, now), d.prepare(`DELETE FROM somas WHERE at < ?`).bind(now - 30 * 864e5));
      continue;
    }
    stmts.push(d.prepare(`INSERT INTO log (kind, day, person, k, v, deleted, updated, by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(kind, day, person, k) DO UPDATE SET v = excluded.v, deleted = excluded.deleted, updated = excluded.updated, by = excluded.by`)
      .bind(o.kind, o.day, cleanStr(o.person, 24), cleanStr(o.k, 80), o.v == null ? null : cleanStr(String(o.v), 2000), o.deleted ? 1 : 0, now + i, cleanStr(device, 40)));
  }
  if (stmts.length) await d.batch(stmts);
  return json({ ok: true, now: now + stmts.length, written: stmts.length });
}

// ---------- aparelhos ----------

const HM = /^\d{2}:\d{2}$/;

function cleanDevice(id, b, prev = {}) {
  const sub = b.sub === undefined ? prev.sub : b.sub;
  const validSub =
    sub && typeof sub.endpoint === "string" && sub.endpoint.startsWith("https://") && sub.keys && sub.keys.p256dh && sub.keys.auth
      ? { endpoint: sub.endpoint, keys: { p256dh: String(sub.keys.p256dh), auth: String(sub.keys.auth) } }
      : null;
  return {
    id,
    name: cleanStr(b.name ?? prev.name, 40) || "Celular",
    persons: (Array.isArray(b.persons) ? b.persons : prev.persons || []).slice(0, 8).map((p) => cleanStr(p, 24)),
    viewPerson: cleanStr(b.viewPerson ?? prev.viewPerson, 24),
    lead: Math.max(0, Math.min(120, Math.round(Number(b.lead ?? prev.lead ?? 0)) || 0)),
    meals: (b.meals ?? prev.meals) !== false,
    updates: (b.updates ?? prev.updates) !== false,
    uploader: !!(b.uploader ?? prev.uploader),
    proativo: (b.proativo ?? prev.proativo) !== false,
    summary: (() => {
      const s = b.summary ?? prev.summary ?? {};
      return { on: !!s.on, time: HM.test(s.time) ? s.time : "06:30" };
    })(),
    reminders: (Array.isArray(b.reminders) ? b.reminders : prev.reminders || [])
      .filter((r) => r && HM.test(r.time) && typeof r.text === "string" && r.text.trim())
      .slice(0, 30)
      .map((r) => ({
        id: cleanStr(r.id, 24) || Math.random().toString(36).slice(2, 10),
        text: cleanStr(r.text.trim(), 120),
        time: r.time,
        days: (Array.isArray(r.days) ? r.days : []).map(Number).filter((d) => d >= 0 && d <= 6),
      })),
    sub: validSub,
    createdAt: prev.createdAt || Date.now(),
    lastSeen: Date.now(),
  };
}

const publicDevice = (d) => ({ ...d, sub: undefined, hasPush: !!d.sub });

// ---------- roteador ----------

// Rotas que funcionam com o app bloqueado (só "celular cadastrado"): o necessário para destravar e para as
// ações das notificações (Comi, Adiar) e a renovação da inscrição de push pelo service worker.
const liberadoBloqueado = (m, p) =>
  p === "/api/session" || p === "/api/vapid" || /^\/api\/passkey\/(desafio|verificar)$/.test(p) ||
  (m === "POST" && (p === "/api/snooze" || p === "/api/log")) || (m === "PUT" && /^\/api\/devices\/[\w-]+$/.test(p));

async function handleApi(req, env, ctx, url) {
  const path = url.pathname;
  const method = req.method;

  // Proteção extra contra outro site disparando ações com o cookie: escrita só vinda da própria Mesa.
  const origem = req.headers.get("origin");
  if (method !== "GET" && origem && origem !== url.origin) return json({ error: "Origem não permitida" }, 403);

  if (path === "/api/login" && method === "POST") return login(req, env);
  if (path === "/api/logout" && method === "POST") {
    const r = json({ ok: true });
    for (const c of [COOKIE, SESS]) r.headers.append("set-cookie", `${c}=; Max-Age=0; ${ATTR}`);
    return r;
  }

  const n = await nivel(req, env);
  if (!n) return json({ error: "Não autenticado" }, 401);
  if (n < 2 && !liberadoBloqueado(method, path))
    return json({ error: "Bloqueado", locked: true }, 423);

  const r = await rotas(req, env, ctx, url, n);
  // sessão deslizante: cada uso desbloqueado empurra o vencimento (menos nas respostas imutáveis, que vão para o cache)
  if (n === 2 && !r.headers.get("cache-control")?.includes("immutable")) r.headers.append("set-cookie", await cookieSessao(env));
  return r;
}

async function rotas(req, env, ctx, url, n) {
  const path = url.pathname;
  const method = req.method;

  const anl = path.match(/^\/api\/analises\/([\w-]{1,24})(?:\/([\w-]{1,24})\/lida)?$/);
  if (anl && method === "GET" && !anl[2]) return json(await lerAnalises(env, anl[1]));
  if (anl && method === "POST" && !anl[2]) {
    // sem conector: a pessoa cola a resposta do Claude no app (já lida: ela acabou de ler)
    const b = (await req.json().catch(() => null)) || {};
    const titulo = cleanStr(String(b.titulo || "").trim(), 80), texto = cleanStr(String(b.texto || "").trim(), 8000);
    if (!titulo || !texto) return json({ error: "Precisa de título e texto" }, 400);
    const { plano: pv } = await planoVigente(env, localDate(Date.now(), tzOf(env)));
    const ids = (pv?.pessoas || []).map((p) => p.id);
    if (anl[1] !== "familia" && !ids.includes(anl[1])) return json({ error: "Pessoa fora do plano" }, 400);
    const analise = { id: idAnalise(), data: localDate(Date.now(), tzOf(env)), titulo, texto, lida: true, colada: true,
      ...(anl[1] === "familia" ? { lidaPor: ids.includes(b.por) ? [b.por] : [] } : {}) };
    await gravarChave(env, `analises:${anl[1]}`, JSON.stringify([analise, ...(await lerAnalises(env, anl[1]))].slice(0, 30)));
    return json(analise);
  }
  if (anl && method === "PUT" && anl[2]) {
    const lista = await lerAnalises(env, anl[1]);
    const x = lista.find((y) => y.id === anl[2]);
    if (!x) return json({ error: "Análise não encontrada" }, 404);
    // a da família fica lida por pessoa: quem leu não vê de novo, os outros ainda recebem o aviso
    const por = url.searchParams.get("por");
    if (anl[1] === "familia") { if (por && /^[\w-]{1,24}$/.test(por)) x.lidaPor = [...new Set([...(x.lidaPor || []), por])]; }
    else x.lida = true;
    await gravarChave(env, `analises:${anl[1]}`, JSON.stringify(lista));
    return json({ ok: true });
  }
  // ideias e feedbacks sobre o app (Ajustes → Ideias e feedback); o Claude lê e responde pelo conector
  if (path === "/api/ideias" && method === "GET") return json(await lerIdeias(env));
  if (path === "/api/ideias" && method === "POST") {
    const b = (await req.json().catch(() => null)) || {};
    const texto = cleanStr(String(b.texto || "").trim(), 1000);
    if (!texto) return json({ error: "Escreva a ideia ou o problema" }, 400);
    const ideia = { id: idAnalise(), data: localDate(Date.now(), tzOf(env)), pessoa: cleanStr(b.pessoa, 24), aparelho: cleanStr(b.aparelho, 40),
      tipo: b.tipo === "problema" ? "problema" : "ideia", texto, status: "nova" };
    await gravarChave(env, "ideias", JSON.stringify([ideia, ...(await lerIdeias(env))].slice(0, 200)));
    return json(ideia);
  }
  const trat = path.match(/^\/api\/tratamento\/([\w-]{1,24})$/);
  if (trat && method === "GET") return json(cfgTratamento(JSON.parse((await lerChave(env, `tratamento:${trat[1]}`)) || "null")));
  if (trat && method === "DELETE") { await gravarChave(env, `tratamento:${trat[1]}`, null); return json({ ok: true }); }
  if (trat && method === "PUT") {
    const t = cfgTratamento(await req.json().catch(() => null));
    if (!t) return json({ error: "Tratamento inválido: precisa de nome e data de início (AAAA-MM-DD)" }, 400);
    await gravarChave(env, `tratamento:${trat[1]}`, JSON.stringify(t));
    return json(t);
  }
  const aguaCfg = path.match(/^\/api\/agua-cfg\/([\w-]{1,24})$/);
  if (aguaCfg && method === "GET") {
    const hoje = localDate(Date.now(), tzOf(env)), ate = (await lerAvisos(env, aguaCfg[1], hoje)).tipos?.agua?.ate;
    return json({ ...cfgAgua(JSON.parse((await lerChave(env, `agua-cfg:${aguaCfg[1]}`)) || "null")), ...(ate > hoje ? { pausado: ate } : {}) });
  }
  if (aguaCfg && method === "PUT") {
    // mescla com o que já está guardado: desligar pela Mesa antiga não apaga os horários
    const cfg = cfgAgua({ ...JSON.parse((await lerChave(env, `agua-cfg:${aguaCfg[1]}`)) || "{}"), ...((await req.json().catch(() => null)) || {}) });
    await gravarChave(env, `agua-cfg:${aguaCfg[1]}`, JSON.stringify(cfg));
    return json(cfg);
  }
  if (path === "/api/session") return json({ ok: true, tz: tzOf(env), locked: n < 2, idleHours: IDLE_MS / 3600e3 });
  if (path === "/api/vapid") return json({ publicKey: (await vapidOf(env)).publicKey });
  if (path === "/api/passkey/desafio") return json({ challenge: await novoDesafio(env) });
  if (path === "/api/passkey/verificar" && method === "POST") return passkeyVerificar(req, env, url);
  if (path === "/api/passkey" && method === "POST") return passkeyRegistrar(req, env);
  if (path === "/api/mcp") return json({ url: `${url.origin}/mcp/${await tokenMcp(env, method === "POST")}` });
  if (path === "/api/passkey" && method === "DELETE") {
    const { device } = await req.json().catch(() => ({}));
    await apagarDigitais(env, device);
    return json({ ok: true });
  }

  if (path === "/api/meta") {
    const [meta, sched, donos] = await Promise.all([lerMeta(env), getJSON(env, "sched", {}), quemAtualiza(env)]);
    return json({ history: meta.history, persons: sched.persons || {}, lastDate: sched.lastDate || null, today: localDate(Date.now(), tzOf(env)), precosCesta: await precosCesta(env), quemAtualiza: donos.map((d) => ({ id: d.id, name: d.name })) });
  }

  if (path === "/api/plan" && method === "POST") return uploadPlan(req, env, ctx);

  if (path === "/api/log" && method === "GET") return readLog(env, Number(url.searchParams.get("since")) || 0);
  if (path === "/api/log" && method === "POST") return writeLog(req, env);

  // voltar a um plano anterior: publica de novo o mesmo arquivo (vira o mais novo e os celulares são avisados)
  const volta = path.match(/^\/api\/plan\/([\w-]+)\/voltar$/);
  if (volta && method === "POST") {
    const raw = await lerPlanoBruto(env, volta[1]);
    if (raw === null) return json({ error: "Plano não encontrado" }, 404);
    const { deviceId } = await req.json().catch(() => ({}));
    const barrado = await barrarTroca(env, deviceId);
    if (barrado) return barrado;
    const { status, resposta } = await publicar(env, ctx, raw, deviceId);
    return json(resposta, status);
  }

  let m = path.match(/^\/api\/plan\/([\w-]+)$/);
  if (m && method === "DELETE") {
    const barrado = await barrarTroca(env, (await req.json().catch(() => ({}))).deviceId);
    if (barrado) return barrado;
    await deletePlan(env, m[1]);
    return json({ ok: true });
  }
  if (m && method === "GET") {
    const raw = await lerPlanoBruto(env, m[1]);
    if (raw === null) return json({ error: "Plano não encontrado" }, 404);
    return new Response(raw, { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "private, max-age=31536000, immutable" } });
  }

  if (path === "/api/copia" && method === "GET") return json({ ultima: await ultimaCopia(env) });
  if (path === "/api/copia/baixar" && method === "GET") {
    const { dia, texto } = await montarCopia(env, Date.now());
    return new Response(texto, { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "content-disposition": `attachment; filename="mesa-dados-${dia}.json"` } });
  }

  if (path === "/api/devices" && method === "GET") {
    const [devs, envios] = await Promise.all([lerItens(env, "dev:"), lerItens(env, "envio:")]);
    return json(Object.values(devs).map((d) => ({ id: d.id, name: d.name, persons: d.persons, hasPush: !!d.sub, lastSeen: d.lastSeen, envio: envios[d.id] || null })));
  }

  m = path.match(/^\/api\/devices\/([\w-]{8,64})(\/test|\/upcoming)?$/);
  if (m) {
    const [, id, action] = m;
    const dev = await lerItem(env, `dev:${id}`);

    if (!action && method === "GET") return dev ? json(publicDevice(dev)) : json({ error: "não encontrado" }, 404);
    if (!action && method === "PUT") {
      const novo = cleanDevice(id, await req.json(), dev || {});
      await gravarItem(env, `dev:${id}`, novo);
      return json(publicDevice(novo));
    }
    if (!action && method === "DELETE") {
      await Promise.all([gravarChave(env, `dev:${id}`, null), gravarChave(env, `envio:${id}`, null)]);
      await apagarDigitais(env, id);
      return json({ ok: true });
    }
    if (!dev) return json({ error: "Aparelho não registrado" }, 404);
    if (action === "/upcoming") {
      const sched = await getJSON(env, "sched", {});
      return json(upcoming(dev, sched, Date.now(), tzOf(env)));
    }
    if (action === "/test" && method === "POST") {
      if (!dev.sub) return json({ error: "Este aparelho ainda não ativou as notificações" }, 400);
      const [r] = await pushMany(env, [{ device: dev, payload: { kind: "test", title: "Notificações funcionando", body: `Tudo certo no ${dev.name}.`, tag: "test", url: "/" } }]);
      return json(r, r.ok ? 200 : 502);
    }
  }

  if (path === "/api/snooze" && method === "POST") {
    const { deviceId, minutes, payload } = await req.json().catch(() => ({}));
    if (!payload || !/^[\w-]{8,64}$/.test(deviceId || "") || !(await lerChave(env, `dev:${deviceId}`))) return json({ error: "inválido" }, 400);
    const min = Math.max(1, Math.min(180, Number(minutes) || 15));
    await gravarItem(env, `soneca:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, {
      at: Date.now() + min * 60000,
      deviceId,
      payload: { kind: payload.kind || "meal", title: cleanStr(payload.title, 120), body: cleanStr(payload.body, 400), tag: cleanStr(payload.tag, 80), url: cleanStr(payload.url, 200) || "/", snooze: true,
        // mantém o "Comi" no aviso adiado e deixa o cron pular se já foi marcado
        eat: payload.eat && /^\d{4}-\d{2}-\d{2}$/.test(payload.eat.day || "") ? { day: payload.eat.day, person: cleanStr(payload.eat.person, 24), k: cleanStr(payload.eat.k, 80) } : undefined },
    });
    return json({ ok: true });
  }

  return json({ error: "rota desconhecida" }, 404);
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    try {
      if (url.pathname.startsWith("/api/")) return await handleApi(req, env, ctx, url);
      const mcp = url.pathname.match(/^\/mcp\/([\w-]{20,})$/);
      if (mcp) {
        const t = await lerChave(env, "mcp_token");
        if (!t || !sameString(mcp[1], t)) return new Response("Não encontrado", { status: 404 });
        return await responderMcp(req, ferramentasMcp(env, ctx));
      }
      if (url.pathname === "/share") return Response.redirect(new URL("/?share=erro", url).toString(), 303);
      return env.ASSETS.fetch(req);
    } catch (e) {
      console.error(e);
      return json({ error: "Erro interno: " + e.message }, 500);
    }
  },

  async scheduled(controller, env, ctx) {
    // a cópia só começa depois dos avisos: se ela falhar, nenhum lembrete se perde
    ctx.waitUntil(tick(env, controller.scheduledTime).finally(() => copiaDaSemana(env, controller.scheduledTime)).catch((e) => console.error("cron:", e)));
  },
};
