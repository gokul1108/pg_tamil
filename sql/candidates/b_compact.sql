SELECT l.id AS line_id, s.id AS song_id, s.song_number, l.line_no, k.source_revision, l.original_text,
       k.normalized, k.compact_ascii, k.roman_key, k.roman_skeleton,
       'b' AS branch, NULL::int AS skeleton_distance_bp, NULL::int AS variant_index,
       NULL::bigint AS alias_id, NULL::int AS alias_span_start_byte, NULL::int AS alias_span_end_byte,
       NULL::text AS alias_matched_by
FROM line_search k
JOIN song_lines l ON l.id = k.line_id
JOIN songs s ON s.id = l.song_id
WHERE k.rules_version = $2 AND s.edition_id = $3 AND l.line_kind = 'lyric' AND k.source_revision = s.revision
  AND k.compact_ascii LIKE ANY ($1::text[])
ORDER BY l.id
LIMIT 200;
