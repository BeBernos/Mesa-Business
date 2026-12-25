// Onde a Mesa guarda as coisas: tabelas do D1 (log, chaves, somas), o que ainda mora no KV e os planos.
// Chaves no KV:
//   meta          { history: [{ id, title, from, to, uploadedAt, by, method }] }  (mais novo primeiro)
//   plan:<id>     só os planos antigos (os novos ficam no D1)
//   sched:<id>    agenda extraída daquele plano
//   sched         agenda consolidada (planos mais novos sobrescrevem datas de mais antigos)
//   copia:<dia>   cópia semanal dos dados, as 12 últimas (src/copia.js)
//   vapid         par de chaves do Web Push (gerado sozinho na primeira vez)
// No D1, tabela "chaves": mcp_token (segredo da URL do conector), rascunho (plano que o Claude está montando) e uma linha
// por item, para dois celulares gravarem ao mesmo tempo sem um apagar o outro:
//   dev:<id>      aparelho
//   pk:<credId>   { pub, alg, device, name, created }  — desbloqueio por digital
//   envio:<id>    { ok, falhou, morreu }  — último aviso que saiu e último que falhou, por aparelho
//   soneca:<id>   { at, deviceId, payload }  — aviso adiado

export const getJSON = async (env, key, def) => (await env.KV.get(key, "json")) ?? def;

export const putJSON = (env, key, val) => env.KV.put(key, JSON.stringify(val));

export const tzOf = (env) => env.TZ || "America/Sao_Paulo";

export function cleanStr(s, n) {
  return typeof s === "string" ? s.slice(0, n) : "";
}

const dbReady = new WeakMap(); // por banco: cria a tabela uma vez por instância do Worker

export function db(env) {
  if (!dbReady.has(env.DB)) {
    dbReady.set(env.DB, env.DB.batch([
      env.DB.prepare(`CREATE TABLE IF NOT EXISTS log (kind TEXT NOT NULL, day TEXT NOT NULL, person TEXT NOT NULL DEFAULT '', k TEXT NOT NULL DEFAULT '',
        v TEXT, deleted INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL, by TEXT, PRIMARY KEY (kind, day, person, k))`),
      env.DB.prepare(`CREATE INDEX IF NOT EXISTS log_updated ON log(updated)`),
      // chave → valor com leitura imediata (o KV demora até 1 min para espalhar): rascunho do Claude e chave do conector
      env.DB.prepare(`CREATE TABLE IF NOT EXISTS chaves (k TEXT PRIMARY KEY, v TEXT)`),
      // somas de água já feitas: um envio repetido (a resposta se perdeu no caminho) não soma de novo
      env.DB.prepare(`CREATE TABLE IF NOT EXISTS somas (id TEXT PRIMARY KEY, at INTEGER NOT NULL)`),
    ]).then(() => migrarDoKV(env)).catch((e) => { dbReady.delete(env.DB); throw e; }));
  }
  return dbReady.get(env.DB).then(() => env.DB);
}

// ---------- planos e histórico no D1: leitura imediata depois de publicar (o KV pode atrasar até 1 min entre servidores) ----------
// O que foi gravado antes continua no KV e é lido de lá (sem migração); a próxima gravação já vai para o D1.
// shortcut: plano acima de ~1,9 MB (limite de linha do D1) fica no KV; o maior até hoje tem ~290 KB.
const LIMITE_D1 = 1_900_000;

export async function lerPlanoBruto(env, id) { return (await lerChave(env, `plan:${id}`)) ?? (await env.KV.get(`plan:${id}`)); }

export async function gravarPlanoBruto(env, id, bruto) {
  if (bruto.length < LIMITE_D1) await gravarChave(env, `plan:${id}`, bruto); else await env.KV.put(`plan:${id}`, bruto);
}

export async function apagarPlanoBruto(env, id) { await Promise.all([gravarChave(env, `plan:${id}`, null), env.KV.delete(`plan:${id}`)]); }

export async function lerMeta(env) {
  const v = await lerChave(env, "meta");
  return v ? JSON.parse(v) : getJSON(env, "meta", { history: [] });
}

export const gravarMeta = (env, meta) => gravarChave(env, "meta", JSON.stringify(meta));

export async function lerChave(env, k) {
  const r = await (await db(env)).prepare(`SELECT v FROM chaves WHERE k = ?`).bind(k).first();
  return r ? r.v : null;
}

export async function gravarChave(env, k, v) {
  const d = await db(env);
  if (v == null) await d.prepare(`DELETE FROM chaves WHERE k = ?`).bind(k).run();
  else await d.prepare(`INSERT INTO chaves (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v`).bind(k, v).run();
}

// itens guardados um por linha em "chaves" ("dev:<id>", "pk:<credId>", "soneca:<id>")
export async function lerItem(env, k) { const v = await lerChave(env, k); return v ? JSON.parse(v) : null; }

export const gravarItem = (env, k, item) => gravarChave(env, k, JSON.stringify(item));

/** Todos os itens de um prefixo: { <id sem o prefixo>: item }. */
export async function lerItens(env, prefixo) {
  const { results } = await (await db(env)).prepare(`SELECT k, v FROM chaves WHERE k >= ? AND k < ?`).bind(prefixo, prefixo.slice(0, -1) + String.fromCharCode(prefixo.charCodeAt(prefixo.length - 1) + 1)).all();
  return Object.fromEntries(results.map((r) => [r.k.slice(prefixo.length), JSON.parse(r.v)]));
}

/** Uma vez só: aparelhos e digitais saem do KV (uma lista só, gravada inteira) para uma linha cada no D1. O KV fica como cópia. */
async function migrarDoKV(env) {
  if (await env.DB.prepare(`SELECT 1 FROM chaves WHERE k = 'migrou:kv'`).first()) return;
  const [devices, passkeys] = await Promise.all([getJSON(env, "devices", {}), getJSON(env, "passkeys", {})]);
  const por = (prefixo, itens) => Object.entries(itens).map(([id, x]) => env.DB.prepare(`INSERT INTO chaves (k, v) VALUES (?, ?) ON CONFLICT(k) DO NOTHING`).bind(prefixo + id, JSON.stringify(x)));
  await env.DB.batch([
    ...por("dev:", devices), ...por("pk:", passkeys),
    // marcas de aviso de antes da 3.0.16 (uma linha por pessoa por dia); hoje é uma linha por pessoa
    env.DB.prepare(`DELETE FROM chaves WHERE k LIKE 'pro:%' OR k LIKE 'agua-aviso:%'`),
    env.DB.prepare(`INSERT INTO chaves (k, v) VALUES ('migrou:kv', '1') ON CONFLICT(k) DO NOTHING`),
  ]);
}

// ---------- ideias da família e análises do Claude ----------
/** Id de análise: o tempo + um pedaço aleatório (duas no mesmo milissegundo não colidem). */
export const idAnalise = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/** Ideias e feedbacks do app (mais nova primeiro). */
export async function lerIdeias(env) {
  try { const l = JSON.parse((await lerChave(env, "ideias")) || "[]"); return Array.isArray(l) ? l : []; } catch (e) { return []; }
}

export const STATUS_IDEIA = ["nova", "vista", "feita", "nao_vai"];

/** Análises do Claude gravadas para a pessoa (mais nova primeiro). */
export async function lerAnalises(env, pid) {
  try { const l = JSON.parse((await lerChave(env, `analises:${pid}`)) || "[]"); return Array.isArray(l) ? l : []; } catch (e) { return []; }
}
