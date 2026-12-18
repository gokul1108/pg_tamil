import SearchBox from './components/SearchBox';

export const dynamic = 'force-dynamic';

export default function Home() {
  const editions = Object.keys(JSON.parse(process.env.EDITION_REVISIONS || '{}'));
  return <>
    <h1>Find a verse</h1>
    <p>Search Thiruppugazh by a line or a few words in Tamil or Tanglish.</p>
    {editions.length ? <SearchBox editions={editions} /> : <p>No edition configured.</p>}
  </>;
}
