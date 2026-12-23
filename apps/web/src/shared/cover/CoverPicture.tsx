import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../ui/primitives';
import { prepareCover } from './coverImage';
import './uploadCover';
import styles from './CoverPicture.module.css';

/**
 * Choosing a cover from the reader's own pictures (#198), with its preview. Nothing leaves here:
 * the form that shows it sends the picture with the rest (`uploadCover`), so one abandoned half
 * way uploads nothing.
 */
export function CoverPicture({
  picture,
  onChange,
}: {
  picture: Blob | null;
  onChange: (picture: Blob | null) => void;
}) {
  const { t } = useTranslation();
  const labelId = useId();
  const [unreadable, setUnreadable] = useState(false);

  async function choose(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (!file) return;
    try {
      const prepared = await prepareCover(file);
      setUnreadable(false);
      onChange(prepared);
    } catch {
      setUnreadable(true);
    } finally {
      // The same file can be chosen again after it was removed.
      input.value = '';
    }
  }

  return (
    <div role="group" aria-labelledby={labelId} className={styles.picture}>
      <span id={labelId} className={styles.label}>
        {t('cover:label')}
      </span>
      {picture && <Preview picture={picture} label={t('cover:preview')} />}
      <div className={styles.actions}>
        <label className={styles.choose}>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
            className={styles.input}
            onChange={(event) => void choose(event.currentTarget)}
          />
          {t(picture ? 'cover:replace' : 'cover:choose')}
        </label>
        {picture && (
          <Button type="button" variant="ghost" size="compact" onClick={() => onChange(null)}>
            {t('cover:remove')}
          </Button>
        )}
      </div>
      {unreadable && (
        <p role="alert" className={styles.error}>
          {t('cover:errors.unreadable')}
        </p>
      )}
    </div>
  );
}

/** Drawn on a canvas, like the avatar's: the file never becomes an address on the page. */
function Preview({ picture, label }: { picture: Blob; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    // jsdom has neither; the frame stays empty there.
    if (typeof createImageBitmap !== 'function') return;
    let stale = false;
    void createImageBitmap(picture).then((bitmap) => {
      const target = canvas.current;
      if (target && !stale) {
        target.width = bitmap.width;
        target.height = bitmap.height;
        target.getContext('2d')?.drawImage(bitmap, 0, 0);
      }
      bitmap.close();
    });
    return () => {
      stale = true;
    };
  }, [picture]);
  return <canvas ref={canvas} role="img" aria-label={label} className={styles.preview} />;
}
