// Conector MCP para o Claude (claude.ai → Configurações → Conectores → Adicionar conector personalizado).
// Transporte "Streamable HTTP" no modo mais simples: cada POST traz uma mensagem JSON-RPC e a resposta é JSON
// (sem SSE e sem sessão — não precisamos de notificações do servidor).
import exemplo from "../docs/exemplo-plano.json" with { type: "json" };

const VERSOES = ["2025-06-18", "2025-03-26", "2024-11-05"];

export const INSTRUCOES = `Este conector é a Mesa, o app de dieta da família (Rafael, Marina e Theo).
Para montar o plano novo:
1. Chame contexto_da_familia (vem o resumo por dia; peça em "detalhes" só as listas de que precisar) e, se for continuar o plano, plano_atual (plano grande: primeiro sem_dias, depois os dias com de/ate).
2. Chame formato_do_plano para ver as regras e um exemplo válido.
3. iniciar_rascunho com o cabeçalho (sem "dias"), depois adicionar_dias em blocos de até 7 dias.
4. publicar_rascunho com so_validar=true, mostre o resumo ao Rafael e só publique (so_validar=false) depois que ele confirmar.
Para corrigir só uma parte do plano em vigor: iniciar_rascunho com do_plano_atual=true, adicionar_dias só com os dias que mudam (cada dia inteiro) e o passo 4.
Ao publicar, os celulares da família são avisados na hora.
Para analisar a semana, a semana passada, o mês (ou o tratamento): contexto_da_familia com de/ate do período e detalhes: ["analisesAnteriores"] (e mais listas só se o resumoPorDia não bastar),
depois gravar_analise (pessoa = rafael, marina, theo ou "familia" para a família toda) com so_validar=true; mostre o texto ao Rafael e grave (so_validar=false) depois que ele confirmar — a análise aparece no Diário do app.
Ideias e problemas que a família escreveu sobre o app: ideias_do_app; para responder, responder_ideia com so_validar=true e grave depois do "sim" do Rafael.`;

export const REGRAS = `Formato "plano-familia/2" (JSON). Regras:
- Tratamento (fora do plano, cadastrado no app por pessoa): no contexto vem em "tratamentos" (nome, início, dias, doses com "quando" = refeição ou HH:MM), "dosesTomadas" e "efeitosColaterais". O "diarioDeSintomas" traz {tipo, intensidade, hora, texto} (registros antigos: {texto, nivel}); tipos sangue/peso/febre/dornoite são sinais de alerta. Use isso para ajustar a dieta e, se for o caso, sugerir estender, parar ou começar a reintrodução — sem prescrever remédio.
- Datas AAAA-MM-DD, horas HH:MM (24h, São Paulo). Um item de "dias" para cada data de "inicio" a "fim".
- Pessoas com ids fixos: rafael, marina, theo. "metas.kcal" por tipo de dia ({"T":2400,"D":2200}) ou um número; "metas.agua" (ml por dia) é opcional — sem ela, a Mesa usa 35 ml/kg. Ponha a meta final: acima de 2.250 ml a Mesa sobe sozinha, em degraus de 250 ml. "crianca": true (opcional; o Theo já é) troca as calorias por "comeu bem / pouco / recusou" — no contexto vem como aceitacaoCrianca.
- "alergias": ["ovo"] em cada pessoa que tem alergia (Theo: sempre). A Mesa confere título, itens, opções e notas do prato da pessoa e BARRA a publicação se o alimento aparecer, também em comida que o leva (ovo: maionese, panetone, rabanada, omelete, pudim…). Se a receita dela não leva, escreva "sem ovo" na observação do item ("Pão de hambúrguer", 1, "un", "sem ovo").
- Sintoma é sempre de 0 a 3 (0 nada, 1 leve, 2 médio, 3 forte), a escala que a pessoa vê no app: use-a em critério de teste, notas e avisos. Nunca 0 a 10. O app só libera "Pode começar o teste" com inchaço 0 ou 1 nos últimos 5 fechamentos.
- Item de refeição: ["Nome", quantidade, "unidade"] ou ["Nome", qtd, "unid", "obs"]; unidades g, ml ou un; SEMPRE peso cru.
  Use o mesmo nome para o mesmo alimento no plano todo (a lista de compras soma pelo nome).
  Item também pode ser objeto {"nome","qtd","unid","kcal","proteina"}: kcal/proteína por item são opcionais e deixam exato o
  "comi só parte" (sem eles, a Mesa estima). Vale mandar nos itens que mais pesam (arroz, carne, azeite, pasta de amendoim).
- Toda refeição: hora, nome (o momento: "Café da manhã", "Almoço"...), titulo (o prato), kcal e proteina (números), itens.
  Sempre preencha também carbo e gordura (g) de cada refeição e de cada modelo — sem eles a Mesa só consegue estimar pelos ingredientes. Opcionais: nota, familia (true = mesma comida da família, só muda a porção), tipo (cafe|almoco|jantar|lanche|ceia|treino).
- "modelos" define refeições que se repetem; use {"hora":"07:00","modelo":"id"}. "alternativas": ["id", ...] dá outras opções
  para o mesmo horário (a pessoa troca no app; as calorias, o lembrete e a lista de compras acompanham a troca).
- A soma do dia de cada pessoa deve ficar a ±5% da meta do tipo de dia.
- Todo nome de item deve estar em compras.categorias (Açougue, Hortifruti, Laticínios, Padaria, Mercearia, Congelados, Suplementos).
- Carnes (Açougue): a família compra só na Swift da região do CEP 01000-000, que vende por peça ou em pacotes (500 g, 1 kg), não por grama como açougue. Monte a proteína do plano pelo que a Swift dessa região vende: some a carne da semana e feche em embalagens inteiras (diga quantos pacotes e de quanto), escolhendo cortes e porções que aproveitem o pacote aberto, sem sobra perdida.
- Uma saída por semana já planejada para a família, num almoço ou jantar de sexta a domingo (salvo se o Rafael pedir diferente): "titulo" "Saída em família", itens do que pedir com a porção de cada um (ex.: pizza, 2 fatias, e salada) e uma "nota" curta de como escolher. As kcal da saída entram na conta do dia. Nada de caloria para o Theo. O que a família come fora vem em refeicoesComidasEmParte ("outra").
- Plano de até 3 semanas, ou com uma revisão marcada no meio. publicar_rascunho com so_validar=true avisa o que o plano repete do que já não deu certo (item sempre tirado, prato recusado, falta de familia): resolva ou explique ao Rafael.
- Item que a pessoa sempre tira não volta: em "itensTirados" do contexto, o que ela tirou em um terço das vezes ou mais sai do próximo plano ou é trocado por outro que cumpra o mesmo papel (ex.: salada de folhas por legume cozido). Refaça a soma do dia sem ele.
- Teste de reintrodução: o alimento entra como item da refeição do dia, aparece em "testes" e num "avisos" do dia.
- Textos (notas, avisos, regras): parágrafos curtos, **negrito** no essencial, sem HTML. notas.secao: "saude" (Diário da
  pessoa) ou "plano" (aba Plano). tom: info | alerta | ok.
- Nada de verde em nenhum campo de cor (pode omitir "cor").
- "contexto" do dia pode ser um texto ou {pessoa: texto}; "seNaoTreinar": {pessoa: ajuste} mostra o botão "Treinou hoje?".`;

export const exemploDoFormato = () => exemplo;

const ok = (id, result) => ({ jsonrpc: "2.0", id, result });
const erro = (id, code, message) => ({ jsonrpc: "2.0", id, error: { code, message } });

async function tratar(m, ferramentas) {
  if (!m || m.jsonrpc !== "2.0" || typeof m.method !== "string") return erro(m?.id ?? null, -32600, "Requisição inválida");
  if (m.id === undefined || m.id === null) return null; // notificação (ex.: notifications/initialized): sem resposta
  switch (m.method) {
    case "initialize":
      return ok(m.id, {
        protocolVersion: VERSOES.includes(m.params?.protocolVersion) ? m.params.protocolVersion : VERSOES[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "mesa", title: "Mesa", version: "1.0.0" },
        instructions: INSTRUCOES,
      });
    case "ping":
      return ok(m.id, {});
    case "tools/list":
      return ok(m.id, { tools: ferramentas.map(({ run, ...t }) => t) });
    case "tools/call": {
      const f = ferramentas.find((t) => t.name === m.params?.name);
      if (!f) return erro(m.id, -32602, `Ferramenta desconhecida: ${m.params?.name}`);
      try {
        const r = await f.run(m.params.arguments || {});
        return ok(m.id, { content: [{ type: "text", text: typeof r === "string" ? r : JSON.stringify(r) }], isError: false });
      } catch (e) {
        // erro de ferramenta volta como resultado, para o Claude ler e corrigir (ex.: lista de erros do plano)
        return ok(m.id, { content: [{ type: "text", text: e.message }], isError: true });
      }
    }
    default:
      return erro(m.id, -32601, `Método não suportado: ${m.method}`);
  }
}

/** Atende uma requisição HTTP do conector. `ferramentas`: [{ name, title, description, inputSchema, annotations, run(args) }]. */
export async function responderMcp(req, ferramentas) {
  if (req.method === "DELETE") return new Response(null, { status: 204 });
  if (req.method !== "POST") return new Response("Conector MCP da Mesa: use POST.", { status: 405, headers: { allow: "POST, DELETE" } });
  let msg;
  try { msg = await req.json(); } catch (e) { return Response.json(erro(null, -32700, "JSON inválido"), { status: 400 }); }
  const lote = Array.isArray(msg);
  const respostas = (await Promise.all((lote ? msg : [msg]).map((m) => tratar(m, ferramentas)))).filter(Boolean);
  if (!respostas.length) return new Response(null, { status: 202 });
  return Response.json(lote ? respostas : respostas[0], { headers: { "cache-control": "no-store" } });
}
