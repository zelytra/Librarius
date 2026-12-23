package zelytra.librarius.catalog;

import com.fasterxml.jackson.annotation.JsonInclude;
import org.eclipse.microprofile.openapi.annotations.media.Schema;

import java.time.LocalDate;
import java.util.List;

/**
 * Normalized external catalog result, independent of the provider.
 * Used directly as the response DTO (serialized as-is), and as the payload of the persistent
 * catalog cache.
 *
 * @param alternativeTitles the other names the provider knows the result by — AniList's native and
 *                          romaji titles and synonyms, which is how "L'Attaque des Titans" is
 *                          recognised as Shingeki no Kyojin. Read by the ranking and carried
 *                          through the cache, never sent to a client: {@link CatalogService}
 *                          drops them from what it answers.
 */
public record CatalogResult(
        String kind,
        String title,
        String authors,
        Integer year,
        String coverUrl,
        String synopsis,
        String isbn13,
        String publisher,
        String language,
        LocalDate releaseDate,
        String seriesTitle,
        Integer volumeNumber,
        Integer pageCount,
        String provider,
        String providerRef,
        Integer popularity,
        @JsonInclude(JsonInclude.Include.NON_EMPTY) @Schema(hidden = true) List<String> alternativeTitles) {

    public CatalogResult {
        // Absent from an answer cached before the field existed, and from most providers'.
        alternativeTitles = alternativeTitles == null ? List.of() : List.copyOf(alternativeTitles);
    }

    /** Every field but {@link #alternativeTitles}, which only AniList knows. */
    public CatalogResult(String kind, String title, String authors, Integer year, String coverUrl,
            String synopsis, String isbn13, String publisher, String language,
            LocalDate releaseDate, String seriesTitle, Integer volumeNumber, Integer pageCount,
            String provider, String providerRef, Integer popularity) {
        this(kind, title, authors, year, coverUrl, synopsis, isbn13, publisher, language,
                releaseDate, seriesTitle, volumeNumber, pageCount, provider, providerRef, popularity, List.of());
    }

    /**
     * Every field but {@link #popularity}: what a provider with no notion of how widely a
     * work is published builds (BnF, AniList, the edition lookups).
     */
    public CatalogResult(String kind, String title, String authors, Integer year, String coverUrl,
            String synopsis, String isbn13, String publisher, String language,
            LocalDate releaseDate, String seriesTitle, Integer volumeNumber, Integer pageCount,
            String provider, String providerRef) {
        this(kind, title, authors, year, coverUrl, synopsis, isbn13, publisher, language,
                releaseDate, seriesTitle, volumeNumber, pageCount, provider, providerRef, null);
    }

    /** The same result with a popularity: how many editions the work has, when a provider knows. */
    public CatalogResult withPopularity(Integer value) {
        return new CatalogResult(kind, title, authors, year, coverUrl, synopsis, isbn13, publisher,
                language, releaseDate, seriesTitle, volumeNumber, pageCount, provider, providerRef, value,
                alternativeTitles);
    }

    /** The same result filed under another kind — a BnF record AniList knows as a manga. */
    public CatalogResult withKind(String value) {
        return new CatalogResult(value, title, authors, year, coverUrl, synopsis, isbn13, publisher,
                language, releaseDate, seriesTitle, volumeNumber, pageCount, provider, providerRef, popularity,
                alternativeTitles);
    }

    /** The same result under these other names. */
    public CatalogResult withAlternativeTitles(List<String> value) {
        return new CatalogResult(kind, title, authors, year, coverUrl, synopsis, isbn13, publisher,
                language, releaseDate, seriesTitle, volumeNumber, pageCount, provider, providerRef, popularity,
                value);
    }

    /**
     * The result a provider builds when it carries no series, volume or page count — AniList,
     * the edition lookups and every test fixture. Keeps those call sites at the original twelve
     * arguments while the canonical constructor gains the three enrichment fields.
     */
    public CatalogResult(String kind, String title, String authors, Integer year, String coverUrl,
            String synopsis, String isbn13, String publisher, String language,
            LocalDate releaseDate, String provider, String providerRef) {
        this(kind, title, authors, year, coverUrl, synopsis, isbn13, publisher, language,
                releaseDate, null, null, null, provider, providerRef, null);
    }
}
