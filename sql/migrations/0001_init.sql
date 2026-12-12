-- 0001_init: pg_tamil-architecture-plan.md §4 "Starting schema", verbatim (contracts.md C14).

CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS btree_gin;

CREATE TABLE editions (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code text NOT NULL,
    revision text NOT NULL,
    source_url text NOT NULL,
    licence_terms text NOT NULL,
    manifest_sha256 text NOT NULL,
    imported_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (code, revision)
);

CREATE TABLE rules_versions (
    version integer PRIMARY KEY,
    profile text NOT NULL,
    bundle_sha256 text NOT NULL,
    status text NOT NULL
        CHECK (status IN ('backfilling', 'ready', 'active', 'retired')),
    activated_at timestamptz
);
CREATE UNIQUE INDEX rules_one_active ON rules_versions (profile)
    WHERE status = 'active';

CREATE TABLE songs (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    edition_id bigint NOT NULL REFERENCES editions(id),
    song_number text NOT NULL,
    work_id text,              -- links the same song across editions
    title text NOT NULL,
    temple text,
    source_ref text NOT NULL,
    raw_import_text text NOT NULL,  -- immutable snapshot for audit
    revision integer NOT NULL DEFAULT 1,
    UNIQUE (edition_id, song_number)
);

CREATE TABLE song_lines (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    song_id bigint NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
    stanza_no integer,         -- edition's verse number; NULL for a single stanza
    line_no integer NOT NULL CHECK (line_no > 0),
    line_kind text NOT NULL DEFAULT 'lyric'
        CHECK (line_kind IN ('lyric', 'heading', 'chandam', 'refrain')),
    original_text text NOT NULL,
    UNIQUE (song_id, line_no)
);

CREATE TABLE song_commentary (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    song_id bigint NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
    line_id bigint REFERENCES song_lines(id) ON DELETE CASCADE,
    body text NOT NULL,
    source_ref text NOT NULL
);
CREATE INDEX song_commentary_song ON song_commentary (song_id);
CREATE INDEX song_commentary_line ON song_commentary (line_id);

CREATE TABLE line_search (
    line_id bigint NOT NULL REFERENCES song_lines(id) ON DELETE CASCADE,
    rules_version integer NOT NULL REFERENCES rules_versions(version),
    source_revision integer NOT NULL,
    normalized text NOT NULL,
    compact_ascii text NOT NULL,
    roman_key text NOT NULL,
    roman_skeleton text NOT NULL,
    PRIMARY KEY (line_id, rules_version)
);

CREATE TABLE song_search (
    song_id bigint NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
    rules_version integer NOT NULL REFERENCES rules_versions(version),
    source_revision integer NOT NULL,
    terms text[] NOT NULL,     -- normalized tokens from tamil-core
    PRIMARY KEY (song_id, rules_version)
);

CREATE TABLE line_aliases (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    line_id bigint NOT NULL REFERENCES song_lines(id) ON DELETE CASCADE,
    line_sha256 text NOT NULL,  -- invalidates the alias if the line changes
    span_start_byte integer NOT NULL,
    span_end_byte integer NOT NULL,
    alias_text text NOT NULL,
    provenance text NOT NULL,
    review_state text NOT NULL
        CHECK (review_state IN ('proposed', 'approved', 'disabled')),
    CHECK (span_start_byte >= 0 AND span_end_byte > span_start_byte)
);
CREATE INDEX line_aliases_line ON line_aliases (line_id);

CREATE TABLE alias_search (
    alias_id bigint NOT NULL REFERENCES line_aliases(id) ON DELETE CASCADE,
    rules_version integer NOT NULL REFERENCES rules_versions(version),
    compact_ascii text NOT NULL,
    roman_skeleton text NOT NULL,
    PRIMARY KEY (alias_id, rules_version)
);

CREATE INDEX line_normalized_eq ON line_search (rules_version, md5(normalized));
CREATE INDEX line_compact_trgm ON line_search
    USING gin (rules_version, compact_ascii gin_trgm_ops);
CREATE INDEX line_skeleton_gist ON line_search
    USING gist (rules_version, roman_skeleton gist_trgm_ops (siglen = 64));
CREATE INDEX song_terms_gin ON song_search USING gin (rules_version, terms);
CREATE INDEX alias_compact_trgm ON alias_search
    USING gin (rules_version, compact_ascii gin_trgm_ops);
CREATE INDEX alias_skeleton_gist ON alias_search
    USING gist (rules_version, roman_skeleton gist_trgm_ops (siglen = 64));
