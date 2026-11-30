import i18n from 'i18next';
import fr from './catalogEdit.fr.json';
import en from './catalogEdit.en.json';

/**
 * The `catalogEdit:` namespace (#663), registered by every file that reads it — the catalog edit form and the admin review of its edits — so whichever
 * loads first brings the words with it. They ride with the lazy chunk rather than the bundled
 * French locale, whose first payload sits on #79's 200 kB ceiling.
 */
i18n.addResourceBundle('fr', 'catalogEdit', fr, true, true);
i18n.addResourceBundle('en', 'catalogEdit', en, true, true);
