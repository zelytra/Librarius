import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { Toaster } from './Toaster';
import { resetToasts, toast } from './toast';

describe('Toaster (#413)', () => {
  afterEach(() => {
    vi.useRealTimers();
    resetToasts();
  });

  test('announces an outcome, then lets it go', () => {
    vi.useFakeTimers();
    render(<Toaster />);

    act(() => {
      toast.success('Ajouté à ta bibliothèque');
    });
    expect(screen.getByRole('status')).toHaveTextContent('Ajouté à ta bibliothèque');

    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.queryByText('Ajouté à ta bibliothèque')).not.toBeInTheDocument();
  });

  test('reads an error out as an alert', () => {
    render(<Toaster />);
    act(() => {
      toast.error('Échec');
    });
    expect(screen.getByRole('alert')).toHaveTextContent('Échec');
  });

  test('keeps at most three on screen', () => {
    render(<Toaster />);
    act(() => {
      ['a', 'b', 'c', 'd'].forEach((m) => toast.info(m));
    });
    expect(screen.queryByText('a')).not.toBeInTheDocument();
    expect(screen.getByText('d')).toBeInTheDocument();
  });

  /** #779: an action that can be taken back offers its way back, and stays long enough to reach it. */
  test('offers an action, runs it once and lets the message go', () => {
    vi.useFakeTimers();
    const undo = vi.fn();
    render(<Toaster />);
    act(() => {
      toast.success('Ajouté à ta pile à lire', undefined, { label: 'Annuler', onClick: undo });
    });

    act(() => {
      vi.advanceTimersByTime(3000);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));

    expect(undo).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Ajouté à ta pile à lire')).not.toBeInTheDocument();
  });
});
