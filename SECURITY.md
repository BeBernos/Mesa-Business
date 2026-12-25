# Security

*[Português abaixo](#segurança-resumo-em-português)*

Mesa holds a family's meals, body weight and health notes. The design goal: **only the family's devices and the
family's own AI assistant can read or change anything**, with no third-party services in between.

## Threat model

| Threat | Mitigation |
|---|---|
| Someone finds the app's address | Every API route needs a device cookie created with the family password (checked in constant time). Without it the app shows only the login screen. |
| Someone guesses the password | Login is rate limited to 10 attempts a minute per IP address (counted in each Cloudflare region); after that the API answers `429`. |
| A phone is lost or left unlocked | A sliding 4-hour session sits on top of the device cookie: after 4 hours without use the API answers `423 Locked` and the app asks for a **passkey** (WebAuthn, challenge and signature verified on the server) — only when the person taps, never on its own — or the password. Notification actions ("Ate it", "15 min") stay available, and so does the sheet that opens when a notification is tapped: it shows only what the notification already said. |
| Cross-site request forgery | `SameSite=None; Secure; Partitioned; HttpOnly` cookies plus an `Origin` check on every write. |
| Clickjacking | `frame-ancestors` allows only the companion training app, which embeds Mesa on purpose. |
| The AI connector link leaks | The MCP endpoint is a long random secret stored server-side; "Generate another" revokes the old one instantly. Publishing a plan always takes a validation step and the user's confirmation in the conversation. |
| Push service reading messages | Web Push payloads are encrypted end to end (RFC 8291, `aes128gcm`) with VAPID authentication. |
| One family member seeing another's health notes | Treatments, reintroduction tests, notes and alerts carry an owner; shared texts from the plan are filtered per person before they reach a screen. |
| A family member replaces the plan by accident | When a phone is marked as the one that updates the plan, the API refuses to publish, restore or delete plans from the others (`403`). This guards against mistakes, not against someone who already has the password. |
| Data lost by a bug or a mistake | A weekly copy goes from D1 to KV and the last 12 are kept (D1 alone only goes back 7 days on the free plan). The copy leaves out the connector secret and the passkeys. It lives in the same Cloudflare account, so losing the account is covered only by a file downloaded from the app. |
| The downloaded data file leaks | It holds the whole family's health notes in plain JSON. The download needs an unlocked session, is never cached, and the app warns to keep the file somewhere private. |
| Other apps of the suite | Pulse and Cesta reach Mesa only through private service bindings (no public route); each method accepts a fixed set of record kinds and validated fields. |

## Data minimisation

- The grocery app receives only `{ category, name, quantity, unit }` of the diet's shopping list and sends back only
  `{ name, unit, price }` — no meals, weight or health data.
- Receipts, documents and personal identifiers are never stored.

## Reporting

Please open a private security advisory on GitHub or contact the author through [github.com/BeBernos](https://github.com/BeBernos).

---

## Segurança (resumo em português)

A Mesa guarda refeições, peso e anotações de saúde de uma família. O objetivo: **só os aparelhos da família e o assistente
de IA da própria família leem ou mudam algo**, sem serviços de terceiros no meio.

- **Endereço descoberto:** toda rota da API exige o cookie do aparelho, criado com a senha da família.
- **Senha por tentativa:** 10 tentativas por minuto por endereço de internet (contadas em cada região da Cloudflare); depois disso a API responde `429`.
- **Celular perdido ou destravado:** depois de 4 horas sem uso a API responde `423` e o app pede a **passkey** (WebAuthn
  conferido no servidor) ou a senha; as respostas das notificações continuam funcionando e só mostram o que o aviso já dizia.
- **Requisição forjada e moldura:** cookies `SameSite=None; Secure; Partitioned; HttpOnly`, checagem de `Origin` nas
  gravações e `frame-ancestors` só para o app de treino parceiro.
- **Link do conector vazado:** segredo longo guardado no servidor; "Gerar outro" desliga o anterior na hora; publicar
  sempre passa por validação e confirmação.
- **Saúde de um no dia do outro:** tratamentos, testes, notas e alertas têm dono; textos do plano que valem para todos são filtrados por pessoa antes de aparecer.
- **Alergia:** o plano, venha do app, da API ou do conector, é recusado se o alimento da alergia (ou uma comida que o
  leva, como a maionese no caso do ovo) aparece no prato da pessoa; o que só costuma levar vira aviso. É uma rede a mais, pela lista de nomes: não substitui conferir o rótulo.
- **Plano trocado sem querer:** com um celular marcado como o que atualiza o plano, os outros não publicam, voltam nem apagam
  planos (`403`). Protege contra engano, não contra quem já tem a senha.
- **Dados perdidos por erro:** uma cópia semanal vai do D1 para o KV e ficam as 12 últimas, sem o segredo do conector nem as
  passkeys. Ela mora na mesma conta da Cloudflare: contra a perda da conta, só o arquivo baixado pelo app protege.
- **Arquivo baixado:** traz as anotações de saúde da família toda em JSON aberto. Só baixa com o app desbloqueado, não fica em
  cache, e o app avisa para guardar num lugar só seu.
- **Notificações:** criptografia de ponta a ponta (RFC 8291) com VAPID.
- **Apps do conjunto:** Pulse e Cesta só chegam à Mesa por ligações privadas entre Workers, com tipos e campos conferidos;
  a Cesta recebe só a lista de compras e devolve só preços.
