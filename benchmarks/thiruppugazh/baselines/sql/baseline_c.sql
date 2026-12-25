CREATE TABLE baseline_c (
  line_id bigint PRIMARY KEY REFERENCES song_lines(id) ON DELETE CASCADE,
  roman text NOT NULL
);
CREATE INDEX baseline_c_roman ON baseline_c USING gist (roman gist_trgm_ops);

-- Two neighbouring lines, by the first one.
CREATE TABLE baseline_c_pair (LIKE baseline_c INCLUDING ALL,
  FOREIGN KEY (line_id) REFERENCES song_lines(id) ON DELETE CASCADE);
