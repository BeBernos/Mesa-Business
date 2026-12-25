// Regras da 3.0.24 e da 3.1.0: alergia, pode começar o teste, quantidade digitada, carrinho por período e pessoa, água em degraus, gasto real, limpeza do celular e plano que aprende.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { temAlergeno } from "../public/js/alergia.js";
import { normalizarPlano } from "../public/js/plan.js";
import { acharFaltas, estimarTexto } from "../public/js/comida.js";
import { podeComecarTeste, lerDia } from "../public/js/diario.js";
import { estadoDoItem } from "../public/js/carrinho.js";
import { DEGRAUS, gastoReal, metaAguaNoDia } from "../public/js/metas.js";
import { velhos } from "../public/js/sync.js";
import { avisosDoAprendizado } from "../src/aprendizado.js";
import { addDays } from "../src/schedule.js";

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

test("água em degraus: sobe com 5 de 7 dias na meta, até a do plano, e nunca desce", () => {
  const i = DEGRAUS.inicio, dia = (n) => addDays(i, n), sempre = (ml) => () => ml;
  assert.deepEqual(metaAguaNoDia(1800, dia(30), sempre(3000)), { ml: 1800, final: 1800, subiu: false }, "meta pequena vale direto");
  assert.equal(metaAguaNoDia(3000, addDays(i, -1), sempre(0)).ml, 3000, "antes do começo vale a antiga");
  assert.equal(metaAguaNoDia(3000, dia(0), sempre(0)).ml, 2250);
  assert.equal(metaAguaNoDia(3000, dia(60), sempre(2000)).ml, 2250, "sem bater a meta, fica no degrau");
  assert.equal(metaAguaNoDia(3000, dia(4), sempre(3000)).ml, 2250);
  assert.deepEqual(metaAguaNoDia(3000, dia(5), sempre(3000)), { ml: 2500, final: 3000, subiu: true });
  assert.equal(metaAguaNoDia(3000, dia(6), sempre(3000)).subiu, false, "o aviso é só no dia em que sobe");
  assert.equal(metaAguaNoDia(3000, dia(60), sempre(2250)).ml, 2500, "o degrau novo pede a meta nova");
  assert.deepEqual(metaAguaNoDia(3000, dia(40), (d) => (d < dia(15) ? 3000 : 0)), { ml: 3000, final: 3000, subiu: false }, "chegou na meta, não desce");
  assert.equal(metaAguaNoDia(2400, dia(30), sempre(3000)).ml, 2400, "o último degrau para na meta do plano");
  const falhou = new Set([dia(1), dia(4)]);
  assert.equal(metaAguaNoDia(3000, dia(7), (d) => (falhou.has(d) ? 0 : 2300)).ml, 2500, "dois dias ruins em sete não impedem");
});

test("gasto real: consumo menos o que o peso mudou; sem 4 semanas boas, diz o que falta", () => {
  const hoje = "2027-02-10", dias = (n, kcal = 2100) => Array.from({ length: n }, (_, i) => ({ data: addDays(hoje, -i - 1), kcal, bom: true }));
  const pesos = (kgPorDia, n = 10, ruido = 0) => Array.from({ length: n }, (_, i) => [addDays(hoje, -27 + i * 3), 85 + kgPorDia * i * 3 + (i % 2 ? ruido : -ruido)]);
  assert.deepEqual(gastoReal(dias(28), pesos(-0.05), hoje), { pronto: true, kcal: 2500, margem: 100, dias: 28 }, "perde 0,35 kg/semana comendo 2.100");
  assert.equal(gastoReal(dias(28), pesos(0), hoje).kcal, 2100, "peso parado: gasta o que come");
  assert.deepEqual(gastoReal(dias(19), pesos(0), hoje), { pronto: false, dias: 19, precisaDias: 20, pesagens: 10, precisaPesagens: 8, oscila: false });
  assert.equal(gastoReal(dias(28), pesos(0, 7), hoje).pronto, false, "poucas pesagens");
  assert.equal(gastoReal(dias(28).map((d) => ({ ...d, bom: false })), pesos(0), hoje).dias, 0, "dia pela metade não conta");
  assert.equal(gastoReal([{ data: hoje, kcal: 9000, bom: true }, ...dias(20)], pesos(0), hoje).kcal, 2100, "hoje não entra");
  assert.equal(gastoReal(dias(28), pesos(0, 10, 1.5), hoje).oscila, true, "balança sem sentido: não inventa número");
});

test("limpeza do celular: sai o antigo e o apagado; fica o que a conta usa e o que ainda vai subir", () => {
  const agora = Date.parse("2027-06-01T12:00:00Z"), novo = agora - 864e5;
  const rows = new Map([["eaten", "2026-12-01"], ["eaten", "2027-05-01"], ["weight", "2026-01-01"], ["test", "2026-01-01"], ["cfg", "2000-01-01"], ["water", "2026-12-26"], ["shop", "mes-2026-12"], ["shop", "tudo-2027-05-20"], ["partial", "2026-12-02"]]
    .map(([kind, day]) => [`${kind}|${day}||`, { kind, day, person: "", k: "", deleted: 0, updated: novo }]));
  rows.set("skip|2027-05-30||", { kind: "skip", day: "2027-05-30", deleted: 1, updated: agora - 10 * 864e5 });
  rows.set("skip|2027-05-31||", { kind: "skip", day: "2027-05-31", deleted: 1, updated: novo });
  assert.deepEqual(velhos(rows, [{ kind: "partial", day: "2026-12-02", person: "", k: "" }], agora), ["eaten|2026-12-01||", "shop|mes-2026-12||", "skip|2027-05-30||"]);
});

test("plano que aprende: item tirado, prato recusado, falta de familia e plano longo", () => {
  const prato = (t, itens, mais) => ref(itens, { titulo: t, ...mais });
  const dias = Array.from({ length: 28 }, (_, i) => ({ data: addDays("2027-02-01", i), refeicoes: { rafael: [prato("Frango", [["Morango", 100, "g"]], i ? { familia: true } : {})], theo: [prato("Frango (porção do Theo)", [["Arroz", 30, "g"]])] } }));
  const p = normalizarPlano({ ...plano({}), dias }).plano;
  const avisos = avisosDoAprendizado(p, { rafael: [{ item: "morango", tirou: 7, de: 20 }, { item: "Arroz", tirou: 3, de: 20 }] }, [{ pessoa: "theo", titulo: "Frango (porção do Theo)" }, { pessoa: "theo", titulo: "Frango (porção do Theo)" }]);
  assert.equal(avisos.length, 4, avisos.join("\n"));
  assert.match(avisos[0], /Rafael tirou "morango" em 7 de 20 refeições, e ele volta em 28/);
  assert.match(avisos[1], /Theo não quis .* 2 vezes/);
  assert.match(avisos[2], /familia.*1 dia\(s\) \(01\/02\)/);
  assert.match(avisos[3], /28 dias.*15\/02/);
  assert.deepEqual(avisosDoAprendizado(normalizarPlano({ ...plano({}), dias: dias.slice(1, 15) }).plano, {}, []), []);
});

test("abertura: a página pede de uma vez todos os módulos, e todos estão guardados para uso sem internet", () => {
  const ler = (u) => readFileSync(new URL(`../public${u}`, import.meta.url), "utf8"), vistos = new Set();
  const seguir = (u) => { if (vistos.has(u)) return; vistos.add(u); for (const [, x] of ler(u).matchAll(/^\s*(?:import|export)[^;]*?from "([^"]+)"/gm)) seguir(new URL(x, `https://x${u}`).pathname); };
  seguir("/v3/app.js");
  vistos.delete("/v3/app.js");
  const pedidos = [...ler("/v3/index.html").matchAll(/modulepreload" href="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...pedidos].sort(), [...vistos].sort());
  for (const u of vistos) assert.ok(ler("/sw.js").includes(`"${u}"`), `${u} falta em ASSETS`);
});
