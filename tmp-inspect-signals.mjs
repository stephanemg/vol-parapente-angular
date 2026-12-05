import { readFileSync } from 'node:fs';
const path = process.argv[2];
const pat = new RegExp(process.argv[3]);
const s = readFileSync(path, 'utf8');
const lines = s.split('\n');
console.log('TOTAL', lines.length);
for (let i = 0; i < lines.length; i++) {
  if (pat.test(lines[i])) {
    for (let j = i; j < Math.min(i + Number(process.argv[4] || '3'), lines.length); j++) console.log(j + 1 + ': ' + lines[j]);
    console.log('---');
  }
}
