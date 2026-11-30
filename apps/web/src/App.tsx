import { lazy, Suspense } from 'react';
import { Routes, Route, Navigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { AppShell } from './app/AppShell';
import { Toaster } from './shared/ui/Toaster';
import { ErrorBoundary } from './shared/ui/ErrorBoundary';
import { ErrorState, Loading } from './shared/ui/states';
import { useApiAuth } from './shared/api';
import { sessionSeen } from './shared/authToken';
import { HomePage } from './features/home/HomePage';

// Home is imported eagerly: it is the landing route and the `*` fallback, so making it
// lazy would only add a round trip to the critical path. The other screens are code
// split — the first load stops paying for eight screens nobody is looking at, and the
// service worker precaches their chunks right after, so a later navigation is offline
// and instant anyway. The Suspense boundary lives in AppShell, which keeps the bottom
// bar painted while a screen loads.
const SettingsPage = lazy(() =>
  import('./features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
const CategoriesPage = lazy(() =>
  import('./features/categories/CategoriesPage').then((m) => ({ default: m.CategoriesPage })),
);
const CollectionPage = lazy(() =>
  import('./features/collection/CollectionPage').then((m) => ({ default: m.CollectionPage })),
);
const DetailPage = lazy(() =>
  import('./features/detail/DetailPage').then((m) => ({ default: m.DetailPage })),
);
const DiscoverPage = lazy(() =>
  import('./features/discover/DiscoverPage').then((m) => ({ default: m.DiscoverPage })),
);
const CatalogDetailPage = lazy(() =>
  import('./features/catalog/CatalogDetailPage').then((m) => ({ default: m.CatalogDetailPage })),
);
const SeriesPage = lazy(() =>
  import('./features/series/SeriesPage').then((m) => ({ default: m.SeriesPage })),
);
const AuthorPage = lazy(() =>
  import('./features/author/AuthorPage').then((m) => ({ default: m.AuthorPage })),
);
const ToReadPage = lazy(() =>
  import('./features/toread/ToReadPage').then((m) => ({ default: m.ToReadPage })),
);
const WishlistPage = lazy(() =>
  import('./features/wishlist/WishlistPage').then((m) => ({ default: m.WishlistPage })),
);
const PeoplePage = lazy(() =>
  import('./features/people/PeoplePage').then((m) => ({ default: m.PeoplePage })),
);
const ProfilePage = lazy(() =>
  import('./features/profile/ProfilePage').then((m) => ({ default: m.ProfilePage })),
);
const NotificationsPage = lazy(() =>
  import('./features/notifications/NotificationsPage').then((m) => ({ default: m.NotificationsPage })),
);
const EventPage = lazy(() =>
  import('./features/notifications/EventPage').then((m) => ({ default: m.EventPage })),
);
const ScanPage = lazy(() =>
  import('./features/scan/ScanPage').then((m) => ({ default: m.ScanPage })),
);
const ReadingSheetPage = lazy(() =>
  import('./features/sheet/ReadingSheetPage').then((m) => ({ default: m.ReadingSheetPage })),
);
const BlankSheetPage = lazy(() =>
  import('./features/sheet/ReadingSheetPage').then((m) => ({ default: m.BlankSheetPage })),
);
const ReadingListPage = lazy(() =>
  import('./features/sheet/ReadingListPage').then((m) => ({ default: m.ReadingListPage })),
);
const BlankReadingListPage = lazy(() =>
  import('./features/sheet/ReadingListPage').then((m) => ({ default: m.BlankReadingListPage })),
);
const ReadingSheetsPage = lazy(() =>
  import('./features/sheet/ReadingSheetPage').then((m) => ({ default: m.ReadingSheetsPage })),
);
const AchievementsPage = lazy(() =>
  import('./features/achievements/AchievementsPage').then((m) => ({ default: m.AchievementsPage })),
);
const AdminPage = lazy(() =>
  import('./features/admin/AdminPage').then((m) => ({ default: m.AdminPage })),
);
const StatsPage = lazy(() =>
  import('./features/stats/StatsPage').then((m) => ({ default: m.StatsPage })),
);
// The landing page is split like the rest, and for a stronger reason: it is the one
// screen a reader sees exactly once. Bundling it eagerly would put a marketing page in
// the payload every returning visitor waits on, which is the opposite of the point.
const LandingPage = lazy(() =>
  import('./features/landing/LandingPage').then((m) => ({ default: m.LandingPage })),
);

// The legal documents (#74): public, read rarely, and long.
const LegalPage = lazy(() =>
  import('./features/legal/LegalPage').then((m) => ({ default: m.LegalPage })),
);

/**
 * What `/` is, which depends on who is asking.
 *
 * A reader with a library gets their dashboard; a stranger gets the landing page, because
 * the front door used to open onto a sign-in gate and nothing else (#80). The redirect
 * waits for the session to be resolved: until then nothing is known — not even whether
 * there is one — and jumping early would flash a marketing page at someone who is signed
 * in. During that moment Home renders, and its own `LoginGate` shows the opening screen.
 *
 * Only the root does this. Every other route keeps its gate, so a shared link to a title
 * still prompts in place and lands on that title after sign-in rather than on a pitch.
 */
function RootRoute() {
  const { authed, loading } = useApiAuth();
  // Only a stranger: a reader whose session ended stays on Home's sign-in prompt (#494).
  if (!loading && !authed && !sessionSeen()) return <Navigate to="/welcome" replace />;
  return <HomePage />;
}

function App() {
  const { t } = useTranslation();

  // The boundary sits above the routes: a render exception in any screen then shows a
  // message and a reload button rather than blanking the whole page.
  return (
    <ErrorBoundary
      fallback={
        <ErrorState
          title={t('errors.boundary.title')}
          message={t('errors.boundary.message')}
          retryLabel={t('errors.boundary.reload')}
          onRetry={() => window.location.reload()}
        />
      }
    >
      <Routes>
        {/* Outside the shell: no bottom bar, no phone card — a public page is not a
            screen of the application, and it carries its own layout. Its Suspense
            boundary lives here for the same reason, AppShell's being out of reach. */}
        <Route
          path="welcome"
          element={
            <Suspense fallback={<Loading />}>
              <LandingPage />
            </Suspense>
          }
        />
        {/* The terms, the privacy policy and the legal notice (#74): readable without an
            account, and out of the shell so the acceptance request it shows never covers them. */}
        <Route
          path="legal/:doc"
          element={
            <Suspense fallback={<Loading />}>
              <LegalPage />
            </Suspense>
          }
        />
        {/* The printable reading sheet (#412): a page of paper, without the app's navigation. */}
        <Route
          path="detail/:id/fiche"
          element={
            <Suspense fallback={<Loading />}>
              <ReadingSheetPage />
            </Suspense>
          }
        />
        {/* A blank sheet to fill in by hand (#550), and the sheets of a selection (#551). */}
        <Route
          path="sheet/blank"
          element={
            <Suspense fallback={<Loading />}>
              <BlankSheetPage />
            </Suspense>
          }
        />
        {/* The year's reading list, and a blank one to fill in by hand (#661). */}
        <Route
          path="sheet/list"
          element={
            <Suspense fallback={<Loading />}>
              <ReadingListPage />
            </Suspense>
          }
        />
        <Route
          path="sheet/list/blank"
          element={
            <Suspense fallback={<Loading />}>
              <BlankReadingListPage />
            </Suspense>
          }
        />
        <Route
          path="sheets"
          element={
            <Suspense fallback={<Loading />}>
              <ReadingSheetsPage />
            </Suspense>
          }
        />
        <Route element={<AppShell />}>
          <Route index element={<RootRoute />} />
          <Route path="collection" element={<CollectionPage />} />
          <Route path="categories" element={<CategoriesPage />} />
          <Route path="discover" element={<DiscoverPage />} />
          {/* The catalog fiche of an unowned title, opened from a search result with the
              result carried in navigation state — a page to read before owning. */}
          <Route path="catalog/:provider/:ref" element={<CatalogDetailPage />} />
          <Route path="to-read" element={<ToReadPage />} />
          <Route path="wishlist" element={<WishlistPage />} />
          <Route path="stats" element={<StatsPage />} />
          <Route path="achievements" element={<AchievementsPage />} />
          <Route path="scan" element={<ScanPage />} />
          <Route path="people" element={<PeoplePage />} />
          <Route path="people/:id" element={<ProfilePage />} />
          <Route path="notifications" element={<NotificationsPage />} />
          <Route path="feed/:eventId" element={<EventPage />} />
          <Route path="detail/:id" element={<DetailPage />} />
          <Route path="series/:id" element={<SeriesPage />} />
          <Route path="authors/:id" element={<AuthorPage />} />
          <Route path="settings/:category?" element={<SettingsPage />} />
          <Route path="admin" element={<AdminPage />} />
          <Route path="*" element={<HomePage />} />
        </Route>
      </Routes>
      {/* The outcome of every action (#413), above whichever screen is showing. */}
      <Toaster />
    </ErrorBoundary>
  );
}

export default App;
