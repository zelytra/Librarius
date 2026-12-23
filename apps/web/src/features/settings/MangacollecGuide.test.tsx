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

/** The browser in hand; `installed` when Pagivore was opened from its home-screen icon. */
function on(agent: keyof typeof AGENTS, { touch = 0, installed = false } = {}) {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(AGENTS[agent]);
  Object.defineProperty(navigator, 'maxTouchPoints', { value: touch, configurable: true });
  window.matchMedia = vi.fn((query: string) => ({ matches: installed && query.includes('standalone'), addEventListener: vi.fn(), removeEventListener: vi.fn() })) as unknown as typeof window.matchMedia;
}

const device = (name: string) => screen.getByRole('button', { name });
const steps = () => screen.getAllByRole('listitem');

/**
 * #839: readers did not understand how to install and run the bookmark. The guide shows the
 * steps for the device in hand, each with a picture.
 */
describe('MangacollecGuide', () => {
  const matchMedia = window.matchMedia;
  beforeEach(() => on('windows'));
  afterEach(() => {
    vi.restoreAllMocks();
    window.matchMedia = matchMedia;
  });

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
    // The button opens Safari itself; on Android a window of Pagivore's may still need leaving.
    ['iPhone', ['Copie le favori', 'Ouvre ta collection']],
    ['Android', ['Copie le favori']],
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

  /** A window an installed Pagivore opens on Android has no bookmarks: the reader must leave it. */
  test('says how to leave the window the installed app opens on Android', async () => {
    on('android', { touch: 5, installed: true });
    renderWithProviders(<MangacollecGuide />);
    expect(screen.getByText(/« Ouvrir dans Chrome »/)).toBeInTheDocument();

    // On iPhone the button opens Safari itself: there is no such window.
    await userEvent.click(device('iPhone'));
    expect(screen.queryByText(/boussole|« Ouvrir dans Chrome »/i)).not.toBeInTheDocument();
  });

  test('does not speak of that window when Pagivore is already open in the browser', () => {
    on('android', { touch: 5 });
    renderWithProviders(<MangacollecGuide />);

    expect(screen.queryByText(/« Ouvrir dans Chrome »/)).not.toBeInTheDocument();
  });

  /**
   * #841, #843: the Mangacollec app takes over every plain link to a member's page. On a phone
   * the button names the browser that must open it.
   */
  test.each([
    ['iPhone', 'x-safari-https://www.mangacollec.com/user/ali%20ce%2F1/collection', null],
    [
      'Android',
      'intent://www.mangacollec.com/user/ali%20ce%2F1/collection#Intent;scheme=https;package=com.android.chrome;' +
        'S.browser_fallback_url=https%3A%2F%2Fwww.mangacollec.com%2Fuser%2Fali%2520ce%252F1%2Fcollection;end',
      '_blank',
    ],
    ['Ordinateur', 'https://www.mangacollec.com/user/ali%20ce%2F1/collection', '_blank'],
  ])('opens the public collection of the pseudo in the browser on %s', async (label, href, target) => {
    renderWithProviders(<MangacollecGuide />);
    await userEvent.click(device(label));
    // Nothing to open before there is a pseudo.
    expect(screen.queryByRole('link', { name: 'Ouvrir ma collection' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ouvrir ma collection' })).toBeDisabled();

    await userEvent.type(screen.getByLabelText('Pseudo Mangacollec'), ' ali ce/1 ');

    const open = screen.getByRole('link', { name: 'Ouvrir ma collection' });
    expect(open.getAttribute('href')).toBe(href);
    // Without a tab of its own, Safari's scheme leaves no blank window behind.
    expect(open.getAttribute('target')).toBe(target);
  });

  /** The button can fail on a phone we have not tried: the address is short enough to type. */
  test.each([
    ['iPhone', 'Safari'],
    ['Android', 'Chrome'],
  ])('shows the address to type in the browser if the button fails on %s', async (label, browser) => {
    renderWithProviders(<MangacollecGuide />);
    await userEvent.click(device(label));
    expect(screen.queryByText(/mangacollec\.com\/user/)).not.toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Pseudo Mangacollec'), 'alice');

    const help = screen.getByText(/mangacollec\.com\/user\/alice\/collection/);
    expect(help).toHaveTextContent(browser);
  });

  test('has no such address on a computer, where the link opens the page', async () => {
    renderWithProviders(<MangacollecGuide />);
    await userEvent.type(screen.getByLabelText('Pseudo Mangacollec'), 'alice');

    expect(screen.queryByText(/mangacollec\.com\/user/)).not.toBeInTheDocument();
  });

  test('keeps the pseudo from one device to another', async () => {
    renderWithProviders(<MangacollecGuide />);
    await userEvent.type(screen.getByLabelText('Pseudo Mangacollec'), 'alice');
    await userEvent.click(device('Android'));

    expect(screen.getByLabelText('Pseudo Mangacollec')).toHaveValue('alice');
  });

  test('copies the bookmark on a phone, and says so', async () => {
    on('iphone', { touch: 5 });
    const user = userEvent.setup();
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    renderWithProviders(<MangacollecGuide />);

    const copy = await screen.findByRole('button', { name: 'Copier le favori' });
    await user.click(copy);

    expect(write).toHaveBeenCalledTimes(1);
    expect(write.mock.calls[0][0].split(':', 1)[0]).toBe('javascript');
    expect(await screen.findByText('Favori copié')).toBeInTheDocument();
  });

  test('says when the phone refused the copy', async () => {
    on('android', { touch: 5 });
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
    renderWithProviders(<MangacollecGuide />);

    await user.click(await screen.findByRole('button', { name: 'Copier le favori' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/copie/i);
    expect(screen.queryByText('Favori copié')).not.toBeInTheDocument();
  });

  test('gives a computer a bookmark to drag, and nothing to copy', async () => {
    renderWithProviders(<MangacollecGuide />);

    const bookmark = screen.getByText('Pagivore', { selector: 'a' });
    await waitFor(() => expect(bookmark.getAttribute('href')?.split(':', 1)[0]).toBe('javascript'));
    expect(screen.queryByRole('button', { name: 'Copier le favori' })).not.toBeInTheDocument();
  });

  test('tells a returning reader which steps are left', async () => {
    renderWithProviders(<MangacollecGuide />);
    expect(screen.getByText(/Favori déjà prêt \? Commence à l’étape 3\./)).toBeInTheDocument();

    await userEvent.click(device('iPhone'));
    expect(screen.getByText(/Favori déjà prêt \? Fais seulement les étapes 2, 6 et 7\./)).toBeInTheDocument();
  });
});
