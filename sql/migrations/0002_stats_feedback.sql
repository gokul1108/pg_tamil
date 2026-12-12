-- 0002_stats_feedback: contracts.md C14, verbatim.
-- term_stats and corpus_stats are per edition; every read filters on (rules_version, edition_id).

CREATE TABLE term_stats (
    rules_version integer NOT NULL REFERENCES rules_versions(version),
    edition_id bigint NOT NULL REFERENCES editions(id),
    term text NOT NULL CHECK (octet_length(term) <= 512),
    term_skeleton text NOT NULL,
    song_count integer NOT NULL CHECK (song_count > 0),
    PRIMARY KEY (rules_version, edition_id, term)
);
CREATE INDEX term_stats_skeleton ON term_stats (rules_version, edition_id, term_skeleton);
CREATE TABLE corpus_stats (
    rules_version integer NOT NULL REFERENCES rules_versions(version),
    edition_id bigint NOT NULL REFERENCES editions(id),
    song_count integer NOT NULL,
    rebuilt_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (rules_version, edition_id)
);
CREATE TABLE search_feedback (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    created_at timestamptz NOT NULL DEFAULT now(),
    query text NOT NULL CHECK (char_length(query) <= 200),
    rules_version integer NOT NULL,
    line_id bigint REFERENCES song_lines(id) ON DELETE SET NULL,
    verdict text NOT NULL CHECK (verdict IN ('correct', 'wrong', 'missing')),
    note text CHECK (char_length(note) <= 1000)
);
