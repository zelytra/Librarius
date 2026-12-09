import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { postApiLibraryMatches } from '../../api/generated/librarius';
import type { CatalogRefDto, CatalogResult, LibraryMatchDto } from '../../api/generated/librarius';
import { Icon } from '../../shared/ui/Icon';
import styles from './AddButton.module.css';

const toRef = (r: CatalogResult): CatalogRefDto => ({
  kind: (r.kind ?? 'BOOK') as CatalogRefDto['kind'],
  title: r.title,
  isbn13: r.isbn13,
  seriesTitle: r.seriesTitle,
  volumeNumber: r.volumeNumber,
});

/**
 * Which of these search results the reader already holds (#757), by position: the same ISBN,
 * or the same volume of the same series in another printing. One request for the whole page.
 */
export function useLibraryMatches(results: CatalogResult[]): (index: number) => LibraryMatchDto | undefined {
  const items = results.map(toRef);
  const { data = [] } = useQuery({
    queryKey: ['/api/library/matches', items],
    queryFn: ({ signal }) => postApiLibraryMatches({ items }, { signal }),
    enabled: items.length > 0,
  });
  return (index) => data.find((match) => match.index === index);
}

/** « Ce tome est dans ta bibliothèque · Lu », leading to the reader's own copy. */
export function HeldNotice({ match }: { match: LibraryMatchDto }) {
  const { t } = useTranslation();
  return (
    <Link to={`/detail/${match.libraryItemId}`} className={styles.held}>
      <Icon name="check_circle" size={16} fill color="var(--accent-deep)" />
      {t(match.match === 'EDITION' ? 'add.held.EDITION' : 'add.held.VOLUME', { status: heldStatus(match, t) })}
    </Link>
  );
}

/** The reading status, and the ownership when the volume is not simply on the shelf. */
export function heldStatus(match: LibraryMatchDto, t: (key: string) => string): string {
  const reading = t(`statuses.reading.${match.status}`);
  return match.ownership && match.ownership !== 'OWNED' ? `${reading} · ${t(`statuses.ownership.${match.ownership}`)}` : reading;
}
