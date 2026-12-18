-- A single unspaced query may straddle two consecutive lyrics. Narrow
-- both sides with trigram anchors. Rust checks the exact crossing.
WITH pairs AS (
  SELECT a.id AS left_id, b.id AS right_id
  FROM line_search x
  JOIN song_lines a ON a.id=x.line_id
  JOIN songs s ON s.id=a.song_id
  JOIN song_lines b ON b.song_id=a.song_id AND b.line_no=a.line_no+1
  JOIN line_search y ON y.line_id=b.id AND y.rules_version=$2
  WHERE s.edition_id=$3 AND x.rules_version=$2
    AND x.source_revision=s.revision AND y.source_revision=s.revision
    AND a.line_kind='lyric' AND b.line_kind='lyric'
    AND ((x.compact_ascii LIKE $1 AND y.compact_ascii LIKE $4
          AND strpos(right(x.compact_ascii, length($7)-3) || left(y.compact_ascii, length($7)-3), $7) > 0)
      OR (x.roman_skeleton LIKE $5 AND right(x.roman_skeleton, length($7)) LIKE $5
          AND (left(y.roman_skeleton, length($7)) LIKE $6
               -- A cross-boundary fold can change the first right-hand
               -- vowel pair. Retain the following two letters as evidence.
               OR strpos(left(y.roman_skeleton, 4), right($7, 2)) > 0)))
  -- Prefer direct crossings, then the closest local context for a
  -- fold spanning the cut. Never spend the limit on remote trigrams.
  ORDER BY CASE WHEN $5::text IS NOT NULL THEN
    CASE WHEN strpos(right(x.roman_skeleton, length($7)-3) ||
                     left(y.roman_skeleton, length($7)-3), $7) > 0 THEN 2
         ELSE word_similarity($7, right(x.roman_skeleton, length($7)-3) ||
                                  left(y.roman_skeleton, length($7)-3)) END END DESC,
    a.id
  LIMIT 50
), selected AS (
  SELECT left_id AS id FROM pairs UNION SELECT right_id FROM pairs
)
SELECT l.id AS line_id, s.id AS song_id, s.song_number, l.line_no, k.source_revision, l.original_text,
       k.normalized, k.compact_ascii, k.roman_key, k.roman_skeleton,
       'd' AS branch, NULL::int AS skeleton_distance_bp, NULL::int AS variant_index,
       NULL::bigint AS alias_id, NULL::int AS alias_span_start_byte, NULL::int AS alias_span_end_byte,
       NULL::text AS alias_matched_by
FROM selected h JOIN song_lines l ON l.id=h.id JOIN songs s ON s.id=l.song_id
JOIN line_search k ON k.line_id=l.id AND k.rules_version=$2
ORDER BY s.id, l.line_no;
