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

test('a burst of distinct addresses evicts the oldest bucket but retains recent activity', () => {
  const now = 130_000;
  for (let i = 0; i < 30; i++) rateLimit('oldest', now);
  for (let i = 0; i < 9_999; i++) rateLimit('new-' + i, now);
  for (let i = 0; i < 29; i++) rateLimit('new-0', now);
  expect(rateLimit('extra', now)).toBe(true);
  expect(rateLimit('new-0', now)).toBe(false);
  expect(rateLimit('oldest', now)).toBe(true);
});
