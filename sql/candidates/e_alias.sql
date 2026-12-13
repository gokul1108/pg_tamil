SELECT l.id AS line_id, s.id AS song_id, s.song_number, l.line_no, k.source_revision, l.original_text,
       k.normalized, k.compact_ascii, k.roman_key, k.roman_skeleton,
       'e' AS branch, NULL::int AS skeleton_distance_bp, NULL::int AS variant_index,
       a.id AS alias_id, a.span_start_byte AS alias_span_start_byte, a.span_end_byte AS alias_span_end_byte,
       CASE WHEN x.compact_ascii LIKE ANY ($1::text[]) THEN 'compact' ELSE 'skeleton' END AS alias_matched_by
FROM alias_search x
JOIN line_aliases a ON a.id = x.alias_id
JOIN song_lines l ON l.id = a.line_id
JOIN songs s ON s.id = l.song_id
JOIN line_search k ON k.line_id = l.id AND k.rules_version = $2
WHERE x.rules_version = $2 AND s.edition_id = $3 AND l.line_kind = 'lyric' AND k.source_revision = s.revision
  AND a.review_state = 'approved'
  AND a.line_sha256 = encode(sha256(convert_to(l.original_text, 'UTF8')), 'hex')
  AND (x.compact_ascii LIKE ANY ($1::text[]) OR x.roman_skeleton LIKE ANY ($4::text[]))
ORDER BY l.id, a.id
LIMIT 100;
