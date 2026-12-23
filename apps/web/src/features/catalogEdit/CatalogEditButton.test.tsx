import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { useLocation } from 'react-router';
import { renderWithProviders } from '../../test/utils';
import { http, HttpResponse, server } from '../../test/server';
import { seriesSummary } from '../../test/fixtures';
import { Toaster } from '../../shared/ui/Toaster';
import { prepareCover } from '../../shared/cover/coverImage';
import { CatalogEditButton } from './CatalogEditButton';

// The browser's canvas is not in jsdom: the scaling and re-encoding are stood in for.
vi.mock('../../shared/cover/coverImage', () => ({ prepareCover: vi.fn() }));

/**
 * "Proposer une modification" (#618): the form starts from the record's current values, sends
 * only what changed — the sale links (#619) as their full list — and says what became of it.
 */

const FIELDS = {
  targetType: 'EDITION',
  targetId: 'ed-1',
  fields: {
    title: 'Dune', kind: 'BOOK', authors: 'Frank Herbert', synopsis: null, genres: null, originalYear: '1965',
    seriesTitle: null, volumeNumber: null, isbn13: '9782266320481', isbn10: null, publisher: 'Pocket', language: 'fr',
    pageCount: '928', format: null, releaseDate: null, coverUrl: null, listPrice: null,
  },
  saleLinks: [{ store: 'FNAC', url: 'https://www.fnac.com/a1' }],
  pendingByMe: false,
};

function serves(fields: object, answer: object = { status: 'PENDING', verification: 'NOT_RUN' }, status = 201) {
  const posted: Record<string, unknown>[] = [];
  server.use(
    http.get('*/api/catalog-edits/fields', () => HttpResponse.json(fields)),
    http.post('*/api/catalog-edits', async ({ request }) => {
      posted.push((await request.json()) as Record<string, unknown>);
      return HttpResponse.json(answer, { status });
    }),
  );
  return posted;
}

async function open() {
  renderWithProviders(
    <>
      <CatalogEditButton targetType="EDITION" targetId="ed-1" />
      <Toaster />
    </>,
  );
  await userEvent.click(screen.getByRole('button', { name: 'Proposer une modification' }));
  return within(await screen.findByRole('dialog', { name: 'Modifier la fiche' }));
}

describe('CatalogEditButton', () => {
  test('starts from the current values and sends only the fields that changed', async () => {
    const posted = serves(FIELDS);
    const dialog = await open();

    const title = await dialog.findByLabelText('Titre');
    expect(title).toHaveValue('Dune');
    expect(dialog.getByLabelText('Nombre de pages')).toHaveValue('928');
    // Nothing changed yet: nothing to send.
    expect(dialog.getByRole('button', { name: 'Envoyer la proposition' })).toBeDisabled();

    await userEvent.clear(title);
    await userEvent.type(title, 'Dune (nouvelle traduction)');
    await userEvent.clear(dialog.getByLabelText('Éditeur'));
    await userEvent.click(dialog.getByRole('button', { name: 'Envoyer la proposition' }));

    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toEqual({
      targetType: 'EDITION',
      targetId: 'ed-1',
      fields: { title: 'Dune (nouvelle traduction)', publisher: '' },
    });
    expect(await screen.findByText('Proposition envoyée : un administrateur va la relire.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  /**
   * #731: the Série field offers the reader's own series — the only ones they may see — of the
   * book's kind, so a book left out of its run is filed into it without typing its title blind.
   */
  test('offers the reader’s series of the book’s kind, and files the book into the one picked', async () => {
    server.use(
      http.get('*/api/series', () =>
        HttpResponse.json([
          seriesSummary({ id: 's-dune', kind: 'BOOK', title: 'Le Cycle de Dune' }),
          seriesSummary({ id: 's-fondation', kind: 'BOOK', title: 'Fondation' }),
          seriesSummary({ id: 's-vinland', kind: 'MANGA', title: 'Vinland Saga' }),
        ])),
    );
    const posted = serves(FIELDS);
    const dialog = await open();

    const series = await dialog.findByLabelText('Série');
    const list = await waitFor(() => {
      const id = series.getAttribute('list');
      const found = id ? document.getElementById(id) : null;
      expect(found?.querySelectorAll('option')).toHaveLength(2);
      return found!;
    });
    expect([...list.querySelectorAll('option')].map((o) => o.value)).toEqual(['Fondation', 'Le Cycle de Dune']);

    await userEvent.type(series, 'Le Cycle de Dune');
    await userEvent.click(dialog.getByRole('button', { name: 'Envoyer la proposition' }));

    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0].fields).toEqual({ seriesTitle: 'Le Cycle de Dune' });
  });

  /** The suggestions follow the kind chosen in the same form: a series holds one kind (#650). */
  test('suggests the series of the kind the form now names', async () => {
    server.use(
      http.get('*/api/series', () =>
        HttpResponse.json([
          seriesSummary({ id: 's-dune', kind: 'BOOK', title: 'Le Cycle de Dune' }),
          seriesSummary({ id: 's-vinland', kind: 'MANGA', title: 'Vinland Saga' }),
        ])),
    );
    serves(FIELDS);
    const dialog = await open();

    const series = await dialog.findByLabelText('Série');
    await userEvent.selectOptions(dialog.getByLabelText('Type'), 'MANGA');

    await waitFor(() => {
      const list = document.getElementById(series.getAttribute('list') ?? '');
      expect([...(list?.querySelectorAll('option') ?? [])].map((o) => o.value)).toEqual(['Vinland Saga']);
    });
  });

  /** #659: a run the catalog missed is named on the book, and founded with it. */
  test('files the book in a series named by hand, with its volume number', async () => {
    const posted = serves(FIELDS, { status: 'APPLIED', verification: 'NOT_RUN', appliedByTrust: true });
    const dialog = await open();

    const series = await dialog.findByLabelText('Série');
    expect(dialog.getByText('Choisis une de tes séries ou nommes-en une nouvelle, créée si elle n’existe pas encore ; laissée vide, le livre n’appartient à aucune série.'))
      .toBeInTheDocument();
    await userEvent.type(series, 'Le Cycle de Dune');
    await userEvent.type(dialog.getByLabelText('Numéro de tome'), '1');
    await userEvent.click(dialog.getByRole('button', { name: 'Envoyer la proposition' }));

    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0].fields).toEqual({ seriesTitle: 'Le Cycle de Dune', volumeNumber: '1' });
  });

  test('sends the whole list of sale links once one is added', async () => {
    const posted = serves(FIELDS, { status: 'APPLIED', verification: 'PASSED' });
    const dialog = await open();

    expect(await dialog.findByDisplayValue('https://www.fnac.com/a1')).toBeInTheDocument();
    await userEvent.click(dialog.getByRole('button', { name: 'Ajouter un lien' }));
    await userEvent.type(dialog.getByLabelText('Lien de vente 2'), 'https://www.decitre.fr/livres/dune.html');
    await userEvent.click(dialog.getByRole('button', { name: 'Envoyer la proposition' }));

    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toEqual({
      targetType: 'EDITION',
      targetId: 'ed-1',
      fields: {},
      saleLinks: ['https://www.fnac.com/a1', 'https://www.decitre.fr/livres/dune.html'],
    });
    expect(await screen.findByText('Le magasin confirme ce livre : ta modification est appliquée.')).toBeInTheDocument();
  });

  test('removing a link is a change too', async () => {
    const posted = serves(FIELDS);
    const dialog = await open();

    await userEvent.click(await dialog.findByRole('button', { name: 'Retirer le lien 1' }));
    await userEvent.click(dialog.getByRole('button', { name: 'Envoyer la proposition' }));

    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0].saleLinks).toEqual([]);
  });

  test('says when the store could not confirm the book', async () => {
    serves(FIELDS, { status: 'PENDING', verification: 'FAILED', verificationDetail: 'FETCH_FAILED' });
    const dialog = await open();

    await userEvent.type(await dialog.findByLabelText('Genres'), 'Science-fiction');
    await userEvent.click(dialog.getByRole('button', { name: 'Envoyer la proposition' }));

    expect(await screen.findByText('Le magasin n’a pas pu confirmer ce livre : un administrateur va relire la proposition.'))
      .toBeInTheDocument();
  });

  test('keeps the form open with an explanation when the server refuses it', async () => {
    serves(FIELDS, {}, 400);
    const dialog = await open();

    await userEvent.type(await dialog.findByLabelText('Genres'), 'x');
    await userEvent.click(dialog.getByRole('button', { name: 'Envoyer la proposition' }));

    expect(await dialog.findByRole('alert')).toHaveTextContent('Une valeur n’est pas acceptée');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  /** #631: a trusted member's change applies straight away, and the form says so beforehand. */
  test('tells a trusted member their change applies at once', async () => {
    serves(FIELDS, { status: 'APPLIED', verification: 'NOT_RUN', appliedByTrust: true });
    server.use(http.get('*/api/me', () => HttpResponse.json({ id: 'bob', trusted: true })));
    const dialog = await open();

    expect(await dialog.findByText('Tu es membre de confiance : ta modification s’appliquera aussitôt pour tous les lecteurs.'))
      .toBeInTheDocument();
    await userEvent.type(dialog.getByLabelText('Genres'), 'Conte');
    await userEvent.click(dialog.getByRole('button', { name: 'Envoyer la proposition' }));
    expect(await screen.findByText('Modification appliquée grâce à ton statut de confiance.')).toBeInTheDocument();
  });

  test('tells a member whose proposal is already waiting', async () => {
    serves({ ...FIELDS, pendingByMe: true });
    const dialog = await open();

    expect(await dialog.findByText('Une proposition de ta part attend déjà d’être relue sur cette fiche.')).toBeInTheDocument();
    expect(dialog.queryByRole('button', { name: 'Envoyer la proposition' })).not.toBeInTheDocument();
  });

  test('a series offers its own fields', async () => {
    serves({
      targetType: 'SERIES', targetId: 's-1', saleLinks: [], pendingByMe: false,
      fields: { title: 'One Piece', originalTitle: null, totalVolumes: '100', status: 'ONGOING', synopsis: null, coverUrl: null },
    });
    renderWithProviders(<CatalogEditButton targetType="SERIES" targetId="s-1" />);
    await userEvent.click(screen.getByRole('button', { name: 'Proposer une modification' }));
    const dialog = within(await screen.findByRole('dialog'));

    expect(await dialog.findByLabelText('Nombre de tomes')).toHaveValue('100');
    expect(dialog.getByLabelText('Statut de parution')).toHaveValue('ONGOING');
    expect(dialog.queryByRole('button', { name: 'Ajouter un lien' })).not.toBeInTheDocument();
  });
  test('a series volume count takes the digits typed into it and sends them (#641)', async () => {
    const posted = serves({
      targetType: 'SERIES', targetId: 's-1', saleLinks: [], pendingByMe: false,
      fields: { title: 'One Piece', originalTitle: null, totalVolumes: null, status: null, synopsis: null, coverUrl: null },
    });
    renderWithProviders(<CatalogEditButton targetType="SERIES" targetId="s-1" />);
    await userEvent.click(screen.getByRole('button', { name: 'Proposer une modification' }));
    const dialog = within(await screen.findByRole('dialog'));

    const count = await dialog.findByLabelText('Nombre de tomes');
    await userEvent.type(count, '112');
    expect(count).toHaveValue('112');
    await userEvent.click(dialog.getByRole('button', { name: 'Envoyer la proposition' }));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ targetType: 'SERIES', fields: { totalVolumes: '112' } });
  });

  /** #650: the kind is proposed for every reader, from the record's own value. */
  test('proposes the shared kind of a book', async () => {
    const posted = serves(FIELDS);
    const dialog = await open();

    const kind = await dialog.findByLabelText('Type');
    expect(kind).toHaveValue('BOOK');
    await userEvent.selectOptions(kind, 'MANGA');
    await userEvent.click(dialog.getByRole('button', { name: 'Envoyer la proposition' }));

    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ fields: { kind: 'MANGA' } });
  });

  test('a series offers its kind too', async () => {
    serves({
      targetType: 'SERIES', targetId: 's-1', saleLinks: [], pendingByMe: false,
      fields: { title: 'One Piece', kind: 'MANGA', originalTitle: null, totalVolumes: '100', status: 'ONGOING', synopsis: null, coverUrl: null },
    });
    renderWithProviders(<CatalogEditButton targetType="SERIES" targetId="s-1" />);
    await userEvent.click(screen.getByRole('button', { name: 'Proposer une modification' }));
    const dialog = within(await screen.findByRole('dialog'));

    expect(await dialog.findByLabelText('Type')).toHaveValue('MANGA');
    expect(dialog.getByText('Change le type de tous les tomes de la série.')).toBeInTheDocument();
  });
  /** #782: a series names the run it duplicates, among the reader's series of its kind but itself. */
  test('a series can be proposed as the duplicate of another of its kind', async () => {
    server.use(
      http.get('*/api/series', () =>
        HttpResponse.json([
          seriesSummary({ id: 's-1', kind: 'MANGA', title: 'Berserk Edition Prestige' }),
          seriesSummary({ id: 's-2', kind: 'MANGA', title: 'Berserk' }),
          seriesSummary({ id: 's-3', kind: 'BOOK', title: 'Berserk (roman)' }),
        ])),
    );
    const posted = serves({
      targetType: 'SERIES', targetId: 's-1', saleLinks: [], pendingByMe: false,
      fields: { title: 'Berserk Edition Prestige', kind: 'MANGA', originalTitle: null, totalVolumes: null, status: null,
        synopsis: null, coverUrl: null, duplicateOf: null },
    });
    renderWithProviders(<CatalogEditButton targetType="SERIES" targetId="s-1" />);
    await userEvent.click(screen.getByRole('button', { name: 'Proposer une modification' }));
    const dialog = within(await screen.findByRole('dialog'));

    const duplicate = await dialog.findByLabelText('Cette série est un doublon de…');
    const list = await waitFor(() => {
      const id = duplicate.getAttribute('list');
      const found = id ? document.getElementById(id) : null;
      expect(found?.querySelectorAll('option')).toHaveLength(1);
      return found!;
    });
    expect(list.querySelector('option')).toHaveValue('Berserk');
    expect(dialog.getByText(/ses tomes, abonnements et avis la rejoignent/)).toBeInTheDocument();

    await userEvent.type(duplicate, 'Berserk');
    await userEvent.click(dialog.getByRole('button', { name: 'Envoyer la proposition' }));

    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0].fields).toEqual({ duplicateOf: 'Berserk' });
  });
  /** #782: an applied merge leaves a series that is gone — the reader lands on the one it joined. */
  test('an applied merge opens the series the duplicate joined', async () => {
    serves(
      {
        targetType: 'SERIES', targetId: 's-1', saleLinks: [], pendingByMe: false,
        fields: { title: 'Berserk Edition Prestige', kind: 'MANGA', duplicateOf: null },
      },
      { status: 'APPLIED', verification: 'NOT_RUN', appliedByTrust: true, targetType: 'SERIES', targetId: 's-2' },
    );
    function Where() {
      return <p data-testid="where">{useLocation().pathname}</p>;
    }
    renderWithProviders(
      <>
        <CatalogEditButton targetType="SERIES" targetId="s-1" />
        <Where />
      </>,
      { route: '/series/s-1' },
    );
    await userEvent.click(screen.getByRole('button', { name: 'Proposer une modification' }));
    const dialog = within(await screen.findByRole('dialog'));
    await userEvent.type(await dialog.findByLabelText('Cette série est un doublon de…'), 'Berserk');
    await userEvent.click(dialog.getByRole('button', { name: 'Envoyer la proposition' }));

    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/series/s-2'));
  });

  /** #198: a cover is a picture from the phone, not only an address to paste. */
  describe('a cover from a picture', () => {
    const picture = () => new File(['x'], 'couverture.webp', { type: 'image/webp' });

    beforeEach(() => {
      vi.mocked(prepareCover).mockResolvedValue(new Blob(['jpeg'], { type: 'image/jpeg' }));
    });

    function acceptsCovers(status = 201) {
      const sent: (string | null)[] = [];
      server.use(
        http.post('*/api/catalog-edits/covers', ({ request }) => {
          sent.push(request.headers.get('content-type'));
          return HttpResponse.json(status === 201 ? { url: '/api/covers/uploads/c-1' } : {}, { status });
        }),
      );
      return sent;
    }

    test('is sent with the proposal, as its cover address', async () => {
      const posted = serves(FIELDS);
      const covers = acceptsCovers();
      const dialog = await open();

      await userEvent.upload(await dialog.findByLabelText('Choisir une image'), picture());
      expect(await dialog.findByRole('img', { name: 'Aperçu de la couverture choisie' })).toBeInTheDocument();
      // The picture stands for the address: one or the other, never both.
      expect(dialog.queryByLabelText("Adresse de l'image de couverture")).not.toBeInTheDocument();
      expect(covers).toHaveLength(0);
      await userEvent.click(dialog.getByRole('button', { name: 'Envoyer la proposition' }));

      await waitFor(() => expect(posted).toHaveLength(1));
      expect(covers).toEqual(['image/jpeg']);
      expect(posted[0].fields).toEqual({ coverUrl: '/api/covers/uploads/c-1' });
    });

    test('can be taken back before sending', async () => {
      serves(FIELDS);
      const dialog = await open();

      await userEvent.upload(await dialog.findByLabelText('Choisir une image'), picture());
      await userEvent.click(await dialog.findByRole('button', { name: 'Retirer l’image' }));

      expect(dialog.queryByRole('img')).not.toBeInTheDocument();
      expect(dialog.getByLabelText("Adresse de l'image de couverture")).toBeInTheDocument();
      expect(dialog.getByRole('button', { name: 'Envoyer la proposition' })).toBeDisabled();
    });

    test('says so when the file is not a picture the browser can read', async () => {
      serves(FIELDS);
      vi.mocked(prepareCover).mockRejectedValue(new Error('decode'));
      const dialog = await open();

      await userEvent.upload(await dialog.findByLabelText('Choisir une image'), picture());

      expect(await dialog.findByRole('alert')).toHaveTextContent('Cette image ne peut pas être lue');
      expect(dialog.getByRole('button', { name: 'Envoyer la proposition' })).toBeDisabled();
    });

    test.each([
      [429, 'Trop d’images envoyées en peu de temps'],
      [413, 'Cette image est trop lourde ou trop grande'],
      [500, 'L’image n’a pas pu être envoyée'],
    ])('keeps the form and says why when the server answers %i', async (status, message) => {
      const posted = serves(FIELDS);
      acceptsCovers(status);
      const dialog = await open();

      await userEvent.upload(await dialog.findByLabelText('Choisir une image'), picture());
      await userEvent.click(await dialog.findByRole('button', { name: 'Envoyer la proposition' }));

      expect(await dialog.findByRole('alert')).toHaveTextContent(message);
      expect(posted).toHaveLength(0);
      expect(dialog.getByRole('button', { name: 'Envoyer la proposition' })).toBeEnabled();
    });
  });
});
