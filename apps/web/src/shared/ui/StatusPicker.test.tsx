import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, test } from 'vitest';
import '../../i18n';
import type { Ownership, ReadingStatus } from '../statuses';
import { StatusPicker } from './StatusPicker';

function Picker({ adding, initial = 'READ' }: { adding?: boolean; initial?: ReadingStatus }) {
  const [status, setStatus] = useState<ReadingStatus | undefined>(initial);
  const [ownership, setOwnership] = useState<Ownership>('OWNED');
  return (
    <>
      <StatusPicker
        status={status}
        ownership={ownership}
        onStatus={setStatus}
        onOwnership={setOwnership}
        adding={adding}
        onClearStatus={adding ? () => setStatus(undefined) : undefined}
      />
      <output>{status ?? 'none'}</output>
    </>
  );
}

const reading = () => within(screen.getByRole('radiogroup', { name: 'Lecture' }));

describe('StatusPicker', () => {
  /** #818: poetry is offered as a kind of its own. */
  test('offers « Poésie » among the kinds a title is filed under', async () => {
    const kinds: string[] = [];
    render(<StatusPicker status="TO_READ" ownership="OWNED" onStatus={() => {}} onOwnership={() => {}} kind="BOOK" onKind={(k) => kinds.push(k)} />);

    await userEvent.click(within(screen.getByRole('radiogroup', { name: 'Type' })).getByRole('radio', { name: 'Poésie' }));

    expect(kinds).toEqual(['POETRY']);
  });

  /** #779: a wish has no reading status; the add sheet showed « Pile à lire » chosen beside it. */
  test('leaves the reading status out of an add once « Liste d’envies » is chosen', async () => {
    render(<Picker adding />);

    await userEvent.click(within(screen.getByRole('radiogroup', { name: 'Possession' })).getByRole('radio', { name: "Liste d'envies" }));

    expect(screen.queryByRole('radiogroup', { name: 'Lecture' })).not.toBeInTheDocument();
    // #804: no « Pile à lire » left behind the hidden group — a plain wish carries no status.
    expect(screen.getByRole('status')).toHaveTextContent('none');
  });

  /** #804: the reading status of an add is optional — said as such, and tapped off again. */
  test('lets an add clear its reading status by tapping the chosen one again', async () => {
    render(<Picker adding initial="TO_READ" />);

    expect(screen.getByText('Facultatif')).toBeInTheDocument();
    await userEvent.click(reading().getByRole('radio', { name: 'Pile à lire' }));

    expect(reading().getAllByRole('radio').every((radio) => radio.getAttribute('aria-checked') === 'false')).toBe(true);
    expect(screen.getByRole('status')).toHaveTextContent('none');
  });

  /** Outside an add, a held title always has a reading status: the chosen one stays. */
  test('keeps the reading status chosen outside an add', async () => {
    render(<Picker />);

    expect(screen.queryByText('Facultatif')).not.toBeInTheDocument();
    await userEvent.click(reading().getByRole('radio', { name: 'Lu' }));

    expect(reading().getByRole('radio', { name: 'Lu' })).toHaveAttribute('aria-checked', 'true');
  });

  /** On a title already held, « lu, et je le veux » is a real state: the reading stays. */
  test('keeps the reading status beside a wish outside an add', async () => {
    render(<Picker />);

    await userEvent.click(within(screen.getByRole('radiogroup', { name: 'Possession' })).getByRole('radio', { name: "Liste d'envies" }));

    expect(screen.getByRole('radiogroup', { name: 'Lecture' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('READ');
  });
});
