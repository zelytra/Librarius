import { useTranslation } from 'react-i18next';
import { useGetApiSeriesIdVolumeRatings, type SeriesVolumeDto } from '../../api/generated/librarius';
import styles from './VolumeHeatmap.module.css';
import { ratingBand } from './ratingBand';

/**
 * The readers' rating of each volume of the run (#379), one square per volume in the order
 * of the grid below it, so the best and the worst of a series stand out at a glance.
 *
 * Never colour alone: each square prints its average and says it in words, with its number
 * of ratings; a volume nobody visible rated is outlined and marked « – », never tinted like
 * a low rating. Only shared ratings of readers the caller may see count (the API's gate).
 * A series nobody rated shows nothing: an empty map would only be noise.
 */
export function VolumeHeatmap({ seriesId, volumes }: { seriesId: string; volumes: SeriesVolumeDto[] }) {
  const { t, i18n } = useTranslation();
  const { data } = useGetApiSeriesIdVolumeRatings(seriesId);
  if (!data?.length || volumes.length === 0) return null;

  const byWork = new Map(data.map((rating) => [rating.workId, rating]));
  const format = (value: number) => value.toLocaleString(i18n.resolvedLanguage, { maximumFractionDigits: 1 });

  return (
    <section className={styles.heatmap} aria-labelledby="volume-heatmap-title">
      <h3 id="volume-heatmap-title" className={styles.title}>
        {t('series.heatmap.title')}
      </h3>
      <ol className={styles.squares} aria-labelledby="volume-heatmap-title">
        {volumes.map((volume, index) => {
          const rating = volume.workId ? byWork.get(volume.workId) : undefined;
          const number =
            volume.volumeNumber != null ? String(volume.volumeNumber) : t('series.unnumberedShort');
          const label = rating
            ? t('series.heatmap.rated', { number, average: format(rating.average ?? 0), count: rating.count ?? 0 })
            : t('series.heatmap.unrated', { number });
          const band = rating ? styles[`band${ratingBand(rating.average ?? 0)}`] : styles.unrated;
          return (
            <li key={volume.volumeNumber ?? `unnumbered-${index}`} className={`${styles.square} ${band}`} title={label}>
              <span className={styles.number} aria-hidden="true">{number}</span>
              <span className={styles.average} aria-hidden="true">
                {rating ? format(rating.average ?? 0) : '–'}
              </span>
              <span className={styles.srOnly}>{label}</span>
            </li>
          );
        })}
      </ol>
      <p className={styles.legend} aria-hidden="true">
        <span>{t('series.heatmap.low')}</span>
        {([1, 2, 3, 4, 5] as const).map((band) => (
          <span key={band} className={`${styles.swatch} ${styles[`band${band}`]}`} />
        ))}
        <span>{t('series.heatmap.high')}</span>
        <span className={`${styles.swatch} ${styles.unrated}`} />
        <span>{t('series.heatmap.none')}</span>
      </p>
    </section>
  );
}
