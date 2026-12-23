package zelytra.librarius.account;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import jakarta.transaction.Transactional;
import zelytra.librarius.covers.ImageUploads;
import zelytra.librarius.domain.AppUser;
import zelytra.librarius.domain.repository.UserBlockRepository;

import java.awt.Color;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.util.List;
import java.util.Optional;

/**
 * Profile pictures (#500). The upload is checked by {@link ImageUploads} and never stored as it
 * came: it is cropped to its centre square and re-encoded as a 256-pixel JPEG.
 *
 * <p>Reading follows the display name's rule (#201): any signed-in member, never across a block.
 */
@ApplicationScoped
public class AvatarService {

    static final int SIZE = 256;
    private static final float QUALITY = 0.85f;

    @Inject
    EntityManager em;

    @Inject
    UserBlockRepository blocks;

    @Transactional
    public void store(String userId, byte[] upload) {
        byte[] content = reencode(ImageUploads.decode(upload));
        AppUser user = em.find(AppUser.class, userId);
        em.createNativeQuery("""
                        insert into user_avatar (user_id, content, updated_at) values (:user, :content, now())
                        on conflict (user_id) do update set content = excluded.content, updated_at = now()""")
                .setParameter("user", userId)
                .setParameter("content", content)
                .executeUpdate();
        user.avatarVersion = System.currentTimeMillis();
    }

    @Transactional
    public void remove(String userId) {
        em.createNativeQuery("delete from user_avatar where user_id = :user").setParameter("user", userId)
                .executeUpdate();
        AppUser user = em.find(AppUser.class, userId);
        if (user != null) {
            user.avatarVersion = null;
        }
    }

    /** A member's picture as the viewer may see it: none for an unknown member or across a block. */
    @Transactional
    public Optional<byte[]> read(String viewerId, String memberId) {
        if (!viewerId.equals(memberId) && blocks.isBlockBetween(viewerId, memberId)) {
            return Optional.empty();
        }
        @SuppressWarnings("unchecked")
        List<byte[]> rows = em.createNativeQuery("select content from user_avatar where user_id = :user")
                .setParameter("user", memberId)
                .getResultList();
        return rows.stream().findFirst();
    }

    /** The centre square, scaled to {@link #SIZE}, as a JPEG with no metadata. */
    private static byte[] reencode(BufferedImage image) {
        int side = Math.min(image.getWidth(), image.getHeight());
        int x = (image.getWidth() - side) / 2;
        int y = (image.getHeight() - side) / 2;
        BufferedImage out = new BufferedImage(SIZE, SIZE, BufferedImage.TYPE_INT_RGB);
        var g = out.createGraphics();
        try {
            g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
            g.setRenderingHint(RenderingHints.KEY_RENDERING, RenderingHints.VALUE_RENDER_QUALITY);
            g.drawImage(image, 0, 0, SIZE, SIZE, x, y, x + side, y + side, Color.WHITE, null);
        } finally {
            g.dispose();
        }
        return ImageUploads.jpeg(out, QUALITY);
    }
}
