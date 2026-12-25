# Órbita — o design da Mesa

**Órbita** é a linguagem visual da Mesa desde a 3.0 (novembro de 2026). O nome vem da própria marca: o prato é um
**anel**, e os três pontos da família — Rafael, Marina e Theo — giram em volta dele. Tudo no app segue essa ideia: anéis
de progresso, pontos que marcam a pessoa e o dia, e um fundo escuro com o brilho da marca, como um céu à noite.

- Código: [`public/v3/v3.css`](../../public/v3/v3.css) (tokens no `:root`), componentes em [`public/v3/ui.js`](../../public/v3/ui.js).
- Referência visual original: [`mesa-3-orbita.html`](mesa-3-orbita.html).
- **Catálogo vivo:** abra o app em `#catalogo` (Ajustes → App → Catálogo da pele) — todos os componentes com dados fictícios.

---

## 1. Princípios

1. **Escuro, calmo, com brilho.** Fundo quase preto; a cor vem do brilho da marca ao fundo e dos dados, nunca de blocos chapados.
2. **O número é o herói.** Calorias, gramas, litros: números grandes e leves (Outfit fina). O texto ao redor é pequeno e cinza.
3. **Traço fino, vidro por cima.** Cartões de vidro (quase transparentes) com borda de 1 px; anéis e linhas de 2–7 px.
4. **Cada um com o seu.** A cor de destaque (`--ac`) é a da pessoa aberta. O que é de uma pessoa só aparece na tela dela.
5. **Um toque resolve.** "Comi" é um toque; o resto (só parte, trocar, outra coisa) fica a um toque de distância, sempre com Desfazer.
6. **Nada de verde.** Em nenhuma cor, nem para "certo". Sucesso e "sem sintoma" são azuis (`ehVerde` barra as cores do plano).
7. **Feito para a fonte grande do Android.** Tamanhos em `rem`, layouts conferidos a 280 px de largura.

## 2. Cor

Só tema escuro (`color-scheme: dark`). Todas as cores são tokens no `:root` de `v3.css`.

| Token | Valor | Uso |
|---|---|---|
| `--bg` | `#0B0B0D` | Fundo do app |
| `--fg` / `--fg2` / `--fg3` | `#F3F2F5` / `#A6A4AD` / `#85838D` | Texto principal, secundário, terciário (o `--fg3` passa AA em texto pequeno) |
| `--glass` / `--glass-2` | branco a 3% / 6% | Cartões e botões neutros |
| `--line` / `--line-2` | branco a 5% / 9% | Bordas de 1 px |
| `--b1` / `--b2` | `#3442B8` / `#7E1C55` | **Brilho da marca** (índigo e vinho), só no fundo desfocado |
| `--cta` | gradiente `#7B93FF → #B57CFF` | Ação principal (Comi, Enviar, Entrar), o anel do ícone e da entrada |

**Pessoas** (o ponto, o avatar e o `--ac` da tela): Rafael `#7B93FF` · Marina `#F06595` · Theo `#FF8A4C`.

**Dados** (os mesmos em anéis, linhas e etiquetas):

| Dado | Cores |
|---|---|
| Calorias | `--kcal #FF6B3D` → `--kcal2 #FF9D5C` |
| Proteína | `--prot #F0506E` → `--prot2 #FF7AC6` |
| Carbo | `--carb #F59F00` → `#FFC94D` |
| Gordura | `--fat #9775FA` → `#C4B0FF` |
| Água | `--agua #1C7ED6` → `--agua2 #4DABF7` |
| Alerta / erro | `--bad #FF6B6B` (e `--prot` nos avisos de saúde) |

## 3. Tipografia

Duas famílias, as duas embutidas no app (`/fonts`):

- **Inter** (`--font`) — texto, rótulos, botões.
- **Outfit** (`--num`) — números e títulos leves, com `tabular-nums` onde os números se alinham.

| Papel | Estilo |
|---|---|
| Número das calorias | Outfit 200 · 1,75 rem, gradiente branco → `--kcal2` |
| Nome "Mesa" na entrada | Outfit 200 · 3,2 rem |
| Título de folha (`.h2`) | Outfit 400 · 1,375 rem |
| Saudação do topo | Outfit 400 · 1,1–1,375 rem |
| Texto | Inter 400 · 1 rem / 1,4 |
| Rótulo de seção (`.sec`) | Inter 500 · 0,72 rem, `--fg3` |
| Etiquetas, abas, dias | Inter 500 · 0,62–0,68 rem |

## 4. Forma, espaço e layout

- **Cantos:** pílula (`999px`) em botões e chips · `1rem` em cartões e linhas · `1.125rem` no cartão do *agora* · `1.25–1.375rem` em cartões grandes e na tela da criança · `.875rem` em campos · `.375rem` em caixinhas de marcar.
- **Página:** coluna de até `30rem`, margem lateral `1.25rem`, respeitando as áreas seguras do celular (`--safe-t`, `--safe-b`).
- **Barra de baixo:** 4 abas (Hoje, Plano, Compras, Diário), `4rem` + área segura; a aba aberta ganha um pontinho na cor da pessoa.
- **Computador (≥ 1100 px):** a Hoje vira duas colunas — painel do dia | linha do tempo; as outras abas ficam um pouco mais largas.
- **Espaçamento:** múltiplos de `.125rem`; o mais comum é `.375`, `.625`, `.75`, `.875`, `1.25rem`.

## 5. Superfícies

- **Fundo `.mesh`:** três manchas desfocadas (`blur 55px`) — índigo, vinho e um azul fraco — que flutuam devagar (12–18 s).
- **Vidro `.glass`:** branco a 3% com borda `--line`. **`.glass.forte`:** 6% com `backdrop-filter: blur(16px)` (folhas e barras).
- **Folha (`dialog.folha`):** o `<dialog>` nativo subindo de baixo — foco, Esc e o "voltar" do Android de graça.
- **Aviso (`#toast`):** pílula de vidro no rodapé, com **Desfazer** quando a ação pode voltar (5 s; sem ele, 2,2 s).

## 6. Componentes

| Componente | Onde | Como é |
|---|---|---|
| **Painel** (`aneis()`, `.painel`) | Hoje | Uma linha só, com 6 rem de altura: os anéis, o número das calorias (o herói) com os macros embaixo e a garrafa. |
| **Anéis** (`.rings`) | No painel | Até quatro anéis concêntricos (kcal, proteína, carbo, gordura) com ponta redonda. Carbo e gordura só aparecem se o plano tiver a meta. |
| **Garrafa** (`garrafa()`, `.bottle`) | No painel | A água sobe com uma onda animada; o "+" soma 250 ml. |
| **Macros** (`macros()`, `.macro3`) | No painel | Três colunas: rótulo, número e uma linha de 2 px na cor do dado. |
| **Faixa de dias** (`dias()`, `.days`) | Hoje | Os 7 dias do plano; o aberto tem um anel fino, os passados um pontinho. |
| **Avatares** (`avatares()`, `.who`) | Topo | Bolinhas sobrepostas com a inicial; a pessoa aberta fica acesa. |
| **Linha do tempo** (`.tl`) | Hoje | Refeições (`.meal`), doses e sintomas no horário, ligados por um fio fino. |
| **Refeição** (`refeicao()`, `.meal`) | Hoje | Horário · kcal, nome, o que tem; o círculo à direita marca "comi". Tocar no corpo abre a ficha; segurar abre as ações. |
| **Agora** (`cartaoDaVez()`, `.now`) | Hoje | A refeição da vez em destaque: etiqueta "AGORA" em gradiente, nome do prato, itens com porção, **Comi** e "Só parte". O cartão inteiro abre a ficha. |
| **Botões** (`.btn`) | Tudo | Pílula neutra; `.cta` com o gradiente; `.txt` só texto; `.block` largura toda. |
| **Chips** (`.chip`) | Filtros, tipos | Pílula pequena; `.on` acesa; usados como abas leves (semanas, meses, pessoas). |
| **Linhas** (`.rows` / `.row`) | Ajustes, listas | Grupo com cantos de `1rem`, linhas separadas por `--line`, ícone à esquerda e seta à direita. |
| **Cartão do celular** (`.perfil`) | Ajustes | Avatar com a inicial na cor de quem o celular abre, nome do aparelho e a quem avisa. |
| **Resposta ao aviso** (`.aviso-respostas`) | Ao tocar numa notificação | Folha com o texto do aviso e um botão por resposta, largura toda, um embaixo do outro; o primeiro com o gradiente. Aparece até por cima da tela de entrada. |
| **Avisos do dia** (`.aviso-dia`) | Hoje | Cartões de vidro; o que o plano diz do dia vai num só, sem frase repetida; `.alerta` com borda quente; `.medico` para sinais que pedem consulta. |
| **Trava da marcação** (`.aviso-dia.trava`) | Hoje (só no celular da Marina) | Cadeado + o que falta marcar (dela e do Theo), com **Comi** e **Pulei** em cada linha; embaixo, quantos dias faltam para soltar. |
| **O dia num toque** (`.toque`) | Hoje (só no celular da Marina) | À noite, ou no dia seguinte se ficou para trás: uma linha por pessoa, com **Segui**, **Em parte** e **Fugi**; para o Theo, as três carinhas do urso. |
| **Comemos fora** (`.junto`) | Hoje → "+" | A folha de "Comi outra coisa" com a refeição em chips no topo e, embaixo, uma linha por pessoa: metade, igual ou 1½; para o Theo, como ele comeu. |
| **Peso** (`.peso-linha`) | Diário | A média de 7 dias em linha cheia, as pesagens em linha fraca, e a tendência por semana em texto. Sem cor de "bom" ou "ruim". |
| **Botão flutuante** (`.fab`) | Hoje | O "+" para anotar sintoma, água, efeito ou uma refeição fora. |
| **Comi no pé da tela** (`botaoRapido()`, `.rapido`) | Hoje | Pílula opaca à esquerda do "+", com a refeição, o prato e **Comi** ("Comeu bem" para a criança). Só perto da hora e só enquanto o botão da própria refeição está fora da vista. |
| **Cozinhar agora** (`cartaoCozinhar()`, `.cozinhar`) | Hoje, logo abaixo dos macros | O próximo almoço ou jantar da família. Abre o modo cozinha com o total cru à direita e, embaixo do ingrediente, a porção de cada um na sua cor. A trava não o esconde. |
| **Modo cozinha** (`.cozinha`) | Preparo, Cozinhar agora | Letra grande, um passo por vez, cronômetros, tela sempre acesa. |
| **Entrada** (`.entrada`) | Abrir / destravar | O prato se desenha, os três pontos entram, e o botão da digital pulsa — a digital só é pedida no toque. |

## 7. Movimento

- **Curva padrão:** `--ease: cubic-bezier(.2, .8, .2, 1)` — sai rápido e assenta devagar.
- **Dados:** anéis, linhas e a garrafa animam até o valor novo em 1 s; números que mudam dão um "pop".
- **Entrada (2,5 s):** o anel se risca (1,1 s) → o miolo surge → o garfo se risca → os pontos pingam um a um, com a órbita girando até o lugar → o nome e a saudação sobem → o botão da digital aparece com duas ondas.
- **Agora:** o ponto do cartão pulsa devagar na linha do tempo.
- **`prefers-reduced-motion`:** tudo isso vira instantâneo.

## 8. Marca e ícones

- **Ícone "Órbita gradiente":** o prato com o anel em gradiente `#7B93FF → #B57CFF`, o garfo branco no centro e os três pontos da família com brilho, sobre o fundo escuro. Vetor em [`scripts/icones.mjs`](../../scripts/icones.mjs) (`IDENTIDADE`).
- **Os três pontos** são a assinatura: no ícone, na entrada e no carregamento.
- **Ícones de interface:** Lucide, num sprite próprio ([`public/img/icons.svg`](../../public/img/icons.svg)), traço de 1,6, sempre `currentColor`.

## 9. A visão da criança

A tela do Theo é a mesma Órbita com outro clima (`body.crianca`): um **céu** com estrelas, o **urso** de mascote
([`public/v3/desenhos.js`](../../public/v3/desenhos.js)), cantos mais redondos, nenhuma caloria e, em cada refeição, três
botões grandes: comeu bem, comeu pouco, não quis. A alergia fica sempre à vista, num balão do urso.

## 10. Escrita

- Português simples, frases curtas, falando com a pessoa ("Toque para entrar com a digital").
- O botão diz o que acontece: **Comi**, **Enviar**, **Treinei**. O aviso confirma: "Boa! Marcado", "Treino anotado".
- Erros dizem o que fazer: "Não consegui salvar (sem internet?)".
- Números no jeito brasileiro: `2.400 kcal`, `0,75 L`, `83,4 kg`.

## 11. Acessibilidade

- Contraste AA no texto, inclusive o terciário.
- Botões só de ícone sempre com `aria-label`; estados por `aria-pressed`, nunca só pela cor.
- Foco visível (contorno `--agua2`) em botões, links e campos.
- Conferido com a fonte grande do Android e a 280 px de largura; movimento reduzido respeitado.

## 12. Ao mudar a Órbita

1. Cor nova? Vira token no `:root` — e nada de verde.
2. Componente novo? Entra em `ui.js` e no **Catálogo** (`#catalogo`), com dados fictícios.
3. Confira a tela da criança, a fonte grande e o computador; o e2e (`test/e2e.v3.mjs`) tira os prints de todas.
4. Atualize este documento.
