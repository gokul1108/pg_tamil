import { expect, test } from 'vitest';
import { queryLength } from './queryLength.ts';

test('trim only Unicode White_Space and count supplementary scalars once', () => {
  expect(queryLength('\u0085 \u3000')).toBe(0);
  expect(queryLength('\u0085\uFEFF🌿 அ\u3000')).toBe(4);
  expect(queryLength('🌿'.repeat(200), 201)).toBe(200);
});

test('long interior whitespace counts toward the limit while trailing whitespace does not', () => {
  const spaces = ' '.repeat(100_000);
  expect(queryLength('அ' + spaces + '🌿', 201)).toBe(201);
  expect(queryLength('அ' + spaces + '🌿')).toBe(100_002);
  expect(queryLength('அ' + spaces)).toBe(1);
});
