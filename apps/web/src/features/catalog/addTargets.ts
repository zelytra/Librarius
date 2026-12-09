import type { BookFormat, Ownership, ReadingStatus } from '../../shared/statuses';
import { addsToWishlistOnly } from '../../shared/statuses';

/**
 * Where a title found in the catalog goes, picked when it is added (#411): its reading status
 * and whether the reader has it. The default is the most common case — a book just bought,
 * owned — with nothing said about the reading (#804): « Pile à lire » preselected read as if
 * a wish would go on the pile too.
 */
export interface AddTarget {
  /** Optional (#804): unsaid, a wish stays a plain wish and a held title goes in unread. */
  status?: ReadingStatus;
  ownership: Ownership;
  /** The format of the copy (#447), when the reader says. */
  format?: BookFormat | null;
}

export const DEFAULT_ADD_TARGET: AddTarget = { ownership: 'OWNED' };

/** The reading status a title of the library is filed with: unread, on the pile, when unsaid. */
export function libraryStatusOf(target: AddTarget): ReadingStatus {
  return target.status ?? 'TO_READ';
}

/** The message a screen shows once the title is filed. */
export function addedKeyOf(target: AddTarget): string {
  if (addsToWishlistOnly(target.status, target.ownership)) return 'add.added.WISHLIST';
  const status = libraryStatusOf(target);
  if (status === 'READ') return 'add.added.READ';
  return status === 'TO_READ' ? 'add.added.TO_READ' : 'add.added.LIBRARY';
}
