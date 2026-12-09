import { render, screen } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { TestProviders } from '../../test/utils';
import { Modal } from './Modal';
import styles from './Modal.module.css';
import css from './Modal.module.css?raw';

vi.mock('react-oidc-context', () => import('../../test/oidcMock'));

/**
 * #747: a dialog's main action stays on screen however long the dialog is. Pinned with
 * `position: sticky` inside the scrolling panel, it ended up under the navigation on a phone;
 * the footer now sits outside the scrolling area, so nothing can scroll or slide over it.
 */
describe('Modal footer (#747)', () => {
  test('renders the footer outside the area that scrolls', () => {
    render(
      <TestProviders>
        <Modal title="Modifier" onClose={() => {}} footer={<button type="button">Appliquer</button>}>
          <p>Contenu</p>
        </Modal>
      </TestProviders>,
    );

    const apply = screen.getByRole('button', { name: 'Appliquer' });
    const content = screen.getByText('Contenu');
    expect(content.closest(`.${styles.scroll}`)).not.toBeNull();
    expect(apply.closest(`.${styles.scroll}`)).toBeNull();
    expect(screen.getByRole('dialog')).toContainElement(apply);
  });

  test('without a footer the whole panel scrolls as before', () => {
    render(
      <TestProviders>
        <Modal title="Titre" onClose={() => {}}>
          <p>Contenu</p>
        </Modal>
      </TestProviders>,
    );

    expect(screen.getByText('Contenu').closest(`.${styles.scroll}`)).toBeNull();
  });

  test('the panel with a footer scrolls its body only', () => {
    expect(css).toMatch(/\.withFooter\s*\{[^}]*overflow:\s*hidden/);
    expect(css).toMatch(/\.scroll\s*\{[^}]*min-height:\s*0[^}]*overflow-y:\s*auto/);
  });
});

/**
 * #803: on an iPhone, the « Rang » and « Catégories » sheets of the library opened broken.
 * Their `Modal` was drawn inside the filter chip row, a horizontal scroller, and WebKit places
 * a `position: fixed` descendant of a scroller against it. The dialog now leaves the tree it
 * was opened from, so no ancestor can become the box it is laid out in.
 */
describe('Modal placement (#803)', () => {
  test('is drawn outside the container it is opened from', () => {
    render(
      <TestProviders>
        <div data-testid="scroller" className="scroll-x">
          <Modal title="Rang" onClose={() => {}}>
            <p>Contenu</p>
          </Modal>
        </div>
      </TestProviders>,
    );

    const dialog = screen.getByRole('dialog', { name: 'Rang' });
    expect(screen.getByTestId('scroller')).not.toContainElement(dialog);
    expect(document.body).toContainElement(dialog);
  });

  test('a click inside the dialog does not reach the container it was opened from', () => {
    const onOuterClick = vi.fn();
    render(
      <TestProviders>
        <div onClick={onOuterClick}>
          <Modal title="Rang" onClose={() => {}}>
            <button type="button">Or</button>
          </Modal>
        </div>
      </TestProviders>,
    );

    screen.getByRole('button', { name: 'Or' }).click();
    expect(onOuterClick).not.toHaveBeenCalled();
  });
});
