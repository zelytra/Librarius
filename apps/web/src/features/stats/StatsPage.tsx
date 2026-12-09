import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Icon } from '../../shared/ui/Icon';
import { GoalGauge } from '../../shared/ui/GoalGauge';
import { Screen, ScreenTitle } from '../../shared/ui/primitives';
import { ErrorState, Loading } from '../../shared/ui/states';
import { LoginGate } from '../../shared/LoginGate';
import { goalPace, toUnit } from '../../shared/goal';
import { activeLanguage } from '../../i18n/languages';
import { useGetApiStats } from '../../api/generated/librarius';
import { TimelineSection } from './TimelineSection';
import { ValuePanel } from './ValuePanel';
import { ReadingCalendar } from './ReadingCalendar';
import { AchievementsPanel } from './AchievementsPanel';
import { pagesEstimateNote, pagesRead } from '../../shared/pagesRead';
import styles from './StatsPage.module.css';
import './statsLocale';

/** Bar colours, cycled through in order. */
const GENRE_BARS = [styles.bar1, styles.bar2, styles.bar3, styles.bar4];

function StatsContent() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data: stats, isPending: loading, refetch } = useGetApiStats();

  if (loading) return <Loading />;
  // A failed call and an empty payload are the same thing here: there is nothing to
  // chart, and retrying is the only useful move.
  if (!stats) return <ErrorState message={t('stats:unavailable')} onRetry={() => void refetch()} />;

  const read = stats.read ?? 0;
  const reading = stats.reading ?? 0;
  const pages = pagesRead(stats);
  const seriesCount = stats.seriesCount ?? 0;
  const byGenre = stats.byGenre ?? [];
  const year = new Date().getFullYear();
  // One goal per kind (#393); the unit agrees with the number it qualifies.
  const kindGoals = (stats.goals ?? []).filter((g) => (g.target ?? 0) > 0);

  const bigStats = [
    { value: String(read), label: t('stats:cards.read'), icon: 'menu_book', ic: 'var(--success-ink)', tone: styles.tileSage },
    {
      value: pages.unknown ? '—' : (pages.estimated ? '≈ ' : '') + pages.value.toLocaleString(activeLanguage()),
      label: pages.estimated ? t('stats:cards.pagesEstimated', { note: pagesEstimateNote(t, pages) }) : t('stats:cards.pages'), icon: 'auto_stories', ic: 'var(--danger-ink)', tone: styles.tileRose },
    { value: String(seriesCount), label: t('stats:cards.series'), icon: 'collections_bookmark', ic: 'var(--tint-violet-ink)', tone: styles.tileViolet },
    { value: String(reading), label: t('stats:cards.reading'), icon: 'local_fire_department', ic: 'var(--warning-ink)', tone: styles.tileClay },
  ];

  const maxGenre = Math.max(1, ...byGenre.map((g) => g.count ?? 0));

  return (
    // Below --bp-tablet `--grid-panel-columns` is `1fr`, a single column with no row
    // gap — every block below keeps its own margin, so this is pixel-identical to the
    // plain stack it replaces. Past the breakpoint the same token turns into an
    // auto-fit track list, so the goal, the counters, the genre breakdown and the
    // timeline panels tile into a dashboard instead of each running the full width of
    // a wide window in turn — see `.dashboard` in the module CSS.
    <div className={styles.dashboard}>
      {/* No goal means an invitation, not a ring stuck at zero: the two look the same
          and only one of them tells the user what to do about it. Spans every column:
          the annual goal is the one panel meant to stay a banner rather than tile. */}
      {kindGoals.length === 0 ? (
        <div className={styles.goal}>
          <div className={styles.goalBody}>
            <div className={styles.goalTitle}>{t('goal.empty.title')}</div>
            <div className={styles.goalHint}>{t('goal.empty.description', { year })}</div>
            <button className={styles.goalLink} onClick={() => navigate('/settings/reading#goal')}>
              {t('goal.empty.action')}
            </button>
          </div>
        </div>
      ) : (
        // One banner per kind of goal (#393).
        kindGoals.map((goal) => {
          const target = goal.target ?? 0;
          const current = goal.current ?? 0;
          const units = (count: number) => t(`goal.units.${toUnit(goal.unit)}`, { count });
          const pace = goalPace(current, target, new Date());
          return (
            <div key={goal.kind} className={styles.goal}>
              <GoalGauge
                percent={pace.percent}
                value={current}
                targetLabel={t('goal.outOf', { target })}
                unitLabel={units(target)}
                label={t('goal.gaugeLabel', { current, target, unit: units(target), year })}
              />
              <div className={styles.goalBody}>
                <div className={styles.goalTitle}>
                  {t('goal.titleKind', { year, kind: t(`goal.kinds.${goal.kind ?? 'BOOK'}`) })}
                </div>
                <div className={styles.goalHint}>
                  {pace.reached
                    ? t('goal.reached')
                    : t('goal.remaining', { remaining: pace.remaining, unit: units(pace.remaining) })}
                </div>
                <button className={styles.goalLink} onClick={() => navigate('/settings/reading#goal')}>
                  {t('goal.edit')}
                </button>
              </div>
            </div>
          );
        })
      )}

      <div className={styles.tiles}>
        {bigStats.map((s) => (
          <div key={s.label} className={`${styles.tile} ${s.tone}`}>
            <Icon name={s.icon} size={22} color={s.ic} />
            <div className={styles.tileValue}>{s.value}</div>
            <div className={styles.tileLabel}>{s.label}</div>
          </div>
        ))}
      </div>

      {/* The reader's level and achievements (#287). */}
      <AchievementsPanel />

      {/* What the shelves and the wishlist are worth (#421). */}
      <ValuePanel />

      <ReadingCalendar />

      <div className={styles.panel}>
        <div className={styles.panelTitle}>{t('stats:favoriteGenres')}</div>
        {byGenre.length === 0 ? (
          <p className={styles.panelEmpty}>{t('stats:noGenres')}</p>
        ) : (
          <div className={styles.genres}>
            {byGenre.map((g, i) => (
              <div key={g.genre}>
                <div className={styles.genreHead}>
                  <span className={styles.genreName}>{g.genre}</span>
                  <span className={styles.genreCount}>{g.count ?? 0}</span>
                </div>
                <div className={styles.track}>
                  <div
                    className={`${styles.bar} ${GENRE_BARS[i % GENRE_BARS.length]}`}
                    // The width is the share of the busiest genre.
                    style={{ width: `${Math.round(((g.count ?? 0) / maxGenre) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Reading over time: the counters above say where the user stands, these say
          whether they are reading more than they used to. */}
      <TimelineSection stats={stats} />
    </div>
  );
}

export function StatsPage() {
  const { t } = useTranslation();
  return (
    <Screen>
      <ScreenTitle className={styles.title}>{t('stats:title')}</ScreenTitle>
      <LoginGate prompt={t('auth.prompts.stats')}>
        <StatsContent />
      </LoginGate>
    </Screen>
  );
}
