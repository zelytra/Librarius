package zelytra.librarius.library;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.transaction.Transactional;
import zelytra.librarius.domain.LibraryItem;
import zelytra.librarius.domain.repository.LibraryItemRepository;
import zelytra.librarius.social.FeedService;

import java.util.UUID;

/**
 * Deleting a title from a reader's library, and what goes with it: the feed events it posted
 * (#775) — « a terminé », its shared review, its wish — which would otherwise keep showing to
 * followers a book the reader chose to remove. Achievements already unlocked are kept.
 */
@ApplicationScoped
public class LibraryRemovalService {

    @Inject
    LibraryItemRepository items;

    @Inject
    FeedService feed;

    /** Deletes the caller's title; whether there was one. */
    @Transactional
    public boolean remove(String userId, UUID itemId) {
        LibraryItem item = items.findOwned(userId, itemId).orElse(null);
        if (item == null) {
            return false;
        }
        UUID editionId = item.edition.id;
        // A bulk delete, as before: the rows that hang off a title go by their own cascades.
        items.deleteOwned(userId, itemId);
        feed.forget(userId, editionId, FeedService.Type.values());
        return true;
    }
}
