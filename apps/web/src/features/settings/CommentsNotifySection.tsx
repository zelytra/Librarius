import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { getGetApiMeQueryKey, useGetApiMe, usePatchApiMe } from '../../api/generated/librarius';
import { useApiAuth } from '../../shared/api';
import { toast } from '../../shared/ui/toast';
import styles from './SettingsPage.module.css';

/**
 * Comments on my activity notify me (#211), unless switched off here (#706). Saved on change,
 * like the push choices beside it. `PATCH /api/me` replaces the whole profile, so the stored
 * profile travels with the one field that changes.
 */
export function CommentsNotifySection() {
  const { t } = useTranslation();
  const auth = useApiAuth();
  const queryClient = useQueryClient();
  const { data: me } = useGetApiMe({ query: { enabled: auth.authed } });
  const { mutate: save, isPending } = usePatchApiMe({
    mutation: {
      onSuccess: (updated) => {
        queryClient.setQueryData(getGetApiMeQueryKey(), updated);
        toast.success(t('settings.push.saved'));
      },
      onError: () => toast.error(t('toasts.failed')),
    },
  });

  if (!auth.authed) return <p className={styles.sectionIntro}>{t('settings.notifications.signIn')}</p>;
  if (!me) return null;

  return (
    <label className={styles.checkRow}>
      <input
        type="checkbox"
        checked={me.notifyComments}
        disabled={isPending}
        onChange={(e) =>
          save({
            data: {
              displayName: me.displayName ?? '',
              locale: me.locale ?? 'fr',
              timeZone: me.timeZone || undefined,
              country: me.country || undefined,
              publicAccount: me.publicAccount ?? false,
              notifyComments: e.target.checked,
            },
          })
        }
      />
      {t('settings.notifications.comments')}
    </label>
  );
}
