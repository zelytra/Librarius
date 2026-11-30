import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import { TestProviders } from '../../test/utils';
import { libraryItem } from '../../test/fixtures';
import { http, HttpResponse, server } from '../../test/server';
import { Toaster } from '../ui/Toaster';
import { SERIES_KEY, type Selection } from './useSelection';

vi.mock('react-oidc-context', () => import('../../test/oidcMock'));

const { SelectionBar } = await import('./SelectionBar');

function selection(ids: string[]): Selection {
  return { active: true, selected: new Set(ids), start: vi.fn(), stop: vi.fn(), toggle: vi.fn() };
}

const ITEMS = [
  libraryItem({ id: 'a', book: { kind: 'BOOK', title: 'La Horde du Contrevent', editionId: 'ed-a' } }),
  libraryItem({ id: 'b', book: { kind: 'BOOK', title: 'La Zone du Dehors', editionId: 'ed-b' } }),
];

/** Serves the selected titles, and records every proposal posted. */
function serves(answer: (edition: string) => object | number = () => ({ status: 'APPLIED', appliedByTrust: true })) {
  const posted: Record<string, unknown>[] = [];
  server.use(
    http.get('*/api/library/:id', ({ params }) => {
      const item = ITEMS.find((it) => it.id === params.id);
      return item ? HttpResponse.json(item) : new HttpResponse(null, { status: 404 });
    }),
    http.post('*/api/catalog-edits', async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      posted.push(body);
      const result = answer(body.targetId as string);
      return typeof result === 'number'
        ? new HttpResponse(null, { status: result })
        : HttpResponse.json({ id: `edit-${body.targetId}`, ...result }, { status: 201 });
    }),
  );
  return posted;
}

async function openDialog(ids: string[]) {
  const picked = selection(ids);
  render(
    <TestProviders>
      <SelectionBar selection={picked} />
      <Toaster />
    </TestProviders>,
  );
  await userEvent.click(screen.getByRole('button', { name: 'Ranger dans une série' }));
  return { dialog: within(await screen.findByRole('dialog', { name: 'Ranger dans une série' })), picked };
}

/** #659: a run the catalog did not detect, founded from the selection. */
describe('SelectionBar — a series made by hand (#659)', () => {
  test('files every selected title in the series named, numbered in the order picked', async () => {
    const posted = serves();
    const { dialog, picked } = await openDialog(['b', 'a']);

    expect(await dialog.findByLabelText('Tome de « La Zone du Dehors »')).toHaveValue('1');
    expect(dialog.getByLabelText('Tome de « La Horde du Contrevent »')).toHaveValue('2');
    const send = dialog.getByRole('button', { name: 'Ranger 2 titres' });
    expect(send).toBeDisabled();

    await userEvent.type(dialog.getByLabelText('Nom de la série'), 'Damasio');
    await userEvent.click(send);

    await waitFor(() => expect(posted).toHaveLength(2));
    expect(posted).toEqual([
      { targetType: 'EDITION', targetId: 'ed-b', fields: { seriesTitle: 'Damasio', volumeNumber: '1' } },
      { targetType: 'EDITION', targetId: 'ed-a', fields: { seriesTitle: 'Damasio', volumeNumber: '2' } },
    ]);
    expect(await screen.findByText('2 titres rangés dans « Damasio ».')).toBeInTheDocument();
    expect(picked.stop).toHaveBeenCalled();
  });

  /** Found in the browser: sent at once, two titles both founded the series, and one failed. */
  test('sends the titles one after the other, so the first founds the series the next ones join', async () => {
    let inFlight = 0;
    let most = 0;
    const posted: string[] = [];
    server.use(
      http.get('*/api/library/:id', ({ params }) => HttpResponse.json(ITEMS.find((it) => it.id === params.id))),
      http.post('*/api/catalog-edits', async ({ request }) => {
        inFlight += 1;
        most = Math.max(most, inFlight);
        posted.push(((await request.json()) as { targetId: string }).targetId);
        await new Promise((resolve) => setTimeout(resolve, 20));
        inFlight -= 1;
        return HttpResponse.json({ id: 'e', status: 'APPLIED' }, { status: 201 });
      }),
    );
    const { dialog } = await openDialog(['a', 'b']);

    // A name of its own: the toasts of the tests before stay on screen.
    await userEvent.type(await dialog.findByLabelText('Nom de la série'), 'En file');
    await userEvent.click(dialog.getByRole('button', { name: 'Ranger 2 titres' }));

    expect(await screen.findByText('2 titres rangés dans « En file ».')).toBeInTheDocument();
    expect(posted).toEqual(['ed-a', 'ed-b']);
    expect(most).toBe(1);
  });

  test('a volume number can be changed or left blank', async () => {
    const posted = serves();
    const { dialog } = await openDialog(['a']);

    const volume = await dialog.findByLabelText('Tome de « La Horde du Contrevent »');
    await userEvent.clear(volume);
    await userEvent.type(dialog.getByLabelText('Nom de la série'), 'Seul');
    await userEvent.click(dialog.getByRole('button', { name: 'Ranger 1 titre' }));

    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0].fields).toEqual({ seriesTitle: 'Seul', volumeNumber: '' });
  });

  test('says the series waits for an admin when it is only proposed', async () => {
    serves(() => ({ status: 'PENDING', verification: 'NOT_RUN' }));
    const { dialog } = await openDialog(['a', 'b']);

    await userEvent.type(await dialog.findByLabelText('Nom de la série'), 'Damasio');
    await userEvent.click(dialog.getByRole('button', { name: 'Ranger 2 titres' }));

    expect(await screen.findByText('Proposition envoyée pour 2 titres : un administrateur va la relire.'))
      .toBeInTheDocument();
  });

  test('keeps the dialog open and says which titles could not be filed', async () => {
    const posted = serves((edition) => (edition === 'ed-b' ? 409 : { status: 'APPLIED', appliedByTrust: true }));
    const { dialog, picked } = await openDialog(['a', 'b']);

    await userEvent.type(await dialog.findByLabelText('Nom de la série'), 'Damasio');
    await userEvent.click(dialog.getByRole('button', { name: 'Ranger 2 titres' }));

    await waitFor(() => expect(posted).toHaveLength(2));
    expect(await dialog.findByRole('alert')).toHaveTextContent(
      '1 titre n’a pas pu être rangé : La Zone du Dehors.',
    );
    expect(picked.stop).not.toHaveBeenCalled();
  });

  test('leaves the selected series out: they already are one', async () => {
    serves();
    const { dialog } = await openDialog(['a', `${SERIES_KEY}s1`]);

    expect(await dialog.findByLabelText('Tome de « La Horde du Contrevent »')).toBeInTheDocument();
    expect(dialog.getByText('Les séries sélectionnées ne sont pas concernées.')).toBeInTheDocument();
    expect(dialog.getByRole('button', { name: 'Ranger 1 titre' })).toBeInTheDocument();
  });

  test('is not offered when only series are selected', () => {
    render(
      <TestProviders>
        <SelectionBar selection={selection([`${SERIES_KEY}s1`])} />
      </TestProviders>,
    );
    expect(screen.getByRole('button', { name: 'Ranger dans une série' })).toBeDisabled();
  });
});
