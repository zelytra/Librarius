import { describe, expect, test } from 'vitest';
// The stylesheets as written: jsdom lays nothing out (see `app/safeAreas.test.ts`).
import primitives from './primitives.module.css?raw';
import statusPicker from './StatusPicker.module.css?raw';
import kindFilter from './KindFilter.module.css?raw';
import viewsBar from '../../features/collection/ViewsBar.module.css?raw';
import displaySheet from '../../features/collection/DisplaySheet.module.css?raw';
import collection from '../../features/collection/CollectionPage.module.css?raw';
import discover from '../../features/discover/DiscoverPage.module.css?raw';
import settings from '../../features/settings/SettingsPage.module.css?raw';
import dangerZone from '../../features/settings/DeleteAccountSection.module.css?raw';
import importSection from '../../features/settings/ImportSection.module.css?raw';
import fields from '../../features/discover/fields.module.css?raw';
import onboarding from '../../features/onboarding/OnboardingFlow.module.css?raw';

/** The declarations of the first rule whose selector list is exactly `selector`. */
function rule(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const body = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`, 'm').exec(css)?.[1];
  if (body === undefined) throw new Error(`no rule for ${selector}`);
  return body;
}

function px(body: string, property: string): number {
  const value = new RegExp(`(?:^|;|\\s)${property}:\\s*(\\d+(?:\\.\\d+)?)px`).exec(body)?.[1];
  return value === undefined ? 0 : Number(value);
}

/**
 * #813: the 44 × 44 px touch-target rule (CONVENTIONS § 0), measured at 390 px wide on
 * staging. Chips, and the dashed view actions that sit among them, keep their drawn size
 * and reach 44 px through a transparent `::after` (option b of the issue), so no screen
 * changes density; the other controls are text or icon actions with no drawn box, which
 * simply grow to 44 px.
 */
describe('touch targets', () => {
  /** Centred on the chip, 44 px tall, never shorter than the chip itself. */
  const HIT_AREA = /content:\s*'';[^}]*position:\s*absolute;[^}]*inset:\s*min\(0px, calc\(50% - 22px\)\) 0/;

  test.each([
    ['Chip', primitives, '.chipClickable'],
    ['StatusPicker chip', statusPicker, '.chip'],
    ['« Nouvelle vue » / « Modifier la vue »', viewsBar, '.action'],
    ['« Gérer mes catégories »', collection, '.manageShelves'],
  ])('%s extends its hit area to 44 px without changing its drawn size', (_, css, selector) => {
    expect(rule(css, selector)).toMatch(/position:\s*relative/);
    expect(rule(css, `${selector}::after`)).toMatch(HIT_AREA);
  });

  /**
   * A row that scrolls sideways clips whatever overflows it, the hit area included: each
   * leaves at least 5 px above and below its chips (35 px + 2 × 4.5 px = 44 px), and takes
   * the extra back with a negative margin so the screen does not move.
   */
  test.each([
    ['the library views', viewsBar, '.chips'],
    ['the kind filter', kindFilter, '.row'],
    ['the library shelves', collection, '.chipRow'],
  ])('%s row leaves the chips room for their hit area', (_, css, selector) => {
    const [top, bottom = top] = (/padding-block:\s*(\d+)px(?:\s+(\d+)px)?/.exec(rule(css, selector)) ?? [])
      .slice(1)
      .filter(Boolean)
      .map(Number);
    expect(top).toBeGreaterThanOrEqual(5);
    expect(bottom).toBeGreaterThanOrEqual(5);
  });

  /** Chips that wrap onto several lines: 35 px + 9 px = 44 px, so the hit areas never overlap. */
  test.each([
    ['the reading status, ownership, format and kind', statusPicker, '.chips'],
    ['the advanced search', fields, '.chipRow'],
    ['the settings', settings, '.chips'],
    ['the library sort', displaySheet, '.sorts'],
  ])('%s chips leave 9 px between their lines', (_, css, selector) => {
    expect(rule(css, selector)).toMatch(/gap:\s*9px 8px/);
  });

  test.each([
    ['« Recherche avancée »', discover, '.advancedToggle'],
    ['the settings text actions', settings, '.dashboardLink'],
    ['« Vider ma bibliothèque » / « Supprimer mon compte »', dangerZone, '.reveal'],
    ['« Importer un fichier »', importSection, '.fileButton'],
    ['« Passer la visite guidée »', onboarding, '.skip'],
  ])('%s is at least 44 px high', (_, css, selector) => {
    expect(px(rule(css, selector), 'min-height')).toBeGreaterThanOrEqual(44);
  });

  test.each([
    ['the search « Effacer » and « Rechercher »', discover, '.clear,\n.submit'],
    ['the guided tour « Fermer »', onboarding, '.close'],
  ])('%s is at least 44 × 44 px', (_, css, selector) => {
    const body = rule(css, selector);
    expect(px(body, 'width')).toBeGreaterThanOrEqual(44);
    expect(px(body, 'height')).toBeGreaterThanOrEqual(44);
  });
});
