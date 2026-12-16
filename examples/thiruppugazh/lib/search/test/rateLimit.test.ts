import { expect, test } from 'vitest';
import { rateLimit } from '../rateLimit.ts';

test('token bucket refills at 30 per minute without resetting on rejected calls', () => {
  for (let i = 0; i < 30; i++) expect(rateLimit('one', 0)).toBe(true);
  expect(rateLimit('one', 0)).toBe(false);
  expect(rateLimit('two', 0)).toBe(true);
  expect(rateLimit('one', 1999)).toBe(false);
  expect(rateLimit('one', 2000)).toBe(true);
  expect(rateLimit('one', 2000)).toBe(false);
  for (let i = 0; i < 30; i++) expect(rateLimit('one', 62_000)).toBe(true);
  expect(rateLimit('one', 62_000)).toBe(false);
});
