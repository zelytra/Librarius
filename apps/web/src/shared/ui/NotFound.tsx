import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { EmptyState } from './states';
import buttonStyles from './primitives.module.css';

/**
 * What an address that leads nowhere shows (#781): a mistyped or stale link says so and
 * offers the way home, instead of rendering another screen under the bogus URL.
 */
export function NotFound() {
  const { t } = useTranslation();
  return (
    <EmptyState
      icon="search_off"
      title={t('notFound.title')}
      description={t('notFound.description')}
      action={
        <Link to="/" className={`${buttonStyles.button} ${buttonStyles.secondary}`}>
          {t('notFound.home')}
        </Link>
      }
    />
  );
}
