// Embed the checked-in SQL verbatim for both the Next.js build and Node tools.
// No filesystem reads or SQL assembly take place during a search.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const names = ['a_literal', 'b_compact', 'c_skeleton', 'c_opening', 'd_song', 'd_boundary', 'e_alias'] as const;
const statements = names.map(name => {
  const file = new URL(`../../../../sql/candidates/${name}.sql`, import.meta.url);
  return [name, readFileSync(file, 'utf8')];
});
const output = new URL('../dist/', import.meta.url);
mkdirSync(output, { recursive: true });
writeFileSync(new URL('candidates.ts', output),
  `export const sql = ${JSON.stringify(Object.fromEntries(statements), null, 2)} as const;\n`);
