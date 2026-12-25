// Regras da 3.0.24: alergia, pode começar o teste, quantidade digitada, carrinho por período e pessoa, troca de opção nos avisos e na Cesta.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { temAlergeno } from "../public/js/alergia.js";
import { normalizarPlano } from "../public/js/plan.js";
import { acharFaltas, estimarTexto } from "../public/js/comida.js";
import { podeComecarTeste, lerDia } from "../public/js/diario.js";
import { estadoDoItem } from "../public/js/carrinho.js";

const tabela = JSON.parse(readFileSync(new URL("../public/v3/data/alimentos.json", import.meta.url))).itens
  .map(([nome, porcao, kcal, proteina, carbo, gordura, grupo]) => ({ nome, porcao, kcal, proteina, carbo, gordura, grupo }));

test("alergia: o que tem, o que costuma ter e o que diz 'sem'", () => {
  for (const t of ["Ovo mexido", "Arroz com ovos", "Panetone", "Maionese", "Sem cebola e ovo", "Omelete de queijo"]) assert.equal(temAlergeno("ovo", t)?.certo, true, t);
  for (const t of ["Bolo de banana", "Bife à milanesa"]) assert.equal(temAlergeno("ovo", t)?.certo, false, t);
  for (const t of ["Pão (massa sem ovo)", "Maionese sem ovo", "Theo: sem ovo, utensílios separados", "(Theo: sem panetone)", "conferir rótulo sem ovo", "liga sem ovo", "não leva ovo",
    "Alergia a ovo: zero contaminação cruzada", "Sonho de Valsa", "couve", "povo"]) assert.equal(temAlergeno("ovo", t), null, t);
});

const plano = (refeicoes, extra = {}) => ({ formato: "plano-familia/2", pessoas: [{ id: "rafael", nome: "Rafael", metas: { kcal: 500 } }, { id: "theo", nome: "Theo", metas: { kcal: 500 }, alergias: ["Ovos"] }],
  dias: [{ data: "2027-01-05", refeicoes }], ...extra });
const ref = (itens, mais = {}) => ({ hora: "12:00", nome: "Almoço", titulo: "Almoço", kcal: 500, proteina: 20, carbo: 50, gordura: 10, itens, ...mais });

test("alergia: barra a publicação no item, no título, na opção, na nota e no que é feito em casa", () => {
  const erros = (r, extra) => normalizarPlano(plano({ theo: [r] }, extra)).erros;
  assert.match(erros(ref([["Ovo", 1, "un"]]))[0], /Alergia de Theo a ovo: "Ovo" tem ovo \(05\/01 Almoço\)/);
  assert.equal(erros(ref([["Arroz", 50, "g"]], { titulo: "Omelete de queijo" })).length, 1);
  assert.equal(erros(ref([["Arroz", 50, "g"]], { alternativas: [ref([["Maionese", 10, "g"]], { titulo: "Lanche" })] })).length, 1);
  assert.equal(erros(ref([["Arroz", 50, "g"]], { nota: "Sirva com ovo cozido" })).length, 1);
  const pao = { compras: { feitoEmCasa: { "Pão caseiro": [["Farinha de trigo", 0.9, "g"], ["Ovo", 0.02, "un"]] } } };
  assert.match(erros(ref([["Pão caseiro", 50, "g"]]), pao)[0], /leva Ovo/);
  assert.deepEqual(erros(ref([["Pão caseiro", 50, "g", "massa sem ovo"]]), pao), []);
  // o plano que a família já usa continua abrindo; o ovo do Rafael não é problema
  assert.ok(normalizarPlano(plano({ theo: [ref([["Ovo", 1, "un"]])] })).plano);
  assert.deepEqual(normalizarPlano(plano({ rafael: [ref([["Ovo", 1, "un"]])] })).erros, []);
  // sem o campo, vale o que está escrito em restricoes
  const antigo = plano({ theo: [ref([["Rabanada", 1, "un"]])] });
  antigo.pessoas[1] = { id: "theo", nome: "Theo", metas: { kcal: 500 }, restricoes: ["Alergia a ovo: zero contaminação cruzada"] };
  assert.equal(normalizarPlano(antigo).erros.length, 1);
  assert.ok(normalizarPlano(plano({ rafael: [ref([["Arroz", 50, "g"]])] }, { notas: [{ titulo: "Teste", texto: "Só se o inchaço estiver ≤3/10 há 5 dias" }] })).avisos.some((a) => /0 a 3/.test(a)));
});

test("pode começar o teste: 5 fechamentos com pergunta e inchaço até 1", () => {
  const dia = (n, inchaco, perguntou = true) => ({ data: `2027-01-0${n}`, fechamento: lerDia({ perguntou, sintomas: inchaco ? { inchaco } : {} }), sintomas: [] });
  const bons = [dia(5, 0), dia(4, 1), dia(3, 0), dia(2, 1), dia(1, 0)];
  assert.deepEqual(podeComecarTeste(bons), { pode: true });
  assert.deepEqual(podeComecarTeste([dia(6, 0, false), ...bons.slice(1)]), { pode: null, faltam: 1 }, "dia sem pergunta não conta");
  assert.deepEqual(podeComecarTeste([dia(5, 0), dia(4, 2), ...bons.slice(2)]), { pode: false, altos: ["2027-01-04"] });
  assert.deepEqual(podeComecarTeste([dia(8, 0), dia(7, 0), dia(6, 0), ...bons.slice(0, 2), dia(3, 3)]), { pode: true }, "o que passou dos 5 últimos não conta");
  assert.equal(podeComecarTeste([{ ...bons[0], sintomas: [{ tipo: "inchaco", intensidade: "forte" }] }, ...bons.slice(1)]).pode, false, "inchaço anotado fora do fechamento conta");
});

test("quantidade digitada e comida que a tabela passou a conhecer", () => {
  const e = (t) => estimarTexto(t, tabela);
  assert.equal(e("1,5 pizza").kcal, 435);
  assert.equal(e("1 kg de picanha").kcal, 2900);
  assert.deepEqual(e("água com gás").reconhecidos, ["Água"]);
  assert.deepEqual(e("salada sem frango").reconhecidos, ["Salada de folhas"]);
  assert.deepEqual(e("café sem açúcar").reconhecidos, ["Café puro sem açúcar"]);
  assert.deepEqual(e("x-salada").reconhecidos, ["X-salada"]);
  assert.deepEqual(acharFaltas("½× Pizza calabresa + 2× Coisa Xyz", ["Pizza calabresa", "Coisa Xyz"], tabela), { soma: { kcal: 160, proteina: 7, carbo: 17, gordura: 8 }, falta: ["Coisa Xyz"] });
});

test("carrinho: semana, mês e pessoa conversam; a marca mais nova vale", () => {
  const ps = [["2027-01-05", "rafael", 100], ["2027-01-05", "theo", 50], ["2027-01-12", "rafael", 100]].map(([data, pid, qtd]) => ({ data, pid, qtd }));
  const semana = { de: "2027-01-04", ate: "2027-01-10", person: "", v: "1", updated: 1 }, mes = { de: "2027-01-01", ate: "2027-01-31", person: "", v: "1", updated: 1 };
  assert.deepEqual(estadoDoItem(ps, [semana]), { v: "", falta: 100 }, "o mês mostra o que falta");
  assert.equal(estadoDoItem(ps.slice(0, 2), [mes]).v, "1", "comprado no mês vale na semana");
  assert.deepEqual(estadoDoItem(ps.slice(0, 2), [{ ...semana, person: "rafael" }]), { v: "", falta: 50 }, "marcar só o Rafael não dá baixa no Theo");
  assert.deepEqual(estadoDoItem(ps, [mes, { ...semana, v: "0", updated: 2 }]), { v: "", falta: 150 }, "desmarcar a semana por cima do mês");
  assert.equal(estadoDoItem(ps, [{ ...mes, v: "casa" }]).v, "casa");
  assert.deepEqual(estadoDoItem([], [mes]), { v: "", falta: 0 });
});
