import type { QueryOutcome, SearchSystem } from '@pg-tamil/harness/src/run.ts';

export interface Diagnosis { missed: number; fetched: number; bothLines: number; respelled: number }

/** Writes the `i` that stands for ய் after a vowel as `y`: `poiyaamai` becomes `poyyaamai`. */
export const respell = (query: string) => query.replace(/(aa|oo|ee|o|e|u)i(?=[^aeiou]|$)/g, '$1y');

/** Follow-up searches for whole kurals that a system did not put first. */
export async function diagnose(
  system: SearchSystem, missed: readonly QueryOutcome[], linesOf: (kural: string) => readonly string[],
): Promise<Diagnosis> {
  const out = { missed: missed.length, fetched: 0, bothLines: 0, respelled: 0 };
  for (const { label, result } of missed) {
    const kural = label.accept_song!.song_number;
    const first = async (query: string) => {
      const { status, songs } = await system.search(query);
      return status === 'ok' && songs[0]?.song_number === kural;
    };
    if (result.candidates.some(c => c.song_number === kural)) out.fetched++;
    const lines = [];
    for (const line of linesOf(kural)) lines.push(await first(line));
    if (lines.every(Boolean)) out.bothLines++;
    if (await first(respell(label.query))) out.respelled++;
  }
  return out;
}
