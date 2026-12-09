import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { renderWithProviders } from '../../test/utils';
import { BUILTIN_CATEGORIES, customCategory } from '../../test/fixtures';
import { http, HttpResponse, server } from '../../test/server';
import { resetAuth, setAuthenticated } from '../../test/oidcMock';
import type { CategoryDto } from '../../api/generated/librarius';

vi.mock('react-oidc-context', () => import('../../test/oidcMock'));

const { CategoriesPage } = await import('./CategoriesPage');

/** Serves `/api/categories` from a list the mutations below actually modify. */
function categoriesReturn(list: CategoryDto[]) {
  const state = [...list];
  server.use(http.get('*/api/categories', () => HttpResponse.json(state)));
  return state;
}

describe('CategoriesPage', () => {
  beforeEach(resetAuth);

  test('lists the built-ins and the user categories, flagging the built-ins', async () => {
    categoriesReturn([...BUILTIN_CATEGORIES, customCategory()]);
    renderWithProviders(<CategoriesPage />);

    expect(await screen.findByText('Doré')).toBeInTheDocument();
    expect(screen.getByText('Or')).toBeInTheDocument();
    // Four built-ins since the abandoned status shipped: the three metals and the shelf
    // a title given up on is filed under.
    expect(screen.getByText('Abandon')).toBeInTheDocument();
    expect(screen.getAllByText('Intégrée')).toHaveLength(BUILTIN_CATEGORIES.length);
  });

  /** A built-in is shared by every account: nothing on its row offers to touch it. */
  test('offers no action on a built-in', async () => {
    categoriesReturn([...BUILTIN_CATEGORIES, customCategory()]);
    renderWithProviders(<CategoriesPage />);

    await screen.findByText('Doré');
    expect(screen.queryByLabelText('Renommer Or')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Supprimer Or')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Renommer Doré')).toBeInTheDocument();
  });

  test('creates a category and shows it in the list', async () => {
    const state = categoriesReturn([...BUILTIN_CATEGORIES]);
    let sent: unknown = null;
    server.use(http.post('*/api/categories', async ({ request }) => {
      sent = await request.json();
      const created = customCategory({ id: 'cat-new', code: 'a-relire', label: 'À relire' });
      state.push(created);
      return HttpResponse.json(created);
    }));
    renderWithProviders(<CategoriesPage />);

    await screen.findByText('Or');
    await userEvent.type(screen.getByLabelText('Nom de la catégorie'), 'À relire');
    await userEvent.click(screen.getByText('Créer'));

    // #599: a colour goes with it — the first of the palette unless another is picked.
    await waitFor(() => expect(sent).toEqual({ label: 'À relire', color: '#5f6c57' }));
    expect(await screen.findByText('À relire')).toBeInTheDocument();
  });

  /** #599: the colour of a new category is picked from the palette. */
  test('creates a category in the colour picked', async () => {
    const state = categoriesReturn([...BUILTIN_CATEGORIES]);
    let sent: unknown = null;
    server.use(http.post('*/api/categories', async ({ request }) => {
      sent = await request.json();
      const created = customCategory({ id: 'cat-new', code: 'bleu', label: 'Bleu', color: '#2f6f8f' });
      state.push(created);
      return HttpResponse.json(created);
    }));
    renderWithProviders(<CategoriesPage />);

    await screen.findByText('Or');
    const palette = screen.getByRole('radiogroup', { name: 'Couleur de la nouvelle catégorie' });
    await userEvent.click(within(palette).getByRole('radio', { name: 'Bleu canard' }));
    expect(within(palette).getByRole('radio', { name: 'Bleu canard' })).toHaveAttribute('aria-checked', 'true');
    await userEvent.type(screen.getByLabelText('Nom de la catégorie'), 'Bleu');
    await userEvent.click(screen.getByText('Créer'));

    await waitFor(() => expect(sent).toEqual({ label: 'Bleu', color: '#2f6f8f' }));
  });

  /** #657: past the palette, any colour the reader picks. */
  test('creates a category in a colour of its own', async () => {
    const state = categoriesReturn([...BUILTIN_CATEGORIES]);
    let sent: unknown = null;
    server.use(http.post('*/api/categories', async ({ request }) => {
      sent = await request.json();
      const created = customCategory({ id: 'cat-new', code: 'soleil', label: 'Soleil', color: '#f4d35e' });
      state.push(created);
      return HttpResponse.json(created);
    }));
    renderWithProviders(<CategoriesPage />);

    await screen.findByText('Or');
    await userEvent.type(screen.getByLabelText('Nom de la catégorie'), 'Soleil');
    const custom = screen.getByLabelText('Couleur de la nouvelle catégorie : couleur personnalisée');
    fireEvent.input(custom, { target: { value: '#f4d35e' } });
    // The palette lets go of its pick: one colour is chosen, and it is this one.
    const palette = screen.getByRole('radiogroup', { name: 'Couleur de la nouvelle catégorie' });
    expect(within(palette).queryByRole('radio', { checked: true })).not.toBeInTheDocument();
    await userEvent.click(screen.getByText('Créer'));

    await waitFor(() => expect(sent).toEqual({ label: 'Soleil', color: '#f4d35e' }));
  });

  test('reopens a custom colour as the one picked', async () => {
    categoriesReturn([...BUILTIN_CATEGORIES, customCategory({ color: '#f4d35e' })]);
    renderWithProviders(<CategoriesPage />);

    await userEvent.click(await screen.findByLabelText('Renommer Doré'));
    const custom = screen.getByLabelText<HTMLInputElement>('Couleur : couleur personnalisée');
    expect(custom.value).toBe('#f4d35e');
    const palette = screen.getByRole('radiogroup', { name: 'Couleur' });
    expect(within(palette).queryByRole('radio', { checked: true })).not.toBeInTheDocument();
  });

  test('a name already taken is reported instead of being swallowed', async () => {
    categoriesReturn([...BUILTIN_CATEGORIES, customCategory()]);
    server.use(http.post('*/api/categories', () => new HttpResponse(null, { status: 409 })));
    renderWithProviders(<CategoriesPage />);

    await screen.findByText('Doré');
    await userEvent.type(screen.getByLabelText('Nom de la catégorie'), 'Doré');
    await userEvent.click(screen.getByText('Créer'));

    expect(await screen.findByText('Tu as déjà une catégorie de ce nom.')).toBeInTheDocument();
  });

  /** #776: the name column holds 64 characters; both fields stop there. */
  test('caps a category name at 64 characters, on creation and on rename', async () => {
    categoriesReturn([...BUILTIN_CATEGORIES, customCategory()]);
    renderWithProviders(<CategoriesPage />);

    const create = await screen.findByLabelText('Nom de la catégorie');
    expect(create).toHaveAttribute('maxLength', '64');
    await userEvent.click(screen.getByLabelText('Renommer Doré'));
    expect(screen.getByLabelText('Nouveau nom')).toHaveAttribute('maxLength', '64');
  });

  test('renames a category', async () => {
    const state = categoriesReturn([...BUILTIN_CATEGORIES, customCategory()]);
    let sent: unknown = null;
    server.use(http.put('*/api/categories/:id', async ({ request }) => {
      sent = await request.json();
      state[state.length - 1] = customCategory({ code: 'a-relire', label: 'À relire' });
      return HttpResponse.json(state[state.length - 1]);
    }));
    renderWithProviders(<CategoriesPage />);

    await userEvent.click(await screen.findByLabelText('Renommer Doré'));
    const field = screen.getByLabelText('Nouveau nom');
    await userEvent.clear(field);
    await userEvent.type(field, 'À relire');
    await userEvent.click(screen.getByText('Enregistrer'));

    // The colour it had goes back unchanged.
    await waitFor(() => expect(sent).toEqual({ label: 'À relire', color: '#9a8fa6' }));
    expect(await screen.findByText('À relire')).toBeInTheDocument();
  });

  /** #599: the colour of a category of one's own changes in the same editor as its name. */
  test('changes the colour of a category', async () => {
    const state = categoriesReturn([...BUILTIN_CATEGORIES, customCategory()]);
    let sent: unknown = null;
    server.use(http.put('*/api/categories/:id', async ({ request }) => {
      sent = await request.json();
      state[state.length - 1] = customCategory({ color: '#b04a5a' });
      return HttpResponse.json(state[state.length - 1]);
    }));
    renderWithProviders(<CategoriesPage />);

    await userEvent.click(await screen.findByLabelText('Renommer Doré'));
    await userEvent.click(within(screen.getByRole('radiogroup', { name: 'Couleur' })).getByRole('radio', { name: 'Framboise' }));
    await userEvent.click(screen.getByText('Enregistrer'));

    await waitFor(() => expect(sent).toEqual({ label: 'Doré', color: '#b04a5a' }));
  });

  test('cancelling a rename leaves the name alone', async () => {
    categoriesReturn([...BUILTIN_CATEGORIES, customCategory()]);
    renderWithProviders(<CategoriesPage />);

    await userEvent.click(await screen.findByLabelText('Renommer Doré'));
    await userEvent.type(screen.getByLabelText('Nouveau nom'), ' modifié');
    await userEvent.click(screen.getByText('Annuler'));

    expect(screen.getByText('Doré')).toBeInTheDocument();
  });

  /**
   * The deletion is the decision this feature turns on, so the screen says what it costs
   * before doing it: the titles stay, they only lose the rank.
   */
  test('deleting asks for a confirmation and says the titles are kept', async () => {
    const state = categoriesReturn([...BUILTIN_CATEGORIES, customCategory()]);
    let deleted: string | null = null;
    server.use(http.delete('*/api/categories/:id', ({ params }) => {
      deleted = String(params.id);
      state.pop();
      return new HttpResponse(null, { status: 204 });
    }));
    renderWithProviders(<CategoriesPage />);

    await userEvent.click(await screen.findByLabelText('Supprimer Doré'));

    expect(screen.getByText(/restent dans ta bibliothèque/)).toBeInTheDocument();
    expect(deleted).toBeNull();

    await userEvent.click(screen.getByText('Oui, supprimer'));

    await waitFor(() => expect(deleted).toBe('cat-dore'));
    await waitFor(() => expect(screen.queryByText('Doré')).not.toBeInTheDocument());
  });

  test('cancelling the confirmation keeps the category', async () => {
    categoriesReturn([...BUILTIN_CATEGORIES, customCategory()]);
    renderWithProviders(<CategoriesPage />);

    await userEvent.click(await screen.findByLabelText('Supprimer Doré'));
    await userEvent.click(screen.getByText('Annuler'));

    expect(screen.getByText('Doré')).toBeInTheDocument();
    expect(screen.queryByText(/restent dans ta bibliothèque/)).not.toBeInTheDocument();
  });

  test('invites the user to create one when they have none of their own', async () => {
    categoriesReturn([...BUILTIN_CATEGORIES]);
    renderWithProviders(<CategoriesPage />);

    expect(await screen.findByText(/pas encore créé de catégorie/)).toBeInTheDocument();
  });

  test('offers a retry when the categories cannot be loaded', async () => {
    let attempts = 0;
    server.use(http.get('*/api/categories', () => {
      attempts += 1;
      return attempts === 1
        ? new HttpResponse(null, { status: 500 })
        : HttpResponse.json([...BUILTIN_CATEGORIES, customCategory()]);
    }));
    renderWithProviders(<CategoriesPage />);

    await userEvent.click(await screen.findByText('Réessayer'));

    expect(await screen.findByText('Doré')).toBeInTheDocument();
  });

  test('prompts for sign-in when there is no session', async () => {
    setAuthenticated(false);
    renderWithProviders(<CategoriesPage />);

    expect(await screen.findByText(/Connecte-toi pour gérer tes catégories/)).toBeInTheDocument();
  });
});
