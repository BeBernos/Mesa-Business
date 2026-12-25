// Kcal e proteína aproximadas a partir de um texto livre ("2 pães 50g com manteiga, bife à parmegiana com arroz"),
// pela tabela de alimentos fora da dieta (public/v3/data/alimentos.json). Função pura: o app usa ao anotar e para
// completar registros antigos sem kcal.
// shortcut: casa palavras com a tabela (sem entender a frase); o que não casa fica de fora do total e é listado em "faltou".

const sem = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
// "pães" → "pao", "pedaços" → "pedaco", "batatas" → "batata"
const raiz = (w) => w.replace(/(oes|aes)$/, "ao").replace(/(?<=[a-z]{3})s$/, "");
const VAZIAS = new Set("de do da dos das com sem um uma uns umas meio meia pedaco fatia unidade porcao copo xicara colher sopa cha prato pote lata garrafa taca dose bem pouco muito tipo".split(" "));
const NUMEROS = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, meio: 0.5, meia: 0.5 };
const palavras = (t) => sem(t).replace(/\bx[- ](?=[a-z])/g, "xis").replace(/\bsem (?=acucar|lactose|gluten|alcool)/g, "sem").replace(/[^a-z0-9 ]/g, " ") // "x-salada" é sanduíche, não salada
  .split(/\s+/).filter((w) => w.length > 1 && !/^\d/.test(w)).map(raiz).filter((w) => !VAZIAS.has(w));

/** Num registro já gravado ("2× Pizza + Café"), as comidas sem caloria conhecida: nem na tabela, nem pelo texto. */
export function semValor(outra, itens) {
  const partes = String(outra || "").split(" + ").map((p) => p.replace(/^[\d½¼¾]+× /, "").trim()).filter(Boolean);
  if (partes.some((p) => /(^|\()(lanche|prato|doce|bebida|petisco), (leve|normal|exagerei)\)?$/i.test(p))) return []; // veio do Estimar: tem valor
  const nomes = new Set(itens.map((x) => x.nome));
  return partes.flatMap((p) => { if (nomes.has(p)) return []; const e = estimarTexto(p, itens); return e ? e.faltou : [p]; });
}

const QTD = /^(\d+(?:\.\d+)?)(?![\d.]|\s*(?:kg|g|ml|l|litros?)\b)/, PESO = /(\d+(?:\.\d+)?)\s*(kg|g|ml|l|litros?)\b/;
/** "1,5" e "1½" viram 1.5, "com gás" não é outra comida, e "sem frango" não conta o frango ("sem açúcar" descreve a comida: fica). */
const limpar = (texto) => sem(texto).replace(/(\d),(\d)/g, "$1.$2").replace(/(\d*)([½¼¾])/g, (_, n, f) => String(Number(n) + { "½": 0.5, "¼": 0.25, "¾": 0.75 }[f]))
  .replace(/ (com|sem) gas\b/g, "").replace(/\bsem (?!acucar|lactose|gluten|alcool)[a-z]+( d[eao]s? [a-z]+)?/g, " ");

/** Comidas que ficaram sem caloria (`faltaKcal`) e a tabela passou a conhecer: { soma: { kcal, proteina, carbo, gordura }, falta: as que continuam sem }. */
export function acharFaltas(outra, faltaKcal, itens) {
  const soma = { kcal: 0, proteina: 0, carbo: 0, gordura: 0 }, falta = [];
  for (const nome of faltaKcal) {
    const x = itens.find((i) => i.nome === nome) || estimarTexto(nome, itens);
    if (!x || x.faltou?.length) { falta.push(nome); continue; }
    const vezes = Number(limpar(String(outra).split(" + ").find((p) => p.includes(nome)) || "").match(/^([\d.]+)× /)?.[1]) || 1;
    for (const k in soma) soma[k] += (x[k] || 0) * vezes;
  }
  for (const k in soma) soma[k] = Math.round(soma[k]);
  return { soma, falta };
}

/** Divide o texto em partes ("," "+" " e " " com ") e casa cada uma com o item da tabela que divide mais palavras. */
/** itens: [{ nome, porcao, kcal, proteina, carbo, gordura, grupo }] (a tabela já lida). */
export function estimarTexto(texto, itens) {
  const tabela = itens.map(({ nome, porcao, kcal, proteina, carbo, gordura, grupo }) => ({ nome, kcal, proteina, carbo: carbo || 0, gordura: gordura || 0, p: new Set(palavras(nome)), comum: grupo === "comum",
    g: Number((sem(porcao).match(/(\d+)\s*(g|ml)\b/) || [])[1]) || null }));
  const partes = limpar(texto).split(/,|;|\+|\n| e | com /).map((s) => s.trim()).filter(Boolean);
  let kcal = 0, proteina = 0, carbo = 0, gordura = 0;
  const reconhecidos = [], faltou = [];
  for (const parte of partes) {
    const ws = palavras(parte);
    let melhor = null;
    for (const it of tabela) {
      const n = ws.filter((w) => it.p.has(w)).length;
      // empate: o nome mais curto e, depois, o do dia a dia ("pão" é o francês, não o de queijo)
      const d = !melhor ? 1 : n - melhor.n || melhor.it.p.size - it.p.size || it.comum - melhor.it.comum;
      if (n && d > 0) melhor = { it, n };
    }
    if (!melhor) { faltou.push(parte); continue; }
    const qtd = Number(parte.match(QTD)?.[1]) || NUMEROS[parte.split(/\s+/)[0]] || 1;
    const peso = parte.match(PESO), gramas = peso ? Number(peso[1]) * (/^(kg|l)/.test(peso[2]) ? 1000 : 1) : 0;
    const fator = qtd * (gramas && melhor.it.g ? gramas / melhor.it.g : 1);
    kcal += melhor.it.kcal * fator;
    proteina += melhor.it.proteina * fator;
    carbo += melhor.it.carbo * fator;
    gordura += melhor.it.gordura * fator;
    reconhecidos.push(melhor.it.nome);
  }
  return reconhecidos.length ? { kcal: Math.round(kcal), proteina: Math.round(proteina), carbo: Math.round(carbo), gordura: Math.round(gordura), reconhecidos, faltou } : null;
}
