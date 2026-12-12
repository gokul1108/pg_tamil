-- Locale gate (pg_tamil-architecture-plan.md §4). Run on every target: local, CI and each Neon branch.
-- The plan's two queries as one read-only statement. Requires pg_trgm (0001_init.sql).
-- The ASCII trigrams must be identical everywhere; the Tamil trigrams are recorded, not gated:
-- they are empty under a C ctype and fragment at the pulli and vowel signs under UTF-8 locales.
SELECT d.datcollate,
       d.datctype,
       d.datlocprovider::text AS datlocprovider,
       pg_encoding_to_char(d.encoding) AS encoding,
       show_trgm('muttait taru') AS ascii_trgm,
       show_trgm('முத்தைத்தரு') AS tamil_trgm
FROM pg_database d
WHERE d.datname = current_database();
