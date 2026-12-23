package zelytra.librarius.imports;

import org.junit.jupiter.api.Test;
import zelytra.librarius.domain.LibraryStatus;

import java.time.LocalDate;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;

/** Lenient CSV parsing (FR/EN headers, "," or ";" separator). */
class ImportCsvTest {

    @Test
    void parsesFrenchSemicolonCsvWithStatus() {
        String csv = """
                Titre;Auteur;Statut
                Fourth Wing;Rebecca Yarros;Lu
                Iron Flame;Rebecca Yarros;En cours
                """;
        List<ImportedBook> books = ImportService.parseCsv(csv);
        assertEquals(2, books.size());
        assertEquals("Fourth Wing", books.get(0).title());
        assertEquals("Rebecca Yarros", books.get(0).author());
        assertEquals(LibraryStatus.READ, books.get(0).status());
        assertEquals(LibraryStatus.READING, books.get(1).status());
    }

    /**
     * The shelf a book sits on <em>before</em> it is opened is called {@code to-read} —
     * everywhere, Goodreads included, and now in this application's own CSV export. It
     * contains the word "read" without meaning it, and used to come back marked as read: an
     * exported library re-imported itself as entirely finished.
     */
    @Test
    void aBookOnTheToReadShelfIsNotImportedAsRead() {
        String csv = """
                Title,Author,Exclusive Shelf
                Ravage,René Barjavel,to-read
                La Horde du Contrevent,Alain Damasio,à lire
                Fourth Wing,Rebecca Yarros,read
                Iron Flame,Rebecca Yarros,currently-reading
                """;
        List<ImportedBook> books = ImportService.parseCsv(csv);
        assertEquals(4, books.size());
        assertEquals(LibraryStatus.TO_READ, books.get(0).status());
        assertEquals(LibraryStatus.TO_READ, books.get(1).status());
        assertEquals(LibraryStatus.READ, books.get(2).status());
        assertEquals(LibraryStatus.READING, books.get(3).status());
    }

    /**
     * A book given up on comes back as such. Goodreads has no shelf for it, so the wording
     * belongs to whoever exported the file: {@code abandoned} is what this application
     * writes, {@code dnf} what the English-speaking sites settled on, and a French list says
     * "Abandonné". None of them contains "read", so all three used to land on the to-read
     * pile — the same silent downgrade the test above locks down in the other direction.
     */
    @Test
    void aBookGivenUpOnIsImportedAsAbandoned() {
        String csv = """
                Title,Author,Exclusive Shelf
                Ravage,René Barjavel,abandoned
                La Horde du Contrevent,Alain Damasio,Abandonné
                Fourth Wing,Rebecca Yarros,DNF
                Iron Flame,Rebecca Yarros,lecture en cours abandonnée
                """;
        List<ImportedBook> books = ImportService.parseCsv(csv);
        assertEquals(4, books.size());
        for (ImportedBook book : books) {
            assertEquals(LibraryStatus.ABANDONED, book.status(), book.title());
        }
    }

    @Test
    void readsTheRatingAndTheDate() {
        String csv = """
                Title,Author,Exclusive Shelf,My Rating,Date Read
                Fourth Wing,Rebecca Yarros,read,4,2024-03-12
                Iron Flame,Rebecca Yarros,read,5,12/04/2024
                """;
        List<ImportedBook> books = ImportService.parseCsv(csv);

        assertEquals(Integer.valueOf(4), books.get(0).rating());
        // A "Date Read" is when the book was finished, not when it was bought.
        assertEquals(LocalDate.of(2024, 3, 12), books.get(0).readAt());
        assertEquals(null, books.get(0).acquiredAt());
        assertEquals(Integer.valueOf(5), books.get(1).rating());
        assertEquals(LocalDate.of(2024, 4, 12), books.get(1).readAt());
    }

    @Test
    void keepsTheDayAddedApartFromTheDayRead() {
        String csv = """
                Title,Author,Exclusive Shelf,Date Read,Date Added,ISBN13,Number of Pages
                Fourth Wing,Rebecca Yarros,read,2024/03/12,2023/12/25,"=""9781649374042""\",498
                Iron Flame,Rebecca Yarros,to-read,,2024/01/02,,
                """;
        List<ImportedBook> books = ImportService.parseCsv(csv);

        assertEquals(LocalDate.of(2024, 3, 12), books.get(0).readAt());
        assertEquals(LocalDate.of(2023, 12, 25), books.get(0).acquiredAt());
        assertEquals("9781649374042", books.get(0).isbn13());
        assertEquals(Integer.valueOf(498), books.get(0).pageCount());
        assertEquals(null, books.get(1).readAt());
        assertEquals(LocalDate.of(2024, 1, 2), books.get(1).acquiredAt());
    }

    @Test
    void readsABareDateAsTheReadingDateOfAReadTitleOnly() {
        String csv = """
                titre;auteur;statut;date
                Dune;Frank Herbert;lu;2023-07-14
                L'Apprenti assassin;Robin Hobb;à lire;2024-01-05
                """;
        List<ImportedBook> books = ImportService.parseCsv(csv);

        assertEquals(LocalDate.of(2023, 7, 14), books.get(0).readAt());
        assertEquals(null, books.get(0).acquiredAt());
        assertEquals(null, books.get(1).readAt());
        assertEquals(LocalDate.of(2024, 1, 5), books.get(1).acquiredAt());
    }

    @Test
    void splitsTheSeriesOutOfAnImportedTitle() {
        assertEquals(new ImportTitle("The Way of Kings", "The Stormlight Archive", 1),
                ImportTitle.parse("The Way of Kings (The Stormlight Archive, #1)"));
        assertEquals(new ImportTitle("One Piece Tome 3", "One Piece", 3),
                ImportTitle.parse("One Piece Tome 3"));
        assertEquals(new ImportTitle("Dune", null, null), ImportTitle.parse("Dune"));
        // A novella numbered between two volumes is no volume.
        assertEquals(new ImportTitle("Edgedancer (The Stormlight Archive, #2.5)", null, null),
                ImportTitle.parse("Edgedancer (The Stormlight Archive, #2.5)"));
    }

    /** Only Babelio lists the family name first: another site's file is read as it is. */
    @Test
    void keepsTheAuthorsOfAnotherFileInTheirOrder() {
        ImportedBook book = ImportService.parseCsv("""
                Titre;Auteur;Statut
                Dune;Frank Herbert;Lu
                """).get(0);

        assertEquals("Frank Herbert", book.author());
        assertEquals(null, book.listedAuthor());
    }

    /**
     * The file as Babelio really writes it (#845): a backtick in « Date d`entrée », a time after
     * the date, the family name first, half stars, and codes of its own where an ISBN is missing.
     */
    @Test
    void readsTheHeaderAndTheValuesOfARealBabelioExport() {
        String csv = """
                "ISBN";"Titre";"Auteur";"Editeur";"Date de publication";"Date d`entrée dans Babelio";"Statut";"Note"
                "9782070360024";"L'Étranger";"Camus Albert";"Folio";"1971-12-01";"2025-06-08 13:59:39";"Lu";"4.5"
                "SI17662053083";"Les Fleurs du mal";"Baudelaire Charles";"Folio";"2020-10-01";"2025-06-09 09:00:00";"A lire";"0.0"
                "978B07DR9WGN1";"Candide";"Voltaire";"Folio";"2018-06-13";"2025-06-10 09:00:00";"En cours";"0.0"
                """;
        List<ImportedBook> books = ImportService.parseCsv(csv);

        assertEquals(List.of(LocalDate.of(2025, 6, 8), LocalDate.of(2025, 6, 9), LocalDate.of(2025, 6, 10)),
                books.stream().map(ImportedBook::acquiredAt).toList());
        // In reading order (#847), the line of the file kept to find what an earlier import wrote.
        assertEquals(List.of("Albert Camus", "Charles Baudelaire", "Voltaire"),
                books.stream().map(ImportedBook::author).toList());
        assertEquals("Camus Albert", books.get(0).listedAuthor());
        assertEquals(null, books.get(2).listedAuthor());
        assertEquals("9782070360024", books.get(0).isbn13());
        // A code of Babelio's is no ISBN: nothing may be looked up with it.
        assertEquals(null, books.get(1).isbn13());
        assertEquals(null, books.get(2).isbn13());
        assertEquals(List.of(LibraryStatus.READ, LibraryStatus.TO_READ, LibraryStatus.READING),
                books.stream().map(ImportedBook::status).toList());
        assertEquals(null, books.get(1).rating());
    }

    /**
     * Babelio's own export (#836), « Exporter ma bibliothèque » and « Exporter ma wishlist »: a
     * wished book keeps the site's older word, « Pense-bête ». It is wanted, not held.
     */
    @Test
    void readsABabelioExportAndFilesItsWishesOnTheWishlist() {
        String csv = """
                "ISBN";"Titre";"Auteur";"Editeur";"Date de publication";"Date d'entrée dans Babelio";"Statut";"Note"
                "9782266320481";"Dune";"Herbert Frank";"Pocket";"2021-03-11";"2024-05-02";"Lu";"4"
                "9782070360024";"L'Étranger";"Camus Albert";"Gallimard";"1971-12-01";"03/06/2024";"A lire";"0"
                "9782253006329";"Vingt mille lieues sous les mers";"Verne Jules";"Le Livre de Poche";"";"2024-07-01";"Pense-bête";""
                """;
        List<ImportedBook> books = ImportService.parseCsv(csv);

        assertEquals(3, books.size());
        assertEquals("Dune", books.get(0).title());
        assertEquals("9782266320481", books.get(0).isbn13());
        assertEquals(LibraryStatus.READ, books.get(0).status());
        assertEquals(Integer.valueOf(4), books.get(0).rating());
        // The day it joined Babelio, never a reading date the file does not hold.
        assertEquals(LocalDate.of(2024, 5, 2), books.get(0).acquiredAt());
        assertEquals(null, books.get(0).readAt());
        assertEquals(LibraryStatus.TO_READ, books.get(1).status());
        assertEquals(LocalDate.of(2024, 6, 3), books.get(1).acquiredAt());
        assertEquals(null, books.get(1).rating());
        assertEquals(List.of(false, false, true), books.stream().map(ImportedBook::wished).toList());
        // A state of the book, not a list of the reader's: no category comes out of it.
        assertEquals(null, books.get(2).shelf());
    }

    @Test
    void aWishlistStatusIsAWishWhateverItsSpelling() {
        String csv = """
                Titre;Statut
                Dune;Wishlist
                Fondation;pense-bete
                Hyperion;Romance
                """;
        assertEquals(List.of(true, true, false),
                ImportService.parseCsv(csv).stream().map(ImportedBook::wished).toList());
    }
}
