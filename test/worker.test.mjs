// Testes do Worker sem Cloudflare: KV em memória, fetch do push interceptado.
// Rode com: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import worker from "../src/worker.js";
import { ponteGravar, ponteLer, ponteCompras } from "../src/pontes.js";
import { planoEmPartes, periodoDoContexto } from "../src/conector.js";
import { localToEpoch, localDate, dueBetween, addDays } from "../src/schedule.js";
import { DatabaseSync } from "node:sqlite";

const TZ = "America/Sao_Paulo";

function memoryKV() {
  const m = new Map();
  return {
    m,
    async get(k, type) { const v = m.get(k); return v === undefined ? null : type === "json" ? JSON.parse(v) : v; },
    async put(k, v) { m.set(k, v); },
    async delete(k) { m.delete(k); },
    async list({ prefix }) { return { keys: [...m.keys()].filter((k) => k.startsWith(prefix)).sort().map((name) => ({ name })) }; },
  };
}

// D1 falso em cima do SQLite do Node (mesma API que o Worker usa: prepare/bind/all/run/batch)
function memoryD1() {
  const db = new DatabaseSync(":memory:");
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => db.prepare(sql).run(...args),
    first: async () => db.prepare(sql).get(...args) ?? null,
  });
  return { prepare: (sql) => stmt(sql), batch: async (list) => Promise.all(list.map((x) => x.run())) };
}

const sonecas = async (env) => (await env.DB.prepare(`SELECT v FROM chaves WHERE k LIKE 'soneca:%'`).all()).results.map((r) => JSON.parse(r.v));

function setup() {
  const env = { KV: memoryKV(), DB: memoryD1(), APP_PASSWORD: "senha-forte-teste", TZ, ASSETS: { fetch: async () => new Response("asset") } };
  const pending = [];
  const ctx = { waitUntil: (p) => pending.push(p) };
  const flush = async () => { while (pending.length) await pending.shift(); };
  const jar = new Map(); // cookies como o navegador guardaria (Max-Age=0 apaga)
  const call = async (method, path, body, extra = {}) => {
    const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await worker.fetch(
      new Request("https://app.test" + path, { method, headers: { cookie, "content-type": "application/json", ...extra }, body: body && JSON.stringify(body) }),
      env, ctx,
    );
    for (const sc of res.headers.getSetCookie()) {
      const [kv] = sc.split(";");
      const i = kv.indexOf("=");
      if (/Max-Age=0\b/.test(sc)) jar.delete(kv.slice(0, i)); else jar.set(kv.slice(0, i), kv.slice(i + 1));
    }
    return { status: res.status, body: res.headers.get("content-type")?.includes("json") ? await res.json() : await res.text() };
  };
  const cron = async (epoch) => { await worker.scheduled({ scheduledTime: epoch }, env, ctx); await flush(); };
  return { env, call, cron, flush, jar };
}

// Um "celular" falso: chaves ECDH + auth, e decriptação RFC 8291 feita com node:crypto.
function fakePhone(name) {
  const ecdh = crypto.createECDH("prime256v1");
  ecdh.generateKeys();
  const auth = crypto.randomBytes(16);
  const sub = { endpoint: `https://push.test/${name}`, keys: { p256dh: ecdh.getPublicKey().toString("base64url"), auth: auth.toString("base64url") } };
  const decrypt = (buf) => {
    const salt = buf.subarray(0, 16);
    const idlen = buf[20];
    const asPub = buf.subarray(21, 21 + idlen);
    const ct = buf.subarray(21 + idlen);
    const secret = ecdh.computeSecret(asPub);
    const info = Buffer.concat([Buffer.from("WebPush: info\0"), ecdh.getPublicKey(), asPub]);
    const ikm = Buffer.from(crypto.hkdfSync("sha256", secret, auth, info, 32));
    const cek = Buffer.from(crypto.hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
    const nonce = Buffer.from(crypto.hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
    const d = crypto.createDecipheriv("aes-128-gcm", cek, nonce);
    d.setAuthTag(ct.subarray(ct.length - 16));
    const plain = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
    assert.equal(plain[plain.length - 1], 2, "delimitador de último registro");
    return JSON.parse(plain.subarray(0, -1).toString());
  };
  return { sub, decrypt };
}

function interceptPush(statusFor = () => 201) {
  const sent = [];
  const orig = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    sent.push({ url: String(url), headers: init.headers, body: Buffer.from(init.body) });
    return new Response(null, { status: statusFor(String(url)) });
  };
  return { sent, restore: () => (globalThis.fetch = orig) };
}

function planoPara(date) {
  const almoco = (itens, kcal) => ({ hora: "13:00", nome: "Almoço", titulo: "Frango grelhado", familia: true, kcal, proteina: 40, itens });
  return {
    formato: "plano-familia/2", titulo: "Plano Teste",
    pessoas: [{ id: "rafael", nome: "Rafael", metas: { kcal: 700, proteina: 40 } }, { id: "marina", nome: "Marina", metas: { kcal: 450, proteina: 40 } }],
    dias: [{ data: date, tipo: "T", refeicoes: {
      rafael: [almoco([["Peito de frango", 100, "g"], ["Arroz", 80, "g"]], 700)],
      marina: [almoco([["Peito de frango", 80, "g"]], 450)],
    } }],
  };
}

test("período do contexto: de/ate, futuro vira hoje, no máximo 1 ano", () => {
  assert.deepEqual(periodoDoContexto("2026-12-07", {}), { desde: "2026-10-23", fim: "2026-12-07" }, "padrão: 45 dias");
  assert.deepEqual(periodoDoContexto("2026-12-07", { de: "2026-12-07", ate: "2026-12-13" }), { desde: "2026-12-07", fim: "2026-12-07" });
  assert.deepEqual(periodoDoContexto("2026-12-07", { de: "2026-11-01", ate: "2026-11-30" }), { desde: "2026-11-01", fim: "2026-11-30" });
  assert.equal(periodoDoContexto("2026-12-07", { de: "2020-01-01" }).desde, "2025-12-07");
  assert.throws(() => periodoDoContexto("2026-12-07", { de: "2026-12-10" }), /Período vazio/);
});

test("fuso: 07:00 em São Paulo é 10:00 UTC", () => {
  assert.equal(new Date(localToEpoch("2026-10-08", "07:00", TZ)).toISOString(), "2026-10-08T10:00:00.000Z");
  assert.equal(localDate(Date.parse("2026-10-09T02:30:00Z"), TZ), "2026-10-08");
});

test("aviso antecipado atravessa a meia-noite", () => {
  const sched = { days: { "2026-10-09": { meals: { rafael: [{ t: "00:05", name: "Ceia" }] } } } };
  const at = localToEpoch("2026-10-08", "23:55", TZ);
  const due = dueBetween({ persons: ["rafael"], lead: 10 }, sched, at - 60000, at, TZ);
  assert.equal(due.length, 1);
  assert.match(due[0].payload.title, /Ceia às 00:05/);
});

test("login exige a senha certa", async () => {
  const { call } = setup();
  assert.equal((await call("GET", "/api/meta")).status, 401);
  assert.equal((await call("POST", "/api/login", { password: "errada" })).status, 401);
  assert.equal((await call("POST", "/api/login", { password: "senha-forte-teste" })).status, 200);
  assert.equal((await call("GET", "/api/meta")).status, 200);
});

test("fluxo completo: aparelhos, upload, aviso de atualização, cron, adiar e inscrição morta", async () => {
  const { call, cron, env } = setup();
  await call("POST", "/api/login", { password: "senha-forte-teste" });
  const rafael = fakePhone("rafael");
  const marina = fakePhone("marina");
  const today = localDate(Date.now(), TZ);
  for (const pid of ["rafael", "marina"]) await call("PUT", `/api/agua-cfg/${pid}`, { ligado: false }); // teste das refeições; a água tem o seu

  // sem as perguntas da Mesa: o "adiar" abaixo roda no horário real + 15 min e, perto das 10:00/15:30/19:00…, elas somavam avisos
  await call("PUT", "/api/devices/aparelho-rafael", { name: "S25", persons: ["rafael"], lead: 10, sub: rafael.sub, uploader: true, proativo: false });
  await call("PUT", "/api/devices/aparelho-marina", { name: "S24 FE", persons: ["marina", "rafael"], lead: 0, sub: marina.sub, summary: { on: true, time: "06:30" }, proativo: false });

  // upload pelo Rafael → só a Marina é avisada
  let push = interceptPush();
  const up = await call("POST", "/api/plan", {
    deviceId: "aparelho-rafael",
    plano: planoPara(today),
  });
  await new Promise((r) => setTimeout(r, 50));
  push.restore();
  assert.equal(up.status, 200);
  assert.equal(up.body.notified, 1);
  await Promise.resolve();
  assert.equal(push.sent.length, 1);
  assert.equal(push.sent[0].url, marina.sub.endpoint);
  assert.equal(marina.decrypt(push.sent[0].body).kind, "update");
  const envios = Object.fromEntries((await call("GET", "/api/devices")).body.map((d) => [d.id, d.envio]));
  assert.ok(envios["aparelho-marina"]?.ok > Date.now() - 5000 && !envios["aparelho-rafael"], "a lista de aparelhos sabe quando saiu o último aviso de cada um");

  // cabeçalho VAPID: JWT ES256 válido com a chave pública publicada
  const { body: vapid } = await call("GET", "/api/vapid");
  const auth = push.sent[0].headers.Authorization;
  const [, jwt, k] = auth.match(/^vapid t=([^,]+), k=(.+)$/);
  assert.equal(k, vapid.publicKey);
  const [h, c, s] = jwt.split(".");
  const pub = crypto.createPublicKey({ key: { kty: "EC", crv: "P-256", x: Buffer.from(vapid.publicKey, "base64url").subarray(1, 33).toString("base64url"), y: Buffer.from(vapid.publicKey, "base64url").subarray(33).toString("base64url") }, format: "jwk" });
  assert.ok(crypto.verify("sha256", Buffer.from(`${h}.${c}`), { key: pub, dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64url")));
  assert.equal(JSON.parse(Buffer.from(c, "base64url")).aud, "https://push.test");

  // 12:50 → Rafael (10 min antes); 13:00 → Marina recebe os dois (ela segue Marina e Rafael)
  push = interceptPush();
  await cron(localToEpoch(today, "12:50", TZ));
  assert.equal(push.sent.length, 1);
  const p1 = rafael.decrypt(push.sent[0].body);
  assert.match(p1.title, /Almoço às 13:00 \(em 10 min\)/);
  assert.match(p1.body, /Frango grelhado — peito de frango 100g \+ arroz 80g \(700 kcal\)/);
  assert.equal(p1.snooze, true);
  assert.deepEqual(p1.eat, { day: today, person: "rafael", k: "1300-almoco" });

  push.sent.length = 0;
  await cron(localToEpoch(today, "13:00", TZ));
  assert.equal(push.sent.length, 2);
  assert.deepEqual(push.sent.map((x) => marina.decrypt(x.body).title).sort(), ["13:00 · Almoço · Rafael", "13:00 · Almoço · Marina"].sort());

  push.sent.length = 0;
  await cron(localToEpoch(today, "06:30", TZ));
  assert.equal(push.sent.length, 1);
  assert.match(marina.decrypt(push.sent[0].body).title, /Hoje/);

  push.sent.length = 0;
  await cron(localToEpoch(today, "13:01", TZ));
  assert.equal(push.sent.length, 0, "nada fora do horário");
  push.restore();

  // próximos avisos
  const up2 = await call("GET", "/api/devices/aparelho-rafael/upcoming");
  assert.ok(Array.isArray(up2.body));

  // adiar 15 min
  await call("POST", "/api/snooze", { deviceId: "aparelho-rafael", minutes: 15, payload: p1 });
  const snz = await sonecas(env);
  push = interceptPush();
  await cron(snz[0].at + 30000);
  push.restore();
  assert.equal(push.sent.length, 1);
  assert.equal((await sonecas(env)).length, 0);

  // inscrição morta (410) é limpa
  push = interceptPush((url) => (url.endsWith("/rafael") ? 410 : 201));
  await cron(localToEpoch(today, "12:50", TZ));
  push.restore();
  const temPush = Object.fromEntries((await call("GET", "/api/devices")).body.map((d) => [d.id, d.hasPush]));
  assert.deepEqual(temPush, { "aparelho-rafael": false, "aparelho-marina": true });

  // o plano volta como JSON para o app
  const plan = await call("GET", `/api/plan/${up.body.id}`);
  assert.equal(plan.status, 200);
  assert.equal(plan.body.titulo, "Plano Teste");
});

test("registro compartilhado: um celular marca, o outro vê", async () => {
  const { call } = setup();
  await call("POST", "/api/login", { password: "senha-forte-teste" });
  const w = await call("POST", "/api/log", { device: "a", ops: [
    { kind: "eaten", day: "2026-10-26", person: "rafael", k: "1300-almoco", v: "1" },
    { kind: "shop", day: "2026-10-26", k: "arroz-g", v: "1" },
    { kind: "hackeado", day: "2026-10-26", k: "x", v: "1" },
  ] });
  assert.equal(w.body.written, 2, "tipo desconhecido é ignorado");
  const r1 = await call("GET", "/api/log?since=0");
  assert.equal(r1.body.rows.length, 2);
  // desmarcar sobrescreve a mesma linha e aparece no próximo "since"
  const since = Math.max(...r1.body.rows.map((r) => r.updated));
  await new Promise((r) => setTimeout(r, 5));
  await call("POST", "/api/log", { device: "b", ops: [{ kind: "eaten", day: "2026-10-26", person: "rafael", k: "1300-almoco", deleted: 1 }] });
  const r2 = await call("GET", `/api/log?since=${since + 1}`);
  assert.equal(r2.body.rows.length, 1);
  assert.equal(r2.body.rows[0].deleted, 1);
  assert.equal(r2.body.rows[0].by, "b");
  // a lista de compras do plano inteiro e do mês também sincroniza (antes "tudo-…" era descartado em silêncio)
  const c = await call("POST", "/api/log", { device: "a", ops: [
    { kind: "shop", day: "tudo-2026-11-23", k: "arroz-g", v: "1" },
    { kind: "shop", day: "mes-2026-12", k: "arroz-g", v: "casa" },
    { kind: "eaten", day: "mes-2026-12", person: "rafael", k: "x", v: "1" },
    { kind: "shop", day: "mes-2026-12-xx", k: "y", v: "1" },
  ] });
  assert.equal(c.body.written, 2, "período só vale para a lista de compras, e no formato certo");
});

test("ponte com o Pulse: peso e treino entram no registro; o app vê; tipos de fora são recusados", async () => {
  const { env, call } = setup();
  const w = await ponteGravar(env, [
    { kind: "weight", person: "rafael", day: "2026-10-21", v: "81.4" },
    { kind: "trained", person: "marina", day: "2026-10-21", v: "1" },
    { kind: "eaten", person: "rafael", day: "2026-10-21", v: "1" }, // só peso e treino passam pela ponte
    { kind: "weight", person: "", day: "2026-10-21", v: "80" },
  ]);
  assert.equal(w.written, 2);
  await call("POST", "/api/login", { password: "senha-forte-teste" });
  const rows = (await call("GET", "/api/log?since=0")).body.rows;
  assert.deepEqual(rows.map((r) => [r.kind, r.person, r.v, r.by]).sort(), [["trained", "marina", "1", "Pulse"], ["weight", "rafael", "81.4", "Pulse"]]);
  // peso registrado no app da família aparece para o Pulse (só da pessoa pedida, depois do since)
  await new Promise((r) => setTimeout(r, 5));
  await call("POST", "/api/log", { device: "s26", ops: [{ kind: "weight", day: "2026-10-22", person: "marina", v: "61.2" }, { kind: "weight", day: "2026-10-22", person: "rafael", v: "81.1" }] });
  const p = await ponteLer(env, "rafael", 0);
  assert.deepEqual(p.rows.map((r) => [r.day, r.kg, r.deleted]), [["2026-10-21", 81.4, false], ["2026-10-22", 81.1, false]]);
  const depois = await ponteLer(env, "rafael", p.rows[0].updated);
  assert.deepEqual(depois.rows.map((r) => r.day), ["2026-10-22"]);
  // apagar no Pulse apaga aqui
  await ponteGravar(env, [{ kind: "weight", person: "rafael", day: "2026-10-22", deleted: 1 }]);
  assert.equal((await ponteLer(env, "rafael", 0)).rows.find((r) => r.day === "2026-10-22").deleted, true);
});

test("ponte com o Pulse: gasto do cardio (burn) entra no registro do dia", async () => {
  const { env, call } = setup();
  assert.equal((await ponteGravar(env, [{ kind: "burn", person: "rafael", day: "2026-11-05", v: "212" }])).written, 1);
  await call("POST", "/api/login", { password: "senha-forte-teste" });
  const rows = (await call("GET", "/api/log?since=0")).body.rows;
  assert.deepEqual(rows.filter((r) => r.kind === "burn").map((r) => [r.person, r.day, r.v, r.by]), [["rafael", "2026-11-05", "212", "Pulse"]]);
});

test("exemplo da documentação é um plano válido", async () => {
  const { normalizarPlano, listaDeCompras } = await import("../public/js/plan.js");
  const fs = await import("node:fs");
  const { plano, erros, avisos } = normalizarPlano(fs.readFileSync(new URL("../docs/exemplo-plano.json", import.meta.url), "utf8"));
  assert.deepEqual(erros, []);
  assert.ok(!avisos.some((a) => /sem carbo/.test(a)), "o exemplo que o Claude copia traz carbo e gordura em tudo");
  const semMacro = JSON.parse(fs.readFileSync(new URL("../docs/exemplo-plano.json", import.meta.url), "utf8"));
  delete semMacro.modelos["shake-banana"].gordura;
  delete semMacro.dias[0].refeicoes.marina[1].carbo;
  assert.match(normalizarPlano(semMacro).avisos.find((a) => /sem carbo/.test(a)) || "", /^3 refeição\(ões\) sem carbo ou gordura.*rafael 26\/10 Café da manhã; marina 26\/10 Almoço; rafael 27\/10/,
    "plano sem macro: aviso antes de publicar, apontando onde (o modelo conta onde é usado)");
  assert.equal(plano.dias[0].refeicoes.rafael[0].titulo, "Shake de banana com aveia", "modelo foi aplicado");
  const cafe = plano.dias[0].refeicoes.rafael[0];
  assert.equal(cafe.alternativas[0].titulo, "Shake de morango", "alternativa vem do modelo");
  assert.equal(cafe.alternativas[0].hora, "07:00", "alternativa herda o horário");
  assert.equal(cafe.opcoes, "Opção 1 de 2");
  const compras = listaDeCompras(plano, plano.inicio, plano.fim).flatMap((c) => c.itens);
  assert.ok(compras.some((i) => i.nome === "Leite zero lactose desnatado" && i.qtd === 700), "iogurte caseiro virou leite + fermento");
});

test("plano com erro é recusado com a lista de problemas", async () => {
  const { call } = setup();
  await call("POST", "/api/login", { password: "senha-forte-teste" });
  const r = await call("POST", "/api/plan", { plano: { formato: "plano-familia/2", pessoas: [{ id: "rafael", nome: "Rafael" }], dias: [{ data: "2026-10-26", refeicoes: { rafael: [{ hora: "25:00", nome: "x" }], zeca: [] } }] } });
  assert.equal(r.status, 422);
  assert.ok(r.body.erros.some((e) => /hora inválida/.test(e)));
  assert.ok(r.body.erros.some((e) => /pessoa desconhecida/.test(e)));
});

test("agenda inválida é recusada", async () => {
  const { call } = setup();
  await call("POST", "/api/login", { password: "senha-forte-teste" });
  const r = await call("POST", "/api/plan", { plano: { dias: [] } });
  assert.equal(r.status, 422);
});

test("ponte com a Cesta: lista de compras do período, só o que vai para o carrinho", async () => {
  const { call, env } = setup();
  const fs = await import("node:fs");
  const { normalizarPlano, listaDeCompras } = await import("../public/js/plan.js");
  const bruto = fs.readFileSync(new URL("../docs/exemplo-plano.json", import.meta.url), "utf8");
  assert.deepEqual((await ponteCompras(env, "2026-10-26", "2026-10-27")).itens, [], "sem plano publicado: lista vazia");
  await call("POST", "/api/login", { password: "senha-forte-teste" });
  assert.equal((await call("POST", "/api/plan", { plano: bruto })).status, 200);
  const r = await ponteCompras(env, "2026-10-20", "2026-10-31");
  assert.equal(r.semPlano, 10, "o exemplo cobre só 26 e 27/10");
  assert.equal(r.planos.length, 1);
  const { plano } = normalizarPlano(bruto);
  const esperado = listaDeCompras(plano, plano.inicio, plano.fim).flatMap((c) => c.itens.map((i) => [c.categoria, i.nome, i.qtd, i.unid]));
  assert.deepEqual(r.itens.map((i) => [i.categoria, i.nome, i.qtd, i.unid]), esperado);
  assert.deepEqual(Object.keys(r.itens[0]).sort(), ["categoria", "nome", "qtd", "unid"], "nada de refeições, peso ou saúde");
  // só um dia: menos que o período todo
  const um = await ponteCompras(env, "2026-10-26", "2026-10-26");
  assert.ok(um.itens.length && um.itens.every((i) => i.qtd == null || i.qtd <= (r.itens.find((x) => x.nome === i.nome && x.unid === i.unid).qtd)));
  assert.equal((await ponteCompras(env, "2026-10-27", "2026-10-26")).erro, "Período inválido");
  assert.equal((await ponteCompras(env, "2026-01-01", "2026-12-31")).ate, "2026-03-03", "no máximo 62 dias");
});

test("bloqueio: sem a sessão de 4h o app pede a digital, mas as ações da notificação seguem", async () => {
  const { call, jar } = setup();
  await call("POST", "/api/login", { password: "senha-forte-teste" });
  assert.ok(jar.has("pf_auth") && jar.has("pf_sess"));
  assert.equal((await call("GET", "/api/meta")).status, 200);
  jar.delete("pf_sess"); // passaram as horas sem uso
  const s = await call("GET", "/api/session");
  assert.equal(s.status, 200);
  assert.equal(s.body.locked, true);
  assert.equal((await call("GET", "/api/meta")).status, 423);
  assert.equal((await call("GET", "/api/log?since=0")).status, 423, "ler o registro exige desbloqueio");
  assert.equal((await call("POST", "/api/log", { ops: [{ kind: "eaten", day: "2026-10-26", person: "rafael", k: "x", v: "1" }] })).status, 200, "Comi da notificação");
  assert.equal((await call("DELETE", "/api/devices/aparelho-qualquer")).status, 423);
  // senha destrava de novo
  await call("POST", "/api/login", { password: "senha-forte-teste" });
  assert.equal((await call("GET", "/api/meta")).status, 200);
});

test("escrita vinda de outro site é recusada", async () => {
  const { call } = setup();
  await call("POST", "/api/login", { password: "senha-forte-teste" });
  const r = await call("POST", "/api/log", { ops: [] }, { origin: "https://site-estranho.example" });
  assert.equal(r.status, 403);
});

test("digital (passkey): cadastra, confere a assinatura e destrava", async () => {
  const { call, jar } = setup();
  await call("POST", "/api/login", { password: "senha-forte-teste" });
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
  const id = crypto.randomBytes(32).toString("base64url");
  const pub = publicKey.export({ type: "spki", format: "der" }).toString("base64url");
  assert.equal((await call("POST", "/api/passkey", { id, pub, alg: -7, device: "aparelho-rafael", name: "S25" })).status, 200);

  jar.delete("pf_sess");
  const assinar = async ({ origin = "https://app.test", flags = 0x05 } = {}) => {
    const { body } = await call("GET", "/api/passkey/desafio");
    const cd = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge: body.challenge, origin }));
    const auth = Buffer.concat([crypto.createHash("sha256").update("app.test").digest(), Buffer.from([flags, 0, 0, 0, 1])]);
    const sig = crypto.sign("sha256", Buffer.concat([auth, crypto.createHash("sha256").update(cd).digest()]), privateKey); // DER, como o celular
    return { id, clientDataJSON: cd.toString("base64url"), authenticatorData: auth.toString("base64url"), signature: sig.toString("base64url") };
  };
  assert.equal((await call("POST", "/api/passkey/verificar", await assinar({ origin: "https://outro.test" }))).status, 401, "origem errada");
  assert.equal((await call("POST", "/api/passkey/verificar", await assinar({ flags: 0x01 }))).status, 401, "sem digital (UV)");
  assert.equal((await call("GET", "/api/meta")).status, 423);
  assert.equal((await call("POST", "/api/passkey/verificar", await assinar())).status, 200);
  assert.equal((await call("GET", "/api/meta")).status, 200, "destravou");

  // sair do celular apaga a digital dele
  await call("PUT", "/api/devices/aparelho-rafael", { name: "S25" });
  await call("DELETE", "/api/devices/aparelho-rafael");
  jar.delete("pf_sess");
  assert.equal((await call("POST", "/api/passkey/verificar", await assinar())).status, 404);
});

test("conector do Claude (MCP): contexto, rascunho em partes, validar e publicar", async () => {
  const { call, env } = setup();
  await call("POST", "/api/login", { password: "senha-forte-teste" });
  const { body } = await call("GET", "/api/mcp");
  const caminho = new URL(body.url).pathname;
  assert.match(caminho, /^\/mcp\/[\w-]{20,}$/);
  const ctx = { waitUntil() {} };
  const rpc = async (method, params, id = 1, path = caminho) => {
    const res = await worker.fetch(new Request("https://app.test" + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id, method, params }) }), env, ctx);
    return res.status === 200 ? res.json() : { status: res.status };
  };
  const tool = async (name, args = {}) => {
    const r = await rpc("tools/call", { name, arguments: args });
    return { erro: r.result.isError, dado: (() => { try { return JSON.parse(r.result.content[0].text); } catch (e) { return r.result.content[0].text; } })() };
  };

  assert.equal((await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t" } }, 1, "/mcp/token-errado-0000000000000")).status, 404);
  const init = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "claude" } });
  assert.equal(init.result.serverInfo.name, "mesa");
  const notif = await worker.fetch(new Request("https://app.test" + caminho, { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) }), env, ctx);
  assert.equal(notif.status, 202);
  const nomes = (await rpc("tools/list", {})).result.tools.map((t) => t.name);
  assert.deepEqual(nomes, ["contexto_da_familia", "plano_atual", "formato_do_plano", "iniciar_rascunho", "adicionar_dias", "publicar_rascunho", "gravar_analise", "ideias_do_app", "responder_ideia"]);

  // um feedback e um peso aparecem no contexto
  const hoje = localDate(Date.now(), TZ);
  await call("POST", "/api/log", { ops: [{ kind: "feedback", day: hoje, person: "rafael", k: "dia", v: JSON.stringify({ energia: 4, nota: "bem" }) }, { kind: "weight", day: hoje, person: "rafael", v: "83.5" }] });
  const c = (await tool("contexto_da_familia", { detalhes: ["tudo"] })).dado;
  assert.equal(c.feedbackDiario[0].energia, 4);
  assert.deepEqual(c.pesos.rafael, [[hoje, 83.5]]);

  // rascunho em duas partes a partir do exemplo da documentação
  const fs = await import("node:fs");
  const ex = JSON.parse(fs.readFileSync(new URL("../docs/exemplo-plano.json", import.meta.url), "utf8"));
  const { dias, ...cab } = ex;
  assert.equal((await tool("publicar_rascunho", { so_validar: true })).erro, true, "sem rascunho ainda");
  await tool("iniciar_rascunho", { cabecalho: cab });
  let r = (await tool("adicionar_dias", { dias: [dias[0]] })).dado;
  assert.deepEqual(r.faltam, [dias[1].data]);
  assert.deepEqual(r.erros, []);
  r = (await tool("adicionar_dias", { dias: [{ data: dias[1].data, refeicoes: { rafael: [{ hora: "99:00", nome: "x" }] } }] })).dado;
  assert.ok(r.erros.some((e) => /hora inválida/.test(e)), "erro do dia aparece na hora");
  await tool("adicionar_dias", { dias: [dias[1]] }); // corrige substituindo pela data
  const v = await tool("publicar_rascunho", { so_validar: true });
  assert.equal(v.erro, false);
  assert.equal(v.dado.valido, true);
  assert.equal((await call("GET", "/api/meta")).body.history.length, 0, "validar não publica");
  const pub = await tool("publicar_rascunho", { so_validar: false });
  assert.equal(pub.dado.publicado, true);
  const meta = (await call("GET", "/api/meta")).body;
  assert.equal(meta.history[0].title, ex.titulo);
  assert.equal(meta.history[0].by, "Claude");
  assert.equal(await env.DB.prepare("SELECT v FROM chaves WHERE k = 'rascunho'").first(), null, "rascunho apagado depois de publicar");

  // corrigir só um dia: o rascunho começa igual ao plano em vigor e o resto não muda
  assert.equal((await tool("iniciar_rascunho", { cabecalho: {}, do_plano_atual: true })).dado.diasNoRascunho, dias.length);
  assert.equal((await tool("iniciar_rascunho", { cabecalho: { do_plano_atual: true } })).dado.diasNoRascunho, dias.length, "aceito também dentro do cabecalho");
  const mudado = structuredClone(dias[0]);
  mudado.refeicoes.theo[0].titulo = "Título corrigido";
  assert.deepEqual((await tool("adicionar_dias", { dias: [mudado] })).dado, { diasNoRascunho: dias.length, faltam: [], erros: [] });
  assert.equal((await tool("publicar_rascunho", { so_validar: false })).dado.publicado, true);
  assert.deepEqual((await tool("plano_atual")).dado, { ...ex, dias: [mudado, ...dias.slice(1)] });

  // plano que aprende: item tirado 3 vezes seguidas volta como aviso ao validar
  const nomeItem = ex.dias[0].refeicoes.rafael.find((m) => m.itens)?.itens[0][0], pid0 = "rafael", d0 = localDate(Date.now(), TZ);
  const p3 = [1, 2, 3].map((n) => ({ data: addDays(d0, -n), refeicoes: { rafael: [{ hora: "13:00", nome: "Almoço", titulo: "Prato", kcal: 500, proteina: 30, itens: [[nomeItem, 100, "g"], ["Arroz", 50, "g"]] }] } }));
  await call("POST", "/api/plan", { plano: { formato: "plano-familia/2", titulo: "T", pessoas: [{ id: pid0, nome: "Rafael", metas: { kcal: 500 } }], dias: p3 } });
  await call("POST", "/api/log", { ops: p3.flatMap((d) => [{ kind: "eaten", day: d.data, person: pid0, k: "1300-almoco", v: "1" }, { kind: "partial", day: d.data, person: pid0, k: "1300-almoco", v: JSON.stringify({ fora: [nomeItem] }) }]) });
  await tool("iniciar_rascunho", { cabecalho: { ...cab, dias } });
  const aprende = (await tool("publicar_rascunho", { so_validar: true })).dado;
  assert.ok(aprende.avisos.some((x) => x.includes(`Rafael tirou "${nomeItem}" em 3 de 3 refeições`)), JSON.stringify(aprende.avisos));

  // trocar o endereço invalida o anterior
  await call("POST", "/api/mcp");
  assert.equal((await rpc("ping", {})).status, 404);
});

test("planos com rodízio (\"Opção X de 3\" sem alternativas) ganham as outras opções dos dias vizinhos", async () => {
  const { normalizarPlano } = await import("../public/js/plan.js");
  const cafe = (titulo, n) => ({ hora: "07:00", nome: "Café da manhã", titulo, opcoes: `Opção ${n} de 3`, kcal: 500, proteina: 40, itens: [[titulo, 1, "un"]] });
  const dias = [["2026-11-01", "Banana", 1], ["2026-11-02", "Morango", 2], ["2026-11-03", "Iogurte", 3], ["2026-11-04", "Banana", 1]]
    .map(([data, t, n]) => ({ data, refeicoes: { rafael: [cafe(t, n)] } }));
  const { plano, erros } = normalizarPlano({ formato: "plano-familia/2", pessoas: [{ id: "rafael", nome: "Rafael", metas: { kcal: 500 } }], dias });
  assert.deepEqual(erros, []);
  const m = plano.dias[3].refeicoes.rafael[0];
  assert.equal(m.numero, 1);
  assert.deepEqual(m.alternativas.map((a) => [a.numero, a.titulo]), [[2, "Morango"], [3, "Iogurte"]]);
  assert.equal(m.alternativas[0].id, undefined, "a alternativa não leva o id do outro dia");
});

test("opções repetidas aparecem uma vez só (Leite da noite do Theo igual nas 3 opções)", async () => {
  const { normalizarPlano } = await import("../public/js/plan.js");
  const r = (titulo, n, item = titulo) => ({ hora: "19:45", nome: "Leite da noite", titulo, opcoes: `Opção ${n} de 3`, kcal: 150, proteina: 5, itens: [[item, 1, "un"]] });
  const dias = [[r("Mamadeira", 1), r("Pão", 1)], [r("Mamadeira", 2), r("Pão", 2)], [r("Mamadeira", 3), r("Fruta", 3)]]
    .map(([a, b], i) => ({ data: `2026-11-0${i + 1}`, refeicoes: { theo: [a, { ...b, hora: "15:30", nome: "Lanche" }] } }));
  const { plano, erros } = normalizarPlano({ formato: "plano-familia/2", pessoas: [{ id: "theo", nome: "Theo", metas: { kcal: 1300 } }], dias });
  assert.deepEqual(erros, []);
  const ms = plano.dias[2].refeicoes.theo, leite = ms.find((m) => m.nome === "Leite da noite"), lanche = ms.find((m) => m.nome === "Lanche");
  assert.equal(leite.alternativas, undefined, "três opções iguais viram nenhuma");
  assert.equal(leite.opcoes, "");
  assert.deepEqual([lanche.numero, ...lanche.alternativas.map((a) => [a.numero, a.titulo])], [2, [1, "Pão"]], "Pão 1 e 2 iguais: sobram 2, numeradas 1 e 2");
  assert.equal(lanche.opcoes, "Opção 2 de 2");
});

test("plano sem carbo/gordura: a Mesa estima pelos ingredientes; o valor do plano vale mais", async () => {
  const { normalizarPlano } = await import("../public/js/plan.js");
  const m = (extra) => ({ hora: "07:00", nome: "Café da manhã", kcal: 400, proteina: 30, itens: [["Arroz", 100, "g"], ["Azeite", 10, "ml"], ["Sonho de Valsa", 2, "un"], ["Coisa que não existe", 50, "g"]], ...extra });
  const { plano } = normalizarPlano({ formato: "plano-familia/2", pessoas: [{ id: "rafael", nome: "Rafael", metas: { kcal: 2000 } }],
    dias: [{ data: "2026-12-01", refeicoes: { rafael: [m({}), m({ hora: "12:00", nome: "Almoço", carbo: 50, gordura: 7 })] } }] });
  const [cafe, almoco] = plano.dias[0].refeicoes.rafael;
  assert.deepEqual([cafe.carbo, cafe.gordura], [78 + 24, Math.round(0.5 + 9.2 + 13)], "arroz 100 g + azeite 10 ml + 2 bombons");
  assert.deepEqual([almoco.carbo, almoco.gordura], [50, 7]);
});

test("destaque do dia: o teste FODMAP só aparece para quem está testando", async () => {
  const { destaqueDe } = await import("../public/js/plan.js");
  assert.equal(destaqueDe("Teste FODMAP · GOS 3/3", false), "");
  assert.equal(destaqueDe("Feriado · Finados · Teste FODMAP · frutose 1/3", false), "Feriado · Finados");
  assert.equal(destaqueDe("Feriado · Finados · Teste FODMAP · frutose 1/3", true), "Feriado · Finados · Teste FODMAP · frutose 1/3");
  assert.equal(destaqueDe("Noite do hambúrguer", false), "Noite do hambúrguer");
});

test("comer só parte: estimativa fecha com o total da refeição e respeita kcal por item", async () => {
  const { normalizarPlano, estimarItens, consumido } = await import("../public/js/plan.js");
  const fs = await import("node:fs");
  const { plano } = normalizarPlano(fs.readFileSync(new URL("../docs/exemplo-plano.json", import.meta.url), "utf8"));
  const almoco = plano.dias[0].refeicoes.rafael.find((m) => m.nome === "Almoço");
  const est = estimarItens(almoco);
  assert.equal(Math.round(est.reduce((s, x) => s + x.kcal, 0)), almoco.kcal, "soma das partes = refeição");
  assert.equal(est.find((_, i) => almoco.itens[i].nome === "Arroz").kcal, 288, "kcal do plano por item é usada como veio");
  const semArroz = consumido(almoco, ["Arroz"]);
  assert.equal(Math.round(semArroz.kcal), almoco.kcal - 288);
  assert.ok(semArroz.proteina < almoco.proteina && semArroz.proteina > almoco.proteina - 10, "arroz tira pouca proteína");
  assert.equal(consumido(almoco, almoco.itens.map((i) => i.nome), 600).kcal, 600, "outra coisa substitui a refeição");
  assert.equal(consumido(almoco).kcal, almoco.kcal, "sem nada de fora, é a refeição inteira");
});

test("dois celulares gravando ao mesmo tempo não se apagam; aparelhos e digitais do KV passam para o D1", async () => {
  const { env, call } = setup();
  env.KV.m.set("devices", JSON.stringify({ "ap-antigo": { id: "ap-antigo", name: "Antigo", persons: ["rafael"], sub: null } }));
  await call("POST", "/api/login", { password: "senha-forte-teste" });
  await Promise.all([1, 2, 3, 4].map((n) => call("PUT", `/api/devices/aparelho-${n}`, { name: `Celular ${n}`, persons: ["rafael"] })));
  assert.deepEqual((await call("GET", "/api/devices")).body.map((d) => d.name).sort(), ["Antigo", "Celular 1", "Celular 2", "Celular 3", "Celular 4"]);
  await call("DELETE", "/api/devices/ap-antigo");
  assert.equal((await call("GET", "/api/devices/ap-antigo")).status, 404, "apagado não volta do KV");
});

test("água: envio repetido com o mesmo id soma uma vez só", async () => {
  const { call } = setup();
  await call("POST", "/api/login", { password: "senha-forte-teste" });
  const op = { kind: "water", day: "2026-12-20", person: "rafael", k: "", add: 250 };
  for (const id of ["a1", "a1", "a2"]) await call("POST", "/api/log", { ops: [{ ...op, id }] });
  await call("POST", "/api/log", { ops: [op] }); // botão do aviso, sem id
  assert.equal((await call("GET", "/api/log?since=0")).body.rows[0].v, "750");
});

test("senha: muitas tentativas são recusadas antes de conferir", async () => {
  const { env, call } = setup();
  let n = 0;
  env.LOGIN = { limit: async () => ({ success: ++n <= 2 }) };
  assert.equal((await call("POST", "/api/login", { password: "x" })).status, 401);
  assert.equal((await call("POST", "/api/login", { password: "y" })).status, 401);
  assert.equal((await call("POST", "/api/login", { password: "senha-forte-teste" })).status, 429);
});

test("cron: um erro na água não derruba o lembrete da refeição; plano repetido não avisa de novo", async () => {
  const { env, call, cron, flush } = setup();
  await call("POST", "/api/login", { password: "senha-forte-teste" });
  const hoje = localDate(Date.now(), TZ), fone = fakePhone("rafael"), plano = planoPara(hoje);
  await call("PUT", "/api/devices/ap-rafael", { name: "b", persons: ["rafael"], viewPerson: "rafael", sub: fone.sub, lead: 0, proativo: false });
  const push = interceptPush();
  const um = (await call("POST", "/api/plan", { plano })).body, dois = (await call("POST", "/api/plan", { plano })).body;
  await flush();
  assert.equal(dois.id, um.id);
  assert.equal(dois.notified, 0);
  assert.equal((await call("GET", "/api/meta")).body.history.length, 1);
  push.sent.length = 0;
  await env.DB.prepare(`INSERT INTO chaves (k, v) VALUES ('agua-cfg:rafael', '{estragado')`).run();
  const erro = console.error; console.error = () => {};
  const hora = plano.dias[0].refeicoes.rafael[0].hora;
  await cron(localToEpoch(hoje, hora, TZ));
  console.error = erro; push.restore();
  assert.equal(push.sent.length, 1);
  assert.equal(fone.decrypt(push.sent[0].body).kind, "meal");
});

test("Mesa proativa: regras das perguntas", async () => {
  const { perguntasDoMomento } = await import("../src/proativo.js");
  const base = { dow: 3, hoje: "2026-11-11", pid: "rafael", nome: "Rafael", refeicoes: [{ t: "07:00", name: "Café", key: "0700-cafe" }, { t: "13:00", name: "Almoço", key: "1300-almoco" }], linhas: [], testes: [], ultimaSumido: null };
  const ids = (f) => perguntasDoMomento({ ...base, ...f }).map((q) => q.id);
  assert.deepEqual(ids({ hm: "21:30" }), ["noite"]);
  const noite = perguntasDoMomento({ ...base, hm: "21:30", linhas: [{ kind: "eaten", day: "2026-11-11", k: "0700-cafe", v: "1" }] })[0];
  assert.deepEqual(noite.payload.respostas[0].ops.map((o) => `${o.kind}:${o.k}`), ["eaten:1300-almoco", "checkin:dia"], "à noite, 'comi o resto do plano' marca só o que falta");
  const tudo = [{ kind: "eaten", day: "2026-11-11", k: "0700-cafe", v: "1" }, { kind: "eaten", day: "2026-11-11", k: "1300-almoco", v: "1" }];
  assert.equal(perguntasDoMomento({ ...base, hm: "21:30", linhas: tudo })[0].payload.respostas[0].titulo, "👍 Foi bem", "tudo marcado: a pergunta de sempre");
  assert.deepEqual(ids({ hm: "21:30", linhas: [{ kind: "feedback", day: "2026-11-11", k: "dia", v: "{}" }] }), [], "já respondeu o dia");
  assert.deepEqual(ids({ hm: "21:30", linhas: [{ kind: "day", day: "2026-11-11", k: "", v: "{}" }] }), [], "já fechou o dia na nova Mesa");
  const dia = perguntasDoMomento({ ...base, hm: "15:30" })[0];
  assert.equal(dia.id, "dia");
  assert.deepEqual(dia.payload.respostas[0].ops.map((o) => o.k), ["0700-cafe", "1300-almoco"], "'comi tudo certo' marca as refeições até agora");
  assert.deepEqual(ids({ hm: "15:30", linhas: [{ kind: "eaten", day: "2026-11-11", k: "0700-cafe", v: "1" }] }), []);
  // "pulei" é resposta: não vira "comi" nem conta como falta
  const pulou = { kind: "skip", day: "2026-11-11", k: "0700-cafe", v: "1" };
  assert.deepEqual(ids({ hm: "15:30", linhas: [pulou] }), []);
  const semCafe = perguntasDoMomento({ ...base, hm: "21:30", linhas: [pulou] })[0].payload;
  assert.match(semCafe.body, /^Falta 1 refeição sem marcar\. Seguiu/);
  assert.deepEqual(semCafe.respostas[0].ops.map((o) => `${o.kind}:${o.k}`), ["eaten:1300-almoco", "checkin:dia"]);
  // as crianças entram na pergunta de quem marca por elas
  const theo = { pid: "theo", nome: "Theo", refeicoes: base.refeicoes, linhas: [pulou] };
  const familia = perguntasDoMomento({ ...base, hm: "21:30", linhas: tudo, dependentes: [theo] })[0].payload;
  assert.match(familia.body, /1 de Theo/);
  assert.deepEqual(familia.respostas[0].ops.map((o) => `${o.person}:${o.kind}:${o.k}`), ["theo:eaten:1300-almoco", "theo:aceite:1300-almoco", "rafael:checkin:dia"]);
  assert.deepEqual(ids({ hm: "21:30", linhas: [{ kind: "day", day: "2026-11-11", k: "", v: "{}" }], dependentes: [{ ...theo, linhas: tudo }] }), []);
  assert.deepEqual(ids({ hm: "10:00", linhas: [{ kind: "symptom", day: "2026-11-10", k: "x", v: JSON.stringify({ texto: "gases", nivel: "leve" }) }] }), ["estomago"]);
  assert.deepEqual(ids({ hm: "10:00", linhas: [{ kind: "symptom", day: "2026-11-10", k: "x", v: JSON.stringify({ texto: "nada", nivel: "nenhum" }) }] }), []);
  const teste = { alimento: "Alho fresco", n: 1, k: "Alho fresco-1", data: "2026-11-10" };
  assert.deepEqual(ids({ hm: "10:30", testes: [teste] }), ["teste"]);
  assert.deepEqual(ids({ hm: "10:30", testes: [teste], linhas: [{ kind: "test", day: "2026-11-10", k: "Alho fresco-1", v: "ok" }] }), [], "24 h já respondida");
  assert.deepEqual(ids({ hm: "19:00" }), ["sumido"]);
  assert.deepEqual(ids({ hm: "19:00", ultimaSumido: "2026-11-10" }), [], "não insiste antes de 3 dias");
  assert.deepEqual(ids({ hm: "20:00", dow: 0 }), ["semana"]);
  assert.deepEqual(ids({ hm: "20:00", dow: 0, linhas: [{ kind: "week", day: "2026-11-11", k: "", v: "{}" }] }), [], "já fechou a semana na nova Mesa");
  assert.deepEqual(ids({ hm: "20:00" }), [], "fechamento só no domingo");
});

test("Mesa proativa no cron: chega ao dono do celular, com botões, e não repete", async () => {
  const { call, cron } = setup();
  await call("POST", "/api/login", { password: "senha-forte-teste" });
  const rafael = fakePhone("rafael");
  const hoje = localDate(Date.now(), TZ);
  await call("PUT", "/api/devices/aparelho-rafael", { name: "S25", persons: ["rafael"], viewPerson: "rafael", sub: rafael.sub });
  await call("POST", "/api/plan", { plano: planoPara(hoje), deviceId: "aparelho-rafael" }); // quem sobe não recebe o aviso de plano novo
  await call("PUT", "/api/agua-cfg/rafael", { ligado: false }); // teste das perguntas; a água tem o seu
  let push = interceptPush();
  await cron(localToEpoch(hoje, "21:30", TZ));
  push.restore();
  assert.equal(push.sent.length, 1);
  const p = rafael.decrypt(push.sent[0].body);
  assert.equal(p.kind, "pergunta");
  assert.match(p.title, /Como foi o dia, Rafael/);
  assert.equal(p.respostas.length, 2);
  push = interceptPush();
  await cron(localToEpoch(hoje, "21:30", TZ));
  push.restore();
  assert.equal(push.sent.length, 0, "a mesma pergunta não volta no mesmo dia");
  // desligar em Ajustes
  await call("PUT", "/api/devices/aparelho-rafael", { proativo: false });
  push = interceptPush();
  await cron(localToEpoch(hoje, "15:30", TZ));
  push.restore();
  assert.equal(push.sent.length, 0);
});

test("refeição já marcada como 'comi' não é avisada (nem depois de adiar)", async () => {
  const { call, cron, env } = setup();
  await call("POST", "/api/login", { password: "senha-forte-teste" });
  const rafael = fakePhone("rafael");
  const hoje = localDate(Date.now(), TZ);
  await call("PUT", "/api/devices/aparelho-rafael", { name: "S25", persons: ["rafael"], lead: 0, sub: rafael.sub, proativo: false });
  await call("PUT", "/api/agua-cfg/rafael", { ligado: false }); // teste das refeições; a água tem o seu
  await call("POST", "/api/plan", { plano: planoPara(hoje), deviceId: "aparelho-rafael" });
  let push = interceptPush();
  await cron(localToEpoch(hoje, "13:00", TZ));
  push.restore();
  const p = rafael.decrypt(push.sent[0].body);
  await call("POST", "/api/snooze", { deviceId: "aparelho-rafael", minutes: 15, payload: p });
  const adiado = (await sonecas(env))[0];
  assert.deepEqual(adiado.payload.eat, p.eat, "o adiado guarda o 'Comi'");
  await call("POST", "/api/log", { ops: [{ kind: "eaten", day: hoje, person: "rafael", k: "1300-almoco", v: "1" }] });
  push = interceptPush();
  await cron(localToEpoch(hoje, "13:00", TZ));
  // o adiado vence em "agora real + 15 min": de madrugada, o cron das 13:00 já o consome — por isso a hora guardada
  await cron(adiado.at + 30000);
  push.restore();
  assert.equal(push.sent.length, 0);
});

test("trocou a opção: o lembrete diz o prato escolhido e a lista da Cesta leva os ingredientes dele", async () => {
  const { call, cron, env } = setup();
  const { ponteCompras } = await import("../src/pontes.js");
  await call("POST", "/api/login", { password: "senha-forte-teste" });
  const rafael = fakePhone("rafael"), hoje = localDate(Date.now(), TZ), plano = planoPara(hoje);
  await call("PUT", "/api/devices/aparelho-rafael", { name: "S25", persons: ["rafael"], lead: 0, sub: rafael.sub, proativo: false });
  await call("PUT", "/api/agua-cfg/rafael", { ligado: false });
  plano.dias[0].refeicoes.rafael[0].alternativas = [{ titulo: "Salmão assado", kcal: 700, proteina: 40, itens: [["Salmão", 150, "g"], ["Batata", 200, "g"]] }];
  assert.equal((await call("POST", "/api/plan", { plano, deviceId: "aparelho-rafael" })).status, 200);
  const nomes = async () => (await ponteCompras(env, hoje, hoje)).itens.map((i) => i.nome).sort();
  assert.deepEqual(await nomes(), ["Arroz", "Peito de frango"]);
  await call("POST", "/api/log", { ops: [{ kind: "swap", day: hoje, person: "rafael", k: "1300-almoco", v: "1" }] });
  assert.deepEqual(await nomes(), ["Batata", "Peito de frango", "Salmão"], "o frango que fica é o da Marina");
  const push = interceptPush();
  await cron(localToEpoch(hoje, "13:00", TZ));
  push.restore();
  const p = rafael.decrypt(push.sent[0].body);
  assert.match(p.body, /Salmão/);
  assert.doesNotMatch(p.body, /[Ff]rango/);
});

test("refeição pulada também não é avisada; contexto do Claude usa o plano que valia em cada dia", async () => {
  const { call, cron, env } = setup();
  await call("POST", "/api/login", { password: "senha-forte-teste" });
  const rafael = fakePhone("rafael"), hoje = localDate(Date.now(), TZ), antes = addDays(hoje, -3);
  await call("PUT", "/api/devices/aparelho-rafael", { name: "S25", persons: ["rafael"], lead: 0, sub: rafael.sub, proativo: false });
  await call("PUT", "/api/agua-cfg/rafael", { ligado: false });
  await call("POST", "/api/plan", { plano: planoPara(antes), deviceId: "aparelho-rafael" });
  await call("POST", "/api/plan", { plano: planoPara(hoje), deviceId: "aparelho-rafael" });
  await call("POST", "/api/log", { ops: [{ kind: "skip", day: hoje, person: "rafael", k: "1300-almoco", v: "1" }, { kind: "eaten", day: antes, person: "rafael", k: "1300-almoco", v: "1" },
    { kind: "cfg", day: "2000-01-01", person: "rafael", k: "intestino", v: "0" }] });
  const push = interceptPush();
  await cron(localToEpoch(hoje, "13:00", TZ));
  push.restore();
  assert.equal(push.sent.length, 0);
  assert.equal((await call("GET", "/api/log?since=0")).body.rows.filter((r) => r.kind === "cfg").length, 1, "o ajuste do intestino sincroniza");
  const { body } = await call("GET", "/api/mcp");
  const r = await worker.fetch(new Request(body.url, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "contexto_da_familia", arguments: { dias: 10 } } }) }), env, { waitUntil() {} });
  const c = JSON.parse((await r.json()).result.content[0].text);
  assert.equal(c.adesao.rafael.refeicoesPlanejadas, 2, "o dia do plano anterior conta");
  assert.equal(c.adesao.rafael.marcadasComoFeitas, 1);
});

test("comida sem caloria conhecida é listada, não vira zero", async () => {
  const { semValor } = await import("../public/js/comida.js");
  const { readFileSync } = await import("node:fs");
  const itens = JSON.parse(readFileSync(new URL("../public/v3/data/alimentos.json", import.meta.url))).itens.map(([nome, porcao, kcal, proteina, carbo, gordura, grupo]) => ({ nome, porcao, kcal, proteina, carbo, gordura, grupo }));
  assert.deepEqual(semValor("¾× Popcorn Xyz Qwerty + 1½× Pizza calabresa", itens), ["Popcorn Xyz Qwerty"]);
  assert.deepEqual(semValor("Prato, normal", itens), [], "o Estimar já tem valor");
  assert.deepEqual(itens.filter((x) => semValor(`2× ${x.nome}`, itens).length), [], "nada da própria tabela aparece como sem valor");
});

test("busca no plano e meta de água", async () => {
  const { normalizarPlano, buscarNoPlano, metaAgua } = await import("../public/js/plan.js");
  const fs = await import("node:fs");
  const { plano } = normalizarPlano(fs.readFileSync(new URL("../docs/exemplo-plano.json", import.meta.url), "utf8"));
  const rs = buscarNoPlano(plano, "ARROZ");
  assert.ok(rs.length > 0 && rs.every((r) => r.achou.some((n) => /arroz/i.test(n))));
  assert.deepEqual(buscarNoPlano(plano, "a"), [], "termo curto não busca");
  assert.equal(metaAgua(plano, "rafael"), 3000, "a do plano vale");
  assert.equal(metaAgua(plano, "marina", 60), 2000, "35 ml/kg");
  assert.equal(metaAgua(plano, "marina", 30), 1500, "mínimo de 1,5 L");
  assert.equal(metaAgua({ pessoas: [{ id: "x", metas: {} }] }, "x"), 2000, "sem peso, 2 L");
});

test("comida × sintoma, resultado dos testes e pergunta no dia da dose", async () => {
  const { normalizarPlano, comidaXSintoma, veredito, historicoTestes, comidoNoDia } = await import("../public/js/plan.js");
  const ref = (feijao) => ({ hora: "13:00", nome: "Almoço", kcal: 500, itens: [["Arroz", 80, "g"], ...(feijao ? [["Feijão carioca", 60, "g"]] : [["Batata", 100, "g"]])] });
  const datas = Array.from({ length: 8 }, (_, i) => `2026-11-0${i + 1}`);
  const { plano } = normalizarPlano({ formato: "plano-familia/2", pessoas: [{ id: "rafael", nome: "Rafael", metas: { kcal: 500 } }],
    dias: datas.map((data, i) => ({ data, refeicoes: { rafael: [ref(i % 2 === 0)] } })) });
  const id = plano.dias[0].refeicoes.rafael[0].id;
  const get = (k, d, mid) => (k === "eaten" && mid === id ? "1" : null);
  assert.deepEqual(comidoNoDia(plano, datas[0], "rafael", (k, mid) => get(k, datas[0], mid)), ["Arroz", "Feijão carioca"]);
  // sintoma nos dias com feijão (1, 3, 5) e num sem (2, de manhã → conta para o dia 1)
  const sintomas = [["2026-11-01", "leve"], ["2026-11-03", "moderado"], ["2026-11-05", "forte"], ["2026-11-08", "leve"]].map(([day, nivel]) => ({ day, nivel, hora: "20:00" }));
  const r = comidaXSintoma(plano, "rafael", get, sintomas, "2026-11-08", datas);
  assert.equal(r[0].alimento, "Feijão carioca");
  assert.deepEqual([r[0].dias, r[0].comSintoma, r[0].semEle, r[0].semEleComSintoma], [4, 3, 4, 1]);
  assert.ok(!r.some((x) => x.alimento === "Arroz"), "comido todo dia não diferencia");
  assert.deepEqual(comidaXSintoma(plano, "rafael", get, [], "2026-11-08", datas), [], "sem sintoma, sem padrão");
  assert.deepEqual(comidaXSintoma(plano, "rafael", get, sintomas, "2026-11-08", []), [], "dia em que ninguém perguntou não vale como dia sem sintoma");

  assert.equal(veredito(["ok", "ok", "ok"], 3), "passou");
  assert.equal(veredito(["ok", "leve", "ok"], 3), "leve");
  assert.equal(veredito(["ok", "forte"], 3), "nao");
  assert.equal(veredito(["ok"], 3), "andamento");
  const h = historicoTestes([{ k: "Alho fresco-1", day: "2026-10-02", v: "ok" }, { k: "Alho fresco-2", day: "2026-10-04", v: "ok" }, { k: "Lactose-1", day: "2026-11-02", v: "forte" }]);
  assert.deepEqual(h.map((t) => [t.alimento, t.veredito]), [["Lactose", "nao"], ["Alho fresco", "passou"]]);

  const { perguntasDoMomento } = await import("../src/proativo.js");
  const q = perguntasDoMomento({ hm: "10:00", dow: 3, hoje: "2026-11-11", pid: "rafael", nome: "Rafael", refeicoes: [], linhas: [], testes: [], ultimaSumido: null,
    testesHoje: [{ alimento: "Alho", n: 2, quantidade: "1 dente", refeicao: "Almoço" }] });
  assert.equal(q[0].id, "dose");
  assert.match(q[0].payload.body, /Dose 2 · 1 dente, no almoço/);
});

test("compras seguem as trocas e o preparo em lote soma a semana", async () => {
  const { normalizarPlano, listaDeCompras, quantidadesDoLote } = await import("../public/js/plan.js");
  const cafe = { hora: "07:00", nome: "Café", kcal: 300, itens: [["Morango", 100, "g"]], alternativas: [{ titulo: "Kiwi", kcal: 300, itens: [["Kiwi", 2, "un"]] }] };
  const almoco = { hora: "12:00", nome: "Almoço", kcal: 600, itens: [["Arroz", 80, "g"], ["Peito de frango", 120, "g"], ["Azeite", 5, "ml"]] };
  const { plano } = normalizarPlano({ formato: "plano-familia/2", pessoas: [{ id: "rafael", nome: "Rafael", metas: { kcal: 900 } }],
    conversoes: { Arroz: 2.5 }, lotes: [{ titulo: "Domingo", passos: ["Cozinhe o arroz da semana por 20 min.", "Asse frango a mais."] }],
    dias: ["2026-11-01", "2026-11-02"].map((data) => ({ data, refeicoes: { rafael: [cafe, almoco] } })) });
  const nomes = (cats) => cats.flatMap((c) => c.itens.map((i) => `${i.nome} ${i.qtd}`)).sort();
  assert.ok(nomes(listaDeCompras(plano, "2026-11-01", "2026-11-02")).includes("Morango 200"));
  const cafeId = plano.dias[0].refeicoes.rafael[0].id;
  const trocou = (d, p, id) => (d === "2026-11-02" && id === cafeId ? 1 : 0);
  const l = nomes(listaDeCompras(plano, "2026-11-01", "2026-11-02", "", trocou));
  assert.ok(l.includes("Morango 100") && l.includes("Kiwi 2"), "o dia trocado compra kiwi no lugar do morango");
  const q = quantidadesDoLote(plano, plano.lotes[0], "2026-11-01", "2026-11-02");
  assert.deepEqual(q.map((x) => [x.nome, x.qtd]), [["Arroz", 160], ["Peito de frango", 240]]);
  assert.equal(q[0].pronto, "≈400g pronto");
});

test("planos no D1 (o antigo do KV continua abrindo) e voltar a um plano anterior", async () => {
  const { call, env } = setup();
  await call("POST", "/api/login", { password: "senha-forte-teste" });
  const hoje = localDate(Date.now(), TZ);
  // plano gravado do jeito antigo (só no KV)
  env.KV.m.set("meta", JSON.stringify({ history: [{ id: "antigo-1", kind: "v2", title: "Antigo", from: hoje, to: hoje }] }));
  env.KV.m.set("plan:antigo-1", JSON.stringify(planoPara(hoje)));
  assert.equal((await call("GET", "/api/meta")).body.history[0].id, "antigo-1");
  assert.equal((await call("GET", "/api/plan/antigo-1")).body.titulo, "Plano Teste");
  const novo = { ...planoPara(hoje), titulo: "Novo" };
  const up = await call("POST", "/api/plan", { plano: novo });
  assert.equal(env.KV.m.has(`plan:${up.body.id}`), false, "plano novo vai para o D1");
  assert.equal((await call("GET", `/api/plan/${up.body.id}`)).body.titulo, "Novo");
  assert.deepEqual((await call("GET", "/api/meta")).body.history.map((h) => h.title), ["Novo", "Antigo"]);
  const volta = await call("POST", "/api/plan/antigo-1/voltar", {});
  assert.equal(volta.status, 200);
  const h = (await call("GET", "/api/meta")).body.history;
  assert.equal(h[0].title, "Plano Teste", "o anterior volta como o mais novo");
  assert.equal((await call("POST", "/api/plan/nao-existe/voltar", {})).status, 404);

  // alguém ligou "Eu atualizo o plano": só esse celular troca
  await call("PUT", "/api/devices/celular-dono", { name: "Celular do dono", uploader: true });
  await call("PUT", "/api/devices/celular-outro", { name: "Outro" });
  const antigo = (await call("GET", "/api/meta")).body.history.at(-1).id;
  for (const [m, rota, corpo] of [["POST", "/api/plan", { plano: novo }], ["POST", `/api/plan/${antigo}/voltar`, {}], ["DELETE", `/api/plan/${antigo}`, {}]]) {
    const r = await call(m, rota, { ...corpo, deviceId: "celular-outro" });
    assert.equal(r.status, 403, `${m} ${rota}`);
    assert.match(r.body.error, /Celular do dono/);
  }
  assert.deepEqual((await call("GET", "/api/meta")).body.quemAtualiza, [{ id: "celular-dono", name: "Celular do dono" }]);
  assert.equal((await call("DELETE", `/api/plan/${antigo}`, { deviceId: "celular-dono" })).status, 200);
});

test("agenda de treino do Pulse: tipo do dia e horário do pré/pós-treino", async () => {
  const { lerAgendaPulse, tipoPeloPulse, horaPeloPulse } = await import("../public/js/plan.js");
  const a = lerAgendaPulse("1|18:00|Upper A");
  assert.deepEqual(a, { treino: true, hora: "18:00", nome: "Upper A" });
  assert.equal(tipoPeloPulse("D", a), "T", "treino no Pulse em dia de descanso do plano");
  assert.equal(tipoPeloPulse("X", a), "X", "outros tipos de treino ficam");
  assert.equal(tipoPeloPulse("T", lerAgendaPulse("0")), "D");
  assert.equal(tipoPeloPulse("T", null), "T", "sem Pulse, vale o plano");
  assert.equal(horaPeloPulse({ nome: "Pré-treino" }, "18:00"), "17:00");
  assert.equal(horaPeloPulse({ nome: "Lanche", titulo: "Shake pós-treino" }, "23:30"), "00:45");
  assert.equal(horaPeloPulse({ nome: "Almoço" }, "18:00"), null);
  const { env } = setup();
  await ponteGravar(env, [{ kind: "pulse", person: "rafael", day: "2026-11-12", v: "1|18:00|Upper A" }, { kind: "pizza", person: "rafael", day: "2026-11-12", v: "1" }]);
  const { results } = await env.DB.prepare(`SELECT kind, v FROM log WHERE person = 'rafael'`).all();
  assert.deepEqual(results.map((r) => [r.kind, r.v]), [["pulse", "1|18:00|Upper A"]]);
});

test("custo da dieta com os preços da Cesta", async () => {
  const { env, call } = setup();
  await call("POST", "/api/login", { password: "senha-forte-teste" });
  const { ponteGuardarPrecos } = await import("../src/pontes.js");
  const r = await ponteGuardarPrecos(env, [
    { nome: "Peito de frango", unid: "g", preco: 0.032 }, // R$ 32/kg
    { nome: "Arroz", unid: "g", preco: 0.006 },
    { nome: "x", unid: "litro", preco: 1 }, // unidade inválida
    { nome: "Ovo", unid: "un", preco: -1 }, // preço inválido
  ]);
  assert.equal(r.gravados, 2);
  const meta = (await call("GET", "/api/meta")).body;
  assert.equal(meta.precosCesta.precos["peito-de-frango|g"], 0.032);
  const { custoDaLista, listaDeCompras } = await import("../public/js/plan.js");
  const hoje = localDate(Date.now(), TZ);
  const { normalizarPlano } = await import("../public/js/plan.js");
  const { plano } = normalizarPlano(planoPara(hoje));
  const c = custoDaLista(listaDeCompras(plano, hoje, hoje), meta.precosCesta.precos);
  // frango 100 + 80 g × 0,032 + arroz 80 g × 0,006
  assert.deepEqual(c, { total: 6.24, comPreco: 2, itens: 2 });
});

test("água: esperado, atraso e quando avisar (sem virar ruído)", async () => {
  const { acordado, esperadoAgora, avisoDeAgua, cfgAgua } = await import("../src/agua.js");
  const cfg = cfgAgua(null);
  assert.deepEqual(cfg, { ligado: true, acorda: "07:00", dorme: "22:00" }, "padrão 7–22, ligado");
  assert.deepEqual(cfgAgua({ ligado: false, acorda: "25:00", dorme: "06:00" }), { ligado: false, acorda: "07:00", dorme: "22:00" }, "hora inválida cai no padrão");
  assert.deepEqual(cfgAgua({ acorda: "08:00", dorme: "08:00" }), { ligado: true, acorda: "07:00", dorme: "22:00" }, "janela vazia cai no padrão");
  const coruja = cfgAgua({ acorda: "08:00", dorme: "00:30" });
  assert.equal(coruja.dorme, "00:30", "dormir depois da meia-noite vale");
  assert.equal(esperadoAgora(3200, coruja, "16:00"), 1600, "a meta vai até a meia-noite");
  assert.deepEqual([acordado(coruja, "23:30"), acordado(coruja, "00:10"), acordado(coruja, "07:59")], [true, false, false], "depois da meia-noite é a conta do dia novo: não avisa");
  assert.equal(esperadoAgora(3000, cfg, "13:00"), 1200);
  assert.equal(esperadoAgora(3000, cfg, "06:00"), 0);
  assert.equal(esperadoAgora(3000, cfg, "23:00"), 3000);
  const T = Date.UTC(2026, 10, 19, 16, 0); // só a diferença entre horários importa
  const base = { hm: "13:00", agora: T, metaMl: 3000, cfg, ultimoAviso: null, ultimoRegistro: null };
  const leve = avisoDeAgua({ ...base, bebido: 900 });
  assert.equal(leve.nivel, "leve");
  assert.match(leve.title, /Hora de um copo/);
  const forte = avisoDeAgua({ ...base, bebido: 400 });
  assert.equal(forte.nivel, "forte");
  assert.match(forte.title, /800 ml atrás/);
  assert.equal(avisoDeAgua({ ...base, bebido: 1000 }), null, "atraso < 250");
  assert.equal(avisoDeAgua({ ...base, hm: "21:59", bebido: 3000 }), null, "meta batida");
  assert.equal(avisoDeAgua({ ...base, hm: "06:30", bebido: 0 }), null, "antes de acordar");
  assert.equal(avisoDeAgua({ ...base, hm: "22:10", bebido: 0 }), null, "depois de dormir");
  assert.equal(avisoDeAgua({ ...base, bebido: 400, ultimoRegistro: T - 5 * 60e3 }), null, "acabou de beber");
  assert.equal(avisoDeAgua({ ...base, bebido: 900, ultimoAviso: { at: T - 239 * 60e3 } }), null, "um a cada 4 h");
  assert.ok(avisoDeAgua({ ...base, bebido: 900, ultimoAviso: { at: T - 241 * 60e3 } }), "depois de 4 h");
  assert.equal(avisoDeAgua({ ...base, bebido: 0, cfg: { ...cfg, ligado: false } }), null, "desligado");
});

test("água no cron: avisa com +250/+500 que somam, respeita o intervalo, a criança e o desligado", async () => {
  const { call, cron, flush } = setup();
  await call("POST", "/api/login", { password: "senha-forte-teste" });
  // amanhã: o copo é gravado com a hora real, que tem de ser antes dos horários simulados (senão falha rodando depois das 16h50)
  const hoje = addDays(localDate(Date.now(), TZ), 1);
  const plano = planoPara(hoje);
  plano.pessoas.push({ id: "theo", nome: "Theo", metas: { kcal: 400, proteina: 20 } });
  plano.dias[0].refeicoes.theo = [{ hora: "13:00", nome: "Almoço", kcal: 300, itens: [["Arroz", 30, "g"]] }];
  const fones = {};
  for (const pid of ["rafael", "marina", "theo"]) {
    fones[pid] = fakePhone(pid);
    await call("PUT", `/api/devices/ap-${pid}`, { name: pid, persons: [pid], viewPerson: pid, sub: fones[pid].sub, meals: false, proativo: false });
  }
  await call("POST", "/api/plan", { plano });
  const avisoPlano = interceptPush(); await flush(); avisoPlano.restore(); // o "plano novo" não entra na conta da água
  assert.equal((await call("PUT", "/api/agua-cfg/marina", { ligado: false })).status, 200);
  assert.deepEqual((await call("GET", "/api/agua-cfg/rafael")).body, { ligado: true, acorda: "07:00", dorme: "22:00" });
  await call("PUT", "/api/agua-cfg/marina", { acorda: "06:30" });
  assert.deepEqual((await call("PUT", "/api/agua-cfg/marina", { ligado: false })).body, { ligado: false, acorda: "06:30", dorme: "22:00" }, "desligar mantém os horários");

  const enviar = async (hm) => { const push = interceptPush(); await cron(localToEpoch(hoje, hm, TZ)); push.restore(); return push.sent; };
  let sent = await enviar("13:00");
  assert.equal(sent.length, 1, "só o Rafael: a Marina desligou e o Theo é criança");
  const p = fones.rafael.decrypt(sent[0].body);
  assert.match(p.title, /ml atrás/);
  assert.deepEqual(p.respostas.map((r) => r.ops[0].add), [250, 500]);
  assert.equal(p.respostas[0].ops[0].kind, "water");
  assert.equal((await enviar("13:46")).length, 0, "nada antes de 4 h");

  // os botões somam no servidor (não sobrescrevem um copo anotado no app)
  await call("POST", "/api/log", { ops: [{ kind: "water", day: hoje, person: "rafael", k: "", v: "500" }] });
  await call("POST", "/api/log", { ops: [p.respostas[0].ops[0]] });
  await call("POST", "/api/log", { ops: [p.respostas[0].ops[0]] });
  const linha = (await call("GET", "/api/log?since=0")).body.rows.find((r) => r.kind === "water" && r.person === "rafael");
  assert.equal(linha.v, "1000");
  assert.equal((await enviar("14:40")).length, 0, "com 1 L às 14:40 não está atrasado");
  assert.equal((await enviar("17:01")).length, 1, "4 h depois e atrasado: avisa de novo");
  assert.equal((await enviar("21:02")).length, 1, "terceiro do dia");
  assert.equal((await enviar("21:59")).length, 0, "teto de 3 por dia");
});

test("aviso ignorado 7 vezes seguidas para por uma semana e volta quando a pessoa responde", async () => {
  const { insistir } = await import("../src/proativo.js");
  let r = { e: null }, enviados = 0;
  for (let i = 1; i <= 8; i++) { r = insistir(r.e, false, i, "2026-12-10"); enviados += r.envia; }
  assert.equal(enviados, 7);
  assert.equal(r.e.ate, "2026-12-17");
  assert.equal(insistir(r.e, false, 9, "2026-12-16").envia, false, "ainda em pausa");
  assert.deepEqual(insistir(r.e, true, 9, "2026-12-11"), { envia: true, e: { at: 9, n: 0 } }, "respondeu: volta antes");
  const volta = insistir(r.e, false, 9, "2026-12-17");
  assert.deepEqual(volta, { envia: true, e: { at: 9, n: 1 } }, "a pausa acabou: conta de novo");

  // no cron, com o banco: 3 avisos por dia sem nenhum registro
  const { call, cron, flush } = setup();
  await call("POST", "/api/login", { password: "senha-forte-teste" });
  const hoje = localDate(Date.now(), TZ), fone = fakePhone("rafael");
  await call("PUT", "/api/devices/ap-rafael", { name: "b", persons: ["rafael"], viewPerson: "rafael", sub: fone.sub, meals: false, proativo: false });
  await call("POST", "/api/plan", { plano: planoPara(hoje) });
  const fora = interceptPush(); await flush(); fora.restore();
  const dia = async (n) => { const p = interceptPush(); for (const hm of ["10:00", "14:01", "18:02", "21:55"]) await cron(localToEpoch(addDays(hoje, n), hm, TZ)); p.restore(); return p.sent.length; };
  assert.deepEqual([await dia(0), await dia(1), await dia(2), await dia(3)], [3, 3, 1, 0]);
  assert.equal((await call("GET", "/api/agua-cfg/rafael")).body.pausado, addDays(hoje, 9));
});

test("água: agenda guardada antes da Fase 3 (sem 'agua') usa a meta do plano depois do primeiro cron", async () => {
  const { call, cron, flush, env } = setup();
  await call("POST", "/api/login", { password: "senha-forte-teste" });
  const hoje = localDate(Date.now(), TZ);
  const plano = planoPara(hoje);
  plano.pessoas[0].metas.agua = 1500;
  const fone = fakePhone("rafael");
  await call("PUT", "/api/devices/ap-rafael", { name: "b", persons: ["rafael"], viewPerson: "rafael", sub: fone.sub, meals: false, proativo: false });
  await call("POST", "/api/plan", { plano });
  const fora = interceptPush(); await flush(); fora.restore();
  // como estava no KV antes desta versão: sem o campo da água
  const sched = JSON.parse(env.KV.m.get("sched")); delete sched.agua; env.KV.m.set("sched", JSON.stringify(sched));
  for (const k of [...env.KV.m.keys()].filter((k) => k.startsWith("sched:"))) { const s = JSON.parse(env.KV.m.get(k)); delete s.agua; env.KV.m.set(k, JSON.stringify(s)); }
  await call("POST", "/api/log", { ops: [{ kind: "water", day: hoje, person: "rafael", k: "", v: "500" }] });
  const push = interceptPush();
  await cron(localToEpoch(hoje, "13:00", TZ) + 11 * 60e3); // 13:11: meta 1500 → esperado ~640, atraso ~140 → nada (com 2 L seriam ~360 → aviso)
  push.restore();
  assert.equal(push.sent.length, 0);
  assert.equal(JSON.parse(env.KV.m.get("sched")).agua.rafael.meta, 1500, "a agenda foi refeita com a água");
});

test("outra coisa: a proteína estimada entra no consumido", async () => {
  const { consumido } = await import("../public/js/plan.js");
  const m = { kcal: 600, proteina: 40, itens: [{ nome: "Arroz", qtd: 100, unid: "g" }, { nome: "Frango", qtd: 120, unid: "g" }] };
  const c = consumido(m, ["Arroz", "Frango"], 500, 25);
  assert.equal(c.kcal, 500);
  assert.equal(c.proteina, 25);
  assert.equal(consumido(m, ["Arroz", "Frango"], 500).proteina, 0, "sem proteína informada, conta 0 como antes");
  // carbo e gordura do que foi anotado à mão entram nos anéis (antes a refeição trocada zerava os dois)
  const comMacro = { ...m, carbo: 60, gordura: 10 };
  assert.deepEqual([consumido(comMacro, ["Arroz", "Frango"], 504, 25, 40, 27).carbo, consumido(comMacro, ["Arroz", "Frango"], 504, 25, 40, 27).gordura], [40, 27]);
  assert.equal(consumido(m, ["Arroz", "Frango"], 500).carbo, null, "sem carbo no plano nem na anotação: continua sem número");
});

test("tratamento: validação, dia X de N, doses do dia e sintomas (novo e antigo)", async () => {
  const { cfgTratamento, diaDoTratamento, dosesDoDia, lerSintoma, alertasRecentes } = await import("../public/js/tratamento.js");
  assert.equal(cfgTratamento(null), null);
  assert.equal(cfgTratamento({ nome: "", inicio: "2026-11-01" }), null, "sem nome não vale");
  const t = cfgTratamento({ nome: "Berberina + alicina", inicio: "2026-11-01", doses: [
    { id: "b1", nome: "Berberina", quando: "almoco" }, { id: "b2", nome: "Berberina", quando: "jantar" }, { id: "a1", nome: "Alicina", quando: "07:30" },
    ...Array.from({ length: 20 }, (_, i) => ({ id: `x${i}`, nome: "x".repeat(200), quando: "cafe" })),
  ] });
  assert.equal(t.dias, 28, "duração padrão: 4 semanas");
  assert.equal(t.doses.length, 8, "no máximo 8 doses");
  assert.ok(t.doses.every((d) => d.nome.length <= 40));
  assert.equal(cfgTratamento({ nome: "x", inicio: "2026-13-45" }), null, "data inválida");
  assert.equal(cfgTratamento({ nome: "x", inicio: "2026-11-01", doses: [{ id: "a", nome: "y", quando: "25:00" }] }).doses.length, 0, "horário inválido sai");
  assert.deepEqual(diaDoTratamento(t, "2026-11-12"), { n: 12, total: 28, ultimos: false, acabou: false, antes: false });
  assert.equal(diaDoTratamento(t, "2026-11-26").ultimos, true, "dia 26 de 28: últimos 3 dias");
  assert.equal(diaDoTratamento(t, "2026-11-29").acabou, true);
  assert.equal(diaDoTratamento(t, "2026-10-31").antes, true);
  const refs = [{ id: "r-cafe", nome: "Café da manhã", hora: "07:00" }, { id: "r-alm", nome: "Almoço", hora: "12:30" }];
  const t3 = cfgTratamento({ nome: "B", inicio: "2026-11-01", doses: t.doses.slice(0, 3) });
  const ds = dosesDoDia(t3, "2026-11-12", refs);
  assert.deepEqual(ds.map((d) => [d.id, d.refeicao, d.hora]), [["a1", null, "07:30"], ["b1", "r-alm", "12:30"], ["b2", null, "23:59"]], "por hora; jantar sem refeição vai para o fim do dia");
  assert.deepEqual(dosesDoDia(t, "2026-12-30", refs), [], "fora do período: nenhuma dose");
  const velho = lerSintoma(JSON.stringify({ texto: "Gases depois do almoço", nivel: "moderado", hora: "14:00" }));
  assert.equal(velho.intensidade, "media");
  assert.match(velho.rotulo, /Gases depois do almoço/);
  const novo = lerSintoma(JSON.stringify({ tipo: "sangue", intensidade: "forte", hora: "09:00" }));
  assert.equal(novo.alerta, true);
  const linhas = [{ kind: "symptom", day: "2026-11-10", v: JSON.stringify({ tipo: "febre", intensidade: "media" }) }, { kind: "symptom", day: "2026-10-01", v: JSON.stringify({ tipo: "febre" }) }, { kind: "symptom", day: "2026-11-11", v: JSON.stringify({ tipo: "gases" }) }];
  assert.deepEqual(alertasRecentes(linhas, "2026-11-12").map((a) => a.dia), ["2026-11-10"], "só sinais de alerta dos últimos 14 dias");
});

test("tratamento: rotas validadas, 'Tomei' no lembrete da refeição e o Claude vê doses e efeitos", async () => {
  const { call, cron, flush, env } = setup();
  await call("POST", "/api/login", { password: "senha-forte-teste" });
  const hoje = localDate(Date.now(), TZ);
  const fone = fakePhone("rafael");
  await call("PUT", "/api/devices/ap-rafael", { name: "b", persons: ["rafael"], viewPerson: "rafael", sub: fone.sub, lead: 0, proativo: false });
  await call("PUT", "/api/agua-cfg/rafael", { ligado: false });
  await call("POST", "/api/plan", { plano: planoPara(hoje) });
  const fora = interceptPush(); await flush(); fora.restore();
  const r = await call("PUT", "/api/tratamento/rafael", { nome: "Berberina + alicina", inicio: hoje, doses: [{ id: "b1", nome: "Berberina", quando: "almoco" }] });
  assert.equal(r.status, 200);
  assert.equal(r.body.dias, 28);
  assert.equal((await call("PUT", "/api/tratamento/marina", { nome: "" })).status, 400, "cadastro inválido é recusado");
  assert.equal((await call("GET", "/api/tratamento/marina")).body, null);
  const push = interceptPush();
  await cron(localToEpoch(hoje, "13:00", TZ));
  push.restore();
  assert.equal(push.sent.length, 1);
  const p = fone.decrypt(push.sent[0].body);
  assert.match(p.body, /Berberina/);
  assert.deepEqual(p.doses, [{ kind: "dose", day: hoje, person: "rafael", k: "b1", v: "1" }]);
  assert.ok(p.eat, "o 'Comi' continua");
  await call("POST", "/api/log", { ops: [p.doses[0], { kind: "sideeffect", day: hoje, person: "rafael", k: "e1", v: JSON.stringify({ texto: "enjoo leve" }) }] });
  const { body } = await call("GET", "/api/mcp");
  const res = await worker.fetch(new Request("https://app.test" + new URL(body.url).pathname, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "contexto_da_familia", arguments: { detalhes: ["tudo"] } } }) }), env, { waitUntil() {} });
  const c = JSON.parse((await res.json()).result.content[0].text);
  assert.equal(c.tratamentos.rafael.nome, "Berberina + alicina");
  assert.deepEqual(c.dosesTomadas.map((d) => d.dose), ["b1"]);
  assert.equal(c.efeitosColaterais[0].texto, "enjoo leve");
});

test("diário: fechamento do dia validado, média de sintomas por semana, piora por 3 semanas e o pedido ao Claude", async () => {
  const { lerDia, sintomaDoFechamento, notaSintomasDia, mediasPorSemana, piorouTresSemanas, segundaDe, pedidoDeAnalise, linkClaude, periodosDeAnalise } = await import("../public/js/diario.js");
  const ps = Object.fromEntries(periodosDeAnalise("2026-12-07").map((x) => [x.id, [x.de, x.ate]]));
  assert.deepEqual(ps, { semana: ["2026-12-07", "2026-12-13"], "semana-passada": ["2026-11-30", "2026-12-06"], mes: ["2026-12-01", "2026-12-31"], "mes-passado": ["2026-11-01", "2026-11-30"] });
  assert.deepEqual(periodosDeAnalise("2026-03-15").slice(2).map((x) => [x.de, x.ate, x.oque]),
    [["2026-03-01", "2026-03-31", "o mês de março"], ["2026-02-01", "2026-02-28", "o mês de fevereiro"]], "fevereiro e virada de mês");
  assert.equal(periodosDeAnalise("2027-01-04")[3].de, "2026-12-01", "mês passado atravessa o ano");
  assert.match(pedidoDeAnalise({ nome: "Marina", ...periodosDeAnalise("2026-12-07")[3] }), /^Analise o mês de novembro de Marina .*no próximo mês/);
  assert.deepEqual(lerDia(JSON.stringify({ humor: 9, fome: "bem", texto: "x".repeat(500), sintomas: { gases: 2, inchaco: 7, zzz: 1 }, bristol: 4, energia: 6 })),
    { humor: null, fome: "bem", texto: "x".repeat(280), sintomas: { gases: 2, inchaco: 3 }, bristol: 4, energia: null, perguntou: true }, "valores fora da faixa saem ou são cortados");
  assert.equal(lerDia({ humor: "bem" }).perguntou, false, "sem Bristol nem sintoma: ninguém perguntou");
  assert.equal(lerDia({ humor: "bem", perguntou: true }).perguntou, true);
  assert.deepEqual(mediasPorSemana([{ data: "2026-11-03", fechamento: lerDia({ humor: "bem" }) }]), [], "dia em que não se perguntou não vira nota zero");
  assert.deepEqual(sintomaDoFechamento("2026-11-03", JSON.stringify({ sintomas: { gases: 1, dor: 3 } })), { day: "2026-11-03", nivel: "forte" });
  assert.equal(sintomaDoFechamento("2026-11-03", JSON.stringify({ sintomas: {} })), null);
  assert.equal(notaSintomasDia({ sintomas: { gases: 2, inchaco: 1 } }), 3);
  assert.equal(segundaDe("2026-11-19"), "2026-11-16", "quinta → segunda da mesma semana");
  assert.equal(segundaDe("2026-11-22"), "2026-11-16", "domingo fecha a semana");
  const dias = [["2026-11-03", 1], ["2026-11-04", 1], ["2026-11-10", 2], ["2026-11-17", 3], ["2026-11-18", 5], ["2026-11-24", 6]]
    .map(([data, n]) => ({ data, fechamento: { sintomas: { gases: n } } }));
  const ms = mediasPorSemana(dias);
  assert.deepEqual(ms.map((s) => [s.semana, s.media]), [["2026-11-02", 1], ["2026-11-09", 2], ["2026-11-16", 4], ["2026-11-23", 6]]);
  assert.equal(piorouTresSemanas(ms.slice(0, 3), "2026-12-01"), false, "2 subidas não bastam (regra completa no teste da revisão)");
  const pedido = pedidoDeAnalise({ nome: "Rafael", de: "2026-11-16", ate: "2026-11-22" });
  assert.match(pedido, /contexto_da_familia com de="2026-11-16" e ate="2026-11-22"/);
  assert.match(pedido, /^Analise a semana de Rafael/);
  assert.match(pedido, /gravar_analise/);
  const fam = pedidoDeAnalise({ nome: "família", pessoa: "familia", de: "2026-11-16", ate: "2026-11-22" });
  assert.match(fam, /^Analise a semana da família inteira/);
  assert.match(fam, /gravar_analise e pessoa="familia"/, "o pedido diz ao Claude onde gravar");
  assert.match(pedidoDeAnalise({ nome: "Marina", pessoa: "marina", de: "2026-11-16", ate: "2026-11-22" }), /pessoa="marina"/);
  assert.ok(linkClaude(pedido).startsWith("https://claude.ai/new?q="));
  assert.ok(decodeURIComponent(linkClaude(pedido).split("q=")[1]).includes("Rafael"));
});

test("ideias e feedbacks: o app envia, o Claude lê e responde (validar antes), a família vê a resposta", async () => {
  const { call, env } = setup();
  await call("POST", "/api/login", { password: "senha-forte-teste" });
  assert.equal((await call("POST", "/api/ideias", { texto: "   " })).status, 400, "vazio não entra");
  const i = (await call("POST", "/api/ideias", { tipo: "problema", texto: "O treino não some", pessoa: "marina", aparelho: "S24 FE" })).body;
  await call("POST", "/api/ideias", { tipo: "qualquer", texto: "Modo escuro mais forte" });
  const lista = (await call("GET", "/api/ideias")).body;
  assert.deepEqual(lista.map((x) => [x.tipo, x.status]), [["ideia", "nova"], ["problema", "nova"]], "mais nova primeiro; tipo desconhecido vira ideia");
  const { body } = await call("GET", "/api/mcp");
  const caminho = new URL(body.url).pathname;
  const tool = async (name, args = {}) => {
    const res = await worker.fetch(new Request("https://app.test" + caminho, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) }), env, { waitUntil() {} });
    const r = (await res.json()).result;
    return { erro: !!r.isError, dado: (() => { try { return JSON.parse(r.content[0].text); } catch (e) { return r.content[0].text; } })() };
  };
  assert.equal((await tool("ideias_do_app", { so_abertas: true })).dado.length, 2);
  const v = await tool("responder_ideia", { id: i.id, status: "feita", resposta: "Corrigido na 3.0.4", so_validar: true });
  assert.equal(v.dado.valido, true);
  assert.equal((await call("GET", "/api/ideias")).body[1].status, "nova", "validar não grava");
  await tool("responder_ideia", { id: i.id, status: "feita", resposta: "Corrigido na 3.0.4", so_validar: false });
  const depois = (await call("GET", "/api/ideias")).body.find((x) => x.id === i.id);
  assert.deepEqual([depois.status, depois.resposta, depois.pessoa], ["feita", "Corrigido na 3.0.4", "marina"]);
  assert.equal((await tool("ideias_do_app", { so_abertas: true })).dado.length, 1, "a feita sai das abertas");
  assert.equal((await tool("responder_ideia", { id: "nao-existe", status: "vista", so_validar: true })).erro, true);
});

test("diário no servidor: fechamentos no contexto, gravar_analise (validar antes) e análises lidas no app", async () => {
  const { call, env } = setup();
  await call("POST", "/api/login", { password: "senha-forte-teste" });
  const hoje = localDate(Date.now(), TZ);
  await call("POST", "/api/plan", { plano: planoPara(hoje) });
  await call("POST", "/api/log", { ops: [
    { kind: "day", day: hoje, person: "rafael", k: "", v: JSON.stringify({ humor: "bem", energia: 4, bristol: 4, sintomas: { gases: 1 } }) },
    { kind: "week", day: hoje, person: "rafael", k: "", v: JSON.stringify({ texto: "semana boa" }) },
  ] });
  const { body } = await call("GET", "/api/mcp");
  const caminho = new URL(body.url).pathname;
  const tool = async (name, args = {}) => {
    const res = await worker.fetch(new Request("https://app.test" + caminho, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) }), env, { waitUntil() {} });
    const r = (await res.json()).result;
    return { erro: !!r.isError, dado: (() => { try { return JSON.parse(r.content[0].text); } catch (e) { return r.content[0].text; } })() };
  };
  // com plano no ar e peso anotado (o caso real da família), a tendência entra no contexto
  await call("POST", "/api/log", { ops: [{ kind: "weight", day: hoje, person: "rafael", v: "83.5" }] });
  const c = (await tool("contexto_da_familia", { detalhes: ["tudo"] })).dado;
  assert.deepEqual(c.tendenciaDePeso, { rafael: { mediaDe7Dias: 83.5, kgPorSemana: null } });
  assert.equal(c.fechamentosDoDia[0].energia, 4);
  assert.equal(c.fechamentosDaSemana[0].texto, "semana boa");

  // período fechado (semana passada, mês passado): só os dias dele, e a adesão pelo plano que valia naquela época
  const antes = addDays(hoje, -40);
  assert.equal((await call("POST", "/api/plan", { plano: { ...planoPara(antes), titulo: "Plano Antigo" } })).status, 200);
  await call("POST", "/api/plan", { plano: planoPara(hoje) }); // o atual volta a ser o mais novo
  await call("POST", "/api/log", { ops: [{ kind: "eaten", day: antes, person: "rafael", k: "1300-almoco", v: "1" },
    { kind: "day", day: antes, person: "rafael", k: "", v: JSON.stringify({ humor: "mal" }) }] });
  const velho = (await tool("contexto_da_familia", { de: antes, ate: antes, detalhes: ["tudo"] })).dado;
  assert.deepEqual(velho.periodoAnalisado, { de: antes, ate: antes });
  assert.deepEqual(velho.fechamentosDoDia.map((f) => f.dia), [antes], "o dia de hoje fica fora do período");
  assert.deepEqual(velho.adesao.rafael, { refeicoesPlanejadas: 1, marcadasComoFeitas: 1, percentual: 100, diasDoPlano: 1, diasComRegistro: 1,
    planejadasNosDiasComRegistro: 1, feitasNosDiasComRegistro: 1, percentualNosDiasComRegistro: 100, marcadasDepoisDoDia: 1, marcadasEmLote: 0 },
    "adesão pelo plano antigo; marcada 40 dias depois conta como de memória");
  assert.equal(velho.adesao.marina.percentual, 0);
  assert.equal(velho.adesao.marina.diasComRegistro, 0, "a Marina não anotou nada: dia sem registro, não dieta furada");
  assert.equal(velho.adesao.marina.percentualNosDiasComRegistro, null);
  assert.match(velho.comoLerAdesao, /percentualNosDiasComRegistro/);
  // 3 marcações em 2 minutos = lote (o "comi o resto" das 21h30 ou a trava)
  await call("POST", "/api/log", { ops: ["0730-cafe", "1000-lanche", "1600-lanche"].map((k) => ({ kind: "eaten", day: hoje, person: "marina", k, v: "1" })) });
  assert.equal((await tool("contexto_da_familia", { de: hoje, ate: hoje })).dado.adesao.marina.marcadasEmLote, 3);
  assert.equal((await tool("contexto_da_familia", { de: hoje, ate: antes })).erro, true, "de depois de ate é recusado");
  // sem pedir detalhes vem o resumo por dia, e as listas só com o nome e a quantidade
  await call("POST", "/api/log", { ops: [{ kind: "symptom", day: antes, person: "rafael", k: "1", v: JSON.stringify({ tipo: "gases", intensidade: "forte", hora: "10:00" }) }] });
  const leve = (await tool("contexto_da_familia", { de: antes, ate: antes })).dado;
  assert.equal(leve.fechamentosDoDia, undefined);
  assert.deepEqual([leve.detalhesDisponiveis.fechamentosDoDia, leve.detalhesDisponiveis.diarioDeSintomas], [1, 1]);
  assert.deepEqual(leve.resumoPorDia.rafael, [{ dia: antes, refeicoes: "1 comidas, 1 marcadas de 1", kcal: 700, proteina: 40, humor: "mal", sintomasAnotados: ["Gases (forte)"] }]);
  assert.equal(leve.resumoPorDia.marina, undefined, "sem registro, sem linha");
  assert.deepEqual(leve.mediaDeConsumo.marina, { kcalPorDia: 0, proteinaPorDia: 0, refeicoesMarcadas: "0%", dias: 1, diasComCaloriaFaltando: 0 });
  assert.equal(leve.mediaDeConsumo.rafael.refeicoesMarcadas, "100%");
  assert.equal((await tool("contexto_da_familia", { detalhes: ["fechamentosDoDia"], de: antes, ate: antes })).dado.fechamentosDoDia.length, 1);
  assert.equal((await tool("contexto_da_familia", { detalhes: ["xpto"] })).erro, true);
  const a = { pessoa: "rafael", titulo: "Semana de 16/11", texto: "Água melhorou; gases caíram nos dias sem feijão." };
  const v = await tool("gravar_analise", { ...a, so_validar: true });
  assert.equal(v.erro, false);
  assert.deepEqual((await call("GET", "/api/analises/rafael")).body, [], "validar não grava");
  assert.equal((await tool("gravar_analise", { ...a, pessoa: "zeca", so_validar: false })).erro, true, "pessoa fora do plano é recusada");
  // análise individual gravada: aviso no celular de quem abre nela (a da família não avisa)
  const foneL = fakePhone("marina");
  await call("PUT", "/api/devices/ap-marina", { name: "l", persons: ["marina"], viewPerson: "marina", sub: foneL.sub, meals: false, proativo: false });
  const push = interceptPush();
  const gL = (await tool("gravar_analise", { ...a, pessoa: "marina", so_validar: false })).dado;
  await new Promise((r) => setTimeout(r, 50));
  push.restore();
  assert.deepEqual([gL.celularesAvisados, push.sent.length], [1, 1]);
  assert.match(foneL.decrypt(push.sent[0].body).title, /análise/);
  // a da família: uma só, lida por pessoa (quem leu não recebe de novo; os outros ainda sim)
  const gF = await tool("gravar_analise", { ...a, pessoa: "familia", titulo: "Família · semana", so_validar: false });
  assert.deepEqual([gF.erro, gF.dado.celularesAvisados], [false, 0], "a da família não manda aviso");
  const fam = (await call("GET", "/api/analises/familia")).body;
  assert.deepEqual(fam.map((x) => [x.titulo, x.lida, x.lidaPor]), [["Família · semana", false, []]]);
  assert.equal((await call("PUT", `/api/analises/familia/${fam[0].id}/lida?por=rafael`)).status, 200);
  assert.equal((await call("PUT", `/api/analises/familia/${fam[0].id}/lida?por=rafael`)).status, 200);
  assert.deepEqual((await call("GET", "/api/analises/familia")).body[0].lidaPor, ["rafael"], "lida pelo Rafael, ainda nova para a Marina");
  assert.deepEqual((await call("POST", "/api/analises/familia", { titulo: "Colada", texto: "y", por: "marina" })).body.lidaPor, ["marina"]);
  assert.equal((await call("POST", "/api/analises/zeca", { titulo: "x", texto: "y" })).status, 400, "colar só para quem está no plano");
  assert.equal((await tool("gravar_analise", { ...a, so_validar: false })).erro, false);
  const lista = (await call("GET", "/api/analises/rafael")).body;
  assert.equal(lista.length, 1);
  assert.equal(lista[0].lida, false);
  assert.equal((await call("PUT", `/api/analises/rafael/${lista[0].id}/lida`)).status, 200);
  assert.equal((await call("GET", "/api/analises/rafael")).body[0].lida, true);
  // sem conector: a resposta colada no app vira uma análise (já lida, porque a pessoa acabou de ler)
  assert.equal((await call("POST", "/api/analises/rafael", { titulo: "", texto: "" })).status, 400);
  assert.equal((await call("POST", "/api/analises/rafael", { titulo: "Colada", texto: "Resposta do Claude" })).status, 200);
  assert.deepEqual((await call("GET", "/api/analises/rafael")).body.map((x) => [x.titulo, x.lida]), [["Colada", true], ["Semana de 16/11", true]]);
});
test("tratamento (revisão): refeição com tipo explícito recebe a dose, duração limitada a 120 e alerta sem intensidade inventada", async () => {
  const { cfgTratamento, lerSintoma } = await import("../public/js/tratamento.js");
  assert.equal(cfgTratamento({ nome: "x", inicio: "2026-11-01", dias: 150 }).dias, 120, "acima de 120 fica 120 (não volta para 28)");
  const alerta = lerSintoma(JSON.stringify({ tipo: "febre", intensidade: null, hora: "09:00" }));
  assert.equal(alerta.intensidade, null);
  assert.doesNotMatch(alerta.rotulo, /forte/);
  assert.doesNotMatch(lerSintoma(JSON.stringify({ tipo: "sangue", intensidade: "forte" })).rotulo, /forte/, "sinal de alerta não mostra intensidade");

  const { call, cron, flush } = setup();
  await call("POST", "/api/login", { password: "senha-forte-teste" });
  const hoje = localDate(Date.now(), TZ);
  const plano = planoPara(hoje);
  plano.dias[0].refeicoes.rafael[0].nome = "Refeição 2";
  plano.dias[0].refeicoes.rafael[0].tipo = "almoco";
  const fone = fakePhone("rafael");
  await call("PUT", "/api/devices/ap-rafael", { name: "b", persons: ["rafael"], viewPerson: "rafael", sub: fone.sub, lead: 0, proativo: false });
  await call("PUT", "/api/agua-cfg/rafael", { ligado: false });
  await call("POST", "/api/plan", { plano });
  const fora = interceptPush(); await flush(); fora.restore();
  await call("PUT", "/api/tratamento/rafael", { nome: "Berberina", inicio: hoje, doses: [{ id: "b1", nome: "Berberina", quando: "almoco" }] });
  const push = interceptPush();
  await cron(localToEpoch(hoje, "13:00", TZ));
  push.restore();
  assert.deepEqual(fone.decrypt(push.sent[0].body).doses?.map((d) => d.k), ["b1"], "o almoço com tipo explícito leva a dose");
});

test("diário (revisão): piora só com semanas seguidas, completas e alta de verdade; semana a fechar depois da meia-noite", async () => {
  const { mediasPorSemana, piorouTresSemanas, semanaParaFechar } = await import("../public/js/diario.js");
  const semana = (seg, n, dias = 3) => Array.from({ length: dias }, (_, i) => ({ data: new Date(Date.parse(seg + "T12:00:00Z") + i * 864e5).toISOString().slice(0, 10), fechamento: { sintomas: { gases: n } } }));
  const sobe = [...semana("2026-10-26", 1), ...semana("2026-11-02", 2), ...semana("2026-11-09", 3), ...semana("2026-11-16", 5)];
  assert.equal(piorouTresSemanas(mediasPorSemana(sobe), "2026-11-24"), true, "4 semanas seguidas, completas, subindo");
  const comBuraco = [...semana("2026-10-12", 1), ...semana("2026-11-02", 2), ...semana("2026-11-09", 3), ...semana("2026-11-16", 5)];
  assert.equal(piorouTresSemanas(mediasPorSemana(comBuraco), "2026-11-24"), false, "semana faltando no meio não conta como seguidas");
  assert.equal(piorouTresSemanas(mediasPorSemana(sobe), "2026-11-18"), false, "a semana em curso (incompleta) não entra");
  const poucos = [...semana("2026-10-26", 1, 1), ...semana("2026-11-02", 2, 1), ...semana("2026-11-09", 3, 1), ...semana("2026-11-16", 5, 1)];
  assert.equal(piorouTresSemanas(mediasPorSemana(poucos), "2026-11-24"), false, "semana com menos de 3 dias fechados não decide");
  const tico = [0, 0.1, 0.2, 0.4].flatMap((n, i) => semana(["2026-10-26", "2026-11-02", "2026-11-09", "2026-11-16"][i], n * 10).map((d) => ({ ...d, fechamento: { sintomas: { gases: 0 } } })));
  assert.equal(piorouTresSemanas(mediasPorSemana(tico), "2026-11-24"), false, "sem subir pelo menos 1,5 ponto não é piora");
  const aberta = () => false, fechada = () => true;
  assert.deepEqual(semanaParaFechar("2026-11-23", 30, aberta), { de: "2026-11-16", ate: "2026-11-22" }, "segunda 00:30 com a anterior aberta: fecha a anterior");
  assert.deepEqual(semanaParaFechar("2026-11-23", 30, fechada), { de: "2026-11-23", ate: "2026-11-29" }, "anterior já fechada: a semana nova");
  assert.deepEqual(semanaParaFechar("2026-11-23", 13 * 60, aberta), { de: "2026-11-23", ate: "2026-11-29" }, "depois do meio-dia de segunda: a semana nova");
  assert.deepEqual(semanaParaFechar("2026-11-21", 18 * 60, aberta), { de: "2026-11-16", ate: "2026-11-22" }, "sábado: a semana atual, guardada no domingo");
});

test("plano_atual em partes: pequeno vem inteiro; grande vem cabeçalho + datas; dias por período", async () => {
  const fs = await import("node:fs");
  const bruto = fs.readFileSync(new URL("../docs/exemplo-plano.json", import.meta.url), "utf8");
  assert.equal(planoEmPartes(bruto), bruto);
  const p = JSON.parse(bruto);
  const grande = JSON.stringify({ ...p, notas: "x".repeat(70000) });
  const cab = planoEmPartes(grande);
  assert.equal(cab.dias, undefined);
  assert.deepEqual(cab.datas, p.dias.map((d) => d.data));
  const d0 = p.dias[0].data;
  assert.deepEqual(planoEmPartes(grande, { de: d0, ate: d0 }).dias.map((d) => d.data), [d0]);
  assert.equal(planoEmPartes(null), "Nenhum plano publicado ainda.");
});

test("estimarTexto: kcal pelo texto livre (exemplos reais de 'comi outra coisa' sem kcal)", async () => {
  const fs = await import("node:fs");
  const { estimarTexto } = await import("../public/js/comida.js");
  const t = JSON.parse(fs.readFileSync(new URL("../public/v3/data/alimentos.json", import.meta.url), "utf8")).itens
    .map(([nome, porcao, kcal, proteina, carbo, gordura, grupo]) => ({ nome, porcao, kcal, proteina, carbo, gordura, grupo }));
  const e = (x) => estimarTexto(x, t);
  // carbo e gordura também (pedido do Rafael: os macros de um Big Mac, não só as kcal), e os doces novos
  assert.deepEqual((({ kcal, proteina, carbo, gordura }) => ({ kcal, proteina, carbo, gordura }))(e("big mac")), { kcal: 504, proteina: 25, carbo: 40, gordura: 27 });
  assert.deepEqual(e("2 baton e 1 trento").reconhecidos, ["Baton", "Trento"]);
  assert.equal(e("2 baton e 1 trento").gordura, 2 * 5 + 9);
  assert.ok(t.every((x) => x.carbo >= 0 && x.gordura >= 0 && 4 * x.proteina + 4 * x.carbo + 9 * x.gordura <= x.kcal * 1.15 + 3), "macros batem com as kcal");
  assert.deepEqual(e("3 pedaços de pizza hut peperoni").reconhecidos, ["Pizza pepperoni Pizza Hut (pan)"]);
  assert.equal(e("3 pedaços de pizza hut peperoni").kcal, 900, "3 fatias");
  const cafe = e("2 pães 50g com manteiga e requeijão, 250ml de leite desnatado, 40g de toddy e 25g de whey baunilha");
  assert.deepEqual(cafe.reconhecidos, ["Pão francês", "Manteiga", "Requeijão", "Leite desnatado", "Achocolatado em pó (Toddy, Nescau)", "Whey protein"]);
  assert.equal(cafe.kcal, Math.round(2 * 150 + 72 + 80 + 70 * 250 / 200 + 80 * 2 + 120 * 25 / 30), "pão ×2, leite 250/200 ml, toddy 40/20 g, whey 25/30 g");
  assert.deepEqual(e("Bife a parmegiana com arroz").reconhecidos, ["Bife à parmegiana", "Arroz branco"]);
  assert.equal(e("2x coxinha").kcal, 720);
  assert.equal(e("um negócio estranho"), null);
  // marcas que o Rafael pediu (Bauducco, Seven Boys) e sementes
  assert.deepEqual(e("2 bisnaguinha seven boys, wafer bauducco e 1 colher de chia").reconhecidos, ["Bisnaguinha Seven Boys", "Wafer Bauducco", "Chia"]);
  assert.deepEqual(e("panetone").reconhecidos, ["Panetone"], "sem marca continua o genérico");
  // a tabela não repete nome e todo item tem os 7 campos
  const nomes = t.map((x) => x.nome.toLowerCase());
  assert.equal(new Set(nomes).size, nomes.length - 3, "o açaí com granola, o Bis e o Wafer Bauducco aparecem em dois tamanhos");
  assert.ok(t.length >= 300 && t.every((x) => x.porcao && x.grupo && [x.kcal, x.proteina, x.carbo, x.gordura].every(Number.isFinite)));
});

test("cozinhar agora: total e porção de cada um, passos da refeição certa, comidas de festa", async () => {
  const { juntarPorcoes, passosDe } = await import("../public/js/plan.js");
  const it = (nome, qtd, unid, obs = "") => ({ nome, qtd, unid, obs });
  const r = juntarPorcoes([
    { pessoa: "rafael", itens: [it("Arroz", 60, "g"), it("Rabanada", 1, "un", "com ovo"), it("Salada", null, "à vontade")] },
    { pessoa: "theo", itens: [it("Arroz", 30, "g"), it("Pão", 1, "fatia"), it("Pão", 20, "g")] },
  ]);
  assert.deepEqual(r.map((x) => [x.nome, x.qtd, x.unid, x.de.map((d) => d.pessoa).join()]),
    [["Arroz", 90, "g", "rafael,theo"], ["Rabanada", 1, "un", "rafael"], ["Salada", null, "à vontade", "rafael"], ["Pão", 1, "fatia", "theo"], ["Pão", 20, "g", "theo"]], "unidades diferentes não somam");
  assert.equal(r[1].de[0].obs, "com ovo");
  const preparo = ["🔋 Lote: lagarto assado.", "Fatie fino.", "Jantar · Jantar: peito ao limão.", "Sobremesa da noite: mousse.", "🔋 Hoje é dia de preparo"];
  assert.deepEqual(passosDe(preparo, "almoco"), ["🔋 Lote: lagarto assado.", "Fatie fino."]);
  assert.deepEqual(passosDe(preparo, "jantar"), ["Peito ao limão."]);

  const { estimarTexto } = await import("../public/js/comida.js");
  const { readFileSync } = await import("node:fs");
  const t = JSON.parse(readFileSync(new URL("../public/v3/data/alimentos.json", import.meta.url))).itens.map(([nome, porcao, kcal, proteina, carbo, gordura, grupo]) => ({ nome, porcao, kcal, proteina, carbo, gordura, grupo }));
  assert.deepEqual(estimarTexto("2 taças de espumante, tender, chester, salpicão, coca zero, guaraná e coca-cola", t).reconhecidos,
    ["Espumante (champanhe, champagne)", "Tender", "Chester assado", "Salpicão de frango", "Coca-Cola zero", "Guaraná", "Coca-Cola"]);
});

test("lista de compras: gramas de carne viram embalagens da Swift", async () => {
  const { naSwift } = await import("../public/js/swift.js");
  assert.deepEqual(naSwift("Patinho moído", 1320), { texto: "1 pacote de 1 kg + 1 pacote de 500 g", sobra: 180 });
  assert.deepEqual(naSwift("Peito de frango", 1000), { texto: "1 pacote de 1 kg", sobra: 0 });
  assert.deepEqual(naSwift("Maminha", 300), { texto: "1 peça de 800 g", sobra: 500 });
  assert.deepEqual(naSwift("Costelinha suína", 1850), { texto: "2 peças de 1 kg", sobra: 150 });
  assert.equal(naSwift("Presunto", 200), null, "sem embalagem conhecida fica só em gramas");
  assert.equal(naSwift("Picanha", 0), null);
});

test("itens tirados 3 vezes ou mais vão para o contexto; refeição trocada inteira não conta", async () => {
  const { itensTirados } = await import("../src/conector.js");
  const dias = ["01", "02", "03", "04", "05"].map((d) => ({ data: `2026-12-${d}`, refeicoes: { marina: [{ id: "a", itens: [{ nome: "Arroz" }, { nome: "Azeite" }] }] } }));
  const reg = Object.fromEntries(dias.map((d) => [`eaten|${d.data}`, "1"]));
  for (const d of ["01", "02", "03"]) reg[`partial|2026-12-${d}`] = JSON.stringify({ fora: ["Azeite"] });
  reg["partial|2026-12-04"] = JSON.stringify({ fora: ["Arroz", "Azeite"], outra: "Pizza", outraKcal: 600 });
  assert.deepEqual(itensTirados(dias, (k, d) => reg[`${k}|${d}`]), { marina: [{ item: "Azeite", tirou: 3, de: 4 }] });
});

test("tendência do peso: média de 7 dias e kg por semana; com poucas pesagens não inventa", async () => {
  const { tendenciaPeso } = await import("../public/js/plan.js");
  const t = tendenciaPeso([["2026-12-01", 80], ["2026-12-08", 79.5], ["2026-12-15", 79], ["2026-12-20", 79.4], ["2026-12-22", 78.2]]);
  assert.equal(t.media, 78.8, "79,4 e 78,2 (15/12 já ficou a 7 dias)");
  assert.ok(t.porSemana < -0.3 && t.porSemana > -0.7, String(t.porSemana));
  assert.equal(tendenciaPeso([["2026-12-20", 80], ["2026-12-21", 79]]).porSemana, null);
  assert.equal(tendenciaPeso([["2026-12-20", 80], ["2026-12-21", 79], ["2026-12-22", 79]]).porSemana, null, "três dias seguidos não são tendência");
  assert.equal(tendenciaPeso([]), null);
});

test("cópia semanal: às 4h, uma por semana, guarda 12, sem segredos; restaurar devolve o que se perdeu", async () => {
  const { sqlDaCopia } = await import("../scripts/restaurar-copia.mjs");
  const { env, call, cron } = setup();
  await call("POST", "/api/login", { password: "senha-forte-teste" });
  assert.deepEqual((await call("GET", "/api/copia")).body, { ultima: null });
  const op = (day, v) => ({ kind: "weight", day, person: "rafael", k: "", v });
  await call("POST", "/api/log", { ops: [op("2026-12-01", "80 d'água"), op("2026-12-02", "79")] });
  await call("GET", "/api/mcp"); // cria o segredo do conector
  const planoGrande = "🥚'" + "x".repeat(19_998) + "🥚" + "y".repeat(150_000);
  await env.DB.prepare(`INSERT INTO chaves (k, v) VALUES ('plan:p1', ?), ('pk:abc', '{}'), ('meta', ?)`).bind(planoGrande, JSON.stringify({ history: [{ id: "p1" }, { id: "antigo" }] })).run();
  await env.KV.put("plan:antigo", "plano que ficou no KV");
  const copias = () => [...env.KV.m.keys()].filter((k) => k.startsWith("copia:"));
  const as4 = (dia) => localToEpoch(dia, "04:00", TZ);

  await cron(localToEpoch("2026-12-26", "03:59", TZ));
  assert.deepEqual(copias(), [], "só às 4h");
  await cron(as4("2026-12-26")); // sem nenhum celular com notificação, a cópia sai do mesmo jeito
  await cron(as4("2026-12-27"));
  assert.deepEqual(copias(), ["copia:2026-12-26"], "uma por semana");
  const { ultima } = (await call("GET", "/api/copia")).body;
  assert.equal(ultima.dia, "2026-12-26");
  assert.equal(ultima.registros, 2);

  const copia = JSON.parse(env.KV.m.get("copia:2026-12-26"));
  const chaves = copia.chaves.map((c) => c.k);
  assert.ok(chaves.includes("plan:p1") && chaves.includes("plan:antigo") && chaves.includes("meta"));
  assert.ok(!chaves.some((k) => k === "mcp_token" || k.startsWith("pk:")), "sem segredos");
  const baixado = (await call("GET", "/api/copia/baixar")).body;
  assert.deepEqual([baixado.log, baixado.chaves], [copia.log, copia.chaves], "o botão baixa o mesmo conteúdo");

  // estrago: uma linha apagada, outra mudada, plano sumido; e uma anotação mais nova que a cópia
  await env.DB.prepare(`DELETE FROM log WHERE day = '2026-12-01'`).run();
  await call("POST", "/api/log", { ops: [op("2026-12-02", "999"), op("2026-12-28", "78")] });
  await env.DB.prepare(`DELETE FROM chaves WHERE k = 'plan:p1'`).run();
  await env.DB.prepare(`UPDATE chaves SET v = '{"history":[]}' WHERE k = 'meta'`).run();
  const antes = Date.now() + 1000;
  const comandos = sqlDaCopia(copia, antes).trim().split(/;\n/);
  assert.ok(comandos.every((c) => Buffer.byteLength(c) < 100_000), "limite do D1 por comando");
  for (const c of comandos) await env.DB.prepare(c.replace(/;$/, "")).run();
  const { results } = await env.DB.prepare(`SELECT day, v, updated FROM log ORDER BY day`).all();
  assert.deepEqual(results.map((r) => [r.day, r.v]), [["2026-12-01", "80 d'água"], ["2026-12-02", "79"], ["2026-12-28", "78"]]);
  assert.ok(results.slice(0, 2).every((r) => r.updated >= antes), "os celulares puxam o que voltou");
  const v = async (k) => (await env.DB.prepare(`SELECT v FROM chaves WHERE k = ?`).bind(k).first())?.v;
  assert.equal(await v("plan:p1"), planoGrande);
  assert.equal(await v("meta"), '{"history":[]}', "não passa por cima do que existe");
  assert.equal(await v("restaurando"), undefined);
  assert.throws(() => sqlDaCopia({ formato: "outro" }), /não é uma cópia/);

  for (let i = 1; i <= 13; i++) await cron(as4(addDays("2026-12-26", 7 * i)));
  assert.equal(copias().length, 12);
  assert.ok(!copias().includes("copia:2026-12-26") && copias().includes(`copia:${addDays("2026-12-26", 91)}`), "sai a mais velha");
});

test("cópia dos dados: celular bloqueado ou sem senha não baixa", async () => {
  const { call, jar } = setup();
  assert.equal((await call("GET", "/api/copia/baixar")).status, 401);
  await call("POST", "/api/login", { password: "senha-forte-teste" });
  jar.delete("pf_sess");
  assert.equal((await call("GET", "/api/copia/baixar")).status, 423);
});
