import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '../../shared/ui/primitives';
import { EmptyState } from '../../shared/ui/states';
import styles from './EmptyLibrary.module.css';

/**
 * An account that holds nothing yet, on Home and on the library alike (#863): the two ways in,
 * the import first. It is what somebody coming from another application is here for, and once
 * the first-run tour is closed nothing else on these screens mentions it.
 */
export function EmptyLibrary({ className }: { className?: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <EmptyState
      icon="auto_stories"
      className={className}
      title={t('home.empty.title')}
      description={t('home.empty.description')}
      action={
        <div className={styles.actions}>
          <Button variant="primary" onClick={() => navigate('/settings/data#import')}>
            {t('onboarding.steps.import.action')}
          </Button>
          <Button variant="secondary" onClick={() => navigate('/discover')}>
            {t('home.empty.action')}
          </Button>
        </div>
      }
    />
  );
}
