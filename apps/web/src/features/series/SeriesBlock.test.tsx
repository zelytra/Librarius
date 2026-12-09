import { screen } from '@testing-library/react';
import { describe, expect, test } from 'vitest';
import { renderWithProviders } from '../../test/utils';
import { SeriesBlock } from './SeriesBlock';

/** #760: each count of a series card agrees with its own number — « 1 lu », never « 1 lus ». */
describe('SeriesBlock caption', () => {
  test.each([
    [{ ownedCount: 12, totalVolumes: 27, readCount: 1 }, '12 / 27 tomes · 1 lu'],
    [{ ownedCount: 12, totalVolumes: 27, readCount: 3 }, '12 / 27 tomes · 3 lus'],
    [{ ownedCount: 1, totalVolumes: 1, readCount: 0 }, '1 / 1 tome · 0 lu'],
    [{ ownedCount: 5, readCount: 1 }, '5 tomes · 1 lu'],
    [{ ownedCount: 1, readCount: 1 }, '1 tome · 1 lu'],
  ])('%o reads « %s »', (counts, caption) => {
    renderWithProviders(<SeriesBlock series={{ id: 's', title: 'Une série', ...counts }} />);
    expect(screen.getByText(caption)).toBeInTheDocument();
  });
});
