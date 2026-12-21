import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { LibraryMatchDto } from '../../api/generated/librarius';
import { Icon } from '../../shared/ui/Icon';
import { heldStatus } from './libraryMatches';
import styles from './AddButton.module.css';

/** « Ce tome est dans ta bibliothèque · Lu », leading to the reader's own copy — another printing of it too (#816). */
export function HeldNotice({ match }: { match: LibraryMatchDto }) {
  const { t } = useTranslation();
  return (
    <Link to={`/detail/${match.libraryItemId}`} className={styles.held}>
      <Icon name="check_circle" size={16} fill color="var(--accent-deep)" />
      {t(match.match === 'EDITION' || match.match === 'TITLE' ? `add.held.${match.match}` : 'add.held.VOLUME', {
        status: heldStatus(match, t),
      })}
    </Link>
  );
}
