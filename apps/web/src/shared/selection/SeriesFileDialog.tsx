import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import {
  getApiLibraryId,
  getGetApiLibraryIdQueryKey,
  postApiCatalogEdits,
  useGetApiSeries,
  type CatalogEditDto,
  type LibraryItemDto,
} from '../../api/generated/librarius';
import { Button } from '../ui/primitives';
import { Modal } from '../ui/Modal';
import { ErrorState, Loading } from '../ui/states';
import { toast } from '../ui/toast';
import { SERIES_KEY } from './useSelection';
import edit from '../../features/catalogEdit/CatalogEdit.module.css';
import styles from './Selection.module.css';
import i18n from 'i18next';
import fr from './seriesFile.fr.json';
import en from './seriesFile.en.json';

// The dialog's words ride with its chunk (#659): the French locale is bundled in the first
// payload, whose budget is full.
i18n.addResourceBundle('fr', 'seriesFile', fr, true, true);
i18n.addResourceBundle('en', 'seriesFile', en, true, true);

/**
 * « Ranger dans une série » (#659): the selected titles filed in a series the catalog did not
 * detect, numbered in the order they were picked. Each title is a catalog edit of its own
 * (`seriesTitle` and `volumeNumber`), so the shared rule holds: an admin's or a trusted
 * member's applies at once and founds the series; anyone else's waits for an admin.
 */
export function SeriesFileDialog({
  selected,
  onClose,
  onDone,
}: {
  selected: ReadonlySet<string>;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const nameId = useId();
  const ids = [...selected].filter((id) => !id.startsWith(SERIES_KEY));
  const leftOut = ids.length < selected.size;
  const items = useQueries({
    queries: ids.map((id) => ({ queryKey: getGetApiLibraryIdQueryKey(id), queryFn: () => getApiLibraryId(id) })),
  });
  // The reader's own series, offered as they type: a run already known is joined, not doubled.
  const { data: series = [] } = useGetApiSeries();
  const [name, setName] = useState('');
  const [volumes, setVolumes] = useState<Record<string, string>>(() =>
    Object.fromEntries(ids.map((id, index) => [id, String(index + 1)])),
  );
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState<string[]>([]);

  const loaded = items.map((q) => q.data).filter((it): it is LibraryItemDto => it != null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const title = name.trim();
    if (!title) return;
    setSending(true);
    setFailed([]);
    // One after the other: the first title founds the series and the next ones join it. Sent
    // at once, each found no series yet and tried to found it, and all but one failed.
    const results: PromiseSettledResult<CatalogEditDto>[] = [];
    for (const item of loaded) {
      const [result] = await Promise.allSettled([
        postApiCatalogEdits({
          targetType: 'EDITION',
          targetId: item.book?.editionId ?? '',
          fields: { seriesTitle: title, volumeNumber: (volumes[item.id ?? ''] ?? '').trim() },
        }),
      ]);
      results.push(result);
    }
    setSending(false);
    const done = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
    const missed = loaded.filter((_, index) => results[index].status === 'rejected');
    // An applied edit changes the library, the series and every screen reading them.
    if (done.some((e) => e.status === 'APPLIED')) void queryClient.invalidateQueries();
    if (missed.length > 0) {
      setFailed(missed.map((item) => item.book?.title ?? ''));
      return;
    }
    const pending = done.some((e) => e.status !== 'APPLIED');
    toast.success(
      pending
        ? t('seriesFile:pending', { count: done.length })
        : t('seriesFile:applied', { count: done.length, series: title }),
      'check_circle',
    );
    onDone();
  }

  const loading = items.some((q) => q.isPending);
  const error = items.some((q) => q.isError);
  return (
    <Modal title={t('seriesFile:title')} description={t('seriesFile:hint')} onClose={onClose}>
      {loading && <Loading />}
      {error && (
        <ErrorState message={t('seriesFile:loadError')} onRetry={() => items.forEach((q) => void q.refetch())} />
      )}
      {!loading && !error && (
        <form className={edit.form} onSubmit={(e) => void submit(e)}>
          <label className={edit.field}>
            <span className={edit.label}>{t('seriesFile:name')}</span>
            <input
              className={edit.input}
              list={nameId}
              value={name}
              maxLength={512}
              autoComplete="off"
              onChange={(e) => setName(e.target.value)}
            />
            <datalist id={nameId}>
              {series.map((s) => (
                <option key={s.id} value={s.title} />
              ))}
            </datalist>
          </label>
          {leftOut && <p className={edit.hint}>{t('seriesFile:seriesLeftOut')}</p>}
          <ol className={styles.volumes}>
            {loaded.map((item) => (
              <li key={item.id} className={styles.volume}>
                <span className={styles.volumeTitle}>{item.book?.title}</span>
                <input
                  className={`${edit.input} ${styles.volumeInput}`}
                  inputMode="numeric"
                  pattern="[0-9]*"
                  aria-label={t('seriesFile:volume', { title: item.book?.title ?? '' })}
                  value={volumes[item.id ?? ''] ?? ''}
                  onChange={(e) =>
                    setVolumes((v) => ({ ...v, [item.id ?? '']: e.target.value.replace(/\D/g, '') }))
                  }
                />
              </li>
            ))}
          </ol>
          {failed.length > 0 && (
            <p className={edit.error} role="alert">
              {t('seriesFile:failed', { count: failed.length, titles: failed.join(', ') })}
            </p>
          )}
          <div className={edit.actions}>
            <Button type="submit" variant="primary" size="block" disabled={sending || !name.trim()}>
              {t('seriesFile:submit', { count: loaded.length })}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
