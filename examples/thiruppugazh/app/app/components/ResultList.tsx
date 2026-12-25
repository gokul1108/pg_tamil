import { useState } from 'react';
import type { SearchResponse } from '@pg-tamil/lib/search/search';
import Highlight from './Highlight';

function Feedback({ query, lineId }: { query: string; lineId: number }) {
  const [state, setState] = useState('');
  async function send(verdict: string) {
    setState('Saving…');
    try {
      const res = await fetch('/api/feedback', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, line_id: lineId, verdict }),
      });
      if (res.ok) { setState('Feedback saved'); return; }
    } catch { /* allow retry */ }
    setState('Could not save.');
  }
  return <div className="row">{state || 'Right line?'}
    {(!state || state === 'Could not save.') && <>
      <button onClick={() => send('correct')}>Correct</button>
      <button onClick={() => send('wrong')}>Wrong</button>
    </>}
  </div>;
}

export default function ResultList({ data, edition }: { data: SearchResponse; edition: string }) {
  const link = (song: string, lines: number[]) =>
    `/song/${encodeURIComponent(edition)}/${encodeURIComponent(song)}?lines=${lines.join(',')}`;
  if (data.status !== 'ok') return <p>No confident match</p>;
  return <>
    {data.results.length > 0 && <small>Correct and Wrong save your search, the line and the time, so that a person can check the result.</small>}
    {data.results.map(line => <article key={line.line_id}>
      <a href={link(line.song_number, [line.line_no])}>Song {line.song_number} · Line {line.line_no}</a>
      <Highlight {...line} />
      <Feedback query={data.query} lineId={line.line_id} />
    </article>)}
    {data.songs.filter(song => song.match_kind === 'cross_line').map(song => <article key={song.song_number}>
      <a href={link(song.song_number, song.supporting_line_nos)}>
        Song {song.song_number} · Lines {song.supporting_line_nos.join(', ')}
      </a>
      <p>Found across lines</p>
    </article>)}
  </>;
}
