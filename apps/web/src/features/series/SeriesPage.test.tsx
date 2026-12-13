import { render, screen, waitFor, within } from '@testing-library/react';
import { Route, Routes } from 'react-router';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { TestProviders, renderWithProviders } from '../../test/utils';
import { seriesDetail, seriesVolumes, upcomingRelease } from '../../test/fixtures';
import { http, HttpResponse, seriesDetailReturns, seriesReviewReturns, server } from '../../test/server';
import { resetAuth, setAuthenticated } from '../../test/oidcMock';
import type { ManualBookDto, SeriesReviewDto } from '../../api/generated/librarius';

vi.mock('react-oidc-context', () => import('../../test/oidcMock'));

const { SeriesPage } = await import('./SeriesPage');

/** Volumes 1 and 2 owned (1 read), 4 owned, so 3 is a hole and 5 is still ahead. */
const SERIES = seriesDetail();

function renderSeries(id = 'series-1') {
  return renderWithProviders(<SeriesPage />, { route: `/series/${id}`, path: '/series/:id' });
}

/**
 * Serves `/api/series/{id}` from a single mutable payload, so a test can check that the
 * screen re-reads the series after a mutation instead of patching its own state.
 */
function servesMutableSeries() {
  let detail = SERIES;
  server.use(http.get('*/api/series/:id', ({ params }) =>
    params.id === detail.id ? HttpResponse.json(detail) : new HttpResponse(null, { status: 404 })));
  return {
    current: () => detail,
    set: (next: typeof SERIES) => {
      detail = next;
    },
  };
}

/**
 * Serves the caller's own review of `SERIES` from a single mutable payload — absent (204, #765)
 * until the first write, then read back on every subsequent `GET`, exactly like the real
 * `PUT` / `GET` pair (#190).
 */
function servesMutableReview() {
  let review: SeriesReviewDto | null = null;
  server.use(
    http.get('*/api/series/:id/review', ({ params }) =>
      params.id === SERIES.id && review
        ? HttpResponse.json(review)
        : new HttpResponse(null, { status: 204 })),
    http.put('*/api/series/:id/review', async ({ request }) => {
      const body = (await request.json()) as { rating: number; review?: string };
      review = { id: 'review-1', seriesId: SERIES.id, rating: body.rating, review: body.review };
      return HttpResponse.json(review);
    }),
    http.delete('*/api/series/:id/review', () => {
      review = null;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return { current: () => review };
}

describe('SeriesPage', () => {
  beforeEach(resetAuth);

  test('renders the series, its progress and its volumes', async () => {
    seriesDetailReturns(SERIES);
    renderSeries();

    expect(await screen.findByRole('heading', { name: 'Vinland Saga' })).toBeInTheDocument();
    expect(screen.getByText('Série en cours')).toBeInTheDocument();
    expect(screen.getByText('3 / 5 tomes')).toBeInTheDocument();
    // French counts 0 and 1 as singular, which i18next resolves from the locale.
    expect(screen.getByText('1 lu')).toBeInTheDocument();
    expect(screen.getByText('Thorfinn poursuit sa vengeance.')).toBeInTheDocument();
  });

  /**
   * The acceptance criterion of #45: the state of a volume is carried by its fill and its
   * icon, so it is readable without the text — and announced to a screen reader.
   */
  /**
   * #766: a run filled by volumes read from borrowed copies read « 5 / 5 tomes », complete,
   * while two of them are not on the shelf. The header says how many are on hand, and the
   * grid narrows to the volumes the reader does not have.
   */
  test('says how many volumes are on hand, and lists the ones that are not', async () => {
    const volumes = seriesVolumes({ total: 5, owned: [1, 2, 3, 4, 5], read: [1, 2, 3] })
      .map((v) => (v.volumeNumber === 2 || v.volumeNumber === 3 ? { ...v, owned: false } : v));
    seriesDetailReturns(seriesDetail({ ownedCount: 5, readCount: 3, heldCount: 3, volumes }));
    renderSeries();

    expect(await screen.findByText('5 / 5 tomes')).toBeInTheDocument();
    expect(screen.getByText('3 possédés · 3 lus')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Non possédés (2)', pressed: false }));
    expect(screen.getByRole('button', { name: 'Non possédés (2)', pressed: true })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Tome 2 —/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Tome 3 —/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Tome 1 —/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Tome 4 —/ })).not.toBeInTheDocument();
  });

  test('keeps the header as it was when every volume of the run is on hand', async () => {
    seriesDetailReturns(seriesDetail({ heldCount: 3 }));
    renderSeries();

    expect(await screen.findByText('1 lu')).toBeInTheDocument();
    expect(screen.queryByText(/^\d+ possédés? ·/)).not.toBeInTheDocument();
  });

  /** #766: a covered volume printed its number twice, the badge over a ghost of it. */
  test('prints a covered volume\'s number once', async () => {
    const volumes = seriesVolumes({ total: 2, owned: [1, 2] })
      .map((v) => (v.volumeNumber === 1 ? { ...v, coverUrl: 'https://covers.test/1.jpg' } : v));
    seriesDetailReturns(seriesDetail({ totalVolumes: 2, ownedCount: 2, volumes }));
    renderSeries();

    await screen.findByRole('button', { name: /^Tome 1 —/ });
    expect(screen.getAllByText('T.1')).toHaveLength(1);
  });

  /**
   * #758: once the header scrolled away, « Sélectionner » floated over the middle of the grid,
   * covering volume cards. It rides the top bar with the back button instead, always in reach.
   */
  test('keeps « Sélectionner » in the top bar, beside the back button', async () => {
    seriesDetailReturns(SERIES);
    renderSeries();

    const select = await screen.findByRole('button', { name: 'Sélectionner' });
    const back = screen.getByRole('button', { name: 'Retour' });
    expect(select.closest('.sticky-back')).not.toBeNull();
    expect(select.closest('.sticky-back')).toBe(back.closest('.sticky-back'));
    expect(screen.getAllByRole('button', { name: 'Sélectionner' })).toHaveLength(1);
  });

  /** #765: « no review yet » answers 204 — an empty answer the screen reads as no review, not as a failure. */
  test('reads an empty review answer as no review, without a query failure', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    seriesDetailReturns(SERIES);
    renderSeries();

    expect((await screen.findAllByText('Vinland Saga')).length).toBeGreaterThan(0);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(errors.mock.calls.flat().join(' ')).not.toMatch(/undefined/);
    errors.mockRestore();
  });

  test('tells the four volume states apart', async () => {
    seriesDetailReturns(SERIES);
    renderSeries();

    const read = await screen.findByLabelText('Tome 1 — lu');
    const owned = screen.getByLabelText('Tome 2 — possédé');
    const missing = screen.getByLabelText('Tome 3 — manquant');
    // #810: past the reader's last volume is not « à paraître » — those volumes are mostly out.
    const upcoming = screen.getByLabelText('Tome 5 — pas encore possédé');

    // Each volume says where the reader stands in words, under its cover or its ghost:
    // four distinct words and four distinct styles — no channel carries the state alone.
    // #472: a volume held says both families — whether it is had, and whether it is read —
    // the way Detail does, instead of one word standing for either.
    expect(within(read).getByText('Possédé · Lu')).toBeInTheDocument();
    expect(within(owned).getByText('Possédé · À lire')).toBeInTheDocument();
    expect(within(missing).getByText('Manquant')).toBeInTheDocument();
    expect(within(upcoming).getByText('Pas encore possédé')).toBeInTheDocument();
    expect(screen.queryByText('À paraître')).not.toBeInTheDocument();
    const chips = [read, owned, missing, upcoming].map(
      (cell) => cell.querySelector('[class*="stateChip"]')?.className,
    );
    expect(new Set(chips).size).toBe(4);
    // An owned volume is drawn as its cover, a missing one as a ghost.
    expect(owned.querySelector('[class*="ghost"]')).toBeNull();
    expect(missing.querySelector('[class*="ghost"]')).not.toBeNull();

    // And the holes are named under the grid.
    expect(screen.getByText('Il te manque les tomes 3')).toBeInTheDocument();
  });

  test('adds a missing volume to the wishlist without a reload', async () => {
    seriesDetailReturns(SERIES);
    const posted: ManualBookDto[] = [];
    server.use(http.post('*/api/wishlist', async ({ request }) => {
      const body = (await request.json()) as { book: ManualBookDto };
      posted.push(body.book);
      return HttpResponse.json({ id: 'wish-1' }, { status: 201 });
    }));
    renderSeries();

    await userEvent.click(await screen.findByLabelText('Tome 3 — manquant'));
    await userEvent.click(screen.getByText('Ajouter aux souhaits'));

    // The wish carries the series and the volume, which is what attaches it to this run.
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0].seriesTitle).toBe('Vinland Saga');
    expect(posted[0].volumeNumber).toBe(3);
    expect(posted[0].kind).toBe('MANGA');

    // The screen says so on the volume itself, without being reloaded.
    expect(await screen.findByLabelText('Tome 3 — manquant · dans mes souhaits')).toBeInTheDocument();
  });

  test('adding a missing volume to the collection repaints it as owned', async () => {
    const series = servesMutableSeries();
    server.use(http.post('*/api/library', () => {
      series.set(seriesDetail({
        ownedCount: 4,
        volumes: seriesVolumes({ total: 5, owned: [1, 2, 3, 4], read: [1] }),
      }));
      return HttpResponse.json({ id: 'item-3' }, { status: 201 });
    }));
    renderSeries();

    await userEvent.click(await screen.findByLabelText('Tome 3 — manquant'));
    await userEvent.click(screen.getByText('Ajouter à ma bibliothèque'));

    // The series is re-read: the volume is owned and the run has no hole left.
    expect(await screen.findByLabelText('Tome 3 — possédé')).toBeInTheDocument();
    expect(screen.getByText('4 / 5 tomes')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(/Il te manque/)).not.toBeInTheDocument());
  });

  test('reports an add that the API refuses', async () => {
    seriesDetailReturns(SERIES);
    server.use(http.post('*/api/wishlist', () => new HttpResponse(null, { status: 500 })));
    renderSeries();

    await userEvent.click(await screen.findByLabelText('Tome 3 — manquant'));
    await userEvent.click(screen.getByText('Ajouter aux souhaits'));

    expect(await screen.findByText('Ajout impossible pour le moment.')).toBeInTheDocument();
  });

  test('following the series flips the button', async () => {
    const series = servesMutableSeries();
    server.use(http.put('*/api/series/:id/follow', () => {
      series.set(seriesDetail({ followed: true }));
      return new HttpResponse(null, { status: 204 });
    }));
    renderSeries();

    await userEvent.click(await screen.findByText('Suivre cette série'));

    expect(await screen.findByText('✓ Série suivie')).toBeInTheDocument();
  });

  test('opens the volume already in the collection', async () => {
    seriesDetailReturns(SERIES);
    render(
      <TestProviders route="/series/series-1">
        <Routes>
          <Route path="/series/:id" element={<SeriesPage />} />
          <Route path="/detail/:id" element={<p>écran du tome</p>} />
        </Routes>
      </TestProviders>,
    );

    // An owned volume carries its library item, so it is a way into its own screen.
    await userEvent.click(await screen.findByLabelText('Tome 2 — possédé'));

    expect(await screen.findByText('écran du tome')).toBeInTheDocument();
  });

  test('states a series whose volumes are unknown', async () => {
    seriesDetailReturns(seriesDetail({
      totalVolumes: undefined,
      ownedCount: 0,
      readCount: 0,
      followed: true,
      volumes: [],
    }));
    renderSeries();

    expect(await screen.findByText('Aucun tome connu pour cette série.')).toBeInTheDocument();
    expect(screen.getByText('0 tome')).toBeInTheDocument();
  });

  /** 404 is also the answer for a series the user neither owns nor follows. */
  test('signals a series that cannot be found', async () => {
    seriesDetailReturns(SERIES);
    renderSeries('inconnue');

    expect(await screen.findByText('Série introuvable.')).toBeInTheDocument();
  });

  test('offers a retry when the series cannot be loaded', async () => {
    let attempts = 0;
    server.use(http.get('*/api/series/:id', () => {
      attempts += 1;
      return attempts === 1 ? new HttpResponse(null, { status: 500 }) : HttpResponse.json(SERIES);
    }));
    renderSeries();

    await userEvent.click(await screen.findByText('Réessayer'));

    expect(await screen.findByRole('heading', { name: 'Vinland Saga' })).toBeInTheDocument();
  });

  test('prompts for sign-in when there is no session', async () => {
    setAuthenticated(false);
    renderSeries();

    expect(await screen.findByText(/Connecte-toi pour voir cette série/)).toBeInTheDocument();
  });

  // ── Rating and private review of the series (#190) ──────────────────────────

  test('leaves a rating on the series', async () => {
    seriesDetailReturns(SERIES);
    const review = servesMutableReview();
    renderSeries();

    await userEvent.click(await screen.findByLabelText('Noter 4 sur 5'));

    // The fourth star now offers to take the rating back: it is the one in force.
    expect(await screen.findByLabelText('Retirer ma note')).toBeInTheDocument();
    expect(review.current()?.rating).toBe(4);
  });

  test('saves the review text once the series has been rated', async () => {
    seriesDetailReturns(SERIES);
    const review = servesMutableReview();
    renderSeries();

    // A rating has to exist first: the row is created by rating, not by the text alone.
    await userEvent.click(await screen.findByLabelText('Noter 5 sur 5'));
    await screen.findByLabelText('Retirer ma note');

    await userEvent.type(
      await screen.findByLabelText('Mon avis sur la série'),
      'Le meilleur seinen que j’aie lu.',
    );
    await userEvent.tab();

    await waitFor(() =>
      expect(review.current()?.review).toBe('Le meilleur seinen que j’aie lu.'));
  });

  /** Clicking the star already in force removes the whole review, not just the number. */
  test('clearing the rating removes the review entirely', async () => {
    seriesDetailReturns(SERIES);
    const review = servesMutableReview();
    renderSeries();

    await userEvent.click(await screen.findByLabelText('Noter 3 sur 5'));
    await userEvent.click(await screen.findByLabelText('Retirer ma note'));

    await waitFor(() => expect(review.current()).toBeNull());
    expect(await screen.findByLabelText('Noter 3 sur 5')).toBeInTheDocument();
  });

  test('a series already reviewed shows the rating and the text back', async () => {
    seriesDetailReturns(SERIES);
    seriesReviewReturns(SERIES.id!, {
      id: 'review-1',
      seriesId: SERIES.id,
      rating: 5,
      review: 'Un classique.',
    });
    renderSeries();

    expect(await screen.findByLabelText('Retirer ma note')).toBeInTheDocument();
    expect(await screen.findByDisplayValue('Un classique.')).toBeInTheDocument();
  });

  /** The user is told, on the screen itself, that none of this is shared — same wording
   *  as the per-title review on Detail, and never the same data. */
  test('states that the series rating and review stay private', async () => {
    seriesDetailReturns(SERIES);
    renderSeries();

    expect(await screen.findByText(/strictement privés/)).toBeInTheDocument();
  });

  /** #451: the whole run is filed under one category, for a library split by category. */
  test('files every volume of the series under the category picked', async () => {
    seriesDetailReturns(SERIES);
    const sent: unknown[] = [];
    server.use(http.get('*/api/series/:id/reviews', () => HttpResponse.json({ count: 0, reviews: [] })));
    server.use(http.put('*/api/series/:id/rank', async ({ request }) => {
      sent.push(await request.json());
      return new HttpResponse(null, { status: 204 });
    }));
    renderSeries();

    const section = await screen.findByRole('region', { name: 'Catégorie de la série' });
    await userEvent.click(await within(section).findByRole('button', { name: 'Or' }));
    await waitFor(() => expect(sent).toEqual([{ categoryId: 'cat-or' }]));
  });

  /** #472: a volume read without being held says so, rather than passing for an owned one. */
  test('says when a volume is read but not held', async () => {
    seriesDetailReturns(seriesDetail({
      volumes: [{ volumeNumber: 1, owned: false, read: true, libraryItemId: 'item-1', title: 'Vinland Saga Tome 1' }],
    }));
    renderSeries();

    const cell = await screen.findByLabelText(/^Tome 1/);
    expect(within(cell).getByText('Non possédé · Lu')).toBeInTheDocument();
  });

});

/** #614: the run's own upcoming volumes, and the French dates an admin enters by hand. */
describe('SeriesPage — upcoming releases', () => {
  beforeEach(() => {
    resetAuth();
    setAuthenticated(true);
    seriesDetailReturns(SERIES);
  });

  function releasesOfThisRun(list: ReturnType<typeof upcomingRelease>[]) {
    const asked: string[] = [];
    server.use(
      http.get('*/api/releases/upcoming', ({ request }) => {
        asked.push(new URL(request.url).searchParams.get('seriesId') ?? '');
        return HttpResponse.json(list);
      }),
    );
    return asked;
  }

  test('lists the volumes announced for this run', async () => {
    const asked = releasesOfThisRun([upcomingRelease({ seriesId: SERIES.id, volumeNumber: 6 })]);
    renderSeries(SERIES.id);

    const section = await screen.findByRole('region', { name: 'Prochaines sorties' });
    expect(within(section).getByText('Tome 6')).toBeInTheDocument();
    expect(within(section).getByText(/1 septembre 2026/)).toBeInTheDocument();
    expect(asked).toContain(SERIES.id);
  });

  test('shows no section when nothing is announced, for a reader', async () => {
    releasesOfThisRun([]);
    renderSeries(SERIES.id);

    await screen.findByRole('heading', { name: SERIES.title });
    expect(screen.queryByRole('region', { name: 'Prochaines sorties' })).not.toBeInTheDocument();
  });

  test('lets an admin enter a French date, then shows it', async () => {
    server.use(http.get('*/api/me', () => HttpResponse.json({ id: 'alice', admin: true, locale: 'fr' })));
    let list: ReturnType<typeof upcomingRelease>[] = [];
    server.use(http.get('*/api/releases/upcoming', () => HttpResponse.json(list)));
    const posted: unknown[] = [];
    server.use(
      http.post('*/api/admin/releases', async ({ request }) => {
        const body = await request.json();
        posted.push(body);
        list = [upcomingRelease({ seriesId: SERIES.id, volumeNumber: 6, releaseDate: '2026-12-10' })];
        return HttpResponse.json(list[0], { status: 201 });
      }),
    );
    renderSeries(SERIES.id);

    const form = await screen.findByRole('form', { name: 'Annoncer une sortie en France' });
    await userEvent.type(within(form).getByLabelText('Tome'), '6');
    await userEvent.type(within(form).getByLabelText('Date de sortie'), '2026-12-10');
    await userEvent.type(within(form).getByLabelText('Éditeur'), 'Kana');
    await userEvent.click(within(form).getByRole('button', { name: 'Annoncer' }));

    await waitFor(() =>
      expect(posted).toEqual([{ seriesId: SERIES.id, volumeNumber: 6, releaseDate: '2026-12-10', publisher: 'Kana' }]),
    );
    expect(await screen.findByText(/10 décembre 2026/)).toBeInTheDocument();
  });

  test('keeps the form away from a reader who is not an admin', async () => {
    releasesOfThisRun([upcomingRelease({ seriesId: SERIES.id })]);
    renderSeries(SERIES.id);

    await screen.findByRole('region', { name: 'Prochaines sorties' });
    expect(screen.queryByRole('form', { name: 'Annoncer une sortie en France' })).not.toBeInTheDocument();
  });
});

/** #379: the heatmap sits over the volume grid, keyed on each volume's work. */
describe('SeriesPage volume heatmap', () => {
  beforeEach(() => {
    resetAuth();
    setAuthenticated(true);
  });

  test('maps the readers’ ratings onto the run', async () => {
    const volumes = seriesVolumes({ total: 3, owned: [1, 2, 3] }).map((v) => ({ ...v, workId: `work-${v.volumeNumber}` }));
    seriesDetailReturns(seriesDetail({ volumes, totalVolumes: 3 }));
    server.use(http.get('*/api/series/:id/volume-ratings', () =>
      HttpResponse.json([{ workId: 'work-2', average: 3, count: 4 }])));
    renderSeries();

    const heatmap = await screen.findByRole('list', { name: 'Notes des lecteurs par tome' });
    expect(within(heatmap).getAllByRole('listitem')[1]).toHaveTextContent('Tome 2 : 3 sur 5, 4 notes');
    expect(within(heatmap).getAllByRole('listitem')[0]).toHaveTextContent('Tome 1 : pas encore noté');
  });
});

