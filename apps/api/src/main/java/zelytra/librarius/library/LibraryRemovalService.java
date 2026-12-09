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
 *
 * <p>A work typed by hand that nobody holds nor wishes any more leaves the shared catalog with
 * its last copy (#772): no provider vouches for it, and a made-up title must not linger there
 * for the next reader's search to find.
 */
@ApplicationScoped
public class LibraryRemovalService {

    @Inject
    LibraryItemRepository items;

    @Inject
    FeedService feed;

    @Inject
    jakarta.persistence.EntityManager em;

    /** Deletes the caller's title; whether there was one. */
    @Transactional
    public boolean remove(String userId, UUID itemId) {
        LibraryItem item = items.findOwned(userId, itemId).orElse(null);
        if (item == null) {
            return false;
        }
        UUID editionId = item.edition.id;
        UUID workId = item.edition.work.id;
        // A bulk delete, as before: the rows that hang off a title go by their own cascades.
        items.deleteOwned(userId, itemId);
        feed.forget(userId, editionId, FeedService.Type.values());
        forgetUnheldManualWork(workId);
        return true;
    }

    /** Deletes the work, its editions with it, when no provider knows it and nobody has a stake in it. */
    public void forgetUnheldManualWork(UUID workId) {
        em.createNativeQuery("""
                        delete from work w
                        where w.id = :work
                          and w.provider is null
                          and not exists (select 1 from edition e where e.work_id = w.id and e.provider is not null)
                          and not exists (select 1 from edition e join library_item li on li.edition_id = e.id
                                          where e.work_id = w.id)
                          and not exists (select 1 from edition e join wishlist_item wi on wi.edition_id = e.id
                                          where e.work_id = w.id)""")
                .setParameter("work", workId)
                .executeUpdate();
    }
}
