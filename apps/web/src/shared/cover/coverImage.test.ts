import { describe, expect, test } from 'vitest';
import { fitWithin } from './coverImage';

/** #198: the size a chosen cover leaves at — its ratio kept, never enlarged. */
describe('fitWithin', () => {
  test('brings the longest side down to the limit', () => {
    expect(fitWithin(3000, 4500, 1200)).toEqual({ width: 800, height: 1200 });
    expect(fitWithin(4000, 1000, 1200)).toEqual({ width: 1200, height: 300 });
  });

  test('leaves a smaller picture at its size', () => {
    expect(fitWithin(300, 450, 1200)).toEqual({ width: 300, height: 450 });
  });

  test('keeps at least one pixel of an absurdly thin picture', () => {
    expect(fitWithin(9000, 1, 1200)).toEqual({ width: 1200, height: 1 });
  });
});
