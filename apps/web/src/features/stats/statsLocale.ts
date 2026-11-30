import i18n from 'i18next';
import fr from './stats.fr.json';
import en from './stats.en.json';

/**
 * The `stats:` namespace (#663), registered by every file that reads it — the Stats screen's sections — so whichever
 * loads first brings the words with it. They ride with the lazy chunk rather than the bundled
 * French locale, whose first payload sits on #79's 200 kB ceiling.
 */
i18n.addResourceBundle('fr', 'stats', fr, true, true);
i18n.addResourceBundle('en', 'stats', en, true, true);
