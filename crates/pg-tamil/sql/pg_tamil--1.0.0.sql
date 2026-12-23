-- pg_tamil 1.0.0, as pgrx generated it. Frozen: a database may be running it.
-- It stays installable so that 1.0.1 can be rolled back (docs/operations.md).
\echo Use "CREATE EXTENSION pg_tamil VERSION '1.0.0'" to load this file. \quit

CREATE  FUNCTION "tamil_candidates"(
	"query" TEXT, /* & str */
	"profile" TEXT, /* & str */
	"version" INT /* i32 */
) RETURNS TABLE (
	"variant" TEXT,  /* String */
	"kind" TEXT,  /* String */
	"cost" INT  /* i32 */
)
IMMUTABLE STRICT PARALLEL SAFE
LANGUAGE c /* Rust */
AS 'MODULE_PATHNAME', 'tamil_candidates_wrapper';

CREATE  FUNCTION "tamil_explain_match"(
	"line" TEXT, /* & str */
	"query" TEXT, /* & str */
	"profile" TEXT, /* & str */
	"version" INT /* i32 */
) RETURNS jsonb /* JsonB */
IMMUTABLE STRICT PARALLEL SAFE
LANGUAGE c /* Rust */
AS 'MODULE_PATHNAME', 'tamil_explain_match_wrapper';

CREATE  FUNCTION "tamil_length"(
	"input" TEXT /* & str */
) RETURNS INT /* i32 */
STRICT STABLE PARALLEL SAFE
LANGUAGE c /* Rust */
AS 'MODULE_PATHNAME', 'tamil_length_wrapper';

CREATE  FUNCTION "tamil_letters"(
	"input" TEXT /* & str */
) RETURNS TEXT[] /* Vec < String > */
STRICT STABLE PARALLEL SAFE
LANGUAGE c /* Rust */
AS 'MODULE_PATHNAME', 'tamil_letters_wrapper';

CREATE  FUNCTION "tamil_normalize"(
	"input" TEXT, /* & str */
	"version" INT /* i32 */
) RETURNS TEXT /* String */
IMMUTABLE STRICT PARALLEL SAFE
LANGUAGE c /* Rust */
AS 'MODULE_PATHNAME', 'tamil_normalize_wrapper';

CREATE  FUNCTION "tamil_plan_query"(
	"query" TEXT, /* & str */
	"version" INT, /* i32 */
	"stats" jsonb /* JsonB */
) RETURNS jsonb /* JsonB */
IMMUTABLE STRICT PARALLEL SAFE
LANGUAGE c /* Rust */
AS 'MODULE_PATHNAME', 'tamil_plan_query_wrapper';

CREATE  FUNCTION "tamil_rank"(
	"plan" jsonb, /* JsonB */
	"candidates" jsonb /* JsonB */
) RETURNS jsonb /* JsonB */
IMMUTABLE STRICT PARALLEL SAFE
LANGUAGE c /* Rust */
AS 'MODULE_PATHNAME', 'tamil_rank_wrapper';

CREATE  FUNCTION "tamil_search_keys"(
	"line" TEXT, /* & str */
	"profile" TEXT, /* & str */
	"version" INT /* i32 */
) RETURNS jsonb /* JsonB */
IMMUTABLE STRICT PARALLEL SAFE
LANGUAGE c /* Rust */
AS 'MODULE_PATHNAME', 'tamil_search_keys_wrapper';

CREATE  FUNCTION "tamil_tokenize"(
	"input" TEXT, /* & str */
	"version" INT /* i32 */
) RETURNS TABLE (
	"token" TEXT,  /* String */
	"script" TEXT,  /* String */
	"start_char" INT,  /* i32 */
	"end_char" INT  /* i32 */
)
IMMUTABLE STRICT PARALLEL SAFE
LANGUAGE c /* Rust */
AS 'MODULE_PATHNAME', 'tamil_tokenize_wrapper';
