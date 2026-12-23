// Service worker (public/sw.js) num navegador de mentira: só o que decide recarregar a tela e o que sai no endereço "/".
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

function carregar({ caches = [], telas = [], pedidos = [] } = {}) {
  const ouve = {}, guardado = [];
  const cache = { put: async (k) => { guardado.push(k); }, match: async () => null, addAll: async () => {} };
  const self = {
    addEventListener: (t, f) => { ouve[t] = f; }, skipWaiting() {}, registration: {},
    clients: { claim: async () => {}, matchAll: async () => telas },
  };
  vm.runInNewContext(readFileSync(new URL("../public/sw.js", import.meta.url), "utf8"), {
    self, URL, Response, location: { origin: "https://mesa.test" },
    caches: { keys: async () => caches, delete: async () => true, open: async () => cache },
    fetch: async (r) => { pedidos.push(r.url || r); return { ok: true, type: "basic", clone: () => null }; },
  });
  return { guardado, disparar: async (tipo, extra = {}) => { let p; ouve[tipo]({ ...extra, waitUntil: (x) => { p = x; }, respondWith: (x) => { p = x; } }); return p; } };
}
const tela = (visibilityState) => ({ visibilityState, url: "https://mesa.test/", n: 0, async navigate() { this.n++; } });

test("versão nova não recarrega a tela que está à vista, só a que está em segundo plano", async () => {
  const vista = tela("visible"), fundo = tela("hidden");
  await carregar({ caches: ["pf-shell-antiga"], telas: [vista, fundo] }).disparar("activate");
  assert.deepEqual([vista.n, fundo.n], [0, 1]);
});

test("abrir pelo ícone (/) entrega a Mesa direto, sem a página de passagem", async () => {
  const pedidos = [], sw = carregar({ pedidos });
  await sw.disparar("fetch", { request: { url: "https://mesa.test/?aba=hoje", method: "GET", mode: "navigate" } });
  assert.deepEqual(pedidos, ["/v3/"]);
  assert.deepEqual(sw.guardado, ["/v3/"]);
});
