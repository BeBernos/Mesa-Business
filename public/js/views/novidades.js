// Novidades: aparecem uma vez por versão ao abrir o app (janela em public/v3/views/ajustes.js); lista completa em Ajustes → App.
// Regra: TODA atualização sobe VERSAO e ganha uma entrada no topo de NOVIDADES (linguagem simples).

export const NOVIDADES = [
  {
    versao: "3.1.1", data: "2026-12-25", titulo: "Os dados da família com cópia guardada",
    itens: [
      "**Cópia toda semana:** de madrugada, a Mesa guarda uma cópia de tudo (planos, refeições, água, peso, sintomas e análises) e mantém as 12 últimas. Antes, só dava para voltar 7 dias.",
      "**Baixar meus dados** (Ajustes → Segurança): um arquivo com tudo, para guardar fora da Mesa. Tem dados de saúde, então guarde num lugar só seu.",
    ],
  },
  {
    versao: "3.1.0", data: "2026-12-25", titulo: "A Hoje mais curta, a água em degraus e o gasto de verdade",
    itens: [
      "**Hoje mais curta:** anéis, calorias, macros e água agora ficam numa linha só. O que o plano diz do dia vem num cartão só, sem repetir, e as regras do plano ficam recolhidas.",
      "**Água em degraus:** a partir de 26/12, a meta de 3 L começa em 2,25 L e sobe 250 ml quando a meta do dia foi batida em 5 de 7 dias. O lembrete cobra a meta do dia, não a final.",
      "**Seu gasto real de calorias** (Diário → Peso): a conta de quanto o corpo gasta, pelo que você comeu e pelo que o peso fez em 4 semanas. Até lá, a Mesa mostra o que falta anotar.",
      "**Abre mais rápido:** os arquivos do app chegam de uma vez, e não em fila.",
      "**O plano aprende:** antes de publicar, a Mesa avisa se ele repete o que alguém sempre tira ou o que o Theo não quis, e se é longo demais sem uma revisão no meio.",
      "**Para o Claude:** um resumo por dia, com a média junto da parte das refeições marcada, e o detalhe só quando ele pede.",
      "**Celular mais leve:** o que passou de 4 meses sai do celular (fica guardado no servidor), e a Mesa avisa se faltar espaço.",
    ],
  },
  {
    versao: "3.0.24", data: "2026-12-25", titulo: "A alergia do Theo conferida, e contas em que dá para confiar",
    itens: [
      "**Alergia:** um plano com ovo no prato do Theo (ou com algo que leva ovo, como maionese e panetone) não é mais aceito. Em “Comemos fora”, a Mesa avisa antes de anotar para ele.",
      "**O dia vira junto com você:** com o app aberto de um dia para o outro, a água e o “Comi” não caem mais em ontem.",
      "**Pode começar o teste?** Na semana de um teste de alimento, a Hoje e o Diário dizem se o inchaço já deixa começar, pelos últimos 5 dias fechados.",
      "**Média com a parte que falta:** “2.100 kcal/dia, com 80% das refeições marcadas”. O “Não quis” do Theo não conta mais como refeição comida.",
      "**O que você digita:** “1,5 pizza”, “1 kg de picanha”, “água com gás” e “salada sem frango” agora dão a conta certa. Acima de 2.000 kcal numa refeição, a Mesa pergunta antes de anotar.",
      "**Comida que estava sem caloria** entra na conta sozinha quando a lista passa a conhecer ela.",
      "**Desligar um ingrediente** não apaga mais o “Comi também”.",
      "**Compras:** marcar com uma pessoa escolhida vale só para ela, e o que você comprou na semana aparece no mês e em “Tudo” (e o contrário), com quanto ainda falta.",
      "**Trocou a opção?** O lembrete da refeição e a lista da Cesta agora seguem a troca.",
      "**Modo cozinha:** o “voltar” do celular fecha, e a tela continua acesa depois que você sai e volta.",
      "**Água:** quem dorme depois da meia-noite pode pôr o horário de verdade nos Ajustes.",
    ],
  },
  {
    versao: "3.0.23", data: "2026-12-24", titulo: "Cozinhar agora: a panela e o prato de cada um",
    itens: [
      "**Cozinhar agora (na Hoje):** o próximo almoço ou jantar com o **total** de cada ingrediente e a **porção de cada um**, tudo na mesma tela, com o preparo embaixo. O que o Theo não come aparece como “Theo: não”.",
      "**No celular da Marina, o cartão aparece mesmo com a trava.** O resto do cardápio continua como antes.",
      "**Comi sempre à vista:** perto da hora da refeição, o botão fica no pé da tela, sem precisar rolar. O nome do prato também aparece no cartão “Agora”.",
      "**Na busca:** espumante, tender, chester, peru, pernil, salpicão, Coca-Cola e Guaraná (normais e zero).",
      "**Preparo:** sumiram os asteriscos no meio do texto.",
    ],
  },
  {
    versao: "3.0.22", data: "2026-12-23", titulo: "A Mesa abre de uma vez só",
    itens: [
      "**Ao abrir:** a Mesa carregava duas vezes e a tela piscava enquanto os dados chegavam. Agora carrega uma vez, e a tela só muda quando tem algo novo para mostrar.",
      "**Versão nova:** ela entra sem recarregar a tela enquanto você está usando.",
    ],
  },
  {
    versao: "3.0.21", data: "2026-12-23", titulo: "A tendência do peso, e avisos que não somem calados",
    itens: [
      "**Peso (no Diário):** agora aparecem a média dos últimos 7 dias e a tendência por semana. O peso muda até 1 kg de um dia para o outro por causa de água e sal: olhe a tendência. O Claude também usa ela.",
      "**Só um celular troca o plano:** se alguém ligar “Eu atualizo o plano” (Ajustes → Notificações), os outros celulares não publicam, não voltam e não apagam planos. Se ninguém ligar, continua como antes. O Claude, pelo conector, não muda.",
      "**Avisos de cada celular:** em Ajustes → Família e treino dá para ver quando saiu o último aviso de cada aparelho e se algum parou de receber.",
    ],
  },
  {
    versao: "3.0.20", data: "2026-12-23", titulo: "Carne em pacotes da Swift",
    itens: [
      "**Compras → Açougue:** embaixo de cada carne aparece como levar na Swift (pacotes de 500 g ou 1 kg, ou a peça) e quanto sobra. Os tamanhos são os do site da Swift; na loja pode variar.",
      "Vale para a lista da família. Separada por pessoa, a lista continua só em gramas.",
      "**O que você sempre tira sai do plano:** o Claude agora recebe a lista do que cada um deixa de fora (3 vezes ou mais) e troca por outra coisa no próximo plano.",
    ],
  },
  {
    versao: "3.0.19", data: "2026-12-23", titulo: "Comemos fora: anote uma vez para todos",
    itens: [
      "**Hoje → + → Comemos fora:** escolha o que comeu e diga quem estava junto. A Mesa anota para todos de uma vez, e o Desfazer também vale para todos.",
      "**A porção de cada um:** metade, igual ou 1½ da sua. Para o Theo, só como ele comeu, sem calorias.",
      "**Pratos do Outback e do Applebee's** na busca, e o chocolate da Lugano. Os valores são aproximados: os dos restaurantes vêm do cardápio dos Estados Unidos.",
      "**No próximo plano:** o Claude já deixa uma saída da família por semana planejada, com um guia do que pedir.",
    ],
  },
  {
    versao: "3.0.18", data: "2026-12-23", titulo: "O dia inteiro num toque",
    itens: [
      "**No celular da Marina, a partir das 20h:** um cartão na Hoje fecha de uma vez o que ficou sem marcar. Para ela: **Segui**, **Em parte** ou **Fugi**. Para o Theo: comeu bem, comeu pouco ou não quis.",
      "**Esqueceu à noite?** O mesmo cartão aparece no dia seguinte, com “Como foi ontem?”.",
      "**Em parte e Fugi** abrem uma lista curta para dizer o que foi comido e o que atrapalhou (doce, sem tempo, não gostei). O Claude lê isso no próximo plano.",
      "Conta para a trava como qualquer marcação.",
    ],
  },
  {
    versao: "3.0.17", data: "2026-12-23", titulo: "Mais firme por dentro",
    itens: [
      "**Dois celulares ao mesmo tempo:** mudar um ajuste em um celular não desfaz mais o que o outro acabou de mudar, e o que um marca chega sempre ao outro.",
      "**Água sem copo dobrado:** se a internet cair bem na hora do “+250”, o copo conta uma vez só.",
      "**Avisos mais confiáveis:** um problema em um tipo de aviso não segura mais os outros, e um lembrete adiado não se perde se o envio falhar.",
      "**Senha protegida:** depois de 10 tentativas em um minuto, a Mesa pede para esperar.",
      "**Plano repetido:** publicar o mesmo plano duas vezes não cria cópia nem avisa a família de novo.",
      "**Limpeza:** o plano antigo em formato de página (antes de outubro) aparece no histórico, mas não abre mais.",
    ],
  },
  {
    versao: "3.0.16", data: "2026-12-23", titulo: "Responder o aviso no iPhone, e menos avisos",
    itens: [
      "**Toque no aviso e responda:** o iPhone não mostra botões nas notificações da Mesa. Agora, ao tocar no aviso, o app abre com as mesmas respostas: Comi, Pulei, Tomei, +250 ml, lembrar em 15 min. Funciona mesmo com a Mesa travada, e no Android também.",
      "**Instalar no iPhone:** o passo a passo está em Ajustes → Notificações e em Ajustes → App.",
      "**Menos avisos:** no máximo 3 por dia para cada um, somando os de água e as perguntas, mais a pergunta da noite. Os de água agora vêm com 4 horas entre um e outro. Os horários das refeições não mudam.",
      "**Aviso ignorado descansa:** um tipo de aviso sem resposta 7 vezes seguidas para por uma semana. O de água volta antes, assim que você anotar um copo.",
    ],
  },
  {
    versao: "3.0.15", data: "2026-12-23", titulo: "Plano novo não apaga mais o que você marcou",
    itens: [
      "**Plano novo:** cada dia passado agora usa o plano que valia nele. A contagem de 7 dias da trava não volta ao zero quando chega um plano novo, e o Diário mostra de novo a semana passada e o mês inteiro.",
      "**Pulei é pulei:** o botão das 21h30, a pergunta das 15h30 e o “Antes de ver amanhã” não trocam mais uma refeição pulada por “comi”. O lembrete também para de chegar quando você marca “Pulei”.",
      "**Pergunta das 21h30 para a família:** no celular da Marina ela inclui as refeições do Theo, e um toque responde pelos dois.",
      "**Intestino:** ao fechar o dia, a Mesa pergunta sempre o Bristol e os sintomas de 0 a 3. Quem não quiser desliga em Ajustes → Intestino e tratamento. Dia em que ninguém perguntou não aparece mais como “sintomas 0”.",
      "**Comida sem caloria conhecida** não some da conta: a Mesa mostra “90 kcal ou mais” e diz de qual comida falta o valor.",
      "**Botão “Comi” sem internet:** se não deu para anotar, chega um aviso em vez de a marcação se perder.",
    ],
  },
  {
    versao: "3.0.14", data: "2026-12-14", titulo: "Mais marcas na lista de comidas",
    itens: [
      "**Comi outra coisa / Comi também:** a lista ganhou cerca de 75 itens de marca: **Bauducco** (wafer, cookies, recheadinho, torradas, panetone, chocottone, bolinho e outros), **Seven Boys** (pão de forma, integral, 12 grãos, bisnaguinha, pão de leite, bolo e panetone) e as parecidas: **Pullman**, **Wickbold**, **Plus Vita**, **Ana Maria**, **Visconti**, **Village**, **Piraquê**, **Marilan**, **Mabel**, **Vitarella**, Passatempo, Negresco, Trakinas, Tostines, Calipso e Club Social. Também entraram castanhas e sementes (chia, linhaça, girassol). Cada item já vem com calorias, proteína, carbo e gordura.",
      "**Refeição pulada** não fica mais como “Agora” no topo da Hoje: o destaque passa para a próxima.",
    ],
  },
  {
    versao: "3.0.13", data: "2026-12-14", titulo: "Carbo e gordura no que você anota",
    itens: [
      "**Comi outra coisa / Comi também:** agora cada comida da lista traz **carbo e gordura**, não só calorias e proteína. Um Big Mac, por exemplo, soma 40 g de carbo e 27 g de gordura nos anéis. O que você anotou antes ganha os dois sozinho, pelo texto.",
      "**Mais doces na lista:** Baton, Trento, Bis, Prestígio, Talento, Kinder, Snickers, Twix, M&M's, bombons, trufas, sorvetes, cheesecake, bolo de pote e outros (quase 40 itens novos).",
      "**Análise do Claude chega no celular:** quando o Claude grava uma análise sua, vem um aviso no celular. É só tocar para ler.",
      "**Plano novo sem carbo e gordura** agora vem com um aviso antes de publicar, para o Claude completar os números.",
    ],
  },
  {
    versao: "3.0.12", data: "2026-12-13", titulo: "Janela só com a sua análise",
    itens: ["**Ao abrir o app,** a janela da análise nova mostra só a análise que é sua. A da família continua no Diário e no cartão da Hoje."],
  },
  {
    versao: "3.0.11", data: "2026-12-14", titulo: "Análise da família e análise que chega até você",
    itens: [
      "**Diário → Claude:** além do período, agora dá para escolher **quem** o Claude analisa: Rafael, Marina, Theo ou a **família** toda. O resumo, o “Pedir análise” e o “Copiar relatório” acompanham a escolha.",
      "**A análise da família** aparece no Diário e na Hoje de todos, marcada como “família”. Quando um lê, ela continua nova para os outros.",
      "**Análise nova chega sozinha:** ao abrir o app, uma janela mostra o começo da análise que você ainda não leu, com **Ler tudo**. Ela aparece uma vez por dia, por até 3 dias, ou até você ler.",
    ],
  },
  {
    versao: "3.0.10", data: "2026-12-11", titulo: "Marcar para ver a próxima",
    itens: [
      "**No celular da Marina:** a próxima refeição dela e do Theo só aparece depois que a anterior, dela e do Theo, estiver marcada. Um cartão mostra o que falta, com **Comi** e **Pulei** ali mesmo. Se ontem ficou algo sem marcar, ele aparece primeiro.",
      "**A trava sai sozinha** depois de 7 dias seguidos com tudo marcado e **volta sozinha** se um dia ficar sem marcar. O cartão mostra quantos dias já foram.",
      "**Pulei (não comi):** segure uma refeição e toque em “Pulei” quando não comeu. Fica marcada sem contar como comida, para todos.",
    ],
  },
  {
    versao: "3.0.9", data: "2026-12-07", titulo: "Análise da semana passada e do mês",
    itens: ["**Diário → Claude:** agora dá para escolher o que o Claude analisa: esta semana, a semana passada, este mês ou o mês passado. O resumo e o “Copiar relatório” acompanham a escolha."],
  },
  {
    versao: "3.0.8", data: "2026-12-03", titulo: "Mais comida na busca",
    itens: [
      "**Comi outra coisa / Comi também:** a lista passou de 83 para quase 300 comidas do dia a dia: arroz, feijão, bifes, parmegiana, pães, frios, frutas, salgados, lanches de padaria, pratos feitos, doces e bebidas.",
      "**Escreveu do seu jeito?** Se o que você comeu não está igual na lista (“2 pães com manteiga e um café com leite”), a Mesa estima as calorias pelo texto. As anotações antigas que ficaram sem kcal ganham essa estimativa sozinhas e passam a contar nos anéis.",
    ],
  },
  {
    versao: "3.0.7", data: "2026-12-03", titulo: "Antes de ver amanhã",
    itens: ["**Como foi hoje?** Ao passar para amanhã com alguma refeição de hoje que já passou sem marcar, a Mesa pergunta uma vez por dia: “Comi como o plano” marca tudo num toque, “Foi diferente” abre a refeição para ajustar e “Só quero espiar amanhã” deixa ver sem marcar nada. Nada fica travado."],
  },
  {
    versao: "3.0.6", data: "2026-12-03", titulo: "Comi também",
    itens: [
      "**Comi também:** comeu a refeição e mais alguma coisa (um doce, um pão, uma fruta, qualquer comida)? Na ficha, toque em “Comeu algo a mais?”, busque ou estime e pronto: a refeição continua contando e o extra soma nos anéis.",
      "**Fechar o dia num toque:** se às 21h30 ainda tiver refeição sem marcar, a notificação traz “✅ Comi o resto do plano”, que marca tudo de uma vez. Se algo foi diferente, “✏️ Ajustar” abre a Mesa.",
      "**Dia que ainda não chegou:** dá para ver o plano de amanhã, mas marcar o que comeu só no dia. Vale para cada um, no seu próprio dia.",
      "**Claude:** o conector agora entrega o plano em partes, porque o plano inteiro ficou grande demais para ele ler de uma vez. E os próximos planos montam a carne pelos pacotes da Swift (peça, 500 g, 1 kg), não por grama de açougue.",
    ],
  },
  { versao: "3.0.5", data: "2026-11-27", titulo: "Correção nas ideias", itens: ["**Ideias e feedback:** o texto que você começa a escrever não some mais quando a lista de enviadas termina de carregar."] },
  {
    versao: "3.0.4", data: "2026-11-27", titulo: "Treino e ideias",
    itens: [
      "**Treinou hoje?** Agora a resposta vale de verdade: “Sim” tira o cartão da Hoje (com Desfazer) e “Não” deixa só a orientação do plano para o dia sem treino.",
      "**Ideias e feedback** (Ajustes): mande uma ideia ou um problema da Mesa. Fica guardado para a família, o Claude lê pelo conector e a resposta aparece ali mesmo.",
    ],
  },
  {
    versao: "3.0.3", data: "2026-11-26", titulo: "Quatro anéis",
    itens: ["**Carbo e gordura nos anéis:** além de calorias e proteína, a Hoje mostra um anel para o carbo (amarelo) e outro para a gordura (lilás), nas mesmas cores das linhas embaixo."],
  },
  {
    versao: "3.0.2", data: "2026-11-25", titulo: "Agora, carbo e o mês",
    itens: [
      "**Cartão do agora:** tocar em qualquer parte dele abre a refeição, com as opções, “só parte” e “outra coisa”, como nas outras.",
      "**Carbo e gordura voltaram:** o plano de dezembro veio sem esses números; a Mesa agora calcula pelos ingredientes (aproximado) até o próximo plano trazer os valores do Claude.",
      "**Compras do mês:** além de Tudo e das semanas, dá para ver a lista de cada mês (Nov, Dez, Jan). E a lista de Tudo agora sincroniza entre os celulares — antes ficava só no aparelho.",
      "**Ajustes:** o cartão deste celular ficou com a cara do app, com a inicial de quem ele abre.",
      "**Correções:** o “agora” segue o horário ajustado pelo treino do Pulse, o Diário da criança não mostra calorias e o app não trava mais quando chega um plano novo com a Mesa bloqueada.",
    ],
  },
  {
    versao: "3.0.1", data: "2026-11-19", titulo: "Cada um com o seu",
    itens: [
      "**Cada pessoa vê só o que é dela:** o teste FODMAP do dia aparece só para quem está testando, e a tela do Theo não mostra mais as regras dos adultos.",
      "**Comi outra coisa:** dá para ir somando vários itens, cada um com a sua quantidade — até o que não está na lista (sem kcal).",
      "**Pizza de pepperoni** (e a da Pizza Hut) entrou na lista.",
      "**Opções sem repetição:** quando as opções de uma refeição são iguais, aparecem uma vez só.",
      "**Entrada nova:** ao abrir, o prato da Mesa se desenha e os pontos da família entram; a digital só é pedida quando você toca no botão.",
      "**Ícone novo:** o mesmo prato com garfo, agora escuro como o app e com o anel em gradiente. No Android ele troca sozinho em alguns dias (ou reinstale a Mesa para ver na hora).",
    ],
  },
  {
    versao: "3.0.0", data: "2026-11-19", titulo: "Mesa 3.0: agora é só a nova",
    itens: [
      "**A Mesa antiga saiu de vez.** Tudo o que ela fazia está na nova; os dados são os mesmos.",
      "**Ajustes completos:** de quem são os avisos deste celular, notificações (com os próximos avisos e o teste), lembretes, água, tratamento, planos antigos, o conector do Claude, digital e trava.",
      "**Subir o plano pelo app:** Ajustes → Plano → escolher o arquivo ou colar o texto, conferir a prévia e publicar. “Compartilhar → Mesa” também cai aqui.",
      "**Diário mais completo:** peso com gráfico, testes de reintrodução, comida × sintoma, sintomas anotados (dá para apagar e desfazer) e suplementos.",
      "**No computador:** a Hoje fica em duas colunas — o painel do dia de um lado, as refeições do outro.",
    ],
  },
  {
    versao: "3.0.0-beta.8", data: "2026-11-19", titulo: "A nova Mesa chegou",
    itens: [
      "**A Mesa mudou de cara:** escura, mais leve, com tudo do dia num lugar só — refeições, água, sintomas e o tratamento.",
      "**Abas:** Hoje (o dia), Plano (a semana em grade e o fechamento do mês), Compras (a mesma lista de sempre) e Diário (como foi o dia e a semana, e as análises do Claude).",
      "**Novidades:** botão **+** para anotar sintoma, água ou efeito; “comi outra coisa” com busca de lanches e pratos; lembrete de água que cobra; a tela do Theo com o Ursinho.",
      "**Nada se perdeu:** são os mesmos dados. Se preferir a de antes, Ajustes → “Voltar para a Mesa antiga”.",
    ],
  },
  {
    versao: "3.0.0-beta.7", data: "2026-11-19", so: "v3", titulo: "Plano e Compras na nova Mesa",
    itens: [
      "**Plano:** a semana em grade, uma bolinha por refeição (comeu, passou sem marcar, trocada) e a água do dia. Toque no dia para abrir na Hoje. Dá para buscar (“quando tem frango?”) e imprimir a semana.",
      "**Fechar o mês:** um resumo de cada um (adesão, água, peso, sintomas) e o botão que abre o Claude com o pedido do próximo plano já escrito.",
      "**Compras:** por seção do mercado, “já tenho em casa”, itens extras, seguir as trocas e o custo pela Cesta. É a mesma lista da Mesa antiga — dá para dividir no mercado.",
    ],
  },
  {
    versao: "3.0.0-beta.6", data: "2026-11-19", so: "v3", titulo: "Diário e a análise do Claude",
    itens: [
      "**Aba Diário:** os últimos dias (refeições, água, sintomas e como você fechou o dia), um gráfico dos sintomas por semana com o tratamento ao fundo e as análises do Claude.",
      "**Fechar o dia em 20 segundos:** humor, fome, energia, como foi o intestino (escala de Bristol) e uma nota de 0 a 3 para cada sintoma. Na Hoje, o cartão “Como foi o dia?” aparece a partir das 21:30; no domingo à noite, “Como foi a semana?”.",
      "**Pedir análise:** abre o Claude com o pedido já escrito — é só enviar. Com o conector ligado, ele lê a semana e grava a resposta aqui; ela aparece na Hoje até você ler. Sem conector: “Copiar relatório” e depois “Colar resposta”.",
      "Se os sintomas piorarem 3 semanas seguidas, o Diário avisa para procurar um médico.",
    ],
  },
  {
    versao: "3.0.0-beta.5", data: "2026-11-19", so: "v3", titulo: "Sintomas e tratamento no dia",
    itens: [
      "**Botão + na Hoje:** anote na hora um sintoma (inchaço, gases, dor, refluxo, cansaço…) com a intensidade, um copo d'água ou um efeito colateral. Tudo aparece na linha do tempo, no horário.",
      "**Tratamento:** em Ajustes, cadastre o tratamento (ex.: berberina + alicina) com as doses de cada refeição. As doses aparecem junto da refeição com **Tomei**, e o lembrete da refeição ganha o botão **💊 Tomei**. Nos 3 últimos dias a Mesa pergunta se estende, para ou começa a reintrodução.",
      "**Sinais de alerta** (sangue nas fezes, febre, perda de peso sem querer, dor que acorda à noite): a Mesa mostra com clareza para procurar um médico.",
      "O Claude passa a ver o tratamento, as doses tomadas e os efeitos colaterais quando analisar.",
    ],
  },
  {
    versao: "3.0.0-beta.4", data: "2026-11-19", so: "v3", titulo: "Comi outra coisa, em segundos",
    itens: [
      "**Comeu fora do plano?** Na ficha da refeição (ou segurando o cartão) toque em **Comeu outra coisa**: busque na lista — Big Mac, coxinha, açaí, pizza por fatia, marmita… — escolha quantas porções e pronto.",
      "**Não achou?** Use **Estimar**: diga o tipo (lanche, prato, doce, bebida, petisco) e o tamanho (leve, normal, exagerei). A Mesa conta o meio da faixa no anel.",
      "Tudo fica marcado como **estimativa**: o Claude vê o que você comeu no lugar do plano e ajusta quando analisar.",
    ],
  },
  {
    versao: "3.0.0-beta.3", data: "2026-11-19", titulo: "A Mesa lembra da água",
    itens: [
      "**Lembrete de água (Rafael e Marina):** se a água do dia ficar para trás, a Mesa avisa — no máximo a cada 1h30 quando falta pouco e a cada 45 min quando falta muito. Nada de madrugada, nada logo depois de você anotar e nada depois de bater a meta.",
      "**+250 e +500 na própria notificação:** anota sem abrir o app e soma com o que já estava anotado.",
      "**Dá para desligar:** Ajustes → Notificações → “Lembrar de beber água”. Na nova Mesa, Ajustes também tem os horários de acordar e dormir.",
      "Na nova Mesa, a garrafa mostra quantos **dias seguidos** você bateu a meta (a partir de 3).",
    ],
  },
  {
    versao: "3.0.0-beta.2", data: "2026-11-19", so: "v3", titulo: "Hoje completa e a tela do Theo",
    itens: [
      "**Tela do Theo com o Ursinho:** na página do Theo, cada refeição tem um bonequinho, e o urso mostra como ele comeu — toque em **comeu bem**, **comeu pouco** ou **não quis**. A alergia fica sempre à vista, num balão do urso.",
      "**Ficha da refeição:** toque no cartão para ver os ingredientes (cru e pronto), marcar o que não comeu, anotar que comeu outra coisa ou trocar de opção.",
      "**Segure uma refeição** para as ações rápidas, sem abrir a ficha. O círculo do cartão marca “comi”.",
      "**Avisos do dia, preparo e modo cozinha** voltaram para a Hoje. Deslize para os lados para trocar de dia e puxe para baixo para atualizar.",
    ],
  },
  {
    versao: "3.0.0-beta.1", data: "2026-11-18", titulo: "Prévia da nova Mesa",
    itens: [
      "**Uma Mesa nova está chegando:** escura, mais leve e com tudo do dia num lugar só. Para dar uma olhada, vá em Ajustes → App → **Experimentar a nova Mesa**.",
      "Por enquanto ela mostra o **Hoje** (refeições, água, kcal e proteína). As outras abas abrem aqui, na Mesa de sempre.",
      "**Nada se perde:** as duas usam os mesmos dados. Para voltar, Ajustes da nova → “Voltar para a Mesa antiga”.",
    ],
  },
  {
    versao: "2.7.0", data: "2026-11-12", titulo: "Pulse e Cesta conversando com a Mesa",
    itens: [
      "**Dia de treino pelo Pulse:** o Pulse avisa a Mesa quais dias são de treino e de descanso. A meta do dia segue o Pulse, e o Hoje mostra “pelo Pulse” com o horário do treino.",
      "**Pré e pós-treino no horário certo:** quando o treino do Pulse está marcado para outra hora, o cartão do pré-treino e do pós-treino mostra o horário que combina (1 h antes e ~1h15 depois).",
      "**Quanto custa a dieta:** quando a Marina traz a lista da dieta para a Cesta, os preços voltam para cá. Em Compras aparece quanto custa a semana (ou o plano inteiro), e o Claude vê o custo ao montar o próximo plano.",
    ],
  },
  {
    versao: "2.6.0", data: "2026-11-12", titulo: "Mais rápida e mais segura",
    itens: [
      "**Abre mais rápido:** o plano do mês fica guardado no celular já conferido; não precisa validar tudo de novo a cada abertura.",
      "**Plano novo aparece na hora** em todos os celulares (antes podia levar até 1 minuto).",
      "**Voltar a um plano anterior:** em Ajustes → Plano do mês → Histórico, cada plano mostra quem publicou e quando, com o botão “Voltar a este”.",
      "Por trás: os testes da Mesa agora rodam sozinhos no GitHub a cada mudança, para nada quebrar sem ninguém ver.",
    ],
  },
  {
    versao: "2.5.0", data: "2026-11-12", titulo: "Cozinha e compras",
    itens: [
      "**Compras seguem as trocas:** trocou o café de morango pelo de kiwi? A lista passa a pedir kiwi. Dá para desligar em Compras → “Seguir as trocas de opção”.",
      "**Já tenho em casa:** toque na caixinha ao lado do item (arroz, azeite, whey…) e ele sai da conta da semana. “Comprar” traz de volta.",
      "**Preparo em lote com quantidades:** o preparo do domingo mostra quanto fazer na semana para a família (cru e pronto), por exemplo “Arroz 430 g ≈ 1 kg pronto”.",
      "**Temporizador:** passo de preparo que fala em minutos ganha um botão “⏱ 20 min”. Quando acaba, o celular vibra e avisa.",
      "**Imprimir a semana:** na aba Semana, um botão gera o cardápio de todos e a lista de compras para a geladeira (ou PDF).",
      "**No computador:** a ficha da refeição fica aberta ao lado da linha do tempo; tocar em outra refeição troca o que está aberto.",
    ],
  },
  {
    versao: "2.4.0", data: "2026-11-12", titulo: "Entender o mês",
    itens: [
      "**Como está indo o plano** (aba Semana): quanto das refeições foi marcado em cada semana, quanto foi comido por dia contra a meta (kcal e proteína), o peso desde o começo do plano e a água.",
      "**Comida × sintoma** (aba Saúde): a Mesa cruza o diário com o que foi marcado como comido e mostra o que mais aparece nos dias com sintoma — por exemplo, “feijão: 3 de 4 dias”. É um padrão, não uma prova; o Claude também vê.",
      "**Testes de reintrodução guiados:** no dia da dose a Mesa avisa de manhã; no dia seguinte pergunta como foi. Cada teste mostra o resultado (**passou**, **sintoma leve**, **não passou**) e os testes de meses anteriores ficam guardados.",
      "**Visão do Theo:** em vez de calorias, “comeu bem / comeu pouco / recusou” em cada refeição, e a alergia sempre à vista no Hoje. O Claude usa isso para ajustar as refeições dele.",
    ],
  },
  {
    versao: "2.3.0", data: "2026-11-12", titulo: "Ajustes novos, água e busca",
    itens: [
      "**Ajustes repaginados:** um menu por assunto (Notificações, Lembretes, Plano, Claude, Família, Segurança, Aparência), com um resumo em cada linha. Cada assunto abre na própria página, e o “voltar” do celular volta ao menu.",
      "**Desfazer no “Comi”:** marcou sem querer? Toque em **Desfazer** no aviso que aparece embaixo (fica 5 segundos).",
      "**Sem aviso repetido:** a notificação da refeição não chega se alguém já marcou “Comi” — nem a adiada.",
      "**Água:** cartão no Hoje com toque de um copo (250 ml). A meta vem do plano ou do peso (35 ml por kg).",
      "**Busca:** a lupa no topo mostra em que dias e refeições aparece um alimento (“frango”, “kiwi”), para todos da família.",
      "**Deslizar** para os lados no Hoje troca o dia; **puxar a tela para baixo** atualiza.",
      "**Sem internet:** um aviso no topo mostra quantas marcações estão esperando para subir.",
      "**Próximo plano:** quando o plano do mês seguinte já foi publicado, o Hoje avisa e deixa ver o cardápio e a compra da 1ª semana antes de começar. Quando o plano está acabando, lembra de pedir o próximo ao Claude.",
      "**Fonte grande:** telas revisadas para o celular com letra aumentada.",
    ],
  },
  {
    versao: "2.2.0", data: "2026-11-11", titulo: "Comer só parte e a Mesa que pergunta",
    itens: [
      "**Comeu só parte da refeição?** Abra a ficha e toque no ingrediente que não comeu: ele fica riscado e as calorias e a proteína do dia se ajustam. O que sobrou no prato vai para o Claude ajustar as porções do próximo plano.",
      "**Comeu outra coisa?** Na mesma ficha, escreva o que foi (e as kcal, se souber) e ele entra no lugar da refeição.",
      "**A Mesa agora pergunta:** quando falta algo, ela manda uma pergunta, e dá para responder na própria notificação. Por exemplo: “E o estômago hoje?” depois de um sintoma, “Alguma reação ao alho?” depois de uma dose de teste, “Como está indo o dia?” se nada foi marcado até a tarde, “Como foi o dia?” à noite e o fechamento da semana no domingo.",
      "No máximo **2 perguntas por dia**, nunca de madrugada. Dá para desligar em Ajustes → Notificações → Perguntas da Mesa.",
    ],
  },
  {
    versao: "2.1.1", data: "2026-11-05", titulo: "Cardio do Pulse",
    itens: ["**Cardio do Pulse no Hoje:** quando o treino do dia tem cardio com calorias registradas no Pulse, a Mesa mostra quanto foi gasto."],
  },
  {
    versao: "2.1.0", data: "2026-10-29", titulo: "A Mesa chegou",
    itens: [
      "**Novo nome: Mesa.** Mesmo app, mesmo endereço, ícone da família.",
      "**Opções de refeição funcionando:** toque em “Opção 1 de 3” na ficha da refeição e troque a do dia. Vale também para o plano de novembro, que já está no ar. A troca aparece nos dois celulares e as calorias acompanham.",
      "**Conector do Claude:** em Ajustes → Claude, copie o endereço e adicione no claude.ai. Aí é só pedir “monte a dieta do mês que vem”: ele lê o feedback, o peso e o que foi comido, monta, mostra o resumo e publica depois que você confirmar.",
      "**Digital:** depois de 4 horas sem uso, a Mesa trava e pede a digital (ou a senha). Ative em Ajustes → Segurança. As notificações (Comi, Adiar) continuam funcionando.",
      "**Feedback na aba Saúde:** “Como foi hoje?” (energia, fome, intestino) e o fechamento da semana. É o que o Claude lê para ajustar o próximo plano.",
      "**Compras:** “Tudo” vem primeiro e os botões das semanas ficaram menores.",
      "**No computador:** menu na lateral e as fichas abrem como janela.",
      "**Dentro do Pulse:** Ajustes → Família → Mesa (no computador, também no menu lateral).",
      "**Versão e novidades** agora aparecem em Ajustes → App.",
    ],
  },
  {
    versao: "2.0.0", data: "2026-10-18", titulo: "Identidade da família",
    itens: ["Ícone novo com os três pontos (Rafael, Marina e Theo).", "Nada de verde: Theo agora é laranja.", "Barra de baixo sem a faixa clara do Android."],
  },
  {
    versao: "1.0.0", data: "2026-10-17", titulo: "App novo",
    itens: ["Hoje, Semana, Compras e Saúde com o visual da família.", "Marcar “comi”, lista de compras dividida entre os celulares e modo cozinha."],
  },
];
export const VERSAO = NOVIDADES[0].versao;

/** Entradas desde a versão vista (`so: "v3"` marcava as da fase de teste; hoje todas valem). */
export function novasDesde(visto) {
  const i = NOVIDADES.findIndex((n) => n.versao === visto);
  return (i > 0 ? NOVIDADES.slice(0, i) : NOVIDADES.slice(0, 1));
}
