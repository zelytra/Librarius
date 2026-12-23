package zelytra.librarius.web;

import jakarta.annotation.security.PermitAll;
import jakarta.inject.Inject;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.NotFoundException;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.core.Response;
import org.eclipse.microprofile.openapi.annotations.Operation;
import zelytra.librarius.covers.CoverService;
import zelytra.librarius.covers.UploadedCoverService;

import java.util.Optional;
import java.util.UUID;

/**
 * The covers this API serves itself: resized, cached thumbnails of those the BnF holds, and those
 * members sent (#198).
 *
 * <p>Anonymous ({@code @PermitAll}, the rest of the API being {@code @Authenticated}): an
 * {@code <img>} cannot send a bearer token, and a catalogue cover is not user data. Nothing is
 * scoped by user here because nothing user-owned is read; a cover still waiting for its review
 * is reachable only by who knows its random id.
 * Hidden from the OpenAPI schema: binary endpoints no generated client calls.
 */
@Path("/api/covers")
@PermitAll
public class CoverResource {

    @Inject
    CoverService covers;

    @Inject
    UploadedCoverService uploads;

    @GET
    @Path("/bnf/{ark}")
    @Operation(hidden = true)
    public Response bnf(@PathParam("ark") String ark) {
        Optional<byte[]> cover = CoverService.isValid(ark) ? covers.bnfCover(ark) : Optional.empty();
        if (cover.isPresent()) {
            return Response.ok(cover.get(), "image/jpeg")
                    .header("Cache-Control", "public, max-age=2592000, immutable")
                    .build();
        }
        return Response.status(Response.Status.NOT_FOUND)
                .header("Cache-Control", "public, max-age=86400")
                .build();
    }

    /** Served so that a browser can only ever show it as an image, like a profile picture. */
    @GET
    @Path("/uploads/{id}")
    @Operation(hidden = true)
    public Response uploaded(@PathParam("id") UUID id) {
        byte[] image = uploads.read(id).orElseThrow(NotFoundException::new);
        return Response.ok(image, "image/jpeg")
                .header("X-Content-Type-Options", "nosniff")
                .header("Content-Security-Policy", "default-src 'none'")
                .header("Content-Disposition", "inline")
                .header("Cache-Control", "public, max-age=2592000, immutable")
                .build();
    }
}
