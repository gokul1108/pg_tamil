-- Recover precise opening prefixes that are lost in a large KNN tie.
-- Select only literal Roman or Tamil prefixes. Rust verifies the full query.
SELECT l.id AS line_id, s.id AS song_id, s.song_number, l.line_no, k.source_revision, l.original_text,
       k.normalized, k.compact_ascii, k.roman_key, k.roman_skeleton,
       'c' AS branch, round((($1 <<-> k.roman_skeleton) * 10000)::numeric)::int AS skeleton_distance_bp,
       0::int AS variant_index, NULL::bigint AS alias_id,
       NULL::int AS alias_span_start_byte, NULL::int AS alias_span_end_byte, NULL::text AS alias_matched_by
FROM song_lines l JOIN songs s ON s.id=l.song_id JOIN line_search k ON k.line_id=l.id
WHERE k.rules_version=$2 AND s.edition_id=$3 AND k.source_revision=s.revision
  AND l.line_kind='lyric' AND l.line_no=1
  AND (starts_with(k.roman_key, $4) OR (starts_with(k.normalized, $5) AND k.roman_skeleton LIKE ANY($6::text[])))
ORDER BY skeleton_distance_bp, l.id LIMIT 8;
