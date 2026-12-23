import i18n from 'i18next';
import { postApiCatalogEditsCovers } from '../../api/generated/librarius';
import { apiErrorStatus } from '../apiClient';
import fr from './cover.fr.json';
import en from './cover.en.json';

// The `cover:` namespace rides with the lazy screens that read it (#663).
i18n.addResourceBundle('fr', 'cover', fr, true, true);
i18n.addResourceBundle('en', 'cover', en, true, true);

/** Sends a prepared cover and answers its address, for the `coverUrl` of a book or a series. */
export async function uploadCover(picture: Blob): Promise<string> {
  const { url } = await postApiCatalogEditsCovers(picture);
  if (!url) throw new Error('no address');
  return url;
}

/** What to tell the reader when {@link uploadCover} fails. */
export function coverErrorKey(error: unknown) {
  switch (apiErrorStatus(error)) {
    case 413:
      return 'cover:errors.tooBig';
    case 415:
      return 'cover:errors.unreadable';
    case 429:
      return 'cover:errors.quota';
    default:
      return 'cover:errors.failed';
  }
}
