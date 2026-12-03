import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { renderWithProviders } from '../../test/utils';
import { http, HttpResponse, server } from '../../test/server';
import { resetAuth, setAuthenticated } from '../../test/oidcMock';
import { Toaster } from '../../shared/ui/Toaster';
import { resetToasts } from '../../shared/ui/toast';

vi.mock('react-oidc-context', () => import('../../test/oidcMock'));

const { CommentsNotifySection } = await import('./CommentsNotifySection');

const ME = {
  id: 'alice',
  displayName: 'Alice',
  locale: 'fr',
  timeZone: 'Europe/Paris',
  country: 'FR',
  publicAccount: true,
  notifyComments: true,
};

function render() {
  return renderWithProviders(
    <>
      <CommentsNotifySection />
      <Toaster />
    </>,
  );
}

/** #706: the #211 choice, moved out of the profile form into the Notifications category. */
describe('CommentsNotifySection', () => {
  beforeEach(() => {
    resetAuth();
    setAuthenticated(true);
    resetToasts();
  });

  test('saves the choice on change, keeping the rest of the profile as it is', async () => {
    let stored = { ...ME };
    const saved: unknown[] = [];
    server.use(
      http.get('*/api/me', () => HttpResponse.json(stored)),
      http.patch('*/api/me', async ({ request }) => {
        const body = (await request.json()) as object;
        saved.push(body);
        stored = { ...stored, ...body };
        return HttpResponse.json(stored);
      }),
    );
    render();

    const box = await screen.findByRole('checkbox', { name: 'Me notifier des commentaires sur mes activités' });
    await waitFor(() => expect(box).toBeChecked());
    await userEvent.click(box);

    // PATCH /api/me replaces the whole profile: everything else goes back unchanged.
    await waitFor(() =>
      expect(saved).toEqual([
        {
          displayName: 'Alice',
          locale: 'fr',
          timeZone: 'Europe/Paris',
          country: 'FR',
          publicAccount: true,
          notifyComments: false,
        },
      ]),
    );
    expect(await screen.findByText('Notifications enregistrées')).toBeInTheDocument();
    await waitFor(() => expect(box).not.toBeChecked());
  });

  test('keeps the stored choice and says so when the save fails', async () => {
    server.use(
      http.get('*/api/me', () => HttpResponse.json(ME)),
      http.patch('*/api/me', () => new HttpResponse(null, { status: 500 })),
    );
    render();

    const box = await screen.findByRole('checkbox', { name: 'Me notifier des commentaires sur mes activités' });
    await waitFor(() => expect(box).toBeChecked());
    await userEvent.click(box);

    expect(await screen.findByText("L'action n'a pas abouti. Réessaie dans un instant.")).toBeInTheDocument();
    expect(box).toBeChecked();
  });

  test('asks for a session instead of a toggle when there is none', () => {
    setAuthenticated(false);
    render();

    expect(screen.getByText('Connecte-toi pour régler tes notifications.')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });
});
