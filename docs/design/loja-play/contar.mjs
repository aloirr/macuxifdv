// Conta os caracteres dos textos da ficha (T-0221) como a Play: cada caractere Unicode (letra, espaço, pontuação e quebra de
// linha). Lê os blocos ```text e os trechos entre crases da linha do nome e da tabela do §4.2.
// Uso, a partir da raiz do repositório: node docs/design/loja-play/contar.mjs
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const md = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'ficha.md'), 'utf8');
const n = (t) => [...t].length;
let i = 0;
for (const m of md.matchAll(/```text\n([\s\S]*?)\n```/g)) console.log(`bloco ${++i}: ${n(m[1])} · ${m[1].slice(0, 50).replace(/\n/g, ' ')}…`);
for (const linha of md.split('\n').filter((l) => l.startsWith('| Nome do app') || /^\| (Título|Texto|Linha de apoio|Passo seguinte|Botão principal) /.test(l))) {
  for (const m of linha.matchAll(/`([^`]+)`/g)) console.log(`${n(m[1])} · ${m[1].slice(0, 60)}`);
}
