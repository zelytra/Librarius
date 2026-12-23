package zelytra.librarius.covers;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import jakarta.transaction.Transactional;
import zelytra.librarius.domain.UploadedCover;

import java.util.Optional;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Covers sent by members (#198). An upload is a picture with an address and nothing more: it
 * reaches a book or a series as the {@code coverUrl} of a catalog edit, which attributes it, has
 * it reviewed and can take it back.
 */
@ApplicationScoped
public class UploadedCoverService {

    private static final String PATH = "/api/covers/uploads/";
    private static final Pattern URL = Pattern.compile(
            Pattern.quote(PATH) + "([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})");
    /** Sharp on the detail screen of a dense phone; the BnF's thumbnails are 400 high. */
    static final int MAX_SIDE = 600;
    private static final float QUALITY = 0.82f;

    @Inject
    EntityManager em;

    /** Stores the picture and answers the address it is served at. */
    @Transactional
    public String store(byte[] upload) {
        UploadedCover cover = new UploadedCover();
        cover.content = CoverService.fit(ImageUploads.decode(upload), MAX_SIDE, MAX_SIDE, QUALITY);
        em.persist(cover);
        return PATH + cover.id;
    }

    @Transactional
    public Optional<byte[]> read(UUID id) {
        return Optional.ofNullable(em.find(UploadedCover.class, id)).map(cover -> cover.content);
    }

    /** Whether {@code url} is the address of a cover that was uploaded here. */
    public boolean exists(String url) {
        return idOf(url).map(id -> em.find(UploadedCover.class, id)).isPresent();
    }

    /**
     * Stops serving the cover at {@code url} — refused or reverted, it must not stay public at an
     * address its author knows — unless a book or a series still shows it. Any other URL is left
     * alone.
     */
    @Transactional
    public void discardIfUnused(String url) {
        idOf(url).ifPresent(id -> em.createQuery("""
                        delete from UploadedCover c where c.id = :id
                          and not exists (select 1 from Edition e where e.coverUrl = :url)
                          and not exists (select 1 from Series s where s.coverUrl = :url)""")
                .setParameter("id", id)
                .setParameter("url", url)
                .executeUpdate());
    }

    private static Optional<UUID> idOf(String url) {
        Matcher matcher = URL.matcher(url == null ? "" : url);
        return matcher.matches() ? Optional.of(UUID.fromString(matcher.group(1))) : Optional.empty();
    }
}
