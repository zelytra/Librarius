import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import {
  BUILTIN_CATEGORIES,
  dashboardLayout,
  libraryPage,
  stats,
  timeline,
  wishlistBudget,
  wishlistPage,
} from './fixtures';
import type {
  AuthorDetailDto,
  AuthorSummaryDto,
  BookView,
  DashboardLayoutDto,
  LibraryItemDto,
  SeriesDetailDto,
  SeriesReviewDto,
  SeriesSummaryDto,
  UpcomingReleaseDto,
  WishlistItemDto,
} from '../api/generated/librarius';

/**
 * MSW server: intercepts API calls at the network level, without mocking the generated
 * client. Tests therefore assert on what the user sees, not on how the data is loaded —
 * they survive a change of HTTP client.
 *
 * The handlers below are the default responses (empty collection). A test that needs
 * something else overrides them with `server.use(...)`.
 */

const BASE = '*/api';

export const defaultHandlers = [
  http.get(`${BASE}/library`, () => HttpResponse.json(libraryPage([]))),
  // The bell asks on every signed-in screen (#516): nothing unread unless a test says otherwise.
  http.get(`${BASE}/notifications/unread`, () => HttpResponse.json({ count: 0 })),
  http.get(`${BASE}/library/:id`, () => new HttpResponse(null, { status: 404 })),
  // None of the search results is in the library by default (#757).
  http.post(`${BASE}/library/matches`, () => HttpResponse.json([])),
  http.get(`${BASE}/wishlist`, () => HttpResponse.json(wishlistPage([]))),
  http.get(`${BASE}/series`, () => HttpResponse.json([])),
  http.get(`${BASE}/series/:id`, () => new HttpResponse(null, { status: 404 })),
  http.put(`${BASE}/series/:id/follow`, () => new HttpResponse(null, { status: 204 })),
  http.delete(`${BASE}/series/:id/follow`, () => new HttpResponse(null, { status: 204 })),
  // No review by default: 204, what a series never rated answers (#190, #765).
  http.get(`${BASE}/series/:id/review`, () => new HttpResponse(null, { status: 204 })),
  http.put(`${BASE}/series/:id/review`, () => HttpResponse.json({ id: 'review-1', rating: 0 })),
  http.delete(`${BASE}/series/:id/review`, () => new HttpResponse(null, { status: 204 })),
  // Nobody rated any volume by default (#379).
  http.get(`${BASE}/series/:id/volume-ratings`, () => HttpResponse.json([])),
  // A blank `q` is what the name-resolving links on Detail fire with nothing to search yet;
  // `/api/authors` answers nothing rather than the whole table either way.
  http.get(`${BASE}/authors`, () => HttpResponse.json([])),
  http.get(`${BASE}/authors/:id`, () => new HttpResponse(null, { status: 404 })),
  http.put(`${BASE}/authors/:id/follow`, () => new HttpResponse(null, { status: 204 })),
  http.delete(`${BASE}/authors/:id/follow`, () => new HttpResponse(null, { status: 204 })),
  http.get(`${BASE}/categories`, () => HttpResponse.json(BUILTIN_CATEGORIES)),
  http.get(`${BASE}/stats`, () => HttpResponse.json(stats())),
  http.get(`${BASE}/stats/timeline`, () => HttpResponse.json(timeline())),
  // #287: a reader at level 1 with nothing unlocked, nothing to announce.
  http.get(`${BASE}/achievements`, () =>
    HttpResponse.json({ xp: 0, level: 1, levelXp: 0, nextLevelXp: 50, achievements: [], unseen: [] })),
  http.post(`${BASE}/achievements/seen`, () => new HttpResponse(null, { status: 204 })),
  // #419 and #421: everything read, and what the shelves are worth.
  http.get(`${BASE}/stats/breakdown`, () =>
    HttpResponse.json({ books: 0, byAuthor: [], byPublisher: [], byLanguage: [], byRank: [] })),
  http.get(`${BASE}/stats/value`, () =>
    HttpResponse.json({
      currency: 'EUR', library: 0, libraryOwned: 0, libraryPriced: 0,
      wishlist: 0, wishlistCount: 0, wishlistPriced: 0, byKind: [],
    })),
  http.get(`${BASE}/goals`, () => HttpResponse.json([])),
  http.get(`${BASE}/catalog/search`, () => HttpResponse.json([])),
  http.get(`${BASE}/catalog/upcoming`, () => HttpResponse.json([])),
  http.get(`${BASE}/releases/upcoming`, () => HttpResponse.json([])),
  http.get(`${BASE}/dashboard/layout`, () => HttpResponse.json(dashboardLayout())),
  http.get(`${BASE}/me`, () =>
    HttpResponse.json({ id: 'alice', displayName: 'alice', email: 'alice@test.fr', locale: 'fr' })),
  http.get(`${BASE}/me/blocked`, () => HttpResponse.json([])),
  http.get(`${BASE}/works/:id/friends`, () => HttpResponse.json([])),
  http.get(`${BASE}/views`, () => HttpResponse.json([])),
  http.get(`${BASE}/stats/readings`, () => HttpResponse.json([])),
  http.get(`${BASE}/stats/readings/months`, () => HttpResponse.json({ months: [], undated: 0 })),
  http.get(`${BASE}/works/:id/external`, () => HttpResponse.json([])),
  http.get(`${BASE}/authors/:id/external`, () => HttpResponse.json([])),

  http.post(`${BASE}/library`, () => HttpResponse.json({ id: 'nouveau' }, { status: 201 })),
  http.post(`${BASE}/wishlist`, () => HttpResponse.json({ id: 'nouveau' }, { status: 201 })),
  http.post(`${BASE}/categories`, () => HttpResponse.json({ id: 'cat', code: 'perso' })),
  http.put(`${BASE}/goals/:year`, async ({ params, request }) => {
    const body = (await request.json()) as { targetCount?: number; unit?: string };
    return HttpResponse.json({
      id: 'goal-1',
      year: Number(params.year),
      targetCount: body.targetCount,
      unit: body.unit ?? 'BOOKS',
    });
  }),
  http.put(`${BASE}/categories/:id`, () => HttpResponse.json({ id: 'cat', code: 'perso' })),
  http.delete(`${BASE}/categories/:id`, () => new HttpResponse(null, { status: 204 })),
  // Echoes back exactly what was sent — the normalising (filling in a section missing
  // from the body) is server-side behaviour, covered by the API test suite, not something
  // a front-end test needs a mock to reproduce.
  http.put(`${BASE}/dashboard/layout`, async ({ request }) =>
    HttpResponse.json(await request.json() as DashboardLayoutDto)),
  http.put(`${BASE}/library/:id/rank`, () => HttpResponse.json({ id: 'item-1' })),
  http.put(`${BASE}/library/:id/progress`, () => new HttpResponse(null, { status: 204 })),
  http.put(`${BASE}/library/:id/review`, () => HttpResponse.json({ id: 'item-1' })),
  http.put(`${BASE}/wishlist/:id`, () => HttpResponse.json({ id: 'wish-1' })),
  http.post(`${BASE}/wishlist/:id/acquire`, () =>
    HttpResponse.json({ id: 'item-1' }, { status: 201 })),
  http.delete(`${BASE}/library/:id`, () => new HttpResponse(null, { status: 204 })),
  http.delete(`${BASE}/wishlist/:id`, () => new HttpResponse(null, { status: 204 })),
];

export const server = setupServer(...defaultHandlers);

/** Makes a given path answer 500, to exercise the error states. */
export function failWith(path: string, status = 500) {
  server.use(http.get(`${BASE}${path}`, () => new HttpResponse(null, { status })));
}

/** Field a `sort` value orders on, matching the API. */
const SORT_FIELD: Record<string, 'title' | 'authors' | 'genres'> = {
  title: 'title',
  author: 'authors',
  genre: 'genres',
};

/** Free-text match, over the same three fields as the API. */
function matches(book: BookView | undefined, q: string): boolean {
  const needle = q.trim().toLowerCase();
  return [book?.title, book?.authors, book?.seriesTitle]
    .some((field) => (field ?? '').toLowerCase().includes(needle));
}

/**
 * Serves `/api/library` the way the API does: filter, sort, then slice, and answer with
 * the `{ items, page, size, total }` envelope. Tests keep asserting on what the screen
 * shows, and a screen that forgot to forward a filter now visibly returns too much.
 */
export function libraryReturns(items: LibraryItemDto[]) {
  server.use(http.get(`${BASE}/library`, ({ request }) => {
    const params = new URL(request.url).searchParams;
    let matching = items;

    const kind = params.get('kind');
    if (kind) matching = matching.filter((it) => it.book?.kind === kind);
    const status = params.get('status');
    if (status) matching = matching.filter((it) => it.status === status);
    const rank = params.get('rank');
    if (rank) matching = matching.filter((it) => it.rankCode === rank);
    const minRating = params.get('minRating');
    if (minRating) matching = matching.filter((it) => (it.rating ?? 0) >= Number(minRating));
    const q = params.get('q');
    if (q) matching = matching.filter((it) => matches(it.book, q));
    // The grouped shelf asks only for the one-shots: a volume of a series is drawn as its block.
    if (params.get('standalone') === 'true') matching = matching.filter((it) => !it.book?.seriesTitle);
    // #552: the pile stays out, unless another volume of its run has been read.
    if (params.get('hideToRead') === 'true') {
      const startedRuns = new Set(items.filter((it) => it.status === 'READ').map((it) => it.book?.seriesTitle));
      matching = matching.filter((it) =>
        it.status !== 'TO_READ' || (it.book?.seriesTitle != null && startedRuns.has(it.book.seriesTitle)));
    }

    const field = SORT_FIELD[params.get('sort') ?? 'added'];
    if (field) {
      matching = [...matching].sort((a, b) =>
        (a.book?.[field] ?? '').localeCompare(b.book?.[field] ?? '', 'fr'));
    }

    const page = Number(params.get('page') ?? 0);
    const size = Number(params.get('size') ?? 50);
    return HttpResponse.json({
      items: matching.slice(page * size, page * size + size),
      page,
      size,
      total: matching.length,
    });
  }));
}

/** Serves `/api/series`: the series the user owns a volume of or follows. */
export function seriesReturns(list: SeriesSummaryDto[]) {
  server.use(http.get(`${BASE}/series`, () => HttpResponse.json(list)));
}

/** Serves `/api/releases/upcoming`: the announcements still ahead of the caller. */
export function upcomingReleasesReturn(list: UpcomingReleaseDto[]) {
  server.use(http.get(`${BASE}/releases/upcoming`, () => HttpResponse.json(list)));
}

/**
 * Serves one series on `/api/series/{id}`; any other identifier answers 404 — the answer
 * a series the caller neither owns nor follows gets.
 */
export function seriesDetailReturns(detail: SeriesDetailDto) {
  server.use(http.get(`${BASE}/series/:id`, ({ params }) =>
    params.id === detail.id ? HttpResponse.json(detail) : new HttpResponse(null, { status: 404 })));
}

/**
 * Serves the caller's own review on `/api/series/{id}/review` (#190); any other identifier,
 * or a `null` review, answers 404 — the same answer an unreviewed series gets.
 */
export function seriesReviewReturns(seriesId: string, review: SeriesReviewDto | null) {
  server.use(http.get(`${BASE}/series/:id/review`, ({ params }) =>
    params.id === seriesId && review
      ? HttpResponse.json(review)
      : new HttpResponse(null, { status: 204 })));
}

/**
 * Serves `/api/authors` the way the API does: a case-insensitive substring match on the
 * name, with a blank `q` answering nothing at all.
 */
export function authorSearchReturns(list: AuthorSummaryDto[]) {
  server.use(http.get(`${BASE}/authors`, ({ request }) => {
    const q = (new URL(request.url).searchParams.get('q') ?? '').trim().toLowerCase();
    if (!q) return HttpResponse.json([]);
    return HttpResponse.json(list.filter((a) => (a.name ?? '').toLowerCase().includes(q)));
  }));
}

/**
 * Serves one author on `/api/authors/{id}`; any other identifier answers 404 — the answer
 * an unknown author gets. Unlike a series, a known id never 404s regardless of ownership.
 */
export function authorDetailReturns(detail: AuthorDetailDto) {
  server.use(http.get(`${BASE}/authors/:id`, ({ params }) =>
    params.id === detail.id ? HttpResponse.json(detail) : new HttpResponse(null, { status: 404 })));
}

/** Serves one item on `/api/library/{id}`; any other identifier answers 404. */
export function libraryItemReturns(item: LibraryItemDto) {
  server.use(http.get(`${BASE}/library/:id`, ({ params }) =>
    params.id === item.id ? HttpResponse.json(item) : new HttpResponse(null, { status: 404 })));
}

/** Same as {@link libraryReturns}, for the wishlist. */
export function wishlistReturns(items: WishlistItemDto[]) {
  server.use(http.get(`${BASE}/wishlist`, ({ request }) => {
    const params = new URL(request.url).searchParams;
    let matching = items;

    const kind = params.get('kind');
    if (kind) matching = matching.filter((it) => it.book?.kind === kind);
    const priority = params.get('priority');
    if (priority) matching = matching.filter((it) => it.priority === priority);

    const page = Number(params.get('page') ?? 0);
    const size = Number(params.get('size') ?? 50);
    return HttpResponse.json({
      items: matching.slice(page * size, page * size + size),
      page,
      size,
      total: matching.length,
      // Like `total`, the budget covers the filtered set and not the page.
      budget: wishlistBudget(matching),
    });
  }));
}

export { http, HttpResponse };
