package zelytra.librarius.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.OffsetDateTime;
import java.util.UUID;

/** A cover sent by a member (#198), as re-encoded by {@code covers.UploadedCoverService}. */
@Entity
@Table(name = "uploaded_cover")
public class UploadedCover {

    @Id
    public UUID id = UUID.randomUUID();

    @Column(nullable = false)
    public byte[] content;

    @Column(name = "created_at", nullable = false)
    public OffsetDateTime createdAt = OffsetDateTime.now();
}
