// Comunicação com o servidor + registro compartilhado entre os celulares
// (refeições feitas, compras, peso, sintomas, testes). Funciona offline: as
// mudanças ficam numa fila e sobem quando a conexão volta.

const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  // sem espaço (ou guardar bloqueado): a tela avisa em vez de perder em silêncio (app.js ouve "mesa:cheio")
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { globalThis.dispatchEvent?.(new Event("mesa:cheio")); } },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} },
};
export { LS };

export class ApiError extends Error {}

export async function api(path, opts = {}) {
  let r;
  try {
    r = await fetch(path, { credentials: "same-origin", ...opts, headers: { "content-type": "application/json", ...(opts.headers || {}) } });
  } catch (e) {
    const err = new ApiError("Sem conexão");
    err.offline = true;
    throw err;
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const err = new ApiError(j.error || `Erro ${r.status}`);
    err.status = r.status;
    err.auth = r.status === 401;
    err.locked = r.status === 423; // passou o tempo sem uso: pede a digital/senha
    err.data = j;
    throw err;
  }
  return j;
}

const key = (kind, day, person = "", k = "") => `${kind}|${day}|${person}|${k}`;

const DIAS_NO_CELULAR = 120, SEMPRE = new Set(["cfg", "weight", "test", "water"]); // água: a meta em degraus refaz a conta desde o começo
/** O celular guarda ~120 dias (o servidor guarda tudo). Sai também o que foi apagado há mais de uma semana; a fila fica. */
export function velhos(rows, pending, agora) {
  const corte = new Date(agora - DIAS_NO_CELULAR * 864e5).toISOString().slice(0, 10), fila = new Set(pending.map((p) => key(p.kind, p.day, p.person, p.k)));
  const dia = (r) => /\d{4}-\d{2}(-\d{2})?/.exec(r.day)?.[0] || ""; // compras guardam por período: "mes-2026-12", "tudo-2026-12-21"
  return [...rows].filter(([k, r]) => !fila.has(k) && (r.deleted ? r.updated < agora - 7 * 864e5 : !SEMPRE.has(r.kind) && dia(r) < corte)).map(([k]) => k);
}

export const log = {
  rows: new Map(Object.entries(LS.get("app_log_rows", {}))),
  pending: LS.get("app_log_pending", []),
  since: LS.get("app_log_since", 0),
  device: "",
  falhou: false, // último envio não passou (sem internet)
  listeners: new Set(),

  get(kind, day, person = "", k = "") {
    const r = this.rows.get(key(kind, day, person, k));
    return r && !r.deleted ? r : null;
  },
  all(kind, filter = () => true) {
    const out = [];
    for (const r of this.rows.values()) if (r.kind === kind && !r.deleted && filter(r)) out.push(r);
    return out;
  },
  set(kind, day, person = "", k = "", v = "1") {
    this._apply({ kind, day, person, k, v: v == null ? null : String(v), deleted: 0, updated: Date.now(), local: true });
  },
  del(kind, day, person = "", k = "") {
    if (!this.get(kind, day, person, k)) return; // nada para apagar: não gasta uma gravação
    this._apply({ kind, day, person, k, v: null, deleted: 1, updated: Date.now(), local: true });
  },
  /** Soma (água): o servidor soma em vez de sobrescrever, e um "+250" tocado na notificação não se perde.
   *  Somas seguidas na fila viram uma, menos a que já foi tentada: ela pode ter chegado sem a resposta voltar, e o `id`
   *  dela é o que impede o servidor de somar duas vezes. Com um valor absoluto ainda na fila, segue absoluto. */
  add(kind, day, person = "", k = "", delta = 0) {
    const atual = Number(this.get(kind, day, person, k)?.v || 0);
    const v = Math.max(0, Math.min(8000, atual + delta));
    const kk = key(kind, day, person, k);
    const fila = this.pending.filter((p) => key(p.kind, p.day, p.person, p.k) === kk);
    const op = { kind, day, person, k, v: String(v), deleted: 0, updated: Date.now(), local: true };
    if (fila.some((p) => p.add === undefined)) return this._apply(op);
    const junta = fila.find((p) => !p.tentado);
    this._apply(op, (junta?.add || 0) + (v - atual), junta);
  },
  toggle(kind, day, person, k) {
    if (this.get(kind, day, person, k)) this.del(kind, day, person, k); else this.set(kind, day, person, k, "1");
    return !!this.get(kind, day, person, k);
  },
  /** Com `add`, só sai da fila a soma que se juntou nesta (`junta`); sem, tudo o que havia da mesma linha. */
  _apply(op, add, junta) {
    const kk = key(op.kind, op.day, op.person, op.k);
    this.rows.set(kk, op);
    this.pending = this.pending.filter((p) => (add !== undefined ? p !== junta : key(p.kind, p.day, p.person, p.k) !== kk));
    this.pending.push({ kind: op.kind, day: op.day, person: op.person, k: op.k, v: op.v, deleted: op.deleted, ...(add !== undefined ? { add, id: Date.now().toString(36) + Math.random().toString(36).slice(2, 12) } : {}) });
    this._save();
    this._emit();
    clearTimeout(this._t);
    this._t = setTimeout(() => this.push(), 400);
  },
  _save() {
    LS.set("app_log_rows", Object.fromEntries(this.rows));
    LS.set("app_log_pending", this.pending);
    LS.set("app_log_since", this.since);
  },
  /** Quantas alterações estão esperando para subir (só conta quando o envio já falhou). */
  esperando() { return this.falhou ? this.pending.length : 0; },
  _emit() { for (const f of this.listeners) f(); },
  onChange(f) { this.listeners.add(f); },

  async push() {
    if (!this.pending.length || this._pushing) return;
    this._pushing = true;
    const ops = this.pending.slice(0, 200);
    for (const o of ops) if (o.add !== undefined) o.tentado = true;
    this._save();
    try {
      await api("/api/log", { method: "POST", body: JSON.stringify({ ops, device: this.device }) });
      // tira da fila exatamente o que foi mandado (o que chegou durante o envio continua)
      this.pending = this.pending.filter((o) => !ops.includes(o));
      this._save();
      if (this.falhou) { this.falhou = false; this._emit(); }
    } catch (e) {
      // tenta de novo no próximo ciclo; a tela mostra "N alterações esperando internet"
      if (!this.falhou) { this.falhou = true; this._emit(); }
    } finally {
      this._pushing = false;
    }
    if (this.pending.length) setTimeout(() => this.push(), 3000);
  },

  async pull() {
    await this.push();
    // 5 s de folga: uma gravação de outro celular pode aparecer no banco depois de outra com hora mais nova
    const r = await api(`/api/log?since=${Math.max(0, this.since - 5000)}`);
    const pend = new Set(this.pending.map((p) => key(p.kind, p.day, p.person, p.k)));
    let changed = false;
    for (const row of r.rows) {
      const kk = key(row.kind, row.day, row.person, row.k);
      if (pend.has(kk)) continue;
      const cur = this.rows.get(kk);
      if (!cur || cur.local || cur.updated !== row.updated || cur.v !== row.v || cur.deleted !== row.deleted) {
        this.rows.set(kk, row);
        changed = true;
      }
      if (row.updated > this.since) this.since = row.updated;
    }
    if (r.rows.length) for (const k of velhos(this.rows, this.pending, Date.now())) this.rows.delete(k);
    this._save();
    if (changed) this._emit();
    return changed;
  },

  reset() {
    this.rows.clear();
    this.pending = [];
    this.since = 0;
    ["app_log_rows", "app_log_pending", "app_log_since"].forEach(LS.del);
  },
};
