WITH f AS (SELECT (ord - 1)::int AS fragment_index, cp, sp
           FROM unnest($1::text[], $4::text[]) WITH ORDINALITY AS u(cp, sp, ord)),
-- Separate predicates allow parameterized trigram scans for both keys.
matches AS (
  SELECT k.line_id, k.source_revision, f.fragment_index
  FROM f JOIN line_search k ON k.rules_version = $2 AND k.compact_ascii LIKE f.cp
  WHERE f.cp IS NOT NULL
  UNION ALL
  SELECT k.line_id, k.source_revision, f.fragment_index
  FROM f JOIN line_search k ON k.rules_version = $2 AND k.roman_skeleton LIKE f.sp
  WHERE f.sp IS NOT NULL),
hits AS (
  SELECT DISTINCT s.id AS song_id, l.id AS line_id, k.fragment_index
  FROM matches k
  -- Keep each match a point lookup instead of scanning the lyric table.
  CROSS JOIN LATERAL (
    SELECT id, song_id FROM song_lines
    WHERE id = k.line_id AND line_kind = 'lyric' OFFSET 0
  ) l JOIN songs s ON s.id = l.song_id
  WHERE s.edition_id = $3 AND k.source_revision = s.revision),
songs_ok AS (
  SELECT song_id FROM hits GROUP BY song_id
  HAVING count(DISTINCT fragment_index) = cardinality($1::text[])
  ORDER BY song_id LIMIT 50),
lines AS (SELECT DISTINCT h.line_id FROM hits h JOIN songs_ok USING (song_id))
SELECT l.id AS line_id, s.id AS song_id, s.song_number, l.line_no, k.source_revision, l.original_text,
       k.normalized, k.compact_ascii, k.roman_key, k.roman_skeleton,
       'd' AS branch, NULL::int AS skeleton_distance_bp, NULL::int AS variant_index,
       NULL::bigint AS alias_id, NULL::int AS alias_span_start_byte, NULL::int AS alias_span_end_byte,
       NULL::text AS alias_matched_by
FROM lines x JOIN line_search k ON k.line_id = x.line_id AND k.rules_version = $2
JOIN song_lines l ON l.id = x.line_id JOIN songs s ON s.id = l.song_id
ORDER BY s.id, l.line_no
LIMIT 100;
