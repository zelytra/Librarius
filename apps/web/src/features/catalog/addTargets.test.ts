import { describe, expect, test } from 'vitest';
import { addsToWishlistOnly } from '../../shared/statuses';
import { DEFAULT_ADD_TARGET, addedKeyOf, libraryStatusOf } from './addTargets';

/**
 * #804: the reading status of an add is optional. Nothing is chosen when the sheet opens, a
 * wish without one is a plain wish, and a library title without one is filed unread.
 */
describe('add targets (#804)', () => {
  test('nothing is said about the reading when the sheet opens', () => {
    expect(DEFAULT_ADD_TARGET).toEqual({ ownership: 'OWNED' });
  });

  test('a wish without a reading status is a plain wish', () => {
    expect(addsToWishlistOnly(undefined, 'WISHLIST')).toBe(true);
    expect(addedKeyOf({ ownership: 'WISHLIST' })).toBe('add.added.WISHLIST');
  });

  test('a wish already marked to read is a plain wish too', () => {
    expect(addsToWishlistOnly('TO_READ', 'WISHLIST')).toBe(true);
  });

  test('a wish read already is a title of the library', () => {
    expect(addsToWishlistOnly('READ', 'WISHLIST')).toBe(false);
  });

  test('a held title without a reading status goes in unread, on the pile', () => {
    expect(addsToWishlistOnly(undefined, 'OWNED')).toBe(false);
    expect(libraryStatusOf({ ownership: 'OWNED' })).toBe('TO_READ');
    expect(addedKeyOf({ ownership: 'OWNED' })).toBe('add.added.TO_READ');
  });

  test('a reading status said is the one filed', () => {
    expect(libraryStatusOf({ ownership: 'BORROWED', status: 'READ' })).toBe('READ');
    expect(addedKeyOf({ ownership: 'BORROWED', status: 'READING' })).toBe('add.added.LIBRARY');
  });
});
