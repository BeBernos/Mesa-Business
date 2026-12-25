// Volta os dados de uma cópia da Mesa (a semanal ou o arquivo de "Baixar meus dados"). Gera o SQL; quem grava é o wrangler.
//   npx wrangler kv key list --binding KV --prefix copia: --remote
//   npx wrangler kv key get --binding KV --remote --text "copia:AAAA-MM-DD" > copia.json
//   node scripts/restaurar-copia.mjs copia.json > restaurar.sql
//   npx wrangler d1 execute plano-familia --remote --file restaurar.sql
// O que foi anotado (refeições, peso, sintomas…) volta a ser como na cópia, e o que é mais novo que ela continua.
// Planos, análises e ajustes: só volta o que não existe mais. Banco novo e vazio: abra a Mesa uma vez antes (ela cria as tabelas).
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const q = (v) => (v == null ? "NULL" : typeof v === "number" ? String(v) : `'${String(v).replace(/'/g, "''")}'`);

export function sqlDaCopia(copia, agora = Date.now()) {
  if (copia?.formato !== "mesa-copia/1") throw new Error("este arquivo não é uma cópia da Mesa");
  const sql = [];
  // "updated" novo: é por ele que os celulares ficam sabendo que a linha mudou
  copia.log.forEach((r, i) => sql.push(`INSERT INTO log (kind, day, person, k, v, deleted, updated, by) VALUES (${[r.kind, r.day, r.person, r.k, r.v, r.deleted, agora + i, r.by].map(q).join(", ")}) ON CONFLICT(kind, day, person, k) DO UPDATE SET v = excluded.v, deleted = excluded.deleted, updated = excluded.updated, by = excluded.by;`));
  for (const { k, v } of copia.chaves) {
    // o D1 recusa comando com mais de 100 KB, e um plano passa disso: monta em pedaços numa linha provisória
    const [primeiro = "", ...resto] = v.match(/[\s\S]{1,20000}/gu) || [];
    sql.push(`INSERT OR REPLACE INTO chaves (k, v) VALUES ('restaurando', ${q(primeiro)});`);
    for (const p of resto) sql.push(`UPDATE chaves SET v = v || ${q(p)} WHERE k = 'restaurando';`);
    sql.push(`INSERT OR IGNORE INTO chaves (k, v) SELECT ${q(k)}, v FROM chaves WHERE k = 'restaurando';`);
  }
  sql.push(`DELETE FROM chaves WHERE k = 'restaurando';`);
  return sql.join("\n") + "\n";
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.stdout.write(sqlDaCopia(JSON.parse(readFileSync(process.argv[2], "utf8"))));
