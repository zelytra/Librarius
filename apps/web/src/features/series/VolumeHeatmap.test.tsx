import { screen, within } from '@testing-library/react';
import { describe, expect, test } from 'vitest';
import { renderWithProviders } from '../../test/utils';
import { http, HttpResponse, server } from '../../test/server';
import type { SeriesVolumeDto, VolumeRatingDto } from '../../api/generated/librarius';
import { VolumeHeatmap } from './VolumeHeatmap';
import { ratingBand } from './ratingBand';

const VOLUMES: SeriesVolumeDto[] = [1, 2, 3].map((n) => ({
  volumeNumber: n,
  workId: `work-${n}`,
  owned: true,
  read: false,
  missing: false,
  upcoming: false,
}));

function ratings(list: VolumeRatingDto[]) {
  server.use(http.get('*/api/series/:id/volume-ratings', () => HttpResponse.json(list)));
}

/** #379: the best and worst of a run, one square per volume, readable without colour. */
describe('VolumeHeatmap', () => {
  test('gives each rated volume its average and its number of ratings, in words', async () => {
    ratings([
      { workId: 'work-1', average: 4.5, count: 3 },
      { workId: 'work-3', average: 1.5, count: 1 },
    ]);
    renderWithProviders(<VolumeHeatmap seriesId="series-1" volumes={VOLUMES} />);

    const list = await screen.findByRole('list', { name: 'Notes des lecteurs par tome' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('Tome 1 : 4,5 sur 5, 3 notes');
    expect(items[2]).toHaveTextContent('Tome 3 : 1,5 sur 5, 1 note');
  });

  test('an unrated volume says so, and is drawn apart rather than as a low rating', async () => {
    ratings([{ workId: 'work-1', average: 4, count: 2 }]);
    renderWithProviders(<VolumeHeatmap seriesId="series-1" volumes={VOLUMES} />);

    const items = within(await screen.findByRole('list')).getAllByRole('listitem');
    expect(items[1]).toHaveTextContent('Tome 2 : pas encore noté');
    expect(items[1].className).toMatch(/unrated/);
    expect(items[1].className).not.toMatch(/band/);
  });

  test('shows nothing for a series nobody rated', async () => {
    ratings([]);
    const { container } = renderWithProviders(<VolumeHeatmap seriesId="series-1" volumes={VOLUMES} />);
    // Let the query settle before asserting the absence.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(container).toBeEmptyDOMElement();
  });

  test('shows nothing for a series with no volume', async () => {
    ratings([{ workId: 'work-1', average: 4, count: 1 }]);
    const { container } = renderWithProviders(<VolumeHeatmap seriesId="series-1" volumes={[]} />);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(container).toBeEmptyDOMElement();
  });
});

describe('ratingBand', () => {
  test('splits the five-star scale into five bands, best last', () => {
    expect([0.5, 1.4, 1.5, 2.5, 3.5, 4.4, 4.5, 5].map(ratingBand)).toEqual([1, 1, 2, 3, 4, 4, 5, 5]);
  });
});
