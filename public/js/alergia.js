// Alergia: o que não pode ir no prato de quem é alérgico, pelo nome ou por levar o alimento na receita.
// Função pura: a validação do plano (plan.js) e o "Comemos fora" usam a mesma regra. Na dúvida, avisa.
// shortcut: só o ovo tem a lista de comidas que o levam; outra alergia casa só pelo nome, e ganha a sua lista quando existir.
const sem = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const RECEITAS = {
  ovo: {
    tem: "gemas?|claras|clara de|omeletes?|maioneses?|salpicao|rabanadas?|panetones?|chocotones?|suspiros?|merengues?|quindi(?:m|ns)|pudi(?:m|ns)|crepiocas?|quiches?|carbonara|brioches?|gemada|fritada|caesar",
    costuma: "bolos?|bolinhos?|panquecas?|tortas?|empadas?|empanad[oa]s?|milanesa|parmegiana|nuggets|pao de queijo|waffles?|nhoques?|mousses?|cookies?|cupcakes?|tiramisu|sonhos?(?! de valsa)|churros?|hamburguer(?:es)?|cheesecakes?|petit gateau|sorvetes?",
  },
};
const NAO = String.raw`(?:sem|s/|zero|nem|nunca|nao (?:leva|tem|contem|usa|usar|vai|por|colocar|come|pode(?: comer)?)|livre de|nada de|evit\w+|alergi[ac]\w* (?:a|ao)|longe d[eo]|separad\w* d[eo]|(?:contato|cuidado) com|contaminacao (?:cruzada )?(?:de|com|por))\s+(?:(?:o|a|de|nenhum|tracos de)\s+)*`;

/** O texto põe o alimento no prato? { certo: true (tem) | false (costuma ter), termo } ou null. "Sem ovo" não conta. */
export function temAlergeno(alergia, texto) {
  const t = sem(texto), a = sem(alergia).replace(/s$/, ""), r = RECEITAS[a];
  const nome = `${a.replace(/[^a-z0-9 ]/g, ".")}s?`;
  const direto = [...t.matchAll(new RegExp(String.raw`\b(?:${nome})\b`, "g"))].find((m) => !new RegExp(`${NAO}$`).test(t.slice(0, m.index)));
  if (direto) return { certo: true, termo: direto[0] };
  if (!r || new RegExp(String.raw`\b${NAO}${nome}\b`).test(t)) return null; // "maionese sem ovo": a receita já foi adaptada
  for (const [lista, certo] of [[r.tem, true], [r.costuma, false]]) {
    const m = [...t.matchAll(new RegExp(String.raw`\b(?:${lista})(?![a-z])`, "g"))].find((x) => !new RegExp(`${NAO}$`).test(t.slice(0, x.index)));
    if (m) return { certo, termo: m[0] };
  }
  return null;
}

/** Alergias da pessoa: as do campo e as que só estão escritas em restricoes ("Alergia a ovo: …"). */
export const alergiasDe = (alergias, restricoes) => [...new Set([...alergias, ...restricoes.flatMap((r) => [...sem(r).matchAll(/alergi[ac]\w* (?:a|ao) ([a-z]+)/g)].map((m) => m[1]))]
  .map((a) => sem(a).trim().replace(/s$/, "")).filter(Boolean))];

/** Confere o prato de quem tem alergia: título, itens, opções e notas, e o que é feito em casa. { erros, avisos }, uma linha por comida. */
export function conferirAlergias(plano) {
  const achados = new Map();
  for (const p of plano.pessoas) for (const a of p.alergias) for (const d of plano.dias) for (const m of d.refeicoes[p.id] || []) {
    const onde = `${d.data.slice(8, 10)}/${d.data.slice(5, 7)} ${m.nome}`;
    const anotar = (oque, r, por = "") => {
      const k = `${p.id}|${a}|${oque}|${por}`;
      if (!achados.has(k)) achados.set(k, { p, a, oque, por, certo: r.certo, onde: new Set() });
      achados.get(k).onde.add(onde);
    };
    for (const o of [m, ...(m.alternativas || [])]) {
      const titulo = o.titulo && temAlergeno(a, `${o.titulo}. ${o.nota}`);
      if (titulo) anotar(temAlergeno(a, o.titulo) ? o.titulo : o.nota, titulo);
      else if (temAlergeno(a, o.nota)) anotar(o.nota, temAlergeno(a, o.nota));
      for (const it of o.itens) {
        const texto = `${it.nome} ${it.obs}`, r = temAlergeno(a, texto);
        if (r) { anotar(it.obs ? `${it.nome} (${it.obs})` : it.nome, r); continue; }
        const ing = (plano.compras.feitoEmCasa[it.nome] || []).find((x) => temAlergeno(a, x.nome)?.certo);
        if (ing && !new RegExp(String.raw`\b${NAO}${a}s?\b`).test(sem(texto))) anotar(it.nome, { certo: true }, ing.nome);
      }
    }
  }
  const erros = [], avisos = [];
  for (const x of achados.values()) {
    const l = [...x.onde], lista = `${l.slice(0, 4).join("; ")}${l.length > 4 ? ` (+${l.length - 4})` : ""}`;
    const inicio = `Alergia de ${x.p.nome} a ${x.a}: "${x.oque.slice(0, 80)}"`;
    if (x.certo) erros.push(`${inicio} ${x.por ? `leva ${x.por}` : `tem ${x.a}`} (${lista}). Troque, ou escreva "sem ${x.a}" se a receita dele(a) não leva`);
    else avisos.push(`${inicio} costuma levar ${x.a} (${lista}). Confira a receita e escreva "sem ${x.a}" se não leva`);
  }
  return { erros, avisos };
}
