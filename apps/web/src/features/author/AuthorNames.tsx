import { Link } from 'react-router';
import { useGetApiAuthors } from '../../api/generated/librarius';
import type { AuthorRef } from '../../api/generated/librarius';
import { splitAuthorNames } from './author';
import styles from './AuthorNames.module.css';

const sameName = (a: string | undefined, b: string) => (a ?? '').trim().toLowerCase() === b.trim().toLowerCase();

/**
 * One name out of a credit line, resolved to the shared catalog through `GET /api/authors?q=`.
 * Only where no identifiers came with the credit line: a catalog result, which has no work
 * behind it yet. A library or wishlist card carries them (#756), see `AuthorNames`.
 *
 * <p>`BookView`/`AuthorWorkDto.authors` is the raw credit line, not a list of identifiers —
 * the API keeps `work_author` for its own matching, not for the client to walk. Searching
 * each name is the same local table `AuthorService.search` reads, so a name that resolves
 * here is the very row the Author page opens; a name with no match — a spelling the shared
 * catalog folds differently, or a work recorded before #182 backfilled it — stays plain text
 * rather than a link that would 404.
 */
function LookedUpAuthorName({ name, searchFallback }: { name: string; searchFallback?: boolean }) {
  const { data: matches = [] } = useGetApiAuthors({ q: name });
  return <AuthorNameLink name={name} id={matches.find((a) => sameName(a.name, name))?.id} searchFallback={searchFallback} />;
}

function AuthorNameLink({ name, id, searchFallback }: { name: string; id?: string; searchFallback?: boolean }) {
  if (!id) {
    // From a catalog result (#443), a name the shared catalog does not know yet still leads
    // somewhere: a search on that author's books.
    if (!searchFallback) return <>{name}</>;
    return (
      <Link
        to={`/discover?author=${encodeURIComponent(name)}`}
        className={styles.link}
        onClick={(e) => e.stopPropagation()}
      >
        {name}
      </Link>
    );
  }
  // A credit line often sits in the caption of a clickable cover, whose own `onClick` opens
  // the title. Stopping the click here — not preventing it — lets the link reach the author
  // page without the cover underneath also firing and winning the navigation. Where there is
  // no such parent (the Author page's own header), stopping a click that bubbles nowhere is
  // harmless.
  return (
    <Link
      to={`/authors/${id}`}
      className={styles.link}
      onClick={(e) => e.stopPropagation()}
    >
      {name}
    </Link>
  );
}

/**
 * A credit line, each name linked to its author page when it resolves to a known one — and,
 * with `searchFallback`, to a search on that author when it does not (#443). `limit` keeps the
 * first names of a long anthology credit.
 *
 * `refs` are the identifiers the list already sent with the book (`BookView.authorRefs`, #756):
 * given, they settle every name without a request; absent, each name is looked up.
 */
export function AuthorNames({ text, refs, searchFallback, limit }: {
  text?: string;
  refs?: AuthorRef[];
  searchFallback?: boolean;
  limit?: number;
}) {
  const names = splitAuthorNames(text).slice(0, limit ?? Infinity);
  if (names.length === 0) return null;
  return (
    <>
      {names.map((name, index) => (
        <span key={`${name}-${index}`}>
          {index > 0 && ', '}
          {refs ? (
            <AuthorNameLink name={name} id={refs.find((ref) => sameName(ref.name, name))?.id} searchFallback={searchFallback} />
          ) : (
            <LookedUpAuthorName name={name} searchFallback={searchFallback} />
          )}
        </span>
      ))}
    </>
  );
}
