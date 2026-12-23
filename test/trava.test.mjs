// Trava da marcação (public/js/trava.js): o que aparece, quando solta e quando volta.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cobertas, pendentes, sequencia, corte, diaParaFechar, DIAS_PARA_SOLTAR } from "../public/js/trava.js";
import { somaDias, planoDoDia } from "../public/js/plan.js";

const HOJE = "2026-12-11";
const P = ["marina", "theo"];
const REFS = {
  marina: [{ id: "cafe", hora: "07:00" }, { id: "almoco", hora: "12:00" }, { id: "jantar", hora: "19:00" }],
  theo: [{ id: "cafe", hora: "07:30" }, { id: "almoco", hora: "12:00" }],
};
function ctx(marcas = new Set(), semCardapio = new Set()) {
  return {
    refeicoes: (d, pid) => (semCardapio.has(d) ? [] : REFS[pid] || []),
    marcada: (d, pid, id) => marcas.has(`${d}|${pid}|${id}`),
  };
}
const tudo = (d) => P.flatMap((pid) => REFS[pid].map((m) => `${d}|${pid}|${m.id}`));
const dias = (n) => Array.from({ length: n }, (_, i) => somaDias(HOJE, -(i + 1)));

test("cobre a Marina e as crianças, não o Rafael", () => {
  assert.deepEqual(cobertas({ pessoas: [{ id: "rafael" }, { id: "marina" }, { id: "theo", crianca: true }] }), ["marina", "theo"]);
});

test("pendentes vêm em ordem de horário, das duas pessoas", () => {
  assert.deepEqual(pendentes(ctx(), P, HOJE).map((m) => `${m.hora} ${m.pessoa}`), ["07:00 marina", "07:30 theo", "12:00 marina", "12:00 theo", "19:00 marina"]);
});

test("ontem sem marcar: hoje não mostra nada e pede o de ontem", () => {
  const c = corte(ctx(), P, HOJE, HOJE);
  assert.equal(c.hora, "");
  assert.equal(c.dia, somaDias(HOJE, -1));
  assert.equal(c.falta.length, 5);
});

test("ontem completo: hoje mostra até a primeira sem marcar; o mesmo horário das duas pessoas aparece junto", () => {
  const m = new Set(tudo(somaDias(HOJE, -1)));
  assert.deepEqual(corte(ctx(m), P, HOJE, HOJE), { hora: "07:00", dia: HOJE, falta: [{ id: "cafe", hora: "07:00", pessoa: "marina" }] });
  m.add(`${HOJE}|marina|cafe`);
  assert.equal(corte(ctx(m), P, HOJE, HOJE).hora, "07:30"); // falta o café do Theo
  m.add(`${HOJE}|theo|cafe`);
  const c = corte(ctx(m), P, HOJE, HOJE);
  assert.equal(c.hora, "12:00");
  assert.deepEqual(c.falta.map((x) => x.pessoa), ["marina", "theo"]);
  tudo(HOJE).forEach((k) => m.add(k));
  assert.equal(corte(ctx(m), P, HOJE, HOJE), null);
});

test("amanhã só aparece com hoje completo; depois de amanhã nunca (não dá para marcar o futuro)", () => {
  const m = new Set(tudo(HOJE));
  assert.equal(corte(ctx(m), P, somaDias(HOJE, 1), HOJE).hora, "07:00");
  assert.equal(corte(ctx(m), P, somaDias(HOJE, 2), HOJE).hora, "");
});

test("dia que já passou não depende do anterior (não vira cascata)", () => {
  assert.equal(corte(ctx(), P, somaDias(HOJE, -3), HOJE).hora, "07:00");
});

test("solta com 7 dias seguidos completos e volta quando um falha", () => {
  const m = new Set(dias(7).flatMap(tudo));
  assert.equal(sequencia(ctx(m), P, HOJE), DIAS_PARA_SOLTAR);
  m.delete(`${somaDias(HOJE, -1)}|theo|almoco`); // ontem ficou uma do Theo
  assert.equal(sequencia(ctx(m), P, HOJE), 0);
  assert.equal(sequencia(ctx(m), P, somaDias(HOJE, -1)), 6);
});

test("dia sem cardápio não conta nem quebra a sequência", () => {
  const sem = new Set([somaDias(HOJE, -2)]);
  const m = new Set(dias(8).flatMap(tudo));
  assert.equal(sequencia(ctx(m, sem), P, HOJE), 7);
  assert.equal(sequencia(ctx(new Set(), new Set(dias(40))), P, HOJE), 0); // 30 dias sem cardápio nenhum: travado
});

test("plano novo não zera a sequência: cada dia passado usa o plano que valia nele", () => {
  const dia = (ms) => new Date(ms).toISOString().slice(0, 10), em = (d, h = "12:00") => Date.parse(`${d}T${h}:00Z`);
  // o novo começa ontem; no mesmo dia alguém republicou o antigo por engano (também cobre os dias passados)
  const historico = [
    { id: "novo", kind: "v2", from: somaDias(HOJE, -1), to: "2027-01-31", uploadedAt: em(somaDias(HOJE, -1), "18:00") },
    { id: "antigo-de-novo", kind: "v2", from: "2026-11-01", to: "2027-01-31", uploadedAt: em(somaDias(HOJE, -1), "14:00") },
    { id: "antigo", kind: "v2", from: "2026-11-01", to: "2027-01-31", uploadedAt: em("2026-10-30") },
    { id: "html", from: "2026-11-01", to: "2027-01-31", uploadedAt: em("2026-10-01") },
  ];
  const plano = (d) => planoDoDia(historico, d, dia)?.id;
  assert.equal(plano(somaDias(HOJE, -1)), "novo");
  assert.equal(plano(somaDias(HOJE, -2)), "antigo");
  assert.equal(plano("2026-10-15"), undefined);
  assert.equal(planoDoDia(historico.slice(0, 2), "2026-11-05", dia).id, "antigo-de-novo", "todos chegaram depois: o que chegou primeiro");
  const refs = { novo: [{ id: "cafe-novo", hora: "07:00" }], antigo: [{ id: "cafe", hora: "07:00" }] };
  const marcas = new Set(dias(7).map((d) => `${d}|${refs[plano(d)][0].id}`));
  const c = { refeicoes: (d) => refs[plano(d)] || [], marcada: (d, pid, id) => marcas.has(`${d}|${id}`) };
  assert.equal(sequencia(c, ["marina"], HOJE), DIAS_PARA_SOLTAR);
});

test("o dia num toque: ontem que ficou para trás a qualquer hora; hoje só à noite", () => {
  const ontem = somaDias(HOJE, -1);
  assert.equal(diaParaFechar(ctx(), P, HOJE, 9 * 60).dia, ontem);
  const m = new Set(tudo(ontem));
  assert.equal(diaParaFechar(ctx(m), P, HOJE, 19 * 60 + 59), null);
  assert.deepEqual([diaParaFechar(ctx(m), P, HOJE, 20 * 60).dia, diaParaFechar(ctx(m), P, HOJE, 20 * 60).falta.length], [HOJE, 5]);
  tudo(HOJE).forEach((x) => m.add(x));
  assert.equal(diaParaFechar(ctx(m), P, HOJE, 22 * 60), null);
});
