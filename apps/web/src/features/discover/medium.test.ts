import { describe, expect, test } from 'vitest';
import { Kind } from '../../api/generated/librarius';
import { ALL_KINDS, KIND_LABEL_KEY, knownKind } from './medium';

describe('Discover taxonomy', () => {
  test('lists every kind the API knows, each with a label (#855)', () => {
    expect([...ALL_KINDS].sort()).toEqual(Object.values(Kind).sort());
    expect(Object.keys(KIND_LABEL_KEY).sort()).toEqual([...ALL_KINDS].sort());
  });

  test('keeps a poetry result as poetry instead of badging it a book (#855)', () => {
    expect(knownKind('POETRY')).toBe(Kind.POETRY);
  });

  test('falls back to a book when the kind is missing or unknown', () => {
    expect(knownKind(undefined)).toBe(Kind.BOOK);
    expect(knownKind('VINYL')).toBe(Kind.BOOK);
  });
});
