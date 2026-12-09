package zelytra.librarius.web;

import io.quarkus.security.Authenticated;
import jakarta.inject.Inject;
import jakarta.validation.Valid;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.DELETE;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.NotFoundException;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import zelytra.librarius.security.CurrentUser;
import zelytra.librarius.series.SeriesService;
import zelytra.librarius.web.ApiDtos.SeriesDetailDto;
import zelytra.librarius.web.ApiDtos.SeriesMissingDto;
import zelytra.librarius.web.ApiDtos.SeriesReviewDto;
import zelytra.librarius.web.ApiDtos.SeriesReviewUpsertDto;
import zelytra.librarius.web.ApiDtos.SeriesSummaryDto;

import java.util.List;
import java.util.UUID;

/**
 * The series the user has a stake in.
 *
 * <p>A series is shared catalog data, but it becomes visible to a user only once they own a
 * volume of it or follow it. An identifier outside that set answers 404 like an unknown
 * one: a 403 would confirm that the series exists in someone else's collection.
 */
@Path("/api/series")
@Authenticated
@Produces(MediaType.APPLICATION_JSON)
public class SeriesResource {

    @Inject
    CurrentUser currentUser;

    @Inject
    SeriesService series;

    /** Series owned or followed by the user, with where they stand in each run. */
    @GET
    public List<SeriesSummaryDto> list() {
        return series.listForUser(currentUser.id());
    }

    /**
     * A series and the state of each of its volumes.
     *
     * @throws NotFoundException when the series does not exist, or is not the caller's
     */
    @GET
    @Path("/{id}")
    public SeriesDetailDto get(@PathParam("id") UUID id) {
        return series.detail(currentUser.id(), id).orElseThrow(NotFoundException::new);
    }

    /**
     * Volumes missing from the user's run: those below the highest volume they own that are
     * not in their collection. Owning 1, 2 and 5 reports 3 and 4.
     */
    @GET
    @Path("/{id}/missing")
    public SeriesMissingDto missing(@PathParam("id") UUID id) {
        return series.missing(currentUser.id(), id).orElseThrow(NotFoundException::new);
    }

    /** Starts following the series. Idempotent. */
    @PUT
    @Path("/{id}/follow")
    public Response follow(@PathParam("id") UUID id) {
        currentUser.require();
        return series.follow(currentUser.id(), id)
                ? Response.noContent().build()
                : Response.status(Response.Status.NOT_FOUND).build();
    }

    /** Stops following the series. Idempotent. */
    @DELETE
    @Path("/{id}/follow")
    public Response unfollow(@PathParam("id") UUID id) {
        return series.unfollow(currentUser.id(), id)
                ? Response.noContent().build()
                : Response.status(Response.Status.NOT_FOUND).build();
    }

    /**
     * The caller's own rating and review of the series (#190), exactly as private as the
     * per-title review (#48): returned to nobody else, and never folded into a shared score.
     *
     * <p>No review yet is not an error (#765): it answers 204, so opening a series no longer logs
     * a failed request on every screen.
     *
     * @throws NotFoundException when the series is not visible to the caller
     */
    @GET
    @Path("/{id}/review")
    @org.eclipse.microprofile.openapi.annotations.responses.APIResponse(responseCode = "200",
            content = @org.eclipse.microprofile.openapi.annotations.media.Content(
                    mediaType = MediaType.APPLICATION_JSON,
                    schema = @org.eclipse.microprofile.openapi.annotations.media.Schema(implementation = SeriesReviewDto.class)))
    @org.eclipse.microprofile.openapi.annotations.responses.APIResponse(responseCode = "204",
            description = "The caller has not reviewed the series yet")
    public Response getReview(@PathParam("id") UUID id) {
        if (!series.isVisible(currentUser.id(), id)) {
            throw new NotFoundException();
        }
        return series.review(currentUser.id(), id)
                .map(review -> Response.ok(review).build())
                .orElseGet(() -> Response.noContent().build());
    }

    /**
     * Writes the caller's own rating and review of the series, creating it on the first call
     * and replacing it on every one after.
     *
     * <p>An identifier belonging to a series the caller does not own or follow answers 404,
     * like an unknown one.
     */
    @PUT
    @Path("/{id}/review")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response putReview(@PathParam("id") UUID id, @Valid SeriesReviewUpsertDto dto) {
        currentUser.require();
        return series.rate(currentUser.id(), id, dto.rating(), blankToNull(dto.review()), dto.shared())
                .map(review -> Response.ok(review).build())
                .orElseGet(() -> Response.status(Response.Status.NOT_FOUND).build());
    }

    @Inject
    zelytra.librarius.social.SharedReviewService sharedReviews;

    /**
     * The reviews readers shared on this series (#206), gated like every other piece of
     * another member's activity (#201): not every signed-in account, only those who can see
     * the author, and never across a block.
     */
    @GET
    @Path("/{id}/reviews")
    public ApiDtos.SharedReviewsDto reviews(@PathParam("id") UUID id) {
        currentUser.require();
        return sharedReviews.ofSeries(currentUser.id(), id);
    }

    /**
     * The average shared rating of each volume (#379), for the heatmap over the volume grid:
     * gated like {@link #reviews}, per author. Volumes nobody visible rated are absent; an
     * unknown series answers an empty list, as one nobody rated does.
     */
    @GET
    @Path("/{id}/volume-ratings")
    public java.util.List<ApiDtos.VolumeRatingDto> volumeRatings(@PathParam("id") UUID id) {
        currentUser.require();
        return sharedReviews.ofSeriesVolumes(currentUser.id(), id);
    }

    /** Deletes the caller's own review of the series. Idempotent. */
    @DELETE
    @Path("/{id}/review")
    public Response deleteReview(@PathParam("id") UUID id) {
        return series.deleteReview(currentUser.id(), id)
                ? Response.noContent().build()
                : Response.status(Response.Status.NOT_FOUND).build();
    }

    /** An empty text area means "no review", not a row holding an empty string. */
    private static String blankToNull(String text) {
        return text == null || text.isBlank() ? null : text.trim();
    }

    @Inject
    zelytra.librarius.domain.repository.LibraryItemRepository libraryItems;

    @Inject
    zelytra.librarius.domain.repository.RankCategoryRepository categories;

    /**
     * Files every volume of the series the caller holds under one category, or none (#451):
     * the run then sits on that shelf as a whole. 404 when the caller holds nothing of it.
     */
    @PUT
    @Path("/{id}/rank")
    @jakarta.ws.rs.Consumes(MediaType.APPLICATION_JSON)
    @jakarta.transaction.Transactional
    public Response rank(@PathParam("id") UUID id, ApiDtos.RankAssignDto dto) {
        zelytra.librarius.domain.RankCategory category = null;
        if (dto != null && dto.categoryId() != null) {
            category = categories.findForUser(currentUser.id(), dto.categoryId()).orElse(null);
            if (category == null) {
                return Response.status(Response.Status.BAD_REQUEST).build();
            }
        }
        int moved = libraryItems.rankSeries(currentUser.id(), id, category);
        return moved == 0 ? Response.status(Response.Status.NOT_FOUND).build() : Response.noContent().build();
    }
}
