// Trava da marcação (pedido do Rafael, 11/12/2026): só no celular que abre na Marina, a próxima refeição dela e do
// Theo (as crianças do plano) aparece depois que a anterior, dela e do Theo, estiver marcada (comi ou pulei).
// Sai sozinha com 7 dias seguidos com tudo marcado e volta sozinha quando um dia fica sem marcar: tudo sai do
// registro, não há estado guardado. Só dados (a tela fica em v3/views/hoje.js); testes em test/trava.test.mjs.
import { somaDias } from "./plan.js";

export const DONA = "marina";
export const DIAS_PARA_SOLTAR = 7;
const OLHAR_ATRAS = 30; // dias sem cardápio não contam nem quebram a sequência; procura até 30 dias para trás

/** Quem a trava cobre: a Marina e as crianças do plano. */
export const cobertas = (plano) => plano.pessoas.filter((p) => p.id === DONA || p.crianca).map((p) => p.id);

/** ctx = { refeicoes(data, pid) → [{ id, hora, nome }], marcada(data, pid, id) → bool }. Em ordem de horário. */
export function pendentes(ctx, pessoas, data) {
  return pessoas.flatMap((pid) => ctx.refeicoes(data, pid).filter((m) => !ctx.marcada(data, pid, m.id)).map((m) => ({ ...m, pessoa: pid })))
    .sort((a, b) => (a.hora < b.hora ? -1 : a.hora > b.hora ? 1 : 0));
}
const NOITE = 20 * 60; // a partir daqui dá para fechar o dia de uma vez

/** Dia a fechar num toque: ontem, se ficou refeição sem marcar; hoje, à noite. null = nada a fechar. `agora` em minutos. */
export function diaParaFechar(ctx, pessoas, hoje, agora) {
  for (const dia of [somaDias(hoje, -1), ...(agora >= NOITE ? [hoje] : [])]) {
    const falta = pendentes(ctx, pessoas, dia);
    if (falta.length) return { dia, falta };
  }
  return null;
}
const temCardapio = (ctx, pessoas, data) => pessoas.some((pid) => ctx.refeicoes(data, pid).length);

/** Dias seguidos com tudo marcado, de ontem para trás (para em 7). */
export function sequencia(ctx, pessoas, hoje) {
  let n = 0;
  for (let i = 1; i <= OLHAR_ATRAS && n < DIAS_PARA_SOLTAR; i++) {
    const d = somaDias(hoje, -i);
    if (!temCardapio(ctx, pessoas, d)) continue;
    if (pendentes(ctx, pessoas, d).length) break;
    n++;
  }
  return n;
}

/**
 * O que a trava deixa ver em `data`: null = tudo; senão { hora, dia, falta }: só aparecem as refeições até `hora`
 * ("" = nenhuma) e `falta` diz o que marcar (do próprio dia ou, de hoje em diante, do dia anterior).
 */
export function corte(ctx, pessoas, data, hoje) {
  if (data >= hoje) {
    const antes = somaDias(data, -1), p = pendentes(ctx, pessoas, antes);
    if (p.length) return { hora: "", dia: antes, falta: p };
  }
  const p = pendentes(ctx, pessoas, data);
  return p.length ? { hora: p[0].hora, dia: data, falta: p.filter((m) => m.hora === p[0].hora) } : null;
}
