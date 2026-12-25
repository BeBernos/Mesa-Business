// Metas que seguem o que a pessoa faz: a água sobe em degraus e o gasto real de calorias sai do peso e do que foi comido.
// Funções puras, testadas; a app e o Worker (aviso da água, conector) usam as mesmas.
import { difDias, somaDias } from "./plan.js";

// ---------- água em degraus ----------
/** A subida começa neste dia, em 2,25 L, de 250 em 250 ml até a meta do plano. */
export const DEGRAUS = { inicio: "2026-12-26", de: 2250, passo: 250, dias: 7, precisa: 5 };

/** Meta de água de um dia: sobe um degrau quando 5 dos últimos 7 dias bateram a meta. Meta do plano até 2,25 L vale direto.
 *  bebeu(data) → ml. → { ml, final, subiu: subiu justamente hoje }
 *  shortcut: refaz a conta desde `inicio` com o registro do celular; o servidor guarda 400 dias para celular novo. Rever em 2028. */
export function metaAguaNoDia(final, data, bebeu) {
  const { inicio, de, passo, dias, precisa } = DEGRAUS;
  if (final <= de || data < inicio) return { ml: final, final, subiu: false };
  let ml = de, desde = inicio, subiu = false, batidos = [];
  for (let d = inicio; d < data && ml < final; d = somaDias(d, 1)) {
    subiu = false;
    batidos = [...batidos, bebeu(d) >= ml ? 1 : 0].slice(-dias);
    if (batidos.reduce((a, b) => a + b, 0) >= precisa) { ml = Math.min(final, ml + passo); desde = somaDias(d, 1); batidos = []; subiu = true; }
  }
  return { ml, final, subiu: subiu && desde === data };
}

// ---------- gasto real de calorias ----------
const JANELA = 28, DIAS_BONS = 20, PESAGENS = 8, KCAL_POR_KG = 7700, MARGEM_MAX = 400;

/** Quanto a pessoa gasta por dia: média do que comeu menos o que o peso mudou, nas últimas 4 semanas.
 *  dias: [{ data, kcal, bom }] (bom = tudo marcado e sem caloria faltando); pesos: [[data, kg]]; hoje não entra (está pela metade).
 *  → { pronto: true, kcal, margem, dias } | { pronto: false, dias, precisaDias, pesagens, precisaPesagens, oscila } */
export function gastoReal(dias, pesos, hoje) {
  const de = somaDias(hoje, -JANELA), bons = dias.filter((d) => d.data >= de && d.data < hoje && d.bom);
  const ps = pesos.filter(([d]) => d >= de && d <= hoje).map(([d, v]) => [difDias(de, d), v]).sort((a, b) => a[0] - b[0]), n = ps.length;
  const falta = { pronto: false, dias: bons.length, precisaDias: DIAS_BONS, pesagens: n, precisaPesagens: PESAGENS, oscila: false };
  if (bons.length < DIAS_BONS || n < PESAGENS || ps[n - 1][0] - ps[0][0] < 21) return falta;
  const mx = ps.reduce((a, [x]) => a + x, 0) / n, my = ps.reduce((a, [, y]) => a + y, 0) / n, sxx = ps.reduce((a, [x]) => a + (x - mx) ** 2, 0);
  const porDia = ps.reduce((a, [x, y]) => a + (x - mx) * (y - my), 0) / sxx;
  const erro = Math.sqrt(ps.reduce((a, [x, y]) => a + (y - my - porDia * (x - mx)) ** 2, 0) / (n - 2) / sxx);
  const margem = Math.max(100, Math.round((2 * erro * KCAL_POR_KG) / 50) * 50); // a balança oscila; o que foi comido também é estimado
  if (margem > MARGEM_MAX) return { ...falta, oscila: true };
  const media = bons.reduce((a, d) => a + d.kcal, 0) / bons.length;
  return { pronto: true, kcal: Math.round((media - porDia * KCAL_POR_KG) / 50) * 50, margem, dias: bons.length };
}
