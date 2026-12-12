// Database helpers for scripts and tests. The implementation lives in the @pg-tamil/sql package
// (sql/src/db.ts) so that `pg` resolves from that package's dependencies.
export {
  ASCII_TRGM_EXPECTED,
  localeGate,
  migrate,
  migrationFiles,
  serverUrl,
  testDatabase,
  withClient,
  type LocaleGateResult,
} from '../sql/src/db.ts';
