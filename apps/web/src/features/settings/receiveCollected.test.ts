import { describe, expect, test, vi } from 'vitest';
import { isSourceOrigin, listenForCollected } from './receiveCollected';
import type { CollectedFile } from './collector';

const file: CollectedFile = {
  format: 'librarius-collect',
  version: 2,
  source: 'mangacollec',
  collectedAt: '2026-12-23T12:00:00.000Z',
  pages: ['{"editions":[],"volumes":[],"possessions":[]}'],
};

/** The import screen's window: an opener (the source site's tab) and the messages it receives. */
function screenWindow(opener: { postMessage: ReturnType<typeof vi.fn> } | null = { postMessage: vi.fn() }) {
  const target = new EventTarget();
  const win = Object.assign(target, { opener }) as unknown as Window;
  const send = (origin: string, data: unknown, source: { postMessage: ReturnType<typeof vi.fn> } = opener!) =>
    target.dispatchEvent(new MessageEvent('message', { origin, data, source: source as unknown as Window }));
  return { win, send, opener };
}

describe('isSourceOrigin', () => {
  test('accepts Mangacollec only, with or without www, over https (#839)', () => {
    expect(isSourceOrigin('https://www.mangacollec.com')).toBe(true);
    expect(isSourceOrigin('https://mangacollec.com')).toBe(true);
    expect(isSourceOrigin('http://www.mangacollec.com')).toBe(false);
    expect(isSourceOrigin('https://evil-mangacollec.com')).toBe(false);
    expect(isSourceOrigin('https://mangacollec.com.evil.example')).toBe(false);
    expect(isSourceOrigin('https://api.mangacollec.com')).toBe(false);
    // The other sources have their own way in (#836): neither runs our script any more.
    expect(isSourceOrigin('https://www.babelio.com')).toBe(false);
    expect(isSourceOrigin('null')).toBe(false);
  });
});

describe('listenForCollected', () => {
  test('tells the source tab it is ready, takes its file and says it was received', async () => {
    const { win, send, opener } = screenWindow();
    const onFile = vi.fn().mockResolvedValue(undefined);

    listenForCollected(win, onFile);
    expect(opener!.postMessage).toHaveBeenCalledWith({ type: 'pagivore-ready' }, '*');

    send('https://www.mangacollec.com', { type: 'pagivore-collected', file });
    await vi.waitFor(() => expect(onFile).toHaveBeenCalledWith(file));
    await vi.waitFor(() =>
      expect(opener!.postMessage).toHaveBeenCalledWith({ type: 'pagivore-received' }, 'https://www.mangacollec.com'),
    );
  });

  test('ignores a message from any other site, or one that is not a collected file', async () => {
    const { win, send } = screenWindow();
    const onFile = vi.fn();
    listenForCollected(win, onFile);

    send('https://evil.example', { type: 'pagivore-collected', file });
    send('https://www.mangacollec.com', { type: 'pagivore-collected', file: { pages: 'nope' } });
    send('https://www.mangacollec.com', { type: 'something-else', file });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(onFile).not.toHaveBeenCalled();
  });

  test('imports one file only, however many times it is sent', async () => {
    const { win, send } = screenWindow();
    const onFile = vi.fn().mockResolvedValue(undefined);
    listenForCollected(win, onFile);

    send('https://www.mangacollec.com', { type: 'pagivore-collected', file });
    send('https://www.mangacollec.com', { type: 'pagivore-collected', file });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(onFile).toHaveBeenCalledTimes(1);
  });

  test('does nothing when the screen was not opened by the collector', () => {
    const { win } = screenWindow(null);
    const onFile = vi.fn();
    const stop = listenForCollected(win, onFile);
    expect(typeof stop).toBe('function');
    expect(onFile).not.toHaveBeenCalled();
  });

  test('stops listening once stopped', async () => {
    const { win, send } = screenWindow();
    const onFile = vi.fn();
    const stop = listenForCollected(win, onFile);
    stop();

    send('https://www.mangacollec.com', { type: 'pagivore-collected', file });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onFile).not.toHaveBeenCalled();
  });
});
