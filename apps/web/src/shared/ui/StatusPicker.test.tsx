import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, test } from 'vitest';
import '../../i18n';
import type { Ownership, ReadingStatus } from '../statuses';
import { StatusPicker } from './StatusPicker';

function Picker({ adding }: { adding?: boolean }) {
  const [status, setStatus] = useState<ReadingStatus>('READ');
  const [ownership, setOwnership] = useState<Ownership>('OWNED');
  return (
    <>
      <StatusPicker status={status} ownership={ownership} onStatus={setStatus} onOwnership={setOwnership} adding={adding} />
      <output>{status}</output>
    </>
  );
}

describe('StatusPicker', () => {
  /** #779: a wish has no reading status; the add sheet showed « Pile à lire » chosen beside it. */
  test('leaves the reading status out of an add once « Liste d’envies » is chosen', async () => {
    render(<Picker adding />);

    await userEvent.click(within(screen.getByRole('radiogroup', { name: 'Possession' })).getByRole('radio', { name: "Liste d'envies" }));

    expect(screen.queryByRole('radiogroup', { name: 'Lecture' })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('TO_READ');
  });

  /** On a title already held, « lu, et je le veux » is a real state: the reading stays. */
  test('keeps the reading status beside a wish outside an add', async () => {
    render(<Picker />);

    await userEvent.click(within(screen.getByRole('radiogroup', { name: 'Possession' })).getByRole('radio', { name: "Liste d'envies" }));

    expect(screen.getByRole('radiogroup', { name: 'Lecture' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('READ');
  });
});
