// Carnes em embalagens da Swift (a família só compra carne lá): a lista soma gramas, a loja vende pacote ou peça.
// Pesos do catálogo de swift.com.br em 23/12/2026. Carne que não está aqui aparece só em gramas.
// shortcut: tabela à mão e sem estoque da loja; atualizar aqui se a Swift mudar as embalagens.
import { semAcento } from "./plan.js";

// [nome da carne no plano, pacotes em g] ou [nome, { peca: [menor, maior] em g }]; vale a primeira que casar
const EMBALAGENS = [
  [/^peito de frango/, [1000]], [/^(file de )?(coxa e )?sobrecoxa/, [1000]],
  [/^(patinho moido|carne moida)/, [500, 1000]], [/^patinho/, [500]], [/^musculo/, [500]],
  [/^coxao mole/, [500, 1000]], [/^coxao duro/, { peca: [700, 1200] }], [/^lagarto/, { peca: [900, 2300] }],
  [/^(miolo de |bife de )?alcatra/, [1000]], [/^maminha/, { peca: [800, 2000] }], [/^picanha/, { peca: [800, 1600] }],
  [/^fraldinha/, { peca: [800, 2500] }], [/^cupim/, { peca: [800, 2300] }], [/^costela bovina/, [500]], [/^carne seca/, [200]],
  [/^file mignon suino/, [500, 1000]], [/^pernil suino/, [500]], [/^lombo suino/, [1000]], [/^copa lombo/, [1000]],
  [/^bisteca/, [1000]], [/^costel(a|inha) suina/, { peca: [700, 1500] }],
  [/^salsicha/, [500]], [/^calabresa|^linguica calabresa/, [500]], [/^bacon/, [250]], [/^tender/, { peca: [800, 1700] }],
];
const peso = (g) => (g >= 1000 ? `${(g / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} kg` : `${g} g`);

/** Como levar `g` gramas dessa carne na Swift → { texto, sobra } ou null (não sabe a embalagem). */
export function naSwift(nome, g) {
  const emb = g > 0 && EMBALAGENS.find(([re]) => re.test(semAcento(nome)))?.[1];
  if (!emb) return null;
  if (emb.peca) {
    const [min, max] = emb.peca, n = Math.ceil(g / max), cada = Math.max(min, Math.ceil(g / n / 100) * 100);
    return { texto: `${n === 1 ? "1 peça" : `${n} peças`} de ${peso(cada)}`, sobra: cada * n - g };
  }
  // fecha no múltiplo do pacote menor e usa os maiores primeiro
  let falta = Math.ceil(g / emb[0]) * emb[0];
  const sobra = falta - g, partes = [];
  for (const p of [...emb].reverse()) { const n = Math.floor(falta / p); if (n) partes.push(`${n === 1 ? "1 pacote" : `${n} pacotes`} de ${peso(p)}`); falta -= n * p; }
  return { texto: partes.join(" + "), sobra };
}
