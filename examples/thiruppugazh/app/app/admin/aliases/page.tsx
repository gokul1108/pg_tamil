'use client';

import { useEffect, useState } from 'react';

interface Alias {
  id: string; line_id: string; original_text: string; alias_text: string; provenance: string;
  span_start_byte: number; span_end_byte: number; review_state: string; fresh: boolean;
  song_number: string; line_no: number; code: string; revision: string;
}
const endpoint = '/api/admin/aliases';

function SourceLine({ row }: { row: Alias }) {
  if (!row.fresh) return row.original_text;
  const bytes = new TextEncoder().encode(row.original_text);
  const decoder = new TextDecoder("utf-8", { ignoreBOM: true });
  return <>
    {decoder.decode(bytes.subarray(0, row.span_start_byte))}
    <mark>{decoder.decode(bytes.subarray(row.span_start_byte, row.span_end_byte))}</mark>
    {decoder.decode(bytes.subarray(row.span_end_byte))}
  </>;
}

export default function Aliases() {
  const [rows, setRows] = useState<Alias[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(true);

  async function refresh() {
    try {
      const res = await fetch(endpoint);
      if (!res.ok) throw new Error();
      setRows(await res.json());
    } catch { setMessage('Could not load aliases. Check admin access.'); }
    finally { setBusy(false); }
  }
  useEffect(() => { void refresh(); }, []);

  async function save(body: object, form?: HTMLFormElement) {
    setBusy(true);
    setMessage('');
    try {
      const res = await fetch(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error();
      form?.reset();
      await refresh();
    } catch {
      setMessage('Could not save. Check access, line ID and UTF-8 byte boundaries.');
      setBusy(false);
    }
  }

  return <>
    <h1>Review aliases</h1>
    <form onSubmit={event => {
      event.preventDefault();
      const form = event.currentTarget;
      const data = new FormData(form);
      void save({ action: 'propose', lineId: Number(data.get('lineId')),
        spanStartByte: Number(data.get('start')), spanEndByte: Number(data.get('end')),
        aliasText: data.get('alias'), provenance: data.get('source') }, form);
    }}>
      <label>Line ID<input required type="number" min="1" name="lineId" /></label>
      <label>Start byte<input required type="number" min="0" name="start" /></label>
      <label>End byte (exclusive)<input required type="number" min="1" name="end" /></label>
      <label>Alias<input required name="alias" /></label>
      <label>Source<input required name="source" /></label>
      <button disabled={busy}>Propose alias</button>
    </form>
    <p role="status">{message}</p>
    {rows.map(row => <article key={row.id}>
      {row.code} · {row.revision} · Song {row.song_number} · Line {row.line_no} (ID {row.line_id})
      <p lang="ta"><SourceLine row={row} /></p>
      <strong>{row.alias_text}</strong> · Bytes {row.span_start_byte}–{row.span_end_byte} · {row.provenance}
      <div className="row">
        {row.fresh ? row.review_state : 'Source changed'}
        {row.fresh && row.review_state !== 'approved' &&
          <button disabled={busy} onClick={() => save({ id: Number(row.id), action: 'approved' })}>Approve</button>}
        {row.review_state !== 'disabled' &&
          <button disabled={busy} onClick={() => save({ id: Number(row.id), action: 'disabled' })}>Disable</button>}
      </div>
    </article>)}
  </>;
}
