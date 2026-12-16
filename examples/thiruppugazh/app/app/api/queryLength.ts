// C1 counts Unicode scalars after trimming White_Space. JS trim() drops
// U+FEFF and keeps U+0085. All White_Space scalars occupy one UTF-16 unit.
export const MAX_QUERY_SCALARS = 200;
const whitespace = /^\p{White_Space}$/u;

// The analyzer reports the exact count. Search can stop at the first excess
// scalar. Scanning from the ends avoids backtracking on interior whitespace.
export function queryLength(q: string, stopAt = Infinity): number {
  let start = 0;
  let end = q.length;
  while (start < end && whitespace.test(q[start]!)) start++;
  while (end > start && whitespace.test(q[end - 1]!)) end--;
  let count = 0;
  for (let i = start; i < end && count < stopAt; count++) {
    i += q.codePointAt(i)! > 0xffff ? 2 : 1;
  }
  return count;
}
