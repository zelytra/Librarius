import { describe, expect, test } from 'vitest';
// As written: jsdom lays nothing out.
import css from './ImportSection.module.css?raw';

/**
 * #864: an input keeps its browser width (about 20 characters) as its minimum inside a flex row,
 * so at 390 px « Importer » was pushed 15 px out of its card.
 */
describe('the pseudo row of an import', () => {
  test('lets the field shrink rather than pushing the button out of the card', () => {
    expect(/\.handleInput\s*\{([^}]*)\}/.exec(css)?.[1]).toMatch(/min-width:\s*0/);
  });
});
