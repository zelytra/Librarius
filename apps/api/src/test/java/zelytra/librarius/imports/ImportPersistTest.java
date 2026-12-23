package zelytra.librarius.imports;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.Test;
import zelytra.librarius.domain.AppUser;
import zelytra.librarius.domain.LibraryItem;
import zelytra.librarius.domain.repository.LibraryItemRepository;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;

/** The import writing a title's rating, acquisition date and shelf-category through to the item. */
@QuarkusTest
class ImportPersistTest {

    @Inject
    ImportService imports;

    @Inject
    LibraryItemRepository items;

    @Inject
    EntityManager em;

    @Inject
    zelytra.librarius.catalog.CatalogEntryService catalog;

    @Inject
    zelytra.librarius.domain.repository.WishlistItemRepository wishes;

    @Test
    void importsRatingDateAndAShelfCategory() {
        String userId = "import-" + UUID.randomUUID();
        // library_item.user_id and rank_category.user_id are both foreign keys onto app_user, so
        // the account has to exist before its library can be imported — as it does in production,
        // where the row is created the first time the member signs in.
        QuarkusTransaction.requiringNew().run(() -> {
            AppUser user = new AppUser();
            user.id = userId;
            user.displayName = "Import fixture";
            em.persist(user);
        });

        String csv = """
                Title,Author,Exclusive Shelf,My Rating,Date Read
                Fourth Wing,Rebecca Yarros,favorites,4,2024-03-12
                """;

        imports.importFromCsv(userId, csv);

        QuarkusTransaction.requiringNew().run(() -> {
            List<LibraryItem> owned = items.listByUser(userId);
            assertEquals(1, owned.size());
            LibraryItem item = owned.get(0);
            assertEquals(Double.valueOf(4), item.rating);
            // A dated reading: the title is read, finished on that day, and counted in the
            // reading history rather than filed as an acquisition.
            assertEquals(zelytra.librarius.domain.LibraryStatus.READ, item.status);
            assertNotNull(item.progress);
            assertEquals(LocalDate.of(2024, 3, 12), item.progress.finishedAt);
            assertEquals(Integer.valueOf(100), item.progress.percent);
            // "favorites" is not a reading state, so it becomes one of the item's categories
            // (#646) — not its rank, which is a built-in shelf.
            assertEquals(null, item.rankCategory);
            assertEquals(List.of("favorites"), item.categories.stream().map(c -> c.label).toList());
            // Coloured like a category made by hand (#648): without one it showed no selection.
            assertNotNull(item.categories.iterator().next().color);
        });
    }

    @Test
    void filesAnImportedVolumeUnderItsSeries() {
        String userId = "import-" + UUID.randomUUID();
        QuarkusTransaction.requiringNew().run(() -> {
            AppUser user = new AppUser();
            user.id = userId;
            user.displayName = "Import fixture";
            em.persist(user);
        });
        String series = "Import Saga " + UUID.randomUUID();

        imports.importFromCsv(userId, "titre;auteur;statut\n" + series + " Tome 2;A. Author;à lire\n");

        QuarkusTransaction.requiringNew().run(() -> {
            LibraryItem item = items.listByUser(userId).get(0);
            assertNotNull(item.edition.work.series);
            assertEquals(series, item.edition.work.series.title);
            assertEquals(Integer.valueOf(2), item.edition.work.volumeNumber);
            // Not read: no reading is recorded.
            assertEquals(null, item.progress);
        });
    }

    private static final String BABELIO_HEADER =
            "\"ISBN\";\"Titre\";\"Auteur\";\"Date d`entrée dans Babelio\";\"Statut\";\"Note\"\n";

    private static String babelioRow(String title, String author, String status) {
        return "\"\";\"" + title + "\";\"" + author + "\";\"2025-06-08 13:59:39\";\"" + status + "\";\"0.0\"\n";
    }

    private long authorsNamed(String name) {
        return QuarkusTransaction.requiringNew().call(() -> em
                .createQuery("select count(a) from Author a where a.name = :name", Long.class)
                .setParameter("name", name).getSingleResult());
    }

    /**
     * #847: an earlier import kept « Herbert Frank » as the file lists it. The same file read again
     * turns the name round on the book it finds, and adds no second copy of it.
     */
    @Test
    void importingABabelioFileAgainPutsTheAuthorsRightWithoutDuplicatingABook() {
        String userId = member();
        String family = "Fam" + UUID.randomUUID().toString().replace("-", "");
        String listed = family + " Anna";
        String owned = "Order Owned " + UUID.randomUUID();
        String volume = "Order Saga " + UUID.randomUUID();
        String wished = "Order Wished " + UUID.randomUUID();
        imports.importFromCsv(userId, "titre;auteur;statut\n" + owned + ";" + listed + ";Lu\n"
                + volume + " Tome 2;" + listed + ";Lu\n" + wished + ";" + listed + ";Wishlist\n");
        assertEquals(1, authorsNamed(listed));

        ImportService.ImportResult again = imports.importFromCsv(userId, BABELIO_HEADER
                + babelioRow(owned, listed, "Lu") + babelioRow(volume + " Tome 2", listed, "Lu")
                + babelioRow(wished, listed, "Pense-bête"));

        assertEquals(0, again.imported());
        QuarkusTransaction.requiringNew().run(() -> {
            List<LibraryItem> items = this.items.listByUser(userId);
            assertEquals(2, items.size());
            for (LibraryItem item : items) {
                assertEquals("Anna " + family, item.edition.work.authorsText);
                assertEquals(List.of("Anna " + family), item.edition.work.authors.stream().map(a -> a.name).toList());
                // What else the first import missed comes with it.
                assertEquals(LocalDate.of(2025, 6, 8), item.acquiredAt);
            }
            assertEquals(List.of("Anna " + family), wishes.listForExport(userId).stream()
                    .map(w -> w.edition.work.authorsText).toList());
        });
        // Nobody is left behind under the name the wrong way round.
        assertEquals(0, authorsNamed(listed));
    }

    /** The author is somebody else's too: the row stays as long as a book or a reader holds it. */
    @Test
    void keepsAnAuthorAnotherBookStillCredits() {
        String userId = member();
        String listed = "Fam" + UUID.randomUUID().toString().replace("-", "") + " Bea";
        String known = "Order Known " + UUID.randomUUID();
        imports.importFromCsv(userId, "titre;auteur;statut\n" + known + ";" + listed + ";Lu\n");
        imports.importFromCsv(member(), "titre;auteur;statut\nOrder Other " + UUID.randomUUID() + ";" + listed + ";Lu\n");

        imports.importFromCsv(userId, BABELIO_HEADER + babelioRow(known, listed, "Lu"));

        assertEquals(1, authorsNamed(listed));
    }

    /**
     * A catalog's own spelling is the right one: when it reads as the file lists it, the file is not
     * evidence that it is reversed. The book is left as it is, and is still the one the file names.
     */
    @Test
    void leavesABookACatalogNamedAndDoesNotImportItTwice() {
        String userId = member();
        String listed = "Cat" + UUID.randomUUID().toString().replace("-", "") + " Dora";
        String owned = "Order Catalog " + UUID.randomUUID();
        String wanted = "Order Catalog Wish " + UUID.randomUUID();
        QuarkusTransaction.requiringNew().run(() -> {
            LibraryItem item = new LibraryItem();
            item.userId = userId;
            item.edition = catalog.createManualEdition(fromACatalog(owned, listed), userId);
            item.status = zelytra.librarius.domain.LibraryStatus.READ;
            items.persist(item);
            zelytra.librarius.domain.WishlistItem wish = new zelytra.librarius.domain.WishlistItem();
            wish.userId = userId;
            wish.edition = catalog.createManualEdition(fromACatalog(wanted, listed), userId);
            wishes.persist(wish);
        });

        ImportService.ImportResult result = imports.importFromCsv(userId, BABELIO_HEADER
                + babelioRow(owned, listed, "Lu") + babelioRow(wanted, listed, "Pense-bête"));

        assertEquals(0, result.imported());
        QuarkusTransaction.requiringNew().run(() -> {
            assertEquals(List.of(listed), items.listByUser(userId).stream()
                    .map(i -> i.edition.work.authorsText).toList());
            assertEquals(List.of(listed), wishes.listForExport(userId).stream()
                    .map(w -> w.edition.work.authorsText).toList());
        });
    }

    private static zelytra.librarius.web.ApiDtos.ManualBookDto fromACatalog(String title, String author) {
        return new zelytra.librarius.web.ApiDtos.ManualBookDto(zelytra.librarius.domain.Kind.BOOK, title, author,
                null, null, null, null, null, null, null, null, null, null, null, null,
                "openlibrary", "OL-" + UUID.randomUUID());
    }

    /** A book of the reader's the file does not name is never touched, whatever its author. */
    @Test
    void leavesTheBooksTheFileDoesNotName() {
        String userId = member();
        String author = "Zed" + UUID.randomUUID().toString().replace("-", "") + " Carl";
        String title = "Order Mine " + UUID.randomUUID();
        imports.importFromCsv(userId, "titre;auteur;statut\n" + title + ";" + author + ";Lu\n");

        imports.importFromCsv(userId, BABELIO_HEADER + babelioRow("Order Else " + UUID.randomUUID(), author, "Lu"));

        QuarkusTransaction.requiringNew().run(() -> assertEquals(author, items.listByUser(userId).stream()
                .map(i -> i.edition.work).filter(w -> w.title.equals(title)).findFirst().orElseThrow().authorsText));
    }

    /**
     * A library bigger than one batch: written in several transactions — a single one ran past
     * the 60-second transaction timeout on a 2346-title Booknode library and was rolled back
     * whole — with the progress reported after each, and one shelf category shared by titles
     * that land in different batches rather than created once per batch.
     */
    @Test
    void writesABigLibraryInBatchesAndReportsProgress() {
        String userId = "import-" + UUID.randomUUID();
        QuarkusTransaction.requiringNew().run(() -> {
            AppUser user = new AppUser();
            user.id = userId;
            user.displayName = "Import fixture";
            em.persist(user);
        });
        int size = ImportService.BATCH * 2 + 17;
        List<ImportedBook> books = new java.util.ArrayList<>();
        for (int i = 0; i < size; i++) {
            books.add(new ImportedBook("Big Library Title " + i, "Author " + i, null,
                    zelytra.librarius.domain.LibraryStatus.READ, "romance", 4, null));
        }
        List<int[]> reported = new java.util.ArrayList<>();

        ImportService.ImportResult result = imports.persist(userId, "booknode", books,
                (imported, skipped) -> reported.add(new int[] {imported, skipped}));

        assertEquals(size, result.imported());
        // One report per batch, each a running total.
        assertEquals(List.of(ImportService.BATCH, ImportService.BATCH * 2, size),
                reported.stream().map(r -> r[0]).toList());
        QuarkusTransaction.requiringNew().run(() -> {
            List<LibraryItem> owned = items.listByUser(userId);
            assertEquals(size, owned.size());
            // Every title of the list lands in the one category it made (#646: among its categories).
            assertEquals(1, owned.stream().flatMap(i -> i.categories.stream()).map(c -> c.id).distinct().count());
            org.junit.jupiter.api.Assertions.assertTrue(owned.stream().allMatch(i -> i.categories.size() == 1));
        });

        // Running it again finds every title already there.
        ImportService.ImportResult again = imports.persist(userId, "booknode", books);
        assertEquals(0, again.imported());
        assertEquals(size, again.skipped());
    }

    private String newUser() {
        String userId = "import-" + UUID.randomUUID();
        QuarkusTransaction.requiringNew().run(() -> {
            AppUser user = new AppUser();
            user.id = userId;
            user.displayName = "Import fixture";
            em.persist(user);
        });
        return userId;
    }

    private static ImportedBook booknodeRow(String title, String rank, zelytra.librarius.domain.Kind kind,
            boolean wished, LocalDate added) {
        return new ImportedBook(title, "Some Author", null,
                wished ? zelytra.librarius.domain.LibraryStatus.TO_READ : zelytra.librarius.domain.LibraryStatus.READ,
                "manga or", 4, added, null, null, null, rank, kind, wished);
    }

    /** A Booknode library: tiers on the built-in ranks, manga as manga, wants on the wishlist, undated readings. */
    @Test
    void filesABooknodeLibraryTheWayTheReaderFiledIt() {
        String userId = newUser();
        String marker = "Booknode " + UUID.randomUUID();
        LocalDate added = LocalDate.of(2024, 5, 2);

        imports.persist(userId, "booknode", List.of(
                booknodeRow(marker + " read", "or", zelytra.librarius.domain.Kind.MANGA, false, added),
                booknodeRow(marker + " wanted", null, null, true, added)));

        QuarkusTransaction.requiringNew().run(() -> {
            List<LibraryItem> owned = items.listByUser(userId);
            assertEquals(1, owned.size());
            LibraryItem item = owned.get(0);
            assertEquals("or", item.rankCategory.code);
            org.junit.jupiter.api.Assertions.assertTrue(item.rankCategory.builtin);
            assertEquals(zelytra.librarius.domain.Kind.MANGA, item.edition.work.kind);
            // Read, and undated: the shelf date is when it was added, not when it was read (#645).
            assertEquals(Integer.valueOf(100), item.progress.percent);
            assertEquals(null, item.progress.finishedAt);
            assertEquals(added, item.acquiredAt);
            // A manga list gives no genre word, so the kind stands for one: favourite genres
            // are no longer empty for an imported library.
            assertEquals(List.of("Manga"), item.edition.work.genres.stream().map(g -> g.label).toList());
            List<zelytra.librarius.domain.WishlistItem> wished = wishes.listForExport(userId);
            assertEquals(1, wished.size());
            assertEquals(marker + " wanted", wished.get(0).edition.work.title);
        });
    }

    /**
     * An account imported before tiers, kinds and dates were read: importing the same file again
     * completes it rather than skipping every title it already holds.
     */
    @Test
    void reimportingCompletesAnOlderImport() {
        String userId = newUser();
        String title = "Completion " + UUID.randomUUID();
        LocalDate added = LocalDate.of(2023, 9, 14);
        // What the older import made of the row: a book, filed under its list, undated.
        imports.persist(userId, "booknode", List.of(new ImportedBook(title, "Some Author", null,
                zelytra.librarius.domain.LibraryStatus.READ, "manga or", 4, added)));

        ImportService.ImportResult again = imports.persist(userId, "booknode",
                List.of(booknodeRow(title, "argent", zelytra.librarius.domain.Kind.MANGA, false, added)));

        assertEquals(0, again.imported());
        assertEquals(1, again.skipped());
        QuarkusTransaction.requiringNew().run(() -> {
            List<LibraryItem> owned = items.listByUser(userId);
            assertEquals(1, owned.size());
            LibraryItem item = owned.get(0);
            assertEquals("argent", item.rankCategory.code);
            assertEquals(zelytra.librarius.domain.Kind.MANGA, item.edition.work.kind);
            assertEquals(null, item.progress.finishedAt);
        });
    }

    /**
     * #645: an earlier Booknode import took the shelf date — sometimes the day of a wish — for
     * the reading date. Importing again takes that date back, and only that one.
     */
    @Test
    void reimportingClearsTheReadingDateAnEarlierImportTookFromTheShelf() {
        String userId = newUser();
        String invented = "Shelf date " + UUID.randomUUID();
        String readerSet = "Reader date " + UUID.randomUUID();
        LocalDate added = LocalDate.of(2022, 1, 9);
        LocalDate reallyRead = LocalDate.of(2022, 6, 30);
        // What the older parser made of the rows: read on the day they were added.
        imports.persist(userId, "booknode", List.of(
                new ImportedBook(invented, "Some Author", null, zelytra.librarius.domain.LibraryStatus.READ,
                        null, 4, added, added, null, null),
                new ImportedBook(readerSet, "Some Author", null, zelytra.librarius.domain.LibraryStatus.READ,
                        null, 4, added, added, null, null)));
        // The reader then corrected the second one by hand.
        QuarkusTransaction.requiringNew().run(() -> items.listByUser(userId).stream()
                .filter(i -> i.edition.work.title.equals(readerSet))
                .forEach(i -> i.progress.finishedAt = reallyRead));

        imports.persist(userId, "booknode", List.of(
                booknodeRow(invented, null, null, false, added),
                booknodeRow(readerSet, null, null, false, added)));

        QuarkusTransaction.requiringNew().run(() -> {
            java.util.Map<String, LibraryItem> owned = new java.util.HashMap<>();
            items.listByUser(userId).forEach(i -> owned.put(i.edition.work.title, i));
            assertEquals(null, owned.get(invented).progress.finishedAt);
            assertEquals(added, owned.get(invented).acquiredAt);
            assertEquals(reallyRead, owned.get(readerSet).progress.finishedAt);
        });
    }

    @Test
    void readsAGenreOffTheReadersList() {
        assertEquals("Romance", ImportGenres.of("romance", null));
        assertEquals("Jeunesse", ImportGenres.of("Jeunesse", null));
        assertEquals("Dark romance", ImportGenres.of("dark romance", null));
        // A shelf that is not a genre stays out of the statistics.
        assertEquals(null, ImportGenres.of("maman", null));
        assertEquals(null, ImportGenres.of("Sarah JMass", null));
        assertEquals("Bande dessinée", ImportGenres.of("BD", zelytra.librarius.domain.Kind.COMIC));
    }

    private String member() {
        String userId = "import-" + UUID.randomUUID();
        QuarkusTransaction.requiringNew().run(() -> {
            AppUser user = new AppUser();
            user.id = userId;
            user.displayName = "Import fixture";
            em.persist(user);
        });
        return userId;
    }

    /** #642: Booknode spells one series two ways; its volumes still land in one. */
    @Test
    void filesTwoSpellingsOfOneSeriesUnderTheSameSeries() {
        String userId = member();
        String run = UUID.randomUUID().toString().substring(0, 8);

        imports.importFromCsv(userId, "titre;auteur;statut\n"
                + "Le Vaisseau d'Amelia " + run + ", Tome 1;Lise Auteur;à lire\n"
                + "Le Vaisseau d'Amélia " + run + " - Tome 2;Lise Auteur;à lire\n");

        QuarkusTransaction.requiringNew().run(() -> {
            List<LibraryItem> owned = items.listByUser(userId);
            assertEquals(2, owned.size());
            assertNotNull(owned.get(0).edition.work.series);
            assertEquals(owned.get(0).edition.work.series.id, owned.get(1).edition.work.series.id);
        });
    }

    /** #642: a title an earlier import left standalone joins its series when imported again. */
    @Test
    void anImportAgainFilesAnEarlierStandaloneTitleUnderItsSeries() {
        String userId = member();
        String series = "La Passe-miroir " + UUID.randomUUID().toString().substring(0, 8);
        String title = series + ", Livre 2 : Les Disparus du Clairdelune";
        QuarkusTransaction.requiringNew().run(() -> {
            LibraryItem earlier = new LibraryItem();
            earlier.userId = userId;
            earlier.edition = catalog.createManualEdition(new zelytra.librarius.web.ApiDtos.ManualBookDto(
                    zelytra.librarius.domain.Kind.BOOK, title, "Christelle Dabos", null, null, null, null, null,
                    null, null, null, null, null, null, null, null, null), userId);
            earlier.status = zelytra.librarius.domain.LibraryStatus.TO_READ;
            items.persist(earlier);
        });

        imports.importFromCsv(userId, "titre;auteur;statut\n" + title + ";Christelle Dabos;à lire\n");

        QuarkusTransaction.requiringNew().run(() -> {
            List<LibraryItem> owned = items.listByUser(userId);
            assertEquals(1, owned.size());
            assertNotNull(owned.get(0).edition.work.series);
            assertEquals(series, owned.get(0).edition.work.series.title);
            assertEquals(Integer.valueOf(2), owned.get(0).edition.work.volumeNumber);
        });
    }

    /** #646: a Booknode "or" filed under "romance" is the rank Or and the category Romance, not one of them. */
    @Test
    void aTierAndAListAreTheRankAndACategory() {
        String userId = member();
        String title = "Tier and list " + UUID.randomUUID();

        imports.persist(userId, "booknode", List.of(new ImportedBook(title, "Some Author", null,
                zelytra.librarius.domain.LibraryStatus.READ, "romance", 4, null, null, null, null,
                "or", null, false)));

        QuarkusTransaction.requiringNew().run(() -> {
            LibraryItem item = items.listByUser(userId).get(0);
            assertEquals("or", item.rankCategory.code);
            assertEquals(List.of("romance"), item.categories.stream().map(c -> c.code).toList());
        });
    }

    private static ImportedBook historyRow(String title, String author, LocalDate month) {
        return new ImportedBook(title, author, null, zelytra.librarius.domain.LibraryStatus.READ, null, null, null,
                month, null, null, null, null, false, null, null, true, true);
    }

    /**
     * #651: Booknode's history dates a library imported before — the month only — and never adds
     * a title, nor touches a date the reader set.
     */
    @Test
    void aHistoryDatesTheLibraryByTheMonthAndAddsNothing() {
        String userId = member();
        String run = UUID.randomUUID().toString().substring(0, 8);
        LocalDate month = LocalDate.of(2026, 11, 1);
        LocalDate readerSet = LocalDate.of(2025, 3, 14);
        imports.persist(userId, "booknode", List.of(
                new ImportedBook("Undated " + run, "Hiro M. Atsuo U.", null, zelytra.librarius.domain.LibraryStatus.READ),
                new ImportedBook("Dated " + run, "Some Author", null, zelytra.librarius.domain.LibraryStatus.READ,
                        null, null, null, readerSet, null, null)));

        ImportService.ImportResult result = imports.persist(userId, "booknode", List.of(
                historyRow("Undated " + run, "Hiro M.", month),
                historyRow("Dated " + run, "Some Author", month),
                historyRow("Removed since " + run, "Some Author", month)));

        assertEquals(0, result.imported());
        QuarkusTransaction.requiringNew().run(() -> {
            java.util.Map<String, LibraryItem> owned = new java.util.HashMap<>();
            items.listByUser(userId).forEach(i -> owned.put(i.edition.work.title, i));
            assertEquals(2, owned.size());
            LibraryItem undated = owned.get("Undated " + run);
            assertEquals(month, undated.progress.finishedAt);
            org.junit.jupiter.api.Assertions.assertTrue(undated.progress.finishedMonthOnly);
            assertEquals(readerSet, owned.get("Dated " + run).progress.finishedAt);
            org.junit.jupiter.api.Assertions.assertFalse(owned.get("Dated " + run).progress.finishedMonthOnly);
        });
    }

    /** A library row the history dated imports as read in that month (#651). */
    @Test
    void aTitleReadInAMonthIsFinishedThatMonth() {
        String userId = member();
        String title = "Month " + UUID.randomUUID();

        imports.persist(userId, "booknode", List.of(new ImportedBook(title, "Some Author", null,
                zelytra.librarius.domain.LibraryStatus.READ, null, null, null, LocalDate.of(2024, 6, 1), null, null,
                null, null, false, null, null, true, false)));

        QuarkusTransaction.requiringNew().run(() -> {
            LibraryItem item = items.listByUser(userId).get(0);
            assertEquals(LocalDate.of(2024, 6, 1), item.progress.finishedAt);
            org.junit.jupiter.api.Assertions.assertTrue(item.progress.finishedMonthOnly);
        });
    }
}
