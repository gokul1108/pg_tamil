import { compact } from './kural.ts';

// The romanisation always breaks a kural after its fourth word. Project Madurai breaks it where the
// metre does, so some lines differ. This check uses consonants only and none of pg_tamil's rules.

const TAMIL: Record<string, string> = {
  க: 'k', ங: 'n', ச: 's', ஞ: 'n', ட: 't', ண: 'n', த: 't', ந: 'n', ப: 'p', ம: 'm',
  ர: 'r', ல: 'l', வ: 'v', ழ: 'l', ள: 'l', ற: 'r', ன: 'n',
};
const single = (text: string) => text.replace(/(.)\1+/g, '$1');
const tamilSounds = (text: string) => single([...text].map(c => TAMIL[c] ?? '').join(''));
const latinSounds = (text: string) => single(text
  .replace(/zh/g, 'l').replace(/ch|[cj]/g, 's').replace(/ndr/g, 'nr').replace(/tr/g, 'r')
  .replace(/[td]h?/g, 't').replace(/n[gs]|gn/g, 'n').replace(/[gq]/g, 'k').replace(/b/g, 'p')
  .replace(/[^kstpnmrlv]/g, ''));

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next.push(Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)));
    }
    row = next;
  }
  return row[b.length]!;
}

/** Whether `roman` spells the same words as `tamil`: as many of them, and at most a quarter of the consonants differ. */
export function sameWords(tamil: string, roman: string): boolean {
  if (tamil.split(' ').length !== roman.split(' ').length) return false;
  const [a, b] = [tamilSounds(compact(tamil)), latinSounds(compact(roman))];
  return distance(a, b) <= Math.max(a.length, b.length) / 4;
}
