package zelytra.librarius.imports;

import zelytra.librarius.domain.BookFormat;
import zelytra.librarius.domain.Kind;
import zelytra.librarius.domain.LibraryStatus;
import zelytra.librarius.domain.Ownership;

import java.time.LocalDate;

/**
 * Normalized row coming from an import (scraping or file).
 *
 * @param shelf      the source shelf/list the title sat on, or null — its reading status is
 *                   {@link #status}, and a shelf that is not a plain reading state becomes a
 *                   category on the imported item
 * @param rating     the reader's rating out of five, or null when the source carries none
 * @param acquiredAt when the title entered the source library, or null
 * @param readAt     when the reader finished it (or gave up on it), or null
 * @param isbn13     the ISBN-13 the source names, or null
 * @param pageCount  the length the source names, or null
 * @param rank       the built-in rank the source's own tier stands for ({@code or},
 *                   {@code argent}, {@code bronze}), or null — it takes precedence over the shelf
 * @param kind       the kind the source tells (a manga list, a comics one), or null for a book
 * @param wished     a title the reader wants rather than holds: it goes to the wishlist
 * @param ownership  whether the reader has it, or null for the default (owned) — a volume
 *                   Mangacollec marks read but not held is read and not owned
 * @param format     the physical format the source tells (a box set, a deluxe edition), or null
 * @param readMonthOnly {@link #readAt} is the first of the month the title was read in, the day
 *                   being unknown — Booknode's history names the month alone (#651)
 * @param datesOnly  a row that only dates a title the library already holds, never adds one:
 *                   Booknode's history lists books the reader may have removed since (#651)
 * @param listedAuthor the author as the source writes them when it puts the family name first and
 *                   {@link #author} had to be turned round (#847), or null
 */
public record ImportedBook(String title, String author, String coverUrl, LibraryStatus status,
        String shelf, Integer rating, LocalDate acquiredAt, LocalDate readAt, String isbn13,
        Integer pageCount, String rank, Kind kind, boolean wished, Ownership ownership,
        BookFormat format, boolean readMonthOnly, boolean datesOnly, String listedAuthor) {

    /** A row from a source that writes its authors in reading order. */
    public ImportedBook(String title, String author, String coverUrl, LibraryStatus status,
            String shelf, Integer rating, LocalDate acquiredAt, LocalDate readAt, String isbn13,
            Integer pageCount, String rank, Kind kind, boolean wished, Ownership ownership,
            BookFormat format, boolean readMonthOnly, boolean datesOnly) {
        this(title, author, coverUrl, status, shelf, rating, acquiredAt, readAt, isbn13, pageCount,
                rank, kind, wished, ownership, format, readMonthOnly, datesOnly, null);
    }

    /** The same row from a source that lists the family name first: its author in reading order. */
    ImportedBook familyNameFirst() {
        String read = FamilyNameFirst.inReadingOrder(author);
        return java.util.Objects.equals(read, author) ? this
                : new ImportedBook(title, read, coverUrl, status, shelf, rating, acquiredAt, readAt, isbn13,
                        pageCount, rank, kind, wished, ownership, format, readMonthOnly, datesOnly, author);
    }

    /** A row read off a page that tells the day of a reading, when it tells one. */
    public ImportedBook(String title, String author, String coverUrl, LibraryStatus status,
            String shelf, Integer rating, LocalDate acquiredAt, LocalDate readAt, String isbn13,
            Integer pageCount, String rank, Kind kind, boolean wished, Ownership ownership,
            BookFormat format) {
        this(title, author, coverUrl, status, shelf, rating, acquiredAt, readAt, isbn13, pageCount,
                rank, kind, wished, ownership, format, false, false);
    }

    /** A row from a source that tells no ownership nor format. */
    public ImportedBook(String title, String author, String coverUrl, LibraryStatus status,
            String shelf, Integer rating, LocalDate acquiredAt, LocalDate readAt, String isbn13,
            Integer pageCount, String rank, Kind kind, boolean wished) {
        this(title, author, coverUrl, status, shelf, rating, acquiredAt, readAt, isbn13, pageCount,
                rank, kind, wished, null, null);
    }

    /** A row from a source that tells neither a tier, a kind nor a wish. */
    public ImportedBook(String title, String author, String coverUrl, LibraryStatus status,
            String shelf, Integer rating, LocalDate acquiredAt, LocalDate readAt, String isbn13,
            Integer pageCount) {
        this(title, author, coverUrl, status, shelf, rating, acquiredAt, readAt, isbn13, pageCount,
                null, null, false);
    }

    /** A row carrying only the four fields every source has; the rest default to none. */
    public ImportedBook(String title, String author, String coverUrl, LibraryStatus status) {
        this(title, author, coverUrl, status, null, null, null);
    }

    /** A row with no reading date, ISBN or length — what a Booknode row carries. */
    public ImportedBook(String title, String author, String coverUrl, LibraryStatus status,
            String shelf, Integer rating, LocalDate acquiredAt) {
        this(title, author, coverUrl, status, shelf, rating, acquiredAt, null, null, null);
    }
}
