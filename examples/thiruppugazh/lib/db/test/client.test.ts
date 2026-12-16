import { EventEmitter } from 'node:events';
import { Pool as NeonPool } from '@neondatabase/serverless';
import pg from 'pg';
import { expect, test, vi } from 'vitest';
import { getPool, safeId } from '../client.ts';

test('reader and writer use distinct, reusable pools and fail closed without their role URL', async () => {
  vi.stubEnv('DATABASE_DRIVER', 'pg');
  vi.stubEnv('DATABASE_URL_READER', undefined);
  vi.stubEnv('DATABASE_URL_WRITER', undefined);
  try {
    expect(() => getPool('reader')).toThrow('DATABASE_URL_READER');
    expect(() => getPool('writer')).toThrow('DATABASE_URL_WRITER');
    // Construct lazy pools only. This test never makes a network request.
    vi.stubEnv('DATABASE_URL_READER', 'reader');
    vi.stubEnv('DATABASE_URL_WRITER', 'writer');
    const reader = getPool('reader');
    const writer = getPool('writer');
    expect(reader).toBeInstanceOf(pg.Pool);
    expect(reader).not.toBe(writer);
    expect(getPool('reader')).toBe(reader);
    await Promise.all([reader.end(), writer.end()]);
    vi.stubEnv('DATABASE_DRIVER', 'neon');
    const neon = getPool('reader');
    expect(neon).toBeInstanceOf(NeonPool);
    await neon.end();
  } finally { vi.unstubAllEnvs(); }
});

test('bigint IDs cannot silently round at the JS boundary', () => {
  expect(safeId('9007199254740991')).toBe(Number.MAX_SAFE_INTEGER);
  expect(() => safeId('9007199254740993')).toThrow('Unsafe database ID');
});

test.each(['pg', 'neon'])('idle %s pool disconnects are handled without logging credentials', async driver => {
  vi.stubEnv('DATABASE_DRIVER', driver);
  vi.stubEnv('DATABASE_URL_READER', 'reader');
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const pool = getPool('reader');
  try {
    const error = new Error('sensitive connection details');
    expect(() => EventEmitter.prototype.emit.call(pool, 'error', error)).not.toThrow();
    expect(warn).toHaveBeenCalledWith('Idle reader database connection lost.');
    expect(getPool('reader')).toBe(pool);
  } finally {
    warn.mockRestore();
    vi.unstubAllEnvs();
    await pool.end();
  }
});
