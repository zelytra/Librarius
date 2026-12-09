import { render, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, test, vi } from 'vitest';
import { TestProviders } from '../../test/utils';
import { server } from '../../test/server';
import { AuthorNames } from './AuthorNames';

/**
 * A card's credit line (#756): with the identifiers its list already carries, each name links
 * to its author without a `/api/authors?q=` lookup — forty of those used to go out per screen.
 */
describe('AuthorNames', () => {
  function countLookups() {
    const lookup = vi.fn();
    server.use(http.get('*/api/authors', () => {
      lookup();
      return HttpResponse.json([]);
    }));
    return lookup;
  }

  test('links each credited name from the identifiers it is given, with no lookup', async () => {
    const lookup = countLookups();
    render(
      <TestProviders>
        <AuthorNames
          text="Eiichirō Oda, Boichi"
          refs={[{ id: 'author-oda', name: 'eiichirō oda' }, { id: 'author-boichi', name: 'Boichi' }]}
        />
      </TestProviders>,
    );

    expect(screen.getByRole('link', { name: 'Eiichirō Oda' })).toHaveAttribute('href', '/authors/author-oda');
    expect(screen.getByRole('link', { name: 'Boichi' })).toHaveAttribute('href', '/authors/author-boichi');
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(lookup).not.toHaveBeenCalled();
  });

  test('leaves a name the identifiers do not cover as plain text, still with no lookup', async () => {
    const lookup = countLookups();
    render(
      <TestProviders>
        <AuthorNames text="Inconnu Total" refs={[]} />
      </TestProviders>,
    );

    expect(screen.getByText('Inconnu Total')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(lookup).not.toHaveBeenCalled();
  });
});
