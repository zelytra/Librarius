import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Segmented } from '../../shared/ui/primitives';
import { useApiAuth } from '../../shared/api';
import { GOAL_KINDS, GOAL_MAX, formatPace, goalForYear, toUnit, type GoalKind, type Unit } from '../../shared/goal';
import {
  getGetApiGoalsQueryKey,
  useDeleteApiGoalsYear,
  useGetApiGoals,
  usePutApiGoalsYear,
  GoalUnit,
} from '../../api/generated/librarius';
import styles from './GoalSection.module.css';
import { toast } from '../../shared/ui/toast';
import { STATS_QUERIES } from '../../shared/statsQueries';

/**
 * The units offered, in the order they read: a novel, a page. {@code VOLUMES} is not
 * offered — it counts identically to {@code BOOKS} today (see {@code shared/goal.ts}) —
 * but the enum value stays on the API for goals stored with it before it was retired.
 */
const UNITS: Unit[] = [GoalUnit.BOOKS, GoalUnit.PAGES];

/**
 * Where the annual reading goal is set.
 *
 * <p>The form is filled from the goal already stored for the year, so opening it after the
 * fact shows what the user chose rather than an empty field. Saving invalidates the
 * statistics too: the gauge on the dashboard is drawn from them, and it has to move the
 * moment the target does.
 */
export function GoalSection() {
  const { t } = useTranslation();
  const auth = useApiAuth();
  const queryClient = useQueryClient();
  const year = new Date().getFullYear();

  const { data: goals } = useGetApiGoals({ query: { enabled: auth.authed } });
  // One goal per kind (#393): the form edits the kind picked above it.
  const [kind, setKind] = useState<GoalKind>('BOOK');
  const stored = goalForYear(goals, year, kind);

  const [target, setTarget] = useState('');
  const [unit, setUnit] = useState<Unit>(GoalUnit.BOOKS);
  const [saved, setSaved] = useState(false);
  const [confirmingRemoval, setConfirmingRemoval] = useState(false);
  const boundId = useId();

  // The stored goal arrives after the first render, and the user may not have touched the
  // form yet. Syncing on the identity of that goal fills the fields once, and leaves them
  // alone afterwards — including while the save is in flight.
  useEffect(() => {
    setTarget(stored?.targetCount ? String(stored.targetCount) : '');
    setUnit(toUnit(stored?.unit));
  }, [kind, stored?.id, stored?.targetCount, stored?.unit]);

  const { mutate: saveGoal, isPending, isError } = usePutApiGoalsYear({
    mutation: {
      onSuccess: () => {
        setSaved(true);
        toast.success(t('toasts.goalSaved'), 'flag');
        void queryClient.invalidateQueries({ queryKey: getGetApiGoalsQueryKey() });
        void queryClient.invalidateQueries(STATS_QUERIES);
      },
    },
  });

  // Removing a goal is the API's DELETE, which no screen called before #778.
  const { mutate: removeGoal, isPending: removing } = useDeleteApiGoalsYear({
    mutation: {
      onSuccess: () => {
        setConfirmingRemoval(false);
        setSaved(false);
        toast.success(t('toasts.goalRemoved'), 'flag');
        void queryClient.invalidateQueries({ queryKey: getGetApiGoalsQueryKey() });
        void queryClient.invalidateQueries(STATS_QUERIES);
      },
      onError: () => toast.error(t('toasts.failed')),
    },
  });

  const parsed = Number.parseInt(target, 10);
  const overBound = Number.isFinite(parsed) && parsed > GOAL_MAX[unit];
  const valid = Number.isFinite(parsed) && parsed > 0 && !overBound;

  return (
    <>
      <h3 className={styles.title}>{t('goal.settings.title', { year })}</h3>
      <p className={styles.intro}>{t('goal.settings.description')}</p>

      {!auth.authed ? (
        <p className={styles.intro}>{t('goal.settings.signIn')}</p>
      ) : (
        <div className={styles.form}>
          <Segmented<GoalKind>
            value={kind}
            onChange={(next) => {
              setKind(next);
              setSaved(false);
              setConfirmingRemoval(false);
            }}
            options={GOAL_KINDS.map((id) => ({ id, label: t(`goal.kinds.${id}`) }))}
          />
          <Segmented<Unit>
            value={unit}
            onChange={(next) => {
              setUnit(next);
              setSaved(false);
            }}
            // The picker names the unit rather than a quantity of it, so it reads plural.
            options={UNITS.map((id) => ({ id, label: t(`goal.units.${id}`, { count: 2 }) }))}
          />
          <div className={styles.row}>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              value={target}
              onChange={(e) => {
                setTarget(e.target.value);
                setSaved(false);
              }}
              max={GOAL_MAX[unit]}
              placeholder={t('goal.settings.placeholder')}
              aria-label={t('goal.settings.placeholder')}
              aria-invalid={overBound ? true : undefined}
              aria-describedby={overBound ? boundId : undefined}
              className={styles.input}
            />
            <Button
              variant="primary"
              size="compact"
              disabled={!valid || isPending}
              onClick={() => saveGoal({ year, data: { targetCount: parsed, unit }, params: { kind } })}
            >
              {t(isPending ? 'common.working' : 'goal.settings.submit')}
            </Button>
          </div>

          {overBound && (
            <p id={boundId} className={styles.failure}>
              {t('goal.settings.max', {
                max: formatPace(GOAL_MAX[unit]),
                unit: t(`goal.units.${unit}`, { count: GOAL_MAX[unit] }),
              })}
            </p>
          )}

          {saved && !isPending && (
            <p className={styles.success}>
              {t('goal.settings.savedKind', {
                target: parsed,
                unit: t(`goal.units.${unit}`, { count: parsed }),
                kind: t(`goal.kinds.${kind}`),
              })}
            </p>
          )}
          {isError && <p className={styles.failure}>{t('goal.settings.failed')}</p>}

          {stored && !confirmingRemoval && (
            <Button variant="ghost" size="compact" className={styles.remove} onClick={() => setConfirmingRemoval(true)}>
              {t('goal.settings.remove')}
            </Button>
          )}
          {stored && confirmingRemoval && (
            // The gauge on Home goes with it: said before it happens.
            <div className={styles.confirm} role="alert">
              <p className={styles.intro}>{t('goal.settings.removeExplain', { kind: t(`goal.kinds.${kind}`) })}</p>
              <div className={styles.row}>
                <Button size="compact" disabled={removing} onClick={() => removeGoal({ year, params: { kind } })}>
                  {t('goal.settings.confirmRemove')}
                </Button>
                <Button variant="ghost" size="compact" onClick={() => setConfirmingRemoval(false)}>
                  {t('common.cancel')}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}
