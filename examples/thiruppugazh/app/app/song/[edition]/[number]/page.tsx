import { notFound } from 'next/navigation';
import { getPool } from '@pg-tamil/lib/db/client';
import { resolveEdition } from '@pg-tamil/lib/search/editions';

export default async function Song({ params, searchParams }: {
  params: Promise<{ edition: string; number: string }>;
  searchParams: Promise<{ lines?: string | string[] }>;
}) {
  const { edition, number } = await params;
  const { lines } = await searchParams;
  const selected = new Set(typeof lines === 'string' ? lines.split(',').map(Number) : []);
  const id = await resolveEdition(edition).catch(error => {
    if (error.code === 'UnknownEdition') notFound();
    throw error;
  });
  const { rows } = await getPool('reader').query<{ title: string; line_no: number; original_text: string }>(
    `SELECT s.title, l.line_no, l.original_text FROM songs s JOIN song_lines l ON l.song_id=s.id
     WHERE s.edition_id=$1 AND s.song_number=$2 ORDER BY l.line_no`, [id, number]);
  if (!rows.length) notFound();
  return <>
    <a href="/">← Search</a>
    <h1>Song {number}</h1>
    <h2 lang="ta">{rows[0]!.title}</h2>
    <ol lang="ta">{rows.map(line => <li key={line.line_no} value={line.line_no}>
      {selected.has(line.line_no) ? <mark>{line.original_text}</mark> : line.original_text}
    </li>)}</ol>
  </>;
}
