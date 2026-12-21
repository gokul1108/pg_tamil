WITH v AS (SELECT variant, (ord - 1)::int AS variant_index
           FROM unnest($1::text[]) WITH ORDINALITY AS u(variant, ord)),
per_variant AS (
  SELECT c.line_id, v.variant_index, c.distance_bp,
         row_number() OVER (PARTITION BY v.variant_index ORDER BY c.distance_bp, c.line_id) AS rn
  FROM v CROSS JOIN LATERAL (
    SELECT k.line_id, round(((v.variant <<-> k.roman_skeleton) * 10000)::numeric)::int AS distance_bp
    FROM line_search k JOIN song_lines l ON l.id = k.line_id JOIN songs s ON s.id = l.song_id
    WHERE k.rules_version = $2 AND s.edition_id = $3 AND l.line_kind = 'lyric' AND k.source_revision = s.revision
    ORDER BY v.variant <<-> k.roman_skeleton
    FETCH FIRST 60 ROWS WITH TIES) c),
best AS (SELECT DISTINCT ON (line_id) line_id, variant_index, distance_bp
         FROM per_variant WHERE rn <= 50
         ORDER BY line_id, distance_bp, variant_index),          -- variants are cost-ordered, so index breaks cost ties
winners AS (SELECT * FROM best ORDER BY distance_bp, line_id LIMIT 100)
SELECT l.id AS line_id, s.id AS song_id, s.song_number, l.line_no, k.source_revision, l.original_text,
       k.normalized, k.compact_ascii, k.roman_key, k.roman_skeleton,
       'c' AS branch, b.distance_bp AS skeleton_distance_bp, b.variant_index AS variant_index,
       NULL::bigint AS alias_id, NULL::int AS alias_span_start_byte, NULL::int AS alias_span_end_byte,
       NULL::text AS alias_matched_by
FROM winners b JOIN line_search k ON k.line_id = b.line_id AND k.rules_version = $2
JOIN song_lines l ON l.id = b.line_id JOIN songs s ON s.id = l.song_id
ORDER BY b.distance_bp, l.id;
