import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { renderWithProviders } from '../../test/utils';
import { MangacollecGuide } from './MangacollecGuide';

const AGENTS = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
  android: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Mobile Safari/537.36',
  windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36',
};

/** The browser in hand. */
function on(agent: keyof typeof AGENTS, { touch = 0 } = {}) {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(AGENTS[agent]);
  Object.defineProperty(navigator, 'maxTouchPoints', { value: touch, configurable: true });
}

const device = (name: string) => screen.getByRole('button', { name });
const steps = () => screen.getAllByRole('listitem');

/**
 * #839: readers did not understand how to install and run the bookmark. The guide shows the
 * steps for the device in hand, each with a picture.
 */
describe('MangacollecGuide', () => {
  beforeEach(() => on('windows'));
  afterEach(() => vi.restoreAllMocks());

  test.each([
    ['iPhone', 'iphone', 5],
    // An iPad calls itself a Mac: only its touch screen tells them apart.
    ['iPhone', 'mac', 5],
    ['Android', 'android', 5],
    ['Ordinateur', 'windows', 0],
    ['Ordinateur', 'mac', 0],
  ] as const)('starts on the steps for %s (%s, %i touch points)', (label, agent, touch) => {
    on(agent, { touch });
    renderWithProviders(<MangacollecGuide />);

    expect(device(label)).toHaveAttribute('aria-pressed', 'true');
  });

  /** Steps done on this very screen have their real button instead of a drawing of one. */
  test.each([
    ['iPhone', ['Copie le code', 'Copie l’adresse de ta collection']],
    ['Android', ['Copie le code', 'Copie l’adresse de ta collection']],
    ['Ordinateur', ['Ouvre ta collection']],
  ])('draws a picture for every step done outside Pagivore on %s', async (label, here) => {
    renderWithProviders(<MangacollecGuide />);
    await userEvent.click(device(label));

    expect(steps().length).toBeGreaterThanOrEqual(5);
    const undrawn = steps()
      // The words say it all: the picture is hidden from a screen reader rather than repeated.
      .filter((step) => step.querySelector('svg[viewBox="0 0 320 168"][aria-hidden="true"]') === null)
      .map((step) => within(step).getByRole('heading').textContent?.replace(/^\d+/, ''));
    expect(undrawn).toEqual(here);
  });

  /**
   * #841: the Mangacollec app takes over every tapped link to a member's page, on iPhone and on
   * Android. An address pasted in the browser's own bar never opens an app.
   */
  test.each(['iPhone', 'Android'])('never links to Mangacollec on %s: the address is copied', async (label) => {
    const user = userEvent.setup();
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    const { container } = renderWithProviders(<MangacollecGuide />);
    await user.click(device(label));
    // Nothing to copy before there is a pseudo.
    expect(screen.getByRole('button', { name: 'Copier l’adresse' })).toBeDisabled();

    await user.type(screen.getByLabelText('Pseudo Mangacollec'), ' ali ce/1 ');
    await user.click(screen.getByRole('button', { name: 'Copier l’adresse' }));

    expect(write).toHaveBeenCalledExactlyOnceWith('https://www.mangacollec.com/user/ali%20ce%2F1/collection');
    expect(await screen.findByText('Adresse copiée')).toBeInTheDocument();
    expect(screen.queryByText('Code copié')).not.toBeInTheDocument();
    expect(container.querySelector('a[href*="mangacollec.com"]')).toBeNull();
  });

  /** One clipboard: the code must be pasted before the address replaces it. */
  test.each(['iPhone', 'Android'])('has the code pasted before the address is copied on %s', async (label) => {
    renderWithProviders(<MangacollecGuide />);
    await userEvent.click(device(label));

    const titles = steps().map((step) => within(step).getByRole('heading').textContent ?? '');
    const at = (words: string) => titles.findIndex((title) => title.includes(words));
    expect(at('Copie le code')).toBe(0);
    expect(at('Colle le code')).toBeGreaterThan(0);
    expect(at('Copie l’adresse')).toBe(at('Colle le code') + 1);
  });

  test('opens the public collection of the pseudo from a computer', async () => {
    renderWithProviders(<MangacollecGuide />);
    // Nothing to open before there is a pseudo.
    expect(screen.queryByRole('link', { name: 'Ouvrir ma collection' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ouvrir ma collection' })).toBeDisabled();

    await userEvent.type(screen.getByLabelText('Pseudo Mangacollec'), ' ali ce/1 ');

    const open = screen.getByRole('link', { name: 'Ouvrir ma collection' });
    expect(open).toHaveAttribute('href', 'https://www.mangacollec.com/user/ali%20ce%2F1/collection');
    expect(open).toHaveAttribute('target', '_blank');
  });

  /** The first page to bookmark is this very Pagivore, production or staging. */
  test('names the site to bookmark', async () => {
    renderWithProviders(<MangacollecGuide />);
    await userEvent.click(device('iPhone'));

    expect(screen.getByText(new RegExp(`va sur ${window.location.host}`))).toBeInTheDocument();
  });

  test('keeps the pseudo from one device to another', async () => {
    renderWithProviders(<MangacollecGuide />);
    await userEvent.type(screen.getByLabelText('Pseudo Mangacollec'), 'alice');
    await userEvent.click(device('Android'));

    expect(screen.getByLabelText('Pseudo Mangacollec')).toHaveValue('alice');
  });

  test('copies the code on a phone, and says so', async () => {
    on('iphone', { touch: 5 });
    const user = userEvent.setup();
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    renderWithProviders(<MangacollecGuide />);

    const copy = await screen.findByRole('button', { name: 'Copier le code' });
    await user.click(copy);

    expect(write).toHaveBeenCalledTimes(1);
    expect(write.mock.calls[0][0].split(':', 1)[0]).toBe('javascript');
    expect(await screen.findByText('Code copié')).toBeInTheDocument();
  });

  test('says when the phone refused the copy', async () => {
    on('android', { touch: 5 });
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
    renderWithProviders(<MangacollecGuide />);

    await user.click(await screen.findByRole('button', { name: 'Copier le code' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/copie/i);
    expect(screen.queryByText('Code copié')).not.toBeInTheDocument();
  });

  test('gives a computer a bookmark to drag, and nothing to copy', async () => {
    renderWithProviders(<MangacollecGuide />);

    const bookmark = screen.getByText('Pagivore', { selector: 'a' });
    await waitFor(() => expect(bookmark.getAttribute('href')?.split(':', 1)[0]).toBe('javascript'));
    expect(screen.queryByRole('button', { name: 'Copier le code' })).not.toBeInTheDocument();
  });

  test('tells a returning reader which steps are left', async () => {
    renderWithProviders(<MangacollecGuide />);
    expect(screen.getByText(/Favori déjà prêt \? Commence à l’étape 3\./)).toBeInTheDocument();

    await userEvent.click(device('iPhone'));
    expect(screen.getByText(/Favori déjà prêt \? Commence à l’étape 5\./)).toBeInTheDocument();
  });
});
