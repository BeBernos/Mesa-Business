import { getJSON, gravarItem, lerItem, putJSON } from "./banco.js";
import { generateVapid, sendPush } from "./webpush.js";

// ---------- push ----------

export async function vapidOf(env) {
  if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_JWK) {
    return { publicKey: env.VAPID_PUBLIC_KEY, privateJwk: JSON.parse(env.VAPID_PRIVATE_JWK) };
  }
  let v = await getJSON(env, "vapid", null);
  if (!v) {
    v = await generateVapid();
    await putJSON(env, "vapid", v);
  }
  return v;
}

/** Envia para vários aparelhos; tira a inscrição dos que o serviço de push disse que morreram. */
export async function pushMany(env, targets, opts = {}) {
  if (!targets.length) return [];
  const vapid = await vapidOf(env);
  const subject = env.VAPID_SUBJECT || "mailto:familia@example.com";
  const results = await Promise.all(
    targets.map(async ({ device, payload }) => {
      try {
        const r = await sendPush(device.sub, { ...payload, ts: Date.now() }, { vapid, subject, ...opts });
        return { id: device.id, ...r };
      } catch (e) {
        return { id: device.id, ok: false, error: String(e) };
      }
    }),
  );
  for (const [i, r] of results.entries()) {
    // último envio que deu certo e último que falhou, para a lista de aparelhos dizer quem parou de receber
    const antes = (await lerItem(env, `envio:${r.id}`)) || {};
    await gravarItem(env, `envio:${r.id}`, r.ok ? { ok: Date.now() } : { ...antes, falhou: Date.now(), morreu: !!r.gone });
    if (!r.gone) continue;
    const d = await lerItem(env, `dev:${r.id}`);
    // o celular pode ter mandado uma inscrição nova enquanto o envio falhava: essa fica
    if (d?.sub && d.sub.endpoint === targets[i].device.sub.endpoint) await gravarItem(env, `dev:${r.id}`, { ...d, sub: null });
  }
  return results;
}
