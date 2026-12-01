import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef } from 'react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router';
import { describe, expect, test } from 'vitest';
import { usePageTransition } from './pageTransition';

function Shell() {
  const main = useRef<HTMLElement>(null);
  usePageTransition(main);
  const navigate = useNavigate();
  return (
    <main ref={main} data-testid="main">
      <button onClick={() => navigate('/detail/1')}>ouvrir</button>
      <button onClick={() => navigate('/detail/2')}>suivant</button>
      <button onClick={() => navigate('/library?q=dune')}>filtrer</button>
      <button onClick={() => navigate(-1)}>retour</button>
      <Routes>
        <Route path="/library" element={<p>bibliothèque</p>} />
        <Route path="/detail/:id" element={<p>fiche</p>} />
      </Routes>
    </main>
  );
}

function renderAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Shell />
    </MemoryRouter>,
  );
  return screen.getByTestId('main');
}

/** #684: a new screen rises into place, a screen gone back to only fades. */
describe('usePageTransition', () => {
  test('leaves the first screen of the session still', () => {
    expect(renderAt('/library')).not.toHaveAttribute('data-enter');
  });

  test('marks a screen opened by a link as entering forward', async () => {
    const main = renderAt('/library');
    await userEvent.click(screen.getByText('ouvrir'));
    expect(await screen.findByText('fiche')).toBeInTheDocument();
    expect(main).toHaveAttribute('data-enter', 'forward');
  });

  test('marks a return as entering back, so the restored scroll does not appear to jump', async () => {
    const main = renderAt('/library');
    await userEvent.click(screen.getByText('ouvrir'));
    await userEvent.click(screen.getByText('retour'));
    expect(await screen.findByText('bibliothèque')).toBeInTheDocument();
    expect(main).toHaveAttribute('data-enter', 'back');
  });

  test('plays again from one title to the next on the same route', async () => {
    const main = renderAt('/detail/1');
    await userEvent.click(screen.getByText('suivant'));
    expect(main).toHaveAttribute('data-enter', 'forward');
  });

  /** A filter or a search writes the query string: the reader is still on the same screen. */
  test('does not replay for a change of query string alone', async () => {
    const main = renderAt('/library');
    await userEvent.click(screen.getByText('filtrer'));
    expect(main).not.toHaveAttribute('data-enter');
  });
});
