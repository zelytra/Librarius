import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { renderWithProviders } from '../../test/utils';
import { Toaster } from '../../shared/ui/Toaster';
import { goal } from '../../test/fixtures';
import { http, HttpResponse, server } from '../../test/server';
import { resetAuth, setAuthenticated } from '../../test/oidcMock';

vi.mock('react-oidc-context', () => import('../../test/oidcMock'));

const { GoalSection } = await import('./GoalSection');

/** A goal belongs to a calendar year, so the fixtures follow the clock. */
const YEAR = new Date().getFullYear();

/** Records what reaches `PUT /api/goals/{year}`, which is what the form is for. */
function captureSaves() {
  const saved: { year: string; body: unknown }[] = [];
  server.use(
    http.put('*/api/goals/:year', async ({ params, request }) => {
      saved.push({ year: String(params.year), body: await request.json() });
      return HttpResponse.json({ id: 'goal-1' });
    }),
  );
  return saved;
}

function goalsReturn(goals: ReturnType<typeof goal>[]) {
  server.use(http.get('*/api/goals', () => HttpResponse.json(goals)));
}

describe('GoalSection', () => {
  beforeEach(resetAuth);

  test('saves a target for the year in progress', async () => {
    const saved = captureSaves();
    renderWithProviders(<GoalSection />);

    await userEvent.type(await screen.findByLabelText('Nombre à atteindre'), '30');
    await userEvent.click(screen.getByText('Enregistrer'));

    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]).toEqual({ year: String(YEAR), body: { targetCount: 30, unit: 'BOOKS' } });
    expect(await screen.findByText('Objectif Romans enregistré : 30 livres.')).toBeInTheDocument();
  });

  /** #393: the goal is set for the kind picked, sent as `kind`. */
  test('sets the goal of the kind picked', async () => {
    const kinds: (string | null)[] = [];
    server.use(
      http.put('*/api/goals/:year', ({ request }) => {
        kinds.push(new URL(request.url).searchParams.get('kind'));
        return HttpResponse.json({ id: 'goal-2' });
      }),
    );
    renderWithProviders(<GoalSection />);

    await userEvent.click(await screen.findByText('Mangas'));
    await userEvent.type(screen.getByLabelText('Nombre à atteindre'), '40');
    await userEvent.click(screen.getByText('Enregistrer'));

    await waitFor(() => expect(kinds).toEqual(['MANGA']));
  });

  test('sends the unit the user picked', async () => {
    const saved = captureSaves();
    renderWithProviders(<GoalSection />);

    await userEvent.click(await screen.findByText('pages'));
    await userEvent.type(screen.getByLabelText('Nombre à atteindre'), '12000');
    await userEvent.click(screen.getByText('Enregistrer'));

    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0].body).toEqual({ targetCount: 12000, unit: 'PAGES' });
  });

  /** Opening the form after the fact shows what was chosen, not an empty field. */
  test('starts from the goal already set for the year', async () => {
    goalsReturn([goal({ year: YEAR, targetCount: 24, unit: 'PAGES' })]);
    renderWithProviders(<GoalSection />);

    await waitFor(() =>
      expect(screen.getByLabelText('Nombre à atteindre')).toHaveValue(24));
    expect(screen.getByText('pages')).toHaveClass(/segmentOn/);
  });

  /**
   * VOLUMES is no longer offered — it counted the same as BOOKS — but a goal stored with
   * it before the unit was retired still has to make sense: it reads as Livres.
   */
  test('shows a goal stored as VOLUMES as Livres', async () => {
    goalsReturn([goal({ year: YEAR, targetCount: 24, unit: 'VOLUMES' })]);
    renderWithProviders(<GoalSection />);

    await waitFor(() =>
      expect(screen.getByLabelText('Nombre à atteindre')).toHaveValue(24));
    expect(screen.getByText('livres')).toHaveClass(/segmentOn/);
    expect(screen.queryByText('tomes')).not.toBeInTheDocument();
  });

  /** A goal from a year already over is history: it must not fill this year's form. */
  test('leaves the form empty when only a past year has a goal', async () => {
    goalsReturn([goal({ year: YEAR - 1, targetCount: 24, unit: 'BOOKS' })]);
    renderWithProviders(<GoalSection />);

    expect(await screen.findByLabelText('Nombre à atteindre')).toHaveValue(null);
  });

  test('refuses a target that is not a positive whole number', async () => {
    const saved = captureSaves();
    renderWithProviders(<GoalSection />);

    const submit = await screen.findByText('Enregistrer');
    expect(submit).toBeDisabled();

    await userEvent.type(screen.getByLabelText('Nombre à atteindre'), '0');
    expect(submit).toBeDisabled();

    await userEvent.click(submit);
    expect(saved).toHaveLength(0);
  });

  /** #778: an annual goal of 100 000 books was accepted. */
  test('says how far a target can go instead of sending one nobody can read', async () => {
    const saved = captureSaves();
    renderWithProviders(<GoalSection />);

    await userEvent.type(await screen.findByLabelText('Nombre à atteindre'), '100000');

    expect(screen.getByText('2 000 livres au plus.')).toBeInTheDocument();
    expect(screen.getByLabelText('Nombre à atteindre')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('Enregistrer')).toBeDisabled();

    await userEvent.click(screen.getByText('pages'));
    expect(screen.queryByText('2 000 livres au plus.')).not.toBeInTheDocument();
    await userEvent.click(screen.getByText('Enregistrer'));
    await waitFor(() => expect(saved).toHaveLength(1));
  });

  /** #778: a goal could be set and changed, never removed — DELETE /api/goals had no screen. */
  test('removes the goal of the kind, once confirmed', async () => {
    goalsReturn([goal({ year: YEAR, targetCount: 24, unit: 'BOOKS' })]);
    const deleted: { year: string; kind: string | null }[] = [];
    server.use(http.delete('*/api/goals/:year', ({ params, request }) => {
      deleted.push({ year: String(params.year), kind: new URL(request.url).searchParams.get('kind') });
      return new HttpResponse(null, { status: 204 });
    }));
    renderWithProviders(<><GoalSection /><Toaster /></>);

    await userEvent.click(await screen.findByRole('button', { name: "Supprimer l'objectif" }));
    expect(deleted).toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: 'Supprimer' }));

    await waitFor(() => expect(deleted).toEqual([{ year: String(YEAR), kind: 'BOOK' }]));
    expect(await screen.findByText('Objectif supprimé')).toBeInTheDocument();
  });

  test('offers no removal when the kind has no goal', async () => {
    renderWithProviders(<GoalSection />);

    await screen.findByLabelText('Nombre à atteindre');
    expect(screen.queryByRole('button', { name: "Supprimer l'objectif" })).not.toBeInTheDocument();
  });

  test('says so when saving fails rather than pretending it worked', async () => {
    server.use(http.put('*/api/goals/:year', () => new HttpResponse(null, { status: 500 })));
    renderWithProviders(<GoalSection />);

    await userEvent.type(await screen.findByLabelText('Nombre à atteindre'), '30');
    await userEvent.click(screen.getByText('Enregistrer'));

    expect(await screen.findByText(/Impossible d'enregistrer l'objectif/)).toBeInTheDocument();
    expect(screen.queryByText(/Objectif enregistré/)).not.toBeInTheDocument();
  });

  test('asks for a session instead of a target when there is none', async () => {
    setAuthenticated(false);
    renderWithProviders(<GoalSection />);

    expect(await screen.findByText(/Connecte-toi pour définir un objectif/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Nombre à atteindre')).not.toBeInTheDocument();
  });
});
