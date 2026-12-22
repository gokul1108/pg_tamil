import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { EditionManifest } from '@pg-tamil/importer/source';

export const SOURCE_URL = 'https://www.projectmadurai.org/pm_etexts/utf8/pmuni0001.html';
const SOURCE = new URL('../source/pmuni0001.html', import.meta.url);
const KURALS = 1330;

/** Tamil words only, single-spaced. Punctuation, digits and stray marks go. */
export const tamilWords = (text: string) =>
  text.normalize('NFC').replace(/[^\u0b80-\u0bff]+/g, ' ').trim();

export const compact = (text: string) => text.replaceAll(' ', '');

/**
 * Reads the couplets from the Project Madurai page. Each one is two lines and then a cell with its
 * number. The order gives the number, because a few are misprinted (72 is printed as a second 71).
 * Headings between tables come before the two lines and are dropped.
 */
export function parseKural(html: string): EditionManifest {
  const body = html.slice(html.indexOf('<h2>திருக்குறள்</h2>'));
  const kurals = body.split(/<td valign=bottom>\s*\d+/).slice(0, -1).map(cell =>
    cell.split(/<br>|<td[^>]*>/).map(part => tamilWords(part.replace(/<[^>]*>/g, ' '))).filter(Boolean).slice(-2));
  if (kurals.length !== KURALS) throw new Error(`Expected ${KURALS} kurals, found ${kurals.length}`);
  return {
    code: 'thirukkural-pm0001', revision: '2002-09-13', source_url: SOURCE_URL,
    licence_terms: 'Project Madurai: free to distribute with the header page kept intact',
    manifest_sha256: createHash('sha256').update(html).digest('hex'),
    songs: kurals.map((lines, i) => {
      const song_number = String(i + 1);
      if (lines.length !== 2) throw new Error(`Kural ${song_number} does not have two lines`);
      return {
        song_number, title: `குறள் ${song_number}`, source_ref: `pmuni0001:${song_number}`,
        file: 'pmuni0001.html', raw_text: lines.join('\n'),
        lines: lines.map((text, j) => ({ line_no: j + 1, stanza_no: null, kind: 'lyric' as const, text, synthetic: false })),
      };
    }),
  };
}

export const loadKural = async () => parseKural(await readFile(SOURCE, 'utf8'));
