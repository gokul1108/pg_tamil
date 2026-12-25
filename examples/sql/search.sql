-- Tamil and Tanglish search inside PostgreSQL, with nothing but the extension.
-- It needs PostgreSQL 16, 17 or 18, a UTF-8 database, pg_tamil and pg_trgm.
-- Guide: README.md in this folder. Change the names to fit your own tables.

CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS pg_tamil;

-- One row per line. A passage is a song, a poem or any text whose lines follow each other.
CREATE TABLE lines (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  passage_id bigint NOT NULL,
  line_no    integer NOT NULL,
  line       text NOT NULL,
  keys       jsonb NOT NULL GENERATED ALWAYS AS (tamil_search_keys(line, 'literature', 1)) STORED,
  UNIQUE (passage_id, line_no),
  -- tamil_rank reads JSON, which holds whole numbers exactly up to 2^53 - 1.
  CHECK (id BETWEEN -9007199254740991 AND 9007199254740991),
  CHECK (passage_id BETWEEN -9007199254740991 AND 9007199254740991)
);
CREATE INDEX lines_letters ON lines USING gin ((keys ->> 'compact_ascii') gin_trgm_ops);
CREATE INDEX lines_sound ON lines USING gist ((keys ->> 'roman_skeleton') gist_trgm_ops (siglen = 64));

-- How many passages have each word. A word that is almost everywhere is no evidence on its own.
-- Refresh it after you change lines. Until then, search finds new lines but weighs words by the old counts.
CREATE MATERIALIZED VIEW word_counts AS
SELECT word, tamil_search_keys(word, 'literature', 1) ->> 'roman_skeleton' AS skeleton, passages,
       (SELECT count(DISTINCT passage_id)::int FROM lines) AS passages_total
FROM (
  SELECT t.token AS word, count(DISTINCT l.passage_id)::int AS passages
  FROM lines l, tamil_tokenize(l.line, 1) t
  WHERE t.script = 'tamil' AND octet_length(t.token) <= 512
  GROUP BY t.token
) counted;
CREATE UNIQUE INDEX word_counts_word ON word_counts (word);
CREATE INDEX word_counts_skeleton ON word_counts (skeleton);

-- The search itself. It collects lines in four ways and lets tamil_rank check and score them.
-- BEGIN ATOMIC ties the functions to the tables above, whatever search_path a session has.
CREATE FUNCTION search_ranking(query text) RETURNS jsonb
LANGUAGE sql STABLE PARALLEL SAFE
BEGIN ATOMIC
  WITH draft AS MATERIALIZED (    -- the ways to read the query
    SELECT tamil_plan_query(query, 1, '{"song_count": 0, "terms": []}') AS plan
  ), stats AS (                   -- how common its words are
    SELECT jsonb_build_object(
      'song_count', coalesce((SELECT passages_total FROM word_counts LIMIT 1), 0),
      'terms', coalesce((
        SELECT jsonb_agg(jsonb_build_array(word, passages)) FROM word_counts
        WHERE skeleton IN (SELECT f ->> 'skeleton' FROM draft, jsonb_array_elements(plan -> 'fragments') f)
      ), '[]')) AS value
  ), letters AS (                 -- spellings to look for, spaces ignored
    SELECT array_agg('%' || (p ->> 'text') || '%') AS patterns
    FROM draft, jsonb_array_elements(plan -> 'compact_patterns') p
    WHERE length(p ->> 'text') >= 3
  ), sounds AS (                  -- sound keys to look for, cheapest reading first
    SELECT v ->> 'text' AS sound, (n - 1)::int AS variant
    FROM draft, jsonb_array_elements(plan -> 'skeleton_variants') WITH ORDINALITY AS u(v, n)
    WHERE (plan -> 'fuzzy_enabled')::boolean
  ), words AS (                   -- the words of the query, for passages that run over two lines
    SELECT n, '%' || (f ->> 'compact') || '%' AS letters,
           CASE WHEN (plan -> 'fuzzy_enabled')::boolean AND length(f ->> 'skeleton') >= 3
                THEN '%' || (f ->> 'skeleton') || '%' END AS sound
    FROM draft, jsonb_array_elements(plan -> 'fragments') WITH ORDINALITY AS u(f, n)
    WHERE jsonb_array_length(plan -> 'fragments') >= 2
  ), hits AS MATERIALIZED (       -- the lines that hold each of them
    SELECT w.n, l.id, l.passage_id, l.line_no
    FROM words w JOIN lines l
      ON l.keys ->> 'compact_ascii' LIKE w.letters OR l.keys ->> 'roman_skeleton' LIKE w.sound
  ), found AS (
    (SELECT 'a' AS branch, l.id, NULL::int AS distance, NULL::int AS variant    -- the exact text
     FROM draft, lines l
     WHERE strpos(l.keys ->> 'normalized', plan ->> 'literal') > 0
     ORDER BY l.passage_id, l.line_no LIMIT 2000)
    UNION ALL
    (SELECT 'b', l.id, NULL, NULL                                               -- the same letters
     FROM lines l
     WHERE l.keys ->> 'compact_ascii' LIKE ANY ((SELECT patterns FROM letters)::text[])
     ORDER BY l.id LIMIT 200)
    UNION ALL
    (SELECT 'c', id, distance, variant FROM (                                   -- the nearest sounds
       SELECT DISTINCT ON (id) id, distance, variant FROM (
         SELECT near.id, near.distance, s.variant,
                row_number() OVER (PARTITION BY s.variant ORDER BY near.distance, near.id) AS place
         FROM sounds s CROSS JOIN LATERAL (
           SELECT l.id, round(((s.sound <<-> (l.keys ->> 'roman_skeleton')) * 10000)::numeric)::int AS distance
           FROM lines l
           ORDER BY s.sound <<-> (l.keys ->> 'roman_skeleton')
           FETCH FIRST 60 ROWS WITH TIES
         ) near
       ) each_reading
       WHERE place <= 50
       ORDER BY id, distance, variant
     ) best
     ORDER BY distance, id LIMIT 100)
    UNION ALL
    (SELECT 'd', id, NULL, NULL FROM (                                          -- every word somewhere in the passage
       SELECT DISTINCT id, passage_id, line_no FROM hits
       WHERE passage_id IN (
         SELECT passage_id FROM hits GROUP BY passage_id
         HAVING count(DISTINCT n) = (SELECT count(*) FROM words) ORDER BY passage_id LIMIT 50)
     ) crossing
     ORDER BY passage_id, line_no LIMIT 100)
  )
  SELECT tamil_rank(
    tamil_plan_query(query, 1, (SELECT value FROM stats)),
    coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'line_id', l.id, 'song_id', l.passage_id, 'song_number', l.passage_id::text, 'line_no', l.line_no,
        'source_revision', 1, 'original_text', l.line, 'keys', l.keys, 'branch', f.branch,
        'skeleton_distance_bp', f.distance, 'variant_index', f.variant, 'alias', NULL
      ) ORDER BY f.branch, f.distance, CASE f.branch WHEN 'a' THEN l.passage_id WHEN 'd' THEN l.passage_id END,
                 CASE f.branch WHEN 'a' THEN l.line_no WHEN 'd' THEN l.line_no END, l.id)
      FROM found f JOIN lines l USING (id)
    ), '[]'));
END;

-- The matching lines, best first.
CREATE FUNCTION search_lines(query text)
RETURNS TABLE (id bigint, passage_id bigint, line_no integer, line text, score integer)
LANGUAGE sql STABLE PARALLEL SAFE
BEGIN ATOMIC
  SELECT l.id, l.passage_id, l.line_no, l.line, (r ->> 'score')::int
  FROM jsonb_array_elements(search_ranking(query) -> 'results') WITH ORDINALITY AS u(r, place)
  JOIN lines l ON l.id = (r ->> 'line_id')::bigint
  ORDER BY place;
END;

-- The matching passages, best first. This also finds a query that runs over two lines.
CREATE FUNCTION search_passages(query text)
RETURNS TABLE (passage_id bigint, line_nos integer[], score integer)
LANGUAGE sql STABLE PARALLEL SAFE
BEGIN ATOMIC
  SELECT (s ->> 'song_id')::bigint, ARRAY(SELECT jsonb_array_elements_text(s -> 'supporting_line_nos')::int),
         (s ->> 'score')::int
  FROM jsonb_array_elements(search_ranking(query) -> 'songs') WITH ORDINALITY AS u(s, place)
  ORDER BY place;
END;
