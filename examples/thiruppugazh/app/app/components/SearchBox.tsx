'use client';

import { useEffect, useState } from 'react';
import type { SearchResponse } from '@pg-tamil/lib/search/search';
import ResultList from './ResultList';

export default function SearchBox({ editions }: { editions: string[] }) {
  const [edition, setEdition] = useState(editions[0]!);
  const [query, setQuery] = useState('');
  const [response, setResponse] = useState<SearchResponse>();
  const [message, setMessage] = useState('');

  useEffect(() => {
    setResponse(undefined);
    setMessage('');
    const q = query.trim();
    if (!q) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(async () => {
      setMessage('Searching…');
      try {
        const res = await fetch('/api/search?' + new URLSearchParams({ q, edition }), { signal });
        const body = await res.json();
        if (signal.aborted) return;
        setMessage(res.ok ? '' : body.message);
        if (res.ok) setResponse(body);
      } catch {
        if (!signal.aborted) setMessage('Search unavailable. Please try again.');
      }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, edition]);

  return <>
    {editions.length > 1 && <label>Edition <select value={edition} onChange={e => setEdition(e.target.value)}>
      {editions.map(code => <option key={code}>{code}</option>)}
    </select></label>}
    <input type="search" aria-label="Search verses" placeholder="Enter Tamil or Tanglish"
      value={query} onChange={e => setQuery(e.target.value)} />
    {!query && <div className="row">Try
      <button onClick={() => setQuery('muthai tharu pathi')}>muthai tharu pathi</button>
      <button lang="ta" onClick={() => setQuery('முத்தை சரவண')}>முத்தை சரவண</button>
    </div>}
    <section aria-live="polite">{message}
      {response && <ResultList data={response} edition={edition} />}
    </section>
  </>;
}
