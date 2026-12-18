import type { SearchLine } from '@pg-tamil/lib/search/search';

export default function Highlight({ original_line: text, spans }: SearchLine) {
  let offset = 0;
  const parts = [];
  for (const { start, end } of spans) {
    parts.push(text.slice(offset, start), <mark key={start}>{text.slice(start, end)}</mark>);
    offset = end;
  }
  return <p lang="ta">{parts}{text.slice(offset)}</p>;
}
