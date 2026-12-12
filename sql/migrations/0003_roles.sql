-- 0003_roles: contracts.md C14, verbatim.
-- Run over a direct connection by the database owner. The roles are NOLOGIN with no administrative
-- memberships; operators grant LOGIN PASSWORD out of band. Never create these roles in the Neon
-- console (console roles join neon_superuser).

DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'tamil_reader') THEN CREATE ROLE tamil_reader NOLOGIN; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'tamil_writer') THEN CREATE ROLE tamil_writer NOLOGIN; END IF;
END $$;
ALTER ROLE tamil_reader SET statement_timeout = '2s';
ALTER ROLE tamil_writer SET statement_timeout = '60s';
GRANT SELECT ON editions, rules_versions, songs, song_lines, line_search, song_search,
                line_aliases, alias_search, term_stats, corpus_stats TO tamil_reader;
GRANT INSERT ON search_feedback TO tamil_reader;                      -- no SELECT on feedback
GRANT SELECT, INSERT, UPDATE, DELETE ON songs, song_lines, song_commentary, line_search, song_search,
                line_aliases, alias_search, term_stats, corpus_stats TO tamil_writer;
GRANT SELECT, INSERT ON editions TO tamil_writer;
GRANT SELECT, INSERT, UPDATE ON rules_versions TO tamil_writer;
GRANT SELECT ON search_feedback TO tamil_writer;
