CREATE TABLE baseline_c (
  line_id bigint PRIMARY KEY REFERENCES song_lines(id) ON DELETE CASCADE,
  roman text NOT NULL
);
CREATE INDEX baseline_c_roman ON baseline_c USING gist (roman gist_trgm_ops);
