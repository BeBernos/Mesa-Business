// Ponta a ponta da nova Mesa (/v3/). Roda contra o `wrangler dev` (CI) com estado zerado.
// Uso: npm run dev   e em outro terminal:   SHOTS=pasta node test/e2e.v3.mjs [http://localhost:8787] [senha]
import { chromium } from "playwright";
import { readFileSync, writeFileSync } from "node:fs";

const [, , base = "http://localhost:8787", senha = "teste-local-123"] = process.argv;
const SHOTS = process.env.SHOTS || ".";
const erros = [];
const ok = (cond, msg) => { if (!cond) throw new Error("FALHOU: " + msg); console.log("✓", msg); };
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));

// plano de exemplo com as datas trazidas para hoje/amanhã
const tz = "America/Sao_Paulo";
const hoje = new Date().toLocaleDateString("en-CA", { timeZone: tz });
const amanha = new Date(Date.now() + 864e5).toLocaleDateString("en-CA", { timeZone: tz });
const plano = JSON.parse(readFileSync(new URL("../docs/exemplo-plano.json", import.meta.url), "utf8"));
Object.assign(plano, { inicio: hoje, fim: amanha });
plano.dias[0].data = hoje;
plano.dias[1].data = amanha;
plano.testes[0].doses[0].data = amanha;

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, timezoneId: tz, locale: "pt-BR" });
// aparelho já cadastrado (celular novo vai uma vez à antiga para a primeira configuração)
await ctx.addInitScript(() => { if (!localStorage.getItem("app_device_id")) localStorage.setItem("app_device_id", JSON.stringify("e2e-v3-um")); });
const p = await ctx.newPage();
p.on("pageerror", (e) => erros.push(e.message));
p.on("console", (m) => { if (m.type() === "error" && !/40[149]|423|503|ERR_INTERNET_DISCONNECTED/.test(m.text())) erros.push(m.text()); });
const shot = (n) => p.screenshot({ path: `${SHOTS}/${n}.png` });

// entrar, cadastrar o aparelho e publicar o plano (a tela de senha é a mesma da trava)
await p.request.post(base + "/api/login", { data: { password: senha } }).catch(() => {});
await p.request.put(base + "/api/devices/e2e-v3-um", { data: { name: "Teste", persons: ["rafael"], viewPerson: "rafael" } }).catch(() => {});
await p.goto(base + "/");
await p.waitForURL(/\/v3\//);
ok(true, "a Mesa abre na nova por padrão");
await p.waitForSelector("#bq-pass, .rings, .page", { timeout: 15000 });
if (await p.isVisible("#bq-pass")) { await p.fill("#bq-pass", senha); await p.click("#bq-senha button[type=submit]"); await p.waitForSelector("#bq-pass", { state: "detached" }); }
// já logado: cadastra o aparelho e publica o plano de dentro da página (mesmo cookie do app)
const st = await p.evaluate(async (pl) => {
  const h = { "content-type": "application/json" };
  const d = await fetch("/api/devices/e2e-v3-um", { method: "PUT", headers: h, body: JSON.stringify({ name: "Teste", persons: ["rafael"], viewPerson: "rafael" }) });
  const r = await fetch("/api/plan", { method: "POST", headers: h, body: JSON.stringify({ plano: pl }) });
  return `aparelho ${d.status}, plano ${r.status} ${r.ok ? "" : await r.text()}`;
}, plano);
console.log("início:", st);
await p.evaluate(() => ["app_log_rows", "app_log_pending", "app_log_since"].forEach((k) => localStorage.removeItem(k))); // começa do zero
await p.reload();
await p.waitForSelector(".rings").catch(async (e) => { await shot("v3-00-sem-hoje"); console.log("tela:", (await p.textContent("body")).slice(0, 300)); throw e; });
await pausa(1100);
ok((await p.$$eval(".rings.quatro circle:not(.tr)", (l) => l.length)) === 4, "Hoje: anéis de kcal, proteína, carbo e gordura");

const feitas = () => p.$$eval(".tl .meal.done", (l) => l.length);
const reg = (kind, k) => p.evaluate(([kind, k]) => { const r = JSON.parse(localStorage.app_log_rows || "{}"); const x = Object.values(r).find((r) => r.kind === kind && r.k === k && !r.deleted); return x ? x.v : null; }, [kind, k]);

// ---------- "comi" e desfazer ----------
const antes = await feitas();
await p.click(".tl [data-act=comi]:not([aria-pressed=true])");
await p.waitForSelector("#toast.on >> text=Marcado");
ok((await feitas()) === antes + 1, "comi marca a refeição");
await p.click("#toast button");
await pausa(300);
ok((await feitas()) === antes, "desfazer desmarca");

// o círculo de cada cartão (não só o "Comi" do cartão da vez) marca
const c0 = await feitas();
await p.click(".tl .meal [data-act=comi][aria-pressed=false]", { timeout: 5000 });
await pausa(200);
ok((await feitas()) === c0 + 1, "o círculo do cartão marca 'comi'");
await p.click("#toast button");
await pausa(200);
ok((await feitas()) === c0, "e o desfazer desmarca");

// ---------- tocar no aviso (iPhone não mostra botões): o app abre com as respostas ----------
// o que o service worker faz no toque: guarda o aviso e avisa a tela aberta
const tocarAviso = (d) => p.evaluate(async (d) => {
  await (await caches.open("pf-meta")).put("/__aviso", new Response(JSON.stringify({ ...d, tocado: Date.now() })));
  navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { type: "open", url: d.url } }));
}, d);
const refeicao = await p.getAttribute(".tl .meal [data-act=comi][aria-pressed=false]", "data-m");
const avisoRef = { kind: "meal", title: "Almoço às 13:00 (em 10 min)", body: "Arroz 80 g + Frango 120 g", url: `/?pessoa=rafael&dia=${hoje}`, snooze: true, eat: { day: hoje, person: "rafael", k: refeicao } };
await tocarAviso(avisoRef);
await p.waitForSelector("dialog.folha [data-act=aviso-resp]");
await pausa(400);
await shot("v3-15-aviso");
ok((await p.$$eval("dialog.folha [data-act=aviso-resp]", (l) => l.map((b) => b.dataset.v).join())) === "comi,pulei,adiar", "tocar no aviso da refeição abre Comi, Pulei e lembrar em 15 min");
await p.click("dialog.folha [data-v=comi]");
await p.waitForSelector("#toast.on >> text=Marcado");
ok((await reg("eaten", refeicao)) === "1", "Comi pela folha do aviso marca a refeição");
await tocarAviso(avisoRef);
await pausa(600);
ok(!(await p.isVisible("dialog.folha")), "aviso de refeição já marcada não pergunta de novo");
await p.click("#toast button");
await pausa(300);
ok((await feitas()) === c0, "e o desfazer volta");

// ---------- ficha da refeição ----------
// o cartão do "agora" abre a ficha tocando em qualquer parte (nome ou itens), como as outras refeições
if (await p.isVisible(".now .itens")) {
  await p.click(".now .itens");
  await p.waitForSelector("dialog.folha[open]");
  ok(true, "tocar nos itens do cartão 'agora' abre a ficha");
  await p.keyboard.press("Escape");
  await pausa(300);
}
const cafe = await p.getAttribute(".tl [data-act=ficha] >> nth=0", "data-m");
await p.click(".tl [data-act=ficha] >> nth=0");
await p.waitForSelector("dialog.folha >> text=Ingredientes");
await shot("v3-10-ficha");
ok(true, "tocar no cartão abre a ficha");
await p.click("dialog.folha [data-act=item] >> nth=0");
await p.waitForSelector("dialog.folha [data-act=parte-limpar]");
ok((await reg("partial", cafe)) !== null && (await reg("eaten", cafe)) === "1", "desmarcar um ingrediente grava 'só parte' e conta como feita");
await p.click("dialog.folha [data-act=parte-limpar]");
await pausa(200);
ok((await reg("partial", cafe)) === null && (await reg("eaten", cafe)) === null, "desfazer o 'só parte' volta ao estado de antes (nem parte, nem comi)");
// mensagens com a ficha aberta aparecem por cima dela (desmarcar um ingrediente avisa "Comeu parte")
await p.click("dialog.folha [data-act=item] >> nth=0");
await p.waitForSelector("#toast.on");
ok(await p.evaluate(() => { const t = document.getElementById("toast"), r = t.getBoundingClientRect(); const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!el && t.contains(el); }), "aviso aparece por cima da ficha aberta");
// o chip "Opção X de N" leva às opções sem mudar a aba
await p.click("dialog.folha [data-act=ver-opcoes]", { timeout: 5000 });
await pausa(200);
ok((await p.evaluate(() => location.hash)) !== "#opcoes", "chip de opções não troca a rota");
await p.waitForSelector("dialog.folha [data-act=trocar][data-i='1']");
await p.click("dialog.folha [data-act=trocar][data-i='1']");
await pausa(200);
ok((await reg("swap", cafe)) === "1" && (await reg("partial", cafe)) === null, "trocar a opção apaga o 'só parte'");
// comi outra coisa: busca na tabela offline (sem acento, maiúscula ou minúscula)
await p.click("dialog.folha [data-act=outra]");
await p.waitForSelector("dialog.folha [name=busca]");
await p.fill("dialog.folha [name=busca]", "BIG MAC");
await p.click("dialog.folha [data-act=outra-item] >> nth=0");
await p.click("dialog.folha [data-act=outra-mais]"); // ½ em ½: 1 → 1½
await p.click("dialog.folha [data-act=outra-mais]"); // → 2
await shot("v3-50-outra-busca");
await p.click("dialog.folha [data-act=outra-salvar]");
await pausa(300);
let o = JSON.parse((await reg("partial", cafe)) || "{}");
ok(o.outra === "2× Big Mac" && o.outraKcal > 900 && o.outraProt > 40 && o.outraCarb === 80 && o.outraGord === 54 && o.estimativa === true, "'comi outra coisa' pela busca grava kcal, proteína, carbo e gordura estimados (2 Big Mac)");
await p.click("#toast button");
await pausa(300);
ok((await reg("partial", cafe)) === null, "desfazer a outra coisa volta ao que era");
// estimar: tipo × tamanho → média da faixa
await p.click(".tl [data-act=ficha] >> nth=0");
await p.click("dialog.folha [data-act=outra]");
await p.click("dialog.folha [data-act=outra-modo][data-modo=estimar]");
await p.click("dialog.folha [data-act=outra-tipo][data-v=lanche]");
await p.click("dialog.folha [data-act=outra-tam][data-v=exagerei]");
await shot("v3-51-outra-estimar");
await p.click("dialog.folha [data-act=outra-salvar]");
await pausa(300);
o = JSON.parse((await reg("partial", cafe)) || "{}");
ok(o.outraKcal === 1000 && o.estimativa === true && o.faixa?.join("-") === "800-1200", "estimar 'lanche, exagerei' grava a média da faixa (1000 kcal)");
// texto livre: com itens na lista é preciso escolher um (nada de "comeu" com 0 kcal sem querer); busca sem acento
await p.click(".tl [data-act=ficha] >> nth=0");
await p.click("dialog.folha [data-act=outra]");
await p.fill("dialog.folha [name=busca]", "acai");
await p.waitForSelector("dialog.folha [data-act=outra-item] >> text=Açaí");
ok(await p.isDisabled("dialog.folha [data-act=outra-salvar]"), "busca sem acento acha o açaí, e Registrar espera escolher um item");
await p.fill("dialog.folha [name=busca]", "x-burguer da esquina");
await p.click("dialog.folha [data-act=outra-modo][data-modo=estimar]");
await p.click("dialog.folha [data-act=outra-tipo][data-v=lanche]");
await p.click("dialog.folha [data-act=outra-tam][data-v=normal]");
await p.click("dialog.folha [data-act=outra-salvar]");
await pausa(300);
o = JSON.parse((await reg("partial", cafe)) || "{}");
ok(/x-burguer da esquina/.test(o.outra) && o.outraKcal === 600, "estimar guarda o nome digitado junto da estimativa");
await pausa(300);
ok(await p.isVisible(`.tl .meal [data-m="${cafe}"] >> text=outra coisa`), "o cartão mostra 'outra coisa'");
// registros só com o nome (como os antigos): a Mesa estima pelo texto e grava uma vez
const semKcal = await p.evaluate(async (d) => {
  const { log } = await import("/js/sync.js");
  log.set("partial", d, "rafael", "teste-sem-kcal", JSON.stringify({ fora: [], outra: "Bife a parmegiana com arroz", outraKcal: 0, semKcal: true }));
  const n = await (await import("/v3/views/outra.js")).completarSemKcal();
  const v = JSON.parse(log.get("partial", d, "rafael", "teste-sem-kcal").v);
  log.del("partial", d, "rafael", "teste-sem-kcal");
  return { n, v };
}, hoje);
ok(semKcal.n === 1 && semKcal.v.outraKcal === 608 && !semKcal.v.semKcal && semKcal.v.fonte === "texto", "registro antigo sem kcal ganha a estimativa pelo texto (bife à parmegiana + arroz)");
const mista = await p.evaluate(async () => {
  const { somarTambem } = await import("/v3/views/outra.js");
  return somarTambem({ fora: [], outra: "Prato do restaurante", outraKcal: 0, semKcal: true }, { fora: [], outra: "Café", outraKcal: 90, estimativa: true });
});
ok(mista.outraKcal === 90 && mista.faltaKcal?.join() === "Prato do restaurante" && !mista.semKcal, "somar uma comida sem caloria a uma com caloria avisa que o total está incompleto");
// comi também: soma por cima do que já estava (aqui, da outra coisa) e, numa refeição limpa, mantém a refeição inteira
await p.click(".tl [data-act=ficha] >> nth=0");
await p.click("dialog.folha [data-act=tambem]");
await p.waitForSelector("dialog.folha >> text=além desta refeição");
await p.click("dialog.folha [data-act=outra-modo][data-modo=estimar]");
await p.click("dialog.folha [data-act=outra-tipo][data-v=doce]");
await p.click("dialog.folha [data-act=outra-tam][data-v=normal]");
await p.click("dialog.folha [data-act=outra-salvar]");
await pausa(300);
o = JSON.parse((await reg("partial", cafe)) || "{}");
ok(/x-burguer da esquina.* \+ Doce, normal/.test(o.outra) && o.outraKcal === 975, "'comi também' soma por cima da outra coisa (600 + 375 kcal)");
const almoco = await p.getAttribute(".tl [data-act=ficha] >> nth=1", "data-m");
await p.click(".tl [data-act=ficha] >> nth=1");
await p.click("dialog.folha [data-act=tambem]");
await p.fill("dialog.folha [name=busca]", "coxinha");
await p.click("dialog.folha [data-act=outra-item] >> nth=0");
await shot("v3-52-comi-tambem");
await p.click("dialog.folha [data-act=outra-salvar]");
await pausa(300);
o = JSON.parse((await reg("partial", almoco)) || "{}");
ok(o.tambem === true && !o.fora.length && o.outraKcal > 0 && (await reg("eaten", almoco)) === "1", "'comi também' numa refeição limpa: refeição inteira + o extra, marcada como feita");
ok(await p.isVisible(`.tl .meal [data-m="${almoco}"] >> text=comeu também`), "o cartão mostra 'comeu também'");
await p.click(".tl [data-act=ficha] >> nth=1");
await p.click("dialog.folha [data-act=item] >> nth=0");
await pausa(200);
o = JSON.parse((await reg("partial", almoco)) || "{}");
ok(o.fora.length === 1 && o.outraKcal > 0 && /oxinha/.test(o.outra), "desligar um ingrediente mantém o 'comi também'");
await p.click("dialog.folha [data-act=item] >> nth=0");
await pausa(200);
o = JSON.parse((await reg("partial", almoco)) || "{}");
ok(o.tambem === true && !o.fora.length && o.outraKcal > 0, "religar o ingrediente volta à refeição inteira + o extra");
await p.keyboard.press("Escape");
await p.waitForSelector("dialog.folha", { state: "detached" }).catch(() => {});

// comemos fora: uma anotação para todos, com a porção de cada um, e o Desfazer de todos
await p.waitForSelector("#toast.on", { state: "hidden", timeout: 8000 }).catch(() => {});
await p.click("[data-act=mais]");
await p.click("dialog.folha [data-act=mais-fora]");
await p.click("dialog.folha [data-act=outra-ref] >> text=Jantar");
ok(await p.isVisible("dialog.folha >> text=sem refeição nesse horário"), "'comemos fora' avisa quem não tem refeição naquele horário");
await p.click("dialog.folha [data-act=outra-ref] >> text=Almoço");
await p.fill("dialog.folha [name=busca]", "classic cheeseburger");
await p.click("dialog.folha [data-act=outra-item] >> nth=0");
await p.click("dialog.folha [data-act=outra-junto][data-p=marina][data-v='0.5']");
await p.click("dialog.folha [data-act=outra-junto][data-p=theo][data-v=pouco]");
await shot("v3-53-comemos-fora");
const foraDe = () => p.evaluate(async () => { const { log } = await import("/js/sync.js"); return Object.fromEntries(log.all("partial", (x) => String(x.v).includes("Cheeseburger (App")).map((x) => [x.person, { ...JSON.parse(x.v), aceite: log.get("aceite", x.day, x.person, x.k)?.v, comeu: log.get("eaten", x.day, x.person, x.k)?.v }])); });
await p.click("dialog.folha [data-act=outra-salvar]");
await p.waitForSelector("dialog.folha [role=alert] >> text=alergia a ovo");
ok(!Object.keys(await foraDe()).length, "comida que costuma levar ovo para o Theo: avisa antes de anotar");
await shot("v3-54-alergia");
await p.click("dialog.folha [data-act=outra-salvar]");
await pausa(300);
o = await foraDe();
ok(o.rafael?.outraKcal === 1220 && o.marina?.outraKcal === 610 && /^½× /.test(o.marina.outra) && o.marina.comeu === "1", "'comemos fora' anota para a Marina a metade da porção");
ok(o.theo?.aceite === "pouco" && !o.theo.outraKcal && o.theo.semKcal && await p.evaluate(async () => (await import("/v3/views/outra.js")).completarSemKcal()) === 0, "para o Theo, só como comeu, sem calorias");
await p.click("#toast button");
await pausa(300);
ok(!Object.keys(await foraDe()).length, "desfazer o 'comemos fora' desfaz para todos");

// ---------- segurar, gestos, dia futuro, preparo ----------
const n0 = await feitas();
// o aviso da ação anterior fica 5 s embaixo; dependendo da hora do dia o cartão cai sob ele e o toque pega o aviso
await p.waitForSelector("#toast.on", { state: "hidden", timeout: 8000 }).catch(() => {});
const alvo = await p.$(".tl .meal:not(.done) .corpo");
await alvo.scrollIntoViewIfNeeded();
await p.evaluate((el) => el.scrollIntoView({ block: "center" }), alvo);
const bx = await alvo.boundingBox();
await p.mouse.move(bx.x + 30, bx.y + 15);
await p.mouse.down();
await pausa(700);
await p.mouse.up();
await p.waitForSelector("dialog.folha [data-act=comi-ficha]");
ok((await feitas()) === n0 && (await p.isVisible("dialog.folha >> text=Só parte")), "segurar abre as ações sem marcar 'comi'");
await shot("v3-11-acoes");
await p.keyboard.press("Escape");
await pausa(300);
const cdp = await ctx.newCDPSession(p);
// no toque, segurar não gera clique depois; o próximo toque (o "Comi" das ações) tem que valer
const b2 = await (await p.$(".tl .meal:not(.done) .corpo")).boundingBox();
await p.dispatchEvent(".tl .meal:not(.done) .corpo >> nth=0", "pointerdown", { clientX: b2.x + 30, clientY: b2.y + 15 });
await pausa(700);
await p.dispatchEvent(".tl .meal:not(.done) .corpo >> nth=0", "pointerup", { clientX: b2.x + 30, clientY: b2.y + 15 });
await p.waitForSelector("dialog.folha [data-act=comi-ficha]");
await p.click("dialog.folha [data-act=comi-ficha]");
await pausa(300);
ok((await feitas()) === n0 + 1, "depois de segurar, o toque em 'Comi' das ações vale");
await p.click("#toast button");
await pausa(300);
const arrastar = async (x0, y0, x1, y1) => {
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x0, y: y0 }] });
  for (let i = 1; i <= 6; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x0 + ((x1 - x0) * i) / 6, y: y0 + ((y1 - y0) * i) / 6 }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
};
const dia = () => p.getAttribute(".days [aria-current=date]", "data-d");
ok((await dia()) === hoje, "abre em hoje");
// desmarca o café (07:00) para ter uma refeição passada sem marcar
if ((await reg("eaten", cafe)) === "1") { await p.click(`.tl [data-act=comi][data-m="${cafe}"]`); await pausa(200); }
await arrastar(330, 600, 120, 610);
await pausa(400);
// antes de ver amanhã: se alguma refeição de hoje já passou sem marcar, a Mesa pergunta (depende da hora do teste)
if (await p.isVisible("dialog.folha >> text=Antes de ver amanhã")) {
  await shot("v3-13-antes-de-amanha");
  const pend = await p.$$eval("dialog.folha .rows .row", (l) => l.length);
  await p.click("dialog.folha [data-act=amanha-comi]");
  await pausa(300);
  ok(pend > 0 && (await dia()) === amanha && !(await p.isVisible("dialog.folha[open]")), "'comi como o plano' marca o que já passou e vai para amanhã");
  await arrastar(120, 600, 330, 605); await pausa(400);
  await arrastar(330, 600, 120, 610); await pausa(400);
  ok(!(await p.isVisible("dialog.folha[open]")), "a pergunta não volta no mesmo dia");
} else console.log("· sem refeição passada sem marcar agora: pergunta de amanhã não testada nesta hora");
ok((await dia()) === amanha, "deslizar para a esquerda vai ao dia seguinte");
ok((await p.isVisible("text=Planejado")) && !(await p.isVisible(".bottle")) && !(await p.isVisible(".now")), "dia futuro: planejado, sem garrafa nem cartão da vez");
ok(await p.evaluate(() => { const d = document.querySelector("details.regras-dia"); return d && !d.open; }), "as regras do plano ficam recolhidas");
await shot("v3-12-amanha");
const eatenAmanha = () => p.evaluate((d) => Object.values(JSON.parse(localStorage.app_log_rows || "{}")).filter((r) => r.kind === "eaten" && r.day === d && !r.deleted).length, amanha);
await p.click(".tl [data-act=comi] >> nth=0");
await pausa(200);
ok((await eatenAmanha()) === 0 && (await p.isVisible("#toast >> text=ainda não chegou")), "dia futuro: não deixa marcar 'comi' e explica");
await arrastar(120, 600, 330, 605);
await pausa(400);
ok((await dia()) === hoje, "deslizar para a direita volta");
if (await p.isVisible("[data-act=preparo]")) {
  await p.click("[data-act=preparo]");
  await p.waitForSelector("dialog.folha >> text=Preparo de hoje");
  await p.click("dialog.folha [data-act=cozinha]");
  await p.waitForSelector(".cozinha");
  ok(true, "preparo abre o modo cozinha");
  await p.keyboard.press("Escape"); // o mesmo caminho do "voltar" do Android
  await p.waitForSelector(".cozinha", { state: "detached" });
  ok(true, "Esc (ou o 'voltar' do celular) fecha o modo cozinha");
}

// ---------- tela infantil do Theo ----------
await p.click(".who [data-p=theo]");
await pausa(600);
ok(await p.evaluate(() => document.body.classList.contains("crianca")), "Theo: a pele infantil entra sozinha");
ok((await p.isVisible(".hi .urso")) && (await p.isVisible("text=Alergia a ovo")), "Theo: Ursinho no topo e a alergia à vista");
ok(!/\bkcal\b/.test(await p.textContent("#app")), "Theo: nenhuma caloria na tela");
await shot("v3-20-theo");
const refD = await p.getAttribute(".tl [data-act=aceite][data-v=pouco] >> nth=0", "data-m");
await p.click(".tl [data-act=aceite][data-v=pouco] >> nth=0");
await pausa(300);
ok((await reg("aceite", refD)) === "pouco" && (await reg("eaten", refD)) === "1", "Theo: 'comeu pouco' grava");
ok(await p.isVisible(`.tl [data-act=aceite][data-v=pouco][data-m="${refD}"][aria-pressed=true]`), "Theo: a carinha escolhida fica marcada");
await p.click(`.tl [data-act=aceite][data-v=pouco][data-m="${refD}"]`);
await pausa(300);
ok((await reg("eaten", refD)) === null, "Theo: tocar de novo desmarca");
await p.waitForSelector("#toast.on", { state: "hidden", timeout: 8000 }).catch(() => {});
await p.evaluate(() => document.querySelector(".tl .corpo").scrollIntoView({ block: "center" }));
const bd = await (await p.$(".tl .corpo")).boundingBox();
await p.mouse.move(bd.x + 20, bd.y + 10);
await p.mouse.down();
await pausa(700);
await p.mouse.up();
await p.waitForSelector("dialog.folha [data-act=comi-ficha]");
ok(!(await p.isVisible("dialog.folha >> text=Outra coisa")), "Theo: segurar não oferece 'Outra coisa' (que mostra calorias)");
await p.keyboard.press("Escape");
await pausa(300);
await p.setViewportSize({ width: 280, height: 640 });
await p.evaluate(() => { document.documentElement.style.fontSize = "130%"; });
await pausa(400);
ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "Theo, fonte grande: cabe na largura");
await p.screenshot({ path: `${SHOTS}/v3-21-theo-fonte.png`, fullPage: true });
await p.evaluate(() => { document.documentElement.style.fontSize = ""; });
await p.setViewportSize({ width: 412, height: 915 });
await p.click(".who [data-p=rafael]");
await pausa(400);
ok(!(await p.evaluate(() => document.body.classList.contains("crianca"))), "voltar ao Rafael volta à pele escura");

// ---------- água: ajustes por pessoa e sequência de dias na meta ----------
await p.evaluate(() => { location.hash = "ajustes"; });
// a seção abre com o padrão e redesenha quando a config chega do servidor: espera ela chegar antes de editar
const cfgCarregou = p.waitForResponse((r) => r.url().includes("/api/agua-cfg/rafael") && r.request().method() === "GET");
await p.click("[data-act=aj-sec][data-s=agua]");
await cfgCarregou;
await pausa(100);
await p.waitForSelector("[data-agua] [name=acorda]");
ok((await p.inputValue("[data-agua] [name=acorda]")) === "07:00" && (await p.inputValue("[data-agua] [name=dorme]")) === "22:00", "Ajustes da água abrem com 07:00–22:00");
await p.fill("[data-agua] [name=acorda]", "06:30");
await p.dispatchEvent("[data-agua] [name=acorda]", "change");
// a gravação vai pela rede: espera até 5 s em vez de um tempo fixo
const acorda = () => p.evaluate(() => fetch("/api/agua-cfg/rafael").then((r) => r.json()).then((j) => j.acorda));
for (let i = 0; i < 25 && (await acorda()) !== "06:30"; i++) await pausa(200);
ok((await acorda()) === "06:30", "mudar o horário de acordar grava no servidor");
await shot("v3-40-ajustes-agua");
const diaAntes = (n) => new Date(Date.now() - n * 864e5).toLocaleDateString("en-CA", { timeZone: tz });
await p.evaluate((ops) => fetch("/api/log", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ops }) }),
  [1, 2, 3].map((n) => ({ kind: "water", day: diaAntes(n), person: "rafael", k: "", v: "4000" })));
await p.evaluate(() => { location.hash = "hoje"; });
await p.reload();
await p.waitForSelector(".bottle");
await pausa(500);
ok(/3 dias seguidos/.test(await p.textContent(".hoje-agua")), "a água mostra a sequência de 3 dias na meta");
await shot("v3-41-sequencia");
// painel: uma linha só no celular; com fonte grande, quebra em vez de espremer
const painel = () => p.evaluate(() => { const r = (s) => document.querySelector(".painel " + s).getBoundingClientRect(); const a = r(".rings"), l = r(".lidos"), b = r(".bottle");
  return { linha: a.right <= l.left && l.right <= b.left && b.top < a.bottom && l.top < a.bottom, cortado: [...document.querySelectorAll(".painel .lidos *")].some((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== "inline"), sobra: document.documentElement.scrollWidth > innerWidth + 1 }; });
for (const [w, fonte] of [[412, "100%"], [360, "100%"], [360, "130%"]]) {
  await p.setViewportSize({ width: w, height: 915 });
  await p.evaluate((f) => { document.documentElement.style.fontSize = f; }, fonte);
  await pausa(300);
  const v = await painel();
  await shot(`v3-42-painel-${w}-${parseInt(fonte)}`);
  ok((v.linha || fonte !== "100%") && !v.cortado && !v.sobra, `painel em ${w} px, fonte ${fonte}: ${v.linha ? "numa linha" : "quebra a linha"}, sem cortar`);
}
await p.evaluate(() => { document.documentElement.style.fontSize = ""; });
await p.setViewportSize({ width: 412, height: 915 });

// ---------- sintomas e tratamento (Fase 5) ----------
const regsDe = (kind) => p.evaluate((kind) => Object.values(JSON.parse(localStorage.app_log_rows || "{}")).filter((r) => r.kind === kind && !r.deleted), kind);
await p.click("[data-act=mais]");
await p.click("dialog.folha [data-act=mais-sintoma]");
await p.click("dialog.folha [data-act=sint-tipo][data-v=gases]");
await p.click("dialog.folha [data-act=sint-int][data-v=media]");
await shot("v3-60-sintoma");
await p.click("dialog.folha [data-act=sint-salvar]");
await pausa(400);
const sint = (await regsDe("symptom")).map((r) => JSON.parse(r.v));
ok(sint.some((s) => s.tipo === "gases" && s.intensidade === "media" && s.nivel === "moderado"), "o + anota um sintoma (e mantém o nível para a Mesa antiga)");
ok(await p.isVisible(".tl .nota >> text=Gases"), "o sintoma aparece na linha do tempo");
await p.click("[data-act=mais]");
await p.click("dialog.folha [data-act=mais-alerta]");
await p.click("dialog.folha [data-act=sint-tipo][data-v=febre]");
await p.click("dialog.folha [data-act=sint-salvar]");
await p.waitForSelector("#toast.on");
ok(/Sinal de alerta: procure um médico/.test(await p.textContent("#toast")), "o aviso do alerta não sugere esperar");
await pausa(300);
ok(await p.isVisible("text=procure um médico"), "sinal de alerta mostra 'procure um médico'");
ok(!/Febre \(forte\)/.test(await p.textContent("#app")), "sinal de alerta sem intensidade inventada");
// cadastro do tratamento nos Ajustes → cartão e dose na Hoje
await p.evaluate(() => { location.hash = "ajustes"; });
await p.click("[data-act=aj-sec][data-s=tratamento]");
ok(await p.isChecked("[data-intestino=rafael]"), "Ajustes: acompanhar o intestino vem ligado para adulto");
await p.click("[data-act=trat-novo]");
await p.fill("[data-trat] [name=nome]", "Berberina + alicina");
await p.fill("[data-trat] [name=dose0]", "Berberina");
await p.selectOption("[data-trat] [name=quando0]", "cafe");
await p.fill("[data-trat] [name=dose1]", "Alicina");
await p.selectOption("[data-trat] [name=quando1]", "horario");
await p.fill("[data-trat] [name=hora1]", "07:30");
await shot("v3-61-tratamento-ajustes");
await p.click("[data-act=trat-salvar]");
await pausa(500);
const trat1 = await p.evaluate(() => fetch("/api/tratamento/rafael").then((r) => r.json()));
ok(trat1.nome === "Berberina + alicina" && trat1.doses.length === 2 && trat1.doses.every((d) => !/^d\d$/.test(d.id)), "tratamento cadastrado no servidor, com ids próprios por dose");
await p.click("[data-act=trat-editar]");
ok((await p.inputValue("[data-trat] [name=quando1]")) === "horario" && (await p.inputValue("[data-trat] [name=hora1]")) === "07:30", "editar mantém a dose com horário");
await p.click("[data-act=trat-salvar]");
await pausa(400);
ok(JSON.stringify((await p.evaluate(() => fetch("/api/tratamento/rafael").then((r) => r.json()))).doses) === JSON.stringify(trat1.doses), "salvar sem mudar nada mantém os ids das doses");
await p.evaluate(() => { location.hash = "hoje"; });
await p.waitForSelector("text=Tratamento · dia 1 de 28");
await p.waitForSelector(".tl .dose >> text=Berberina");
ok(await p.isVisible(".tl .dose >> text=07:30"), "dose com horário aparece com o horário");
await shot("v3-62-tratamento-hoje");
await p.click(".tl .dose [data-act=dose]");
await pausa(300);
ok((await regsDe("dose")).some((r) => r.v === "1"), "'Tomei' grava a dose");
await p.click("[data-act=mais]");
await p.click("dialog.folha [data-act=mais-efeito]");
await p.fill("dialog.folha [name=efeito]", "enjoo leve");
await p.click("dialog.folha [data-act=efeito-salvar]");
await pausa(300);
ok((await regsDe("sideeffect")).some((r) => JSON.parse(r.v).texto === "enjoo leve"), "efeito colateral anotado pelo +");
// fim do tratamento: "Parar no fim" e depois "Estender" volta a valer
const diasAtras = (n) => new Date(Date.now() - n * 864e5).toLocaleDateString("en-CA", { timeZone: tz });
await p.evaluate(async (inicio) => { const t = await fetch("/api/tratamento/rafael").then((r) => r.json()); await fetch("/api/tratamento/rafael", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...t, inicio }) }); }, diasAtras(26));
await p.reload();
await p.waitForSelector("[data-act=trat-parar]");
const gravouTrat = () => p.waitForResponse((r) => r.request().method() === "PUT" && r.url().includes("/api/tratamento/")); // a máquina do CI às vezes demora 1 s
await Promise.all([gravouTrat(), p.click("[data-act=trat-parar]")]);
await pausa(400);
await Promise.all([gravouTrat(), p.click("[data-act=trat-estender]")]);
const trat2 = await p.evaluate(() => fetch("/api/tratamento/rafael").then((r) => r.json()));
ok(trat2.fim == null && trat2.dias === 42, "estender depois de 'parar no fim' desfaz o fim e soma 2 semanas");
// o + só aparece no dia de hoje (anotar no dia certo)
// deslizando (no domingo, amanhã já é da outra semana e não está na faixa de dias)
await arrastar(330, 600, 120, 610); await pausa(400);
ok((await dia()) === amanha && !(await p.isVisible(".fab")), "o + não aparece em outro dia");
await arrastar(120, 600, 330, 605); await pausa(400);

// ---------- Diário + Claude (Fase 6) ----------
await p.evaluate(() => { location.hash = "diario"; });
await p.waitForSelector("[data-act=fechar-dia]");
await p.click("[data-act=fechar-dia]");
await p.click("dialog.folha [data-act=dia-humor][data-v=bem]");
await p.click("dialog.folha [data-act=dia-energia][data-v='4']");
await p.click("dialog.folha [data-act=dia-bristol][data-v='4']");
await p.click("dialog.folha [data-act=dia-sint][data-s=gases][data-v='2']");
await shot("v3-70-fechar-dia");
await p.click("dialog.folha [data-act=dia-salvar]");
await pausa(400);
const fech = JSON.parse((await regsDe("day"))[0]?.v || "{}");
ok(fech.humor === "bem" && fech.energia === 4 && fech.bristol === 4 && fech.sintomas?.gases === 2, "fechar o dia grava humor, energia, Bristol e a nota dos sintomas");
ok(await p.isVisible(".diario-dia >> text=😊"), "o dia fechado aparece no Diário");
const ontem = new Date(Date.now() - 864e5).toLocaleDateString("en-CA", { timeZone: tz });
await p.click(`[data-act=fechar-dia][data-d="${ontem}"]`);
await p.click("dialog.folha [data-act=dia-humor][data-v=mal]");
await p.click("dialog.folha [data-act=dia-salvar]");
await pausa(400);
ok((await regsDe("day")).some((r) => r.day === ontem && JSON.parse(r.v).humor === "mal"), "dá para fechar o dia anterior pelo Diário");
await p.click("[data-act=fechar-semana]");
// na segunda de manhã fecha a semana passada, que pode não ter plano (sem "adesão" no resumo)
await p.waitForSelector("dialog.folha >> text=Como foi a semana?");
await p.fill("dialog.folha [name=semana]", "Semana boa, menos gases");
await p.click("dialog.folha [data-act=semana-salvar]");
await p.waitForSelector("dialog.folha a[href^='https://claude.ai/new?q=']");
ok(true, "fechar a semana grava e oferece pedir a análise ao Claude");
const sem = (await regsDe("week"))[0];
const domingo = (() => { const d = new Date(hoje + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + ((7 - d.getUTCDay()) % 7)); return d.toISOString().slice(0, 10); })();
ok(JSON.parse(sem?.v || "{}").texto === "Semana boa, menos gases" && (sem.day === domingo || sem.day < hoje), "a semana fica gravada no domingo que a termina");
await p.keyboard.press("Escape");
await pausa(300);
ok(await p.isVisible(".sint-grafico"), "gráfico de sintomas por semana no Diário");
await p.click("[data-act=analise-periodo][data-v=mes-passado]");
const pedidoMes = decodeURIComponent((await p.getAttribute(".diario a[href^='https://claude.ai/new?q=']", "href")).split("q=")[1]);
ok(/^Analise o mês de \S+ de .*contexto_da_familia com de="\d{4}-\d{2}-01"/.test(pedidoMes) && await p.isVisible("[data-act=analise-periodo][data-v=mes-passado].on"),
  "Diário: dá para pedir a análise do mês passado (e o pedido leva as datas)");
await p.click("[data-act=analise-periodo][data-v=semana-passada]");
ok(/^Analise a semana passada/.test(decodeURIComponent((await p.getAttribute(".diario a[href^='https://claude.ai/new?q=']", "href")).split("q=")[1])), "Diário: e da semana passada");
await shot("v3-71-diario");
// análise do Claude: pelo conector (CI) ou semeada na API falsa (local)
await p.evaluate(async () => {
  const m = await fetch("/api/mcp").then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const a = { pessoa: "rafael", titulo: "Semana de teste", texto: "Água melhorou e os gases caíram." };
  if (m?.url) await fetch(new URL(m.url).pathname, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "gravar_analise", arguments: { ...a, so_validar: false } } }) });
  else await fetch("/__fake/analise", { method: "POST", body: JSON.stringify(a) });
});
await p.evaluate(() => { location.hash = "hoje"; });
await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); // voltou para o app: busca as análises de novo (sem recarregar)
await p.waitForSelector("dialog.folha [data-act=ler-analise]", { timeout: 8000 });
ok(await p.isVisible("dialog.folha >> text=O Claude deixou uma análise para você"), "análise não lida chega sozinha numa janela");
await p.keyboard.press("Escape");
await p.waitForSelector("dialog.folha", { state: "detached" }); // o cartão só é garantido depois que a janela fecha (ela redesenha a Hoje)
ok(await p.isVisible("[data-act=ler-analise]"), "e também fica como cartão na Hoje");
await p.click("[data-act=ler-analise]");
await p.waitForSelector("dialog.folha >> text=os gases caíram");
await p.keyboard.press("Escape");
await pausa(400);
ok(!(await p.isVisible("[data-act=ler-analise]")), "depois de lida, o cartão sai da Hoje");
// sem conector: colar a resposta
await p.evaluate(() => { location.hash = "diario"; });
await p.click("[data-act=colar-analise]");
await p.fill("dialog.folha [name=resposta]", "Resposta colada do Claude");
await p.click("dialog.folha [data-act=colar-salvar]");
await p.waitForSelector("dialog.folha", { state: "detached" }); // a folha só fecha depois que o servidor gravou
ok(await p.isVisible(".diario >> text=Resposta colada do Claude"), "a resposta colada vira uma análise no Diário");
await p.click("[data-act=analise-quem][data-v=familia]");
const pedidoFam = decodeURIComponent((await p.getAttribute(".diario a[href^='https://claude.ai/new?q=']", "href")).split("q=")[1]);
ok(/^Analise a semana passada da família inteira/.test(pedidoFam) && /pessoa="familia"/.test(pedidoFam) && await p.isVisible(".diario >> text=/Rafael: (adesão|sem plano)/"),
  "Diário: dá para pedir a análise da família (o pedido diz onde gravar)");
await shot("v3-72-diario-familia");
// o que era da aba Saúde agora fica no Diário: peso, testes de reintrodução, sintomas anotados
await p.click("[data-act=peso]");
await p.fill("dialog.folha [name=kg]", "82,4");
await p.click("dialog.folha [data-act=peso-salvar]");
await pausa(300);
ok((await regsDe("weight")).some((r) => r.v === "82.4"), "registrar peso pelo Diário");
ok(await p.isVisible(".diario >> text=82,4"), "o peso aparece no Diário");
await p.evaluate(async () => { // cinco semanas de pesagens caindo ~0,4 kg por semana, com o sobe e desce de um dia para o outro
  const { log } = await import("/js/sync.js"), { hoje } = await import("/js/state.js"), { somaDias } = await import("/js/plan.js");
  [[35, 84.6], [34, 84.1], [27, 84.3], [20, 83.4], [13, 83.6], [6, 82.8], [5, 83.3]].forEach(([n, v]) => log.set("weight", somaDias(hoje(), -n), "rafael", "", String(v)));
});
await pausa(300);
ok(/Tendência das últimas semanas: cai 0,\d kg por semana/.test(await p.textContent(".diario")), "o peso mostra a tendência, não só a última pesagem");
await p.locator(".peso-linha").scrollIntoViewIfNeeded();
await shot("v3-73-peso");
ok(await p.isVisible(".diario >> text=Testes de reintrodução"), "os testes de reintrodução estão no Diário");
const nSint = (await regsDe("symptom")).length;
await p.click(".diario [data-act=sintoma-del] >> nth=0");
await pausa(300);
ok((await regsDe("symptom")).length === nSint - 1, "apagar um sintoma anotado");
await p.click("#toast button");
await pausa(300);
ok((await regsDe("symptom")).length === nSint, "e desfazer traz de volta");
await p.evaluate(() => { location.hash = "hoje"; });

// ---------- Plano e Compras (Fase 7) ----------
await p.evaluate(() => { location.hash = "plano"; });
await p.waitForSelector(".grade");
ok((await p.$$(".grade .bola")).length > 0, "o Plano mostra a semana em grade com as bolinhas das refeições");
await shot("v3-80-plano");
await p.fill("[name=busca-plano]", "frango");
await p.waitForSelector("[data-act=busca-ir]");
ok((await p.$$("[data-act=busca-ir]")).length > 0, "a busca acha em que dias tem frango");
await p.fill("[name=busca-plano]", "");
{
  await p.waitForSelector("[data-act=lote]");
  await p.click("[data-act=lote] >> nth=0");
  await p.waitForSelector("dialog.folha >> text=Quanto fazer");
  ok(true, "Cozinha da semana mostra quanto fazer no lote");
  await p.keyboard.press("Escape");
  await pausa(300);
}
await p.click(`.grade [data-act=plano-dia][data-d="${amanha}"]`);
await pausa(300);
ok((await p.evaluate(() => location.hash)) === "#hoje" && (await p.getAttribute(".days [aria-current=date]", "data-d")) === amanha, "tocar num dia da grade abre a Hoje nesse dia");
await arrastar(120, 600, 330, 605); await pausa(400); // de volta a hoje (no domingo, hoje não está na faixa da semana de amanhã)
await p.evaluate(() => { location.hash = "plano"; });
await p.click("[data-act=fechar-mes]");
await p.waitForSelector("dialog.folha a[href^='https://claude.ai/new?q=']");
ok(await p.isVisible("dialog.folha >> text=adesão"), "fechamento do mês mostra o resumo e o pedido do próximo plano");
await p.keyboard.press("Escape");
await pausa(300);
await p.evaluate(() => { window.print = () => {}; });
await p.click("[data-act=imprimir]");
ok(await p.evaluate(() => !!document.getElementById("impressao")?.textContent.includes("Compras")), "imprimir monta o cardápio e as compras da semana");
await p.emulateMedia({ media: "print" });
ok(await p.isVisible("#impressao") && !(await p.isVisible(".nav")), "na impressão aparece só o cardápio (não a página em branco)");
await p.emulateMedia({ media: "screen" });
await p.evaluate(() => { const el = document.getElementById("impressao"); if (el) el.parentNode.removeChild(el); });
await p.evaluate(() => { location.hash = "compras"; });
await p.waitForSelector(".compras [data-act=pegar]");
await shot("v3-81-compras");
const k1 = await p.getAttribute(".compras [data-act=pegar] >> nth=0", "data-k");
await p.click(".compras [data-act=pegar] >> nth=0");
await pausa(200);
ok((await regsDe("shop")).some((r) => r.k === k1 && r.v === "1"), "tocar no item põe no carrinho (mesmo registro da antiga)");
const pego = (k) => p.getAttribute(`.compras [data-act=pegar][data-k="${k}"]`, "aria-pressed");
await p.click(".compras [data-act=cmp-semana][data-n=tudo]");
ok((await pego(k1)) === "true", "o que foi comprado na semana aparece comprado em 'Tudo'");
await p.click(".compras [data-act=cmp-filtro][data-p=rafael]");
const k3 = await p.getAttribute('.compras [data-act=pegar][aria-pressed="false"] >> nth=0', "data-k");
await p.click(`.compras [data-act=pegar][data-k="${k3}"]`);
await pausa(200);
ok((await pego(k3)) === "true" && (await regsDe("shop")).some((r) => r.k === k3 && r.person === "rafael"), "com uma pessoa escolhida, a marca é só dela");
await p.click('.compras [data-act=cmp-filtro][data-p=""]');
await shot("v3-82-compras-tudo");
await p.click(".compras [data-act=cmp-semana][data-n='1']");
const k2 = await p.getAttribute(".compras [data-act=casa] >> nth=0", "data-k");
await p.click(".compras [data-act=casa] >> nth=0");
await pausa(200);
ok((await regsDe("shop")).some((r) => r.k === k2 && r.v === "casa") && (await p.isVisible("text=Já tem em casa")), "'já tenho em casa' tira o item da conta");
await p.fill(".compras [name=extra]", "Papel-toalha");
await p.press(".compras [name=extra]", "Enter"); // o Enter do teclado do celular adiciona
await pausa(200);
ok(await p.isVisible(".compras >> text=Papel-toalha"), "dá para adicionar um item extra");
ok(/Swift: \d+ (pacotes?|peças?) de /.test(await p.textContent(".compras")), "a carne aparece em embalagens da Swift");
ok(await p.isVisible(".compras [data-act=cmp-trocas]"), "a lista tem a opção de seguir as trocas");
await p.click('.compras [data-act=cmp-semana][data-n^="m:"] >> nth=0');
await pausa(200);
const mesNome = await p.getAttribute('.compras [data-act=cmp-semana][data-n^="m:"] >> nth=0', "aria-label");
ok((await p.getAttribute('.compras [data-act=cmp-semana][data-n^="m:"] >> nth=0', "aria-pressed")) === "true" && (await p.isVisible(`.compras >> text=${mesNome} ·`)), "Compras: dá para ver a lista do mês");
await p.evaluate(() => { location.hash = "hoje"; });

// ---------- computador: Hoje em duas colunas, nada vaza para os lados ----------
await p.setViewportSize({ width: 1440, height: 900 });
await p.evaluate(() => { location.hash = "hoje"; });
await pausa(500);
const lado = await p.evaluate(() => { const a = document.querySelector(".hoje-pc .col-a").getBoundingClientRect(), b = document.querySelector(".hoje-pc .col-b").getBoundingClientRect(); return b.left > a.right - 1 && Math.abs(a.top - b.top) < 60; });
ok(lado, "computador: painel e linha do tempo lado a lado");
ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "computador: nada vaza para os lados");
await p.screenshot({ path: `${SHOTS}/v3-90-computador.png` });
await p.setViewportSize({ width: 412, height: 915 });
await pausa(300);

// ---------- novidades da nova Mesa: só para quem ligou, uma vez por versão ----------
await p.evaluate(() => localStorage.setItem("app_versao_vista", JSON.stringify("3.0.0-beta.1")));
await p.reload();
await p.waitForSelector("dialog.folha >> text=Novidades");
ok(await p.isVisible("dialog.folha >> text=Ursinho"), "novidades da v3 aparecem ao abrir uma versão nova");
await shot("v3-30-novidades");
await p.keyboard.press("Escape");
await p.reload();
await p.waitForSelector(".tl");
await pausa(500);
ok(!(await p.isVisible("dialog.folha")), "e não reaparecem depois de vistas");

// ---------- abrir o app: um carregamento só ----------
await p.evaluate(() => navigator.serviceWorker.ready);
const espia = await ctx.newPage();
await espia.addInitScript(() => {
  const d = Object.getOwnPropertyDescriptor(Element.prototype, "innerHTML");
  let ultimo = null;
  window.__desenhos = { total: 0, repetidos: 0 };
  Object.defineProperty(Element.prototype, "innerHTML", { ...d, set(v) {
    if (this.id === "app") { window.__desenhos.total++; if (v === ultimo) window.__desenhos.repetidos++; ultimo = v; }
    d.set.call(this, v);
  } });
});
let paginas = 0;
espia.on("framenavigated", () => paginas++);
await espia.goto(base + "/");
await espia.waitForSelector(".tl");
await pausa(2500);
const des = await espia.evaluate(() => window.__desenhos);
ok(paginas === 1, `abrir pelo ícone carrega uma página só (${paginas})`);
ok(des.total > 0 && des.repetidos === 0, `abrir não redesenha a mesma tela (${des.repetidos} repetidos de ${des.total})`);
await espia.close();

// ---------- etapas das tarefas seguintes entram aqui ----------

// ---------- Ajustes completos (Fase 8) — o que era da Mesa antiga ----------
const real = (await p.evaluate(() => fetch("/api/vapid").then((r) => r.status))) === 200; // falso = API de teste local (sem Worker)
await p.evaluate(() => { location.hash = "ajustes"; });
await p.click("[data-act=aj-menu]").catch(() => {});
await p.waitForSelector("[data-act=aj-sec][data-s=avisos]");
await shot("v3-95-ajustes");
ok(await p.evaluate(() => { const b = document.querySelector(".perfil"), av = b?.querySelector(".av"); return !!av && getComputedStyle(b).display === "flex" && av.getBoundingClientRect().width >= 40; }), "Ajustes: o cartão deste celular tem avatar e fica em linha");
// a lista demora a chegar de propósito: o que já foi digitado não pode sumir quando ela chega
await p.route("**/api/ideias", async (r) => { if (r.request().method() === "GET") await pausa(900); await r.continue(); });
await p.click("[data-act=aj-sec][data-s=ideias]");
await p.fill("[data-form=ideia] [name=texto]", "Um atalho para a lista do mês");
await p.click("[data-act=aj-tipo-ideia][data-v=problema]");
await p.waitForSelector("#ideias-lista >> text=Nada enviado ainda");
await p.unroute("**/api/ideias");
ok((await p.inputValue("[data-form=ideia] [name=texto]")) === "Um atalho para a lista do mês", "Ideias: trocar o tipo e a lista chegando não apagam o texto");
await p.click("[data-form=ideia] button[type=submit]");
await p.waitForSelector(".rows >> text=Um atalho para a lista do mês");
ok(true, "Ideias e feedback: enviar e ver na lista");
await p.click("[data-act=aj-menu]");
await p.click("[data-act=aj-sec][data-s=celular]");
await p.click("[data-act=aj-pessoa][data-p=marina]");
await pausa(800);
ok((await p.evaluate(() => JSON.parse(localStorage.app_cfg || "{}").persons || [])).includes("marina"), "Este celular: escolher de quem são os avisos");
await p.click("[data-act=aj-menu]");
await p.click("[data-act=aj-sec][data-s=lembretes]");
await p.fill("[data-form=lembrete] [name=texto]", "Tomar creatina");
await p.click("[data-form=lembrete] button[type=submit]");
await pausa(300);
ok((await p.evaluate(() => JSON.parse(localStorage.app_cfg || "{}").reminders || [])).some((r) => r.text === "Tomar creatina" && r.days.length === 7), "lembrete novo");
await p.click("[data-act=aj-menu]");
await p.click("[data-act=aj-sec][data-s=avisos]");
await p.waitForSelector("text=Próximos avisos");
ok(true, "notificações: página com os próximos avisos");
await p.click("[data-act=aj-menu]");
await p.click("[data-act=aj-sec][data-s=familia]");
await p.waitForSelector(".rows >> text=avisos desligados");
await shot("v3-96-aparelhos");
await p.click("[data-act=aj-menu]");
// outro celular ligou "Eu atualizo o plano": este só mostra quem troca
await p.evaluate(async () => { const { S } = await import("/js/state.js"); S.meta.quemAtualiza = [{ id: "outro-celular", name: "Celular do dono" }]; });
await p.click("[data-act=aj-sec][data-s=plano]");
ok((await p.isVisible("text=Quem troca o plano é")) && !(await p.isVisible("[data-act=atualizar]")) && !(await p.isVisible("[data-act=aj-apagar-plano]")), "só o celular que atualiza o plano vê os botões de trocar");
await p.evaluate(async () => { const { S } = await import("/js/state.js"); S.meta.quemAtualiza = []; });
await p.click("[data-act=aj-menu]");
if (real) {
  await p.click("[data-act=aj-sec][data-s=claude]");
  await p.click("[data-act=aj-mcp]");
  await p.waitForSelector(".endereco");
  ok(/\/mcp\//.test(await p.textContent(".endereco")), "Claude: mostra o endereço do conector");
  await p.click("[data-act=aj-menu]");
  // digital (autenticador virtual) e a trava depois de horas sem uso
  const cdp = await ctx.newCDPSession(p);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true } });
  await p.click("[data-act=aj-sec][data-s=seguranca]");
  await p.waitForSelector("[data-act=aj-digital-ativar]");
  await p.click("[data-act=aj-digital-ativar]");
  await p.waitForSelector("[data-act=aj-digital-remover]");
  ok(true, "digital cadastrada (autenticador virtual)");
  // cópia dos dados: o arquivo baixado traz o plano e o que foi anotado
  await p.waitForSelector("text=A primeira sai de madrugada");
  const [arquivo] = await Promise.all([p.waitForEvent("download"), p.click("[data-act=aj-baixar]")]);
  const copia = JSON.parse(readFileSync(await arquivo.path(), "utf8"));
  ok(arquivo.suggestedFilename() === `mesa-dados-${copia.dia}.json` && copia.chaves.some((c) => c.k.startsWith("plan:")) && copia.log.length > 0, "Baixar meus dados: arquivo com o plano e as anotações");
  await shot("v3-95b-copia");
  const travar = async () => { await ctx.clearCookies({ name: "pf_sess" }); await p.evaluate(() => localStorage.setItem("app_ativo", "0")); await p.reload(); };
  const passkey = await p.evaluate(() => localStorage.getItem("app_passkey"));
  await p.evaluate(() => localStorage.removeItem("app_passkey"));
  await travar();
  await p.waitForSelector("#bq-pass");
  ok((await p.evaluate(() => fetch("/api/meta").then((x) => x.status))) === 423, "trava: o servidor recusa os dados enquanto está bloqueado");
  await p.fill("#bq-pass", senha);
  await p.click("#bq-senha button[type=submit]");
  await p.waitForSelector(".nav", { timeout: 15000 });
  ok(true, "trava: a senha destrava");
  await p.evaluate((v) => localStorage.setItem("app_passkey", v), passkey);
  // trava garantida: o "último uso" zera antes dos scripts do app (a página aberta podia renová-lo antes do reload)
  await p.addInitScript(() => { if (sessionStorage.getItem("e2e_travar")) { sessionStorage.removeItem("e2e_travar"); localStorage.setItem("app_ativo", "0"); } });
  await p.evaluate(() => sessionStorage.setItem("e2e_travar", "1"));
  await travar();
  await p.waitForSelector("#bq-digital");
  await shot("v3-90-entrada");
  ok(await p.isHidden("#bq-senha"), "entrada: com digital, a senha fica guardada atrás de 'Usar a senha'");
  // aviso tocado com a Mesa travada: responde sem destravar
  await tocarAviso({ kind: "agua", title: "Hora de um copo 💧", body: "0,5 de 3 L até agora.", url: "/?aba=hoje", respostas: [{ titulo: "💧 +250", ops: [{ kind: "water", day: hoje, person: "rafael", k: "", add: 250 }] }] });
  await p.click("dialog.folha [data-v=r0]");
  await p.waitForFunction(() => localStorage.app_log_pending === "[]");
  ok(await p.isVisible("#bq-digital"), "aviso tocado com a Mesa travada: responde e continua travada");
  await p.click("#bq-digital"); // a digital só é pedida no toque
  await p.waitForSelector(".nav", { timeout: 15000 });
  ok((await p.evaluate(() => fetch("/api/meta").then((x) => x.status))) === 200, "trava: a digital destrava de verdade");
}
await p.evaluate(() => { location.hash = "hoje"; });

// ---------- dois celulares: o que um marca o outro vê ----------
const ctx2 = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, timezoneId: tz, locale: "pt-BR" });
await ctx2.addInitScript(() => { if (!localStorage.getItem("app_device_id")) localStorage.setItem("app_device_id", JSON.stringify("e2e-v3-b")); });
const p2 = await ctx2.newPage();
p2.on("pageerror", (e) => erros.push("celular 2: " + e.message));
await p2.request.post(base + "/api/login", { data: { password: senha } }).catch(() => {});
await p2.request.put(base + "/api/devices/e2e-v3-b", { data: { name: "Celular 2", persons: ["rafael"], viewPerson: "rafael" } }).catch(() => {});
await p.evaluate(() => { location.hash = "hoje"; });
await p.reload();
await p.waitForSelector(".tl");
await pausa(1500); // a fila sobe
const feitas1 = await feitas();
await p2.goto(base + "/v3/");
await p2.waitForSelector(".tl", { timeout: 15000 });
await pausa(1500);
ok((await p2.$$eval(".tl .meal.done", (l) => l.length)) === feitas1, `o segundo celular vê as mesmas refeições marcadas (${feitas1})`);
await ctx2.close();

// ---------- trava da marcação: só no celular que abre na Marina (o almoço do Theo já foi marcado acima) ----------
const ctx3 = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, timezoneId: tz, locale: "pt-BR" });
await ctx3.addInitScript(() => { if (!localStorage.getItem("app_device_id")) localStorage.setItem("app_device_id", JSON.stringify("e2e-v3-marina")); });
const p3 = await ctx3.newPage();
p3.on("pageerror", (e) => erros.push("celular da Marina: " + e.message));
await p3.request.post(base + "/api/login", { data: { password: senha } }).catch(() => {});
await p3.request.put(base + "/api/devices/e2e-v3-marina", { data: { name: "Marina", persons: ["marina"], viewPerson: "marina" } }).catch(() => {});
await p3.addInitScript((v) => localStorage.setItem("app_versao_vista", JSON.stringify(v)), (await import("../public/js/views/novidades.js")).VERSAO);
await p3.goto(base + "/v3/#hoje");
await p3.waitForSelector(".aviso-dia.trava", { timeout: 15000 });
await pausa(800);
const visiveis = () => p3.$$eval(".tl .corpo", (l) => l.length);
ok((await visiveis()) === 1, "trava da marcação: no celular da Marina só aparece a primeira refeição sem marcar");
await p3.screenshot({ path: `${SHOTS}/v3-90-trava.png` });
await p3.click(".trava [data-act=trava-pulei]");
await pausa(400);
ok(await p3.isVisible(".tl .ex >> text=pulou"), "trava da marcação: 'Pulei' no cartão marca a refeição como 'pulou'");
for (let i = 0; i < 3 && (await p3.isVisible(".aviso-dia.trava")); i++) { await p3.click(".trava [data-act=trava-comi] >> nth=0"); await pausa(400); }
ok((await visiveis()) === 3 && !(await p3.isVisible(".aviso-dia.trava")), "trava da marcação: com as anteriores marcadas (dela e do Theo), aparecem as próximas e o cartão sai");
await p3.click(".who [data-p=rafael]");
await pausa(400);
ok(!(await p3.isVisible(".aviso-dia.trava")), "trava da marcação: não vale para o Rafael");
// plano novo não zera a sequência: 8 dias marcados num plano que já acabou soltam a trava
const refs7 = await p3.evaluate(async ([pl, hj]) => {
  const h = { "content-type": "application/json" }, menos = (n) => new Date(Date.parse(`${hj}T12:00:00Z`) - n * 864e5).toISOString().slice(0, 10);
  const velho = { ...pl, titulo: "Plano anterior", inicio: menos(8), fim: menos(1), testes: [], dias: Array.from({ length: 8 }, (_, i) => ({ ...pl.dias[0], data: menos(8 - i) })) };
  const post = (b) => fetch("/api/plan", { method: "POST", headers: h, body: JSON.stringify({ plano: b, deviceId: "e2e-v3-marina" }) }).then((r) => r.json());
  const { id } = await post(velho); await post(pl);
  const { normalizarPlano } = await import("/js/plan.js");
  const { plano } = normalizarPlano(await (await fetch(`/api/plan/${id}`)).text());
  const ops = plano.dias.flatMap((d) => ["marina", "theo"].flatMap((pid) => (d.refeicoes[pid] || []).map((m) => ({ kind: "eaten", day: d.data, person: pid, k: m.id, v: "1" }))));
  await fetch("/api/log", { method: "POST", headers: h, body: JSON.stringify({ ops }) });
  return ops.length;
}, [plano, hoje]);
await p3.goto(base + "/v3/#hoje"); await p3.reload();
await p3.waitForSelector("text=Trava solta", { timeout: 15000 });
ok(refs7 > 0, "trava da marcação: 7 dias marcados no plano anterior soltam a trava no plano novo");
// o dia num toque: ontem ficou sem marcar → a trava volta e o cartão fecha as duas pessoas em três toques
await p3.evaluate(async ([hj]) => {
  const { log } = await import("/js/sync.js"), { somaDias } = await import("/js/plan.js"), d = somaDias(hj, -1);
  for (const r of log.all("eaten", (x) => x.day === d)) log.del("eaten", d, r.person, r.k);
}, [hoje]);
await p3.click(".who [data-p=marina]");
await p3.waitForSelector(".toque >> text=Como foi ontem?");
await pausa(900);
await p3.screenshot({ path: `${SHOTS}/v3-92-dia-num-toque.png` });
await p3.click(".toque [data-act=toque-crianca][data-v=bem]"); await pausa(300);
await p3.click(".toque [data-act=toque-parte] >> nth=0");
await p3.click("dialog.folha [data-act=toque-ref] >> nth=0");
await p3.click("dialog.folha [data-act=toque-fuga] >> nth=0"); await pausa(400);
await p3.screenshot({ path: `${SHOTS}/v3-93-em-parte.png` });
await p3.click("dialog.folha [data-act=toque-salvar]");
await p3.waitForSelector("text=Trava solta");
ok(!(await p3.isVisible(".toque >> text=ontem")), "o dia num toque: fecha ontem para a Marina e o Theo, e a trava solta de novo");
ok((await p3.evaluate(() => Object.values(JSON.parse(localStorage.app_log_rows)).find((r) => r.kind === "checkin" && r.k === "fuga")?.v)) === "Doce", "o dia num toque: guarda o que saiu do plano");
await p3.evaluate(() => { location.hash = "diario"; });
await p3.click("[data-act=analise-periodo][data-v=mes]"); await pausa(300);
ok(/7\/|[1-9]\/\d+ refeições/.test(await p3.textContent(".diario")), "Diário: os dias do plano anterior continuam com as refeições");
await p3.screenshot({ path: `${SHOTS}/v3-91-diario-plano-anterior.png`, fullPage: true });
await ctx3.close();

// ---------- cozinhar agora (com a trava) e o "Comi" no pé da tela: 12h10 de hoje, sem nada marcado hoje nem ontem ----------
const ctx4 = await browser.newContext({ viewport: { width: 390, height: 700 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, timezoneId: tz, locale: "pt-BR" });
await ctx4.addInitScript((v) => { localStorage.setItem("app_device_id", JSON.stringify("e2e-v3-marina")); localStorage.setItem("app_versao_vista", JSON.stringify(v)); }, (await import("../public/js/views/novidades.js")).VERSAO);
const p4 = await ctx4.newPage();
p4.on("pageerror", (e) => erros.push("cozinhar agora: " + e.message));
await p4.clock.setFixedTime(new Date(`${hoje}T12:10:00-03:00`));
await p4.request.post(base + "/api/login", { data: { password: senha } });
await p4.goto(base + "/v3/#hoje");
await p4.waitForSelector(".tl", { timeout: 15000 });
await pausa(1200);
await p4.evaluate(async (hj) => {
  const { log } = await import("/js/sync.js"), { somaDias } = await import("/js/plan.js"), ontem = somaDias(hj, -1); // ontem em branco: a trava volta
  for (const kind of ["eaten", "skip"]) for (const r of log.all(kind, (x) => x.day === hj || x.day === ontem)) log.del(kind, r.day, r.person, r.k);
}, hoje);
await p4.waitForSelector(".aviso-dia.trava");
ok(/Almoço às 12:00/.test(await p4.textContent(".cozinhar")) && !(await p4.isVisible(".tl >> text=Almoço")), "cozinhar agora: aparece mesmo com a trava, e o resto do cardápio continua escondido");
await p4.click(".cozinhar");
await p4.waitForSelector(".cozinha .kit");
const frango = await p4.textContent(".cozinha .kit >> nth=0");
ok(["Rafael 100g", "Marina 80g", "Theo 50g", "230g"].every((x) => frango.includes(x)), "cozinhar agora: total e porção de cada um");
ok(/Theo: não/.test(await p4.textContent(".cozinha .kit:has-text('Salada')")), "cozinhar agora: diz o que o Theo não come");
await p4.screenshot({ path: `${SHOTS}/v3-94-cozinhar-agora.png` });
await p4.click(".cozinha [data-k=fechar]");
await p4.click(".who [data-p=theo]"); await p4.click(".who [data-p=rafael]");
await p4.evaluate(async (hj) => { // o café já foi; falta o almoço das 13:00, daqui a mais de 30 min
  const { log } = await import("/js/sync.js"), { resumoDia } = await import("/js/state.js");
  log.set("eaten", hj, "rafael", resumoDia(hj, "rafael").refeicoes[0].id);
}, hoje);
await pausa(300);
ok(!(await p4.$(".rapido")), "Comi no pé da tela: não aparece longe da hora");
await p4.clock.setFixedTime(new Date(`${hoje}T12:45:00-03:00`));
await p4.click(".who [data-p=marina]"); await p4.click(".who [data-p=rafael]");
await p4.waitForSelector(".rapido:not([hidden]) >> text=Almoço");
await p4.screenshot({ path: `${SHOTS}/v3-95-comi-no-pe.png` });
await p4.locator(".now .go").scrollIntoViewIfNeeded(); await p4.evaluate(() => scrollBy(0, 200)); await pausa(400);
ok(!(await p4.isVisible(".rapido")), "Comi no pé da tela: some quando o botão da refeição está à vista");
await p4.evaluate(() => scrollTo(0, 0));
await p4.click(".rapido [data-act=rapido]");
await p4.waitForSelector("#toast.on >> text=Marcado");
ok((await p4.$$eval(".tl .meal.done", (l) => l.length)) === 2, "Comi no pé da tela: marca a refeição");
await ctx4.close();

// ---------- subir plano pelo app (arquivo) ----------
await p.evaluate(() => { location.hash = "ajustes"; });
await p.click("[data-act=aj-menu]").catch(() => {});
await p.click("[data-act=aj-sec][data-s=plano]");
await p.click("[data-act=atualizar]");
const arquivoPlano = `${SHOTS}/plano-v3.json`;
writeFileSync(arquivoPlano, JSON.stringify(plano));
const [escolha] = await Promise.all([p.waitForEvent("filechooser"), p.click("dialog.folha [data-act=up-arquivo]")]);
await escolha.setFiles(arquivoPlano);
await p.waitForSelector("dialog.folha [data-act=up-publicar]");
await shot("v3-96-previa-plano");
await p.click("dialog.folha [data-act=up-publicar]");
await p.waitForSelector("#toast.on >> text=ublicado");
ok(true, "subir o plano pelo app: prévia e publicar");

console.log("erros na página:", erros.length ? erros : "nenhum");
await browser.close();
if (erros.length) process.exit(1);
