package zelytra.librarius.web;

import io.quarkus.test.junit.QuarkusTest;
import io.restassured.path.json.JsonPath;
import jakarta.inject.Inject;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import zelytra.librarius.contribution.FakeStorePageFetcher;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.notNullValue;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static zelytra.librarius.web.SocialTestSupport.token;

/**
 * Member edit proposals on the shared catalog (#618), their review by an admin, the sale links
 * of an edition (#619) and the automatic check against a store page (#620). alice is the admin;
 * bob and carol are members.
 */
@QuarkusTest
class CatalogEditApiTest {

    @Inject
    FakeStorePageFetcher stores;

    @BeforeEach
    @AfterEach
    void reset() {
        stores.reset();
    }

    // ── Fixtures ──────────────────────────────────────────────────────────────

    /** A fresh ISBN-13 whose check digit holds: the API refuses any other (#771). */
    private static String randomIsbn() {
        String body = "978" + String.format("%09d", ThreadLocalRandom.current().nextLong(1_000_000_000L));
        int sum = 0;
        for (int i = 0; i < 12; i++) {
            sum += (body.charAt(i) - '0') * (i % 2 == 0 ? 1 : 3);
        }
        return body + (10 - sum % 10) % 10;
    }

    /** Adds a book for {@code user} and answers its library item. */
    private static String addBook(String user, String title, String isbn) {
        return given().auth().oauth2(token(user)).contentType("application/json")
                .body(Map.of("book", Map.of("kind", "BOOK", "title", title, "authors", "Edit Test",
                        "publisher", "Old Press", "isbn13", isbn, "pageCount", 200), "status", "TO_READ"))
                .when().post("/api/library").then().statusCode(201).extract().path("id");
    }

    private static JsonPath book(String user, String itemId) {
        return given().auth().oauth2(token(user)).when().get("/api/library/" + itemId)
                .then().statusCode(200).extract().jsonPath();
    }

    private static String editionOf(String user, String itemId) {
        return book(user, itemId).getString("book.editionId");
    }

    private static Map<String, Object> proposal(String type, String target, Map<String, ?> fields, List<String> links) {
        Map<String, Object> body = new HashMap<>();
        body.put("targetType", type);
        body.put("targetId", target);
        body.put("fields", fields);
        if (links != null) {
            body.put("saleLinks", links);
        }
        return body;
    }

    private static io.restassured.response.ValidatableResponse propose(String user, Map<String, Object> body) {
        return given().auth().oauth2(token(user)).contentType("application/json").body(body)
                .when().post("/api/catalog-edits").then();
    }

    private static String proposeEdition(String user, String edition, Map<String, ?> fields) {
        return propose(user, proposal("EDITION", edition, fields, null)).statusCode(201).extract().path("id");
    }

    private static io.restassured.response.ValidatableResponse decide(String user, String editId, String decision, String note) {
        Map<String, Object> body = new HashMap<>();
        body.put("note", note);
        return given().auth().oauth2(token(user)).contentType("application/json").body(body)
                .when().post("/api/admin/catalog-edits/" + editId + "/" + decision).then();
    }

    private static Map<String, Object> adminEntry(String editId, String status) {
        var request = given().auth().oauth2(token("alice")).queryParam("size", 100);
        if (status != null) {
            request.queryParam("status", status);
        }
        return request.when().get("/api/admin/catalog-edits").then().statusCode(200).extract().jsonPath()
                .getMap("items.find { it.id == '" + editId + "' }");
    }

    private static String storePage(String title, String isbn) {
        return "<html><head><title>" + title + " - Fnac Livre</title></head><body><h1>" + title
                + "</h1><table><tr><td>EAN</td><td>" + isbn.substring(0, 3) + "-" + isbn.substring(3)
                + "</td></tr></table></body></html>";
    }

    // ── Submitting ────────────────────────────────────────────────────────────

    @Test
    void aMemberProposalWaitsForAnAdminAndChangesNothingMeanwhile() {
        String title = "Edit - pending " + UUID.randomUUID();
        String item = addBook("bob", title, randomIsbn());
        String edition = editionOf("bob", item);

        propose("bob", proposal("EDITION", edition, Map.of("title", "Corrected " + title, "publisher", "New Press"), null))
                .statusCode(201)
                .body("id", notNullValue())
                .body("status", is("PENDING"))
                .body("verification", is("NOT_RUN"));

        assertEquals(title, book("bob", item).getString("book.title"));
        assertEquals("Old Press", book("bob", item).getString("book.publisher"));
    }

    @Test
    void theFormIsSeededWithTheCurrentValuesAndSaysWhenAProposalIsPending() {
        String title = "Edit - fields " + UUID.randomUUID();
        String isbn = randomIsbn();
        String edition = editionOf("bob", addBook("bob", title, isbn));

        JsonPath fields = given().auth().oauth2(token("bob"))
                .queryParam("targetType", "EDITION").queryParam("targetId", edition)
                .when().get("/api/catalog-edits/fields").then().statusCode(200).extract().jsonPath();
        assertEquals(title, fields.getString("fields.title"));
        assertEquals(isbn, fields.getString("fields.isbn13"));
        assertEquals("200", fields.getString("fields.pageCount"));
        assertEquals(false, fields.getBoolean("pendingByMe"));

        proposeEdition("bob", edition, Map.of("synopsis", "Un résumé."));

        given().auth().oauth2(token("bob"))
                .queryParam("targetType", "EDITION").queryParam("targetId", edition)
                .when().get("/api/catalog-edits/fields").then().statusCode(200).body("pendingByMe", is(true));
        // Another member's pending proposal is theirs, not carol's.
        given().auth().oauth2(token("carol"))
                .queryParam("targetType", "EDITION").queryParam("targetId", edition)
                .when().get("/api/catalog-edits/fields").then().statusCode(200).body("pendingByMe", is(false));
    }

    @Test
    void oneMemberHasOnePendingProposalPerRecord() {
        String edition = editionOf("bob", addBook("bob", "Edit - twice " + UUID.randomUUID(), randomIsbn()));
        proposeEdition("bob", edition, Map.of("publisher", "First"));

        propose("bob", proposal("EDITION", edition, Map.of("publisher", "Second"), null)).statusCode(409);
        // Someone else may still propose on the same record.
        propose("carol", proposal("EDITION", edition, Map.of("publisher", "Carol's"), null)).statusCode(201);
    }

    @Test
    void aProposalThatIsInvalidOrChangesNothingIsRefused() {
        String title = "Edit - invalid " + UUID.randomUUID();
        String edition = editionOf("bob", addBook("bob", title, randomIsbn()));

        propose("bob", proposal("EDITION", edition, Map.of("nope", "x"), null)).statusCode(400);
        propose("bob", proposal("EDITION", edition, Map.of("pageCount", "abc"), null)).statusCode(400);
        propose("bob", proposal("EDITION", edition, Map.of("pageCount", "0"), null)).statusCode(400);
        propose("bob", proposal("EDITION", edition, Map.of("isbn13", "12345"), null)).statusCode(400);
        propose("bob", proposal("EDITION", edition, Map.of("releaseDate", "31/12/2020"), null)).statusCode(400);
        propose("bob", proposal("EDITION", edition, Map.of("coverUrl", "javascript:alert(1)"), null)).statusCode(400);
        propose("bob", proposal("EDITION", edition, Map.of("title", " "), null)).statusCode(400);
        // The very values the record already holds: there is nothing to review.
        propose("bob", proposal("EDITION", edition, Map.of("title", title, "publisher", "Old Press"), null)).statusCode(400);
        propose("bob", proposal("EDITION", UUID.randomUUID().toString(), Map.of("title", "x"), null)).statusCode(404);
        propose("bob", proposal("SERIES", UUID.randomUUID().toString(), Map.of("title", "x"), null)).statusCode(404);
    }

    @Test
    void onlyTheFieldsThatChangeAreRecorded() {
        String title = "Edit - diff " + UUID.randomUUID();
        String edition = editionOf("bob", addBook("bob", title, randomIsbn()));
        String edit = proposeEdition("bob", edition, Map.of("title", title, "publisher", "New Press"));

        Map<String, Object> entry = adminEntry(edit, "PENDING");
        assertNotNull(entry);
        List<Map<String, Object>> changes = cast(entry.get("changes"));
        assertEquals(1, changes.size());
        assertEquals("publisher", changes.get(0).get("field"));
        assertEquals("Old Press", changes.get(0).get("before"));
        assertEquals("New Press", changes.get(0).get("after"));
        assertEquals(title, entry.get("targetTitle"));
    }

    // ── Reviewing ─────────────────────────────────────────────────────────────

    @Test
    void anApprovedProposalReachesEveryReaderAndNotifiesItsAuthor() {
        String title = "Edit - approved " + UUID.randomUUID();
        String isbn = randomIsbn();
        String bobItem = addBook("bob", title, isbn);
        String edition = editionOf("bob", bobItem);
        String edit = proposeEdition("bob", edition, Map.of("title", "Approved " + title,
                "authors", "Jane Doe, John Roe", "pageCount", "321", "releaseDate", "2021-03-04"));

        decide("alice", edit, "approve", null).statusCode(200).body("status", is("APPLIED"));

        JsonPath bob = book("bob", bobItem);
        assertEquals("Approved " + title, bob.getString("book.title"));
        assertEquals("Jane Doe, John Roe", bob.getString("book.authors"));
        assertEquals(321, bob.getInt("book.pageCount"));
        assertEquals("2021-03-04", bob.getString("book.releaseDate"));

        given().auth().oauth2(token("bob")).when().get("/api/notifications").then().statusCode(200)
                .body("items.find { it.edit != null && it.edit.id == '" + edit + "' }.type", is("EDIT"))
                .body("items.find { it.edit != null && it.edit.id == '" + edit + "' }.edit.status", is("APPLIED"));
        // A decided proposal leaves the pending list.
        assertEquals(null, adminEntry(edit, "PENDING"));
        assertNotNull(adminEntry(edit, "APPLIED"));
    }

    @Test
    void aRejectedProposalChangesNothingAndTellsWhy() {
        String title = "Edit - rejected " + UUID.randomUUID();
        String item = addBook("bob", title, randomIsbn());
        String edit = proposeEdition("bob", editionOf("bob", item), Map.of("title", "Wrong " + title));

        decide("alice", edit, "reject", "Le titre était juste.").statusCode(200).body("status", is("REJECTED"));

        assertEquals(title, book("bob", item).getString("book.title"));
        Map<String, Object> entry = adminEntry(edit, "REJECTED");
        assertEquals("Le titre était juste.", entry.get("reviewNote"));
        given().auth().oauth2(token("bob")).when().get("/api/notifications").then().statusCode(200)
                .body("items.find { it.edit != null && it.edit.id == '" + edit + "' }.edit.note",
                        is("Le titre était juste."));
        // A decided proposal is decided once.
        decide("alice", edit, "approve", null).statusCode(409);
    }

    @Test
    void anAppliedProposalCanBeRevertedToTheValuesItReplaced() {
        String title = "Edit - reverted " + UUID.randomUUID();
        String item = addBook("bob", title, randomIsbn());
        String edit = proposeEdition("bob", editionOf("bob", item), Map.of("title", "Vandal " + title, "publisher", ""));

        decide("alice", edit, "revert", null).statusCode(409);
        decide("alice", edit, "approve", null).statusCode(200);
        assertEquals(null, book("bob", item).getString("book.publisher"));

        decide("alice", edit, "revert", "Vandalisme").statusCode(200).body("status", is("REVERTED"));

        assertEquals(title, book("bob", item).getString("book.title"));
        assertEquals("Old Press", book("bob", item).getString("book.publisher"));
    }

    @Test
    void anAdminProposalIsAppliedAtOnceAndStillRecorded() {
        String title = "Edit - admin " + UUID.randomUUID();
        String item = addBook("alice", title, randomIsbn());

        String edit = propose("alice", proposal("EDITION", editionOf("alice", item), Map.of("title", "Admin " + title), null))
                .statusCode(201).body("status", is("APPLIED")).extract().path("id");

        assertEquals("Admin " + title, book("alice", item).getString("book.title"));
        assertNotNull(adminEntry(edit, "APPLIED"));
    }

    /** #631: a trusted member changes the record at once; an admin can still revert it. */
    @Test
    void aTrustedMembersProposalAppliesAtOnceAndStaysRevertable() {
        String bobId = given().auth().oauth2(token("bob")).when().get("/api/me").then().statusCode(200).extract().path("id");
        String title = "Edit - trusted " + UUID.randomUUID();
        String item = addBook("bob", title, randomIsbn());
        given().auth().oauth2(token("alice")).contentType("application/json").body(Map.of("mode", "TRUSTED"))
                .when().put("/api/admin/users/" + bobId + "/trust").then().statusCode(204);
        try {
            String edit = propose("bob", proposal("EDITION", editionOf("bob", item), Map.of("title", "Trusted " + title), null))
                    .statusCode(201).body("status", is("APPLIED")).extract().path("id");
            assertEquals("Trusted " + title, book("bob", item).getString("book.title"));
            Map<String, Object> entry = adminEntry(edit, "APPLIED");
            assertEquals(true, entry.get("appliedByTrust"));
            assertEquals("TRUSTED", editNotification("bob", edit).get("status"));

            decide("alice", edit, "revert", null).statusCode(200);
            assertEquals(title, book("bob", item).getString("book.title"));
        } finally {
            given().auth().oauth2(token("alice")).contentType("application/json").body(Map.of("mode", "AUTO"))
                    .when().put("/api/admin/users/" + bobId + "/trust").then().statusCode(204);
        }
        // Back to automatic, bob (a fresh account) is not trusted: his next proposal waits.
        propose("bob", proposal("EDITION", editionOf("bob", item), Map.of("publisher", "Waits"), null))
                .statusCode(201).body("status", is("PENDING"));
    }

    // ── A series made by hand (#659) ─────────────────────────────────────────

    /** The id of the series {@code user} holds under {@code title}, null when there is none. */
    private static String seriesNamed(String user, String title) {
        return given().auth().oauth2(token(user)).when().get("/api/series").then().statusCode(200)
                .extract().jsonPath().getString("find { it.title == '" + title + "' }.id");
    }

    @Test
    void anAdminFoundsASeriesTheCatalogMissedAndFilesBooksInIt() {
        String run = "Hand-made run " + UUID.randomUUID();
        String first = addBook("alice", "Volume one " + UUID.randomUUID(), randomIsbn());
        String second = addBook("alice", "Volume two " + UUID.randomUUID(), randomIsbn());

        propose("alice", proposal("EDITION", editionOf("alice", first), Map.of("seriesTitle", run, "volumeNumber", "1"), null))
                .statusCode(201).body("status", is("APPLIED"));
        String series = seriesNamed("alice", run);
        assertNotNull(series, "the series is founded with the first book filed in it");
        assertEquals(run, book("alice", first).getString("book.seriesTitle"));
        assertEquals(1, book("alice", first).getInt("book.volumeNumber"));

        // The second book joins the same run, its title written in another case.
        propose("alice", proposal("EDITION", editionOf("alice", second), Map.of("seriesTitle", run.toUpperCase(), "volumeNumber", "2"), null))
                .statusCode(201).body("status", is("APPLIED"));
        assertEquals(series, seriesNamed("alice", run));
        // The book carries its series' id (#817), so its screen opens the run without matching titles.
        assertEquals(series, book("alice", first).getString("book.seriesId"));
        assertEquals(series, book("alice", second).getString("book.seriesId"));
        given().auth().oauth2(token("alice")).when().get("/api/series/" + series).then().statusCode(200)
                .body("volumes.size()", is(2));
    }

    @Test
    void aMembersSeriesWaitsForAnAdminThenReachesEveryReader() {
        String run = "Proposed run " + UUID.randomUUID();
        String isbn = randomIsbn();
        String item = addBook("bob", "Lonely volume " + UUID.randomUUID(), isbn);

        String edit = propose("bob", proposal("EDITION", editionOf("bob", item), Map.of("seriesTitle", run), null))
                .statusCode(201).body("status", is("PENDING")).extract().path("id");
        assertNull(book("bob", item).getString("book.seriesTitle"));
        assertNull(seriesNamed("bob", run), "no series exists while the proposal waits");

        decide("alice", edit, "approve", null).statusCode(200);
        assertEquals(run, book("bob", item).getString("book.seriesTitle"));
        assertNotNull(seriesNamed("bob", run));
    }

    @Test
    void revertingTakesTheBookBackOutOfTheSeries() {
        String run = "Reverted run " + UUID.randomUUID();
        String item = addBook("alice", "Taken out " + UUID.randomUUID(), randomIsbn());
        String edit = propose("alice", proposal("EDITION", editionOf("alice", item), Map.of("seriesTitle", run), null))
                .statusCode(201).extract().path("id");

        decide("alice", edit, "revert", null).statusCode(200);
        assertNull(book("alice", item).getString("book.seriesTitle"));
        assertNull(book("alice", item).getString("book.seriesId"));
        assertNull(seriesNamed("alice", run), "a series with no volume left is listed for nobody");
    }

    @Test
    void aBlankSeriesTakesTheBookOutOfItsSeries() {
        String run = "Left run " + UUID.randomUUID();
        String item = addBook("alice", "Leaving " + UUID.randomUUID(), randomIsbn());
        String edition = editionOf("alice", item);
        proposeEdition("alice", edition, Map.of("seriesTitle", run));

        proposeEdition("alice", edition, Map.of("seriesTitle", ""));
        assertNull(book("alice", item).getString("book.seriesTitle"));
    }

    @Test
    void theFormIsSeededWithTheBooksSeries() {
        String run = "Seeded run " + UUID.randomUUID();
        String item = addBook("alice", "Seeded " + UUID.randomUUID(), randomIsbn());
        String edition = editionOf("alice", item);
        proposeEdition("alice", edition, Map.of("seriesTitle", run));

        given().auth().oauth2(token("alice")).queryParam("targetType", "EDITION").queryParam("targetId", edition)
                .when().get("/api/catalog-edits/fields").then().statusCode(200)
                .body("fields.seriesTitle", is(run));
    }

    /** The EDIT notification {@code user} received about {@code editId}. */
    private static Map<String, Object> editNotification(String user, String editId) {
        return given().auth().oauth2(token(user)).queryParam("size", 200).when().get("/api/notifications")
                .then().statusCode(200).extract().jsonPath()
                .getMap("items.find { it.edit != null && it.edit.id == '" + editId + "' }.edit");
    }

    /** #634: the author hears of an automatic outcome too, worded by what decided it. */
    @Test
    void theAuthorIsNotifiedOfAnAutomaticOutcome() {
        String isbn = randomIsbn();
        String title = "Edit - notified " + UUID.randomUUID();
        String edition = editionOf("bob", addBook("bob", title, isbn));
        String verifiedUrl = "https://www.fnac.com/a" + isbn;
        stores.serve(verifiedUrl, storePage(title, isbn));
        String verified = propose("bob", proposal("EDITION", edition, Map.of(), List.of(verifiedUrl)))
                .statusCode(201).extract().path("id");
        assertEquals("VERIFIED", editNotification("bob", verified).get("status"));

        String other = editionOf("bob", addBook("bob", "Edit - unverified note " + UUID.randomUUID(), randomIsbn()));
        String unverified = propose("bob", proposal("EDITION", other, Map.of(), List.of("https://www.amazon.fr/dp/1")))
                .statusCode(201).extract().path("id");
        assertEquals("UNVERIFIED", editNotification("bob", unverified).get("status"));
        // An admin's later decision is a notification of its own; the first keeps its wording.
        decide("alice", unverified, "approve", null).statusCode(200);
        List<String> outcomes = given().auth().oauth2(token("bob")).queryParam("size", 200).when().get("/api/notifications")
                .then().statusCode(200).extract().jsonPath()
                .getList("items.findAll { it.edit != null && it.edit.id == '" + unverified + "' }.edit.status");
        assertEquals(List.of("APPLIED", "UNVERIFIED"), outcomes);

        // A plain pending proposal, and an admin's own edit, tell nobody anything.
        String plain = proposeEdition("bob", other, Map.of("publisher", "Quiet"));
        assertEquals(null, editNotification("bob", plain));
        String mine = propose("alice", proposal("EDITION", editionOf("alice", addBook("alice", "Edit - own " + UUID.randomUUID(), randomIsbn())),
                Map.of("publisher", "Mine"), null)).statusCode(201).extract().path("id");
        assertEquals(null, editNotification("alice", mine));
    }

    @Test
    void onlyAnAdminReviews() {
        String edit = proposeEdition("bob", editionOf("bob", addBook("bob", "Edit - 403 " + UUID.randomUUID(), randomIsbn())),
                Map.of("publisher", "Mine"));

        given().auth().oauth2(token("bob")).when().get("/api/admin/catalog-edits").then().statusCode(403);
        decide("bob", edit, "approve", null).statusCode(403);
        decide("carol", edit, "reject", null).statusCode(403);
        decide("alice", UUID.randomUUID().toString(), "approve", null).statusCode(404);
        given().auth().oauth2(token("alice")).queryParam("status", "NOPE")
                .when().get("/api/admin/catalog-edits").then().statusCode(400);
    }

    @Test
    void aSeriesProposalIsReviewedTheSameWay() {
        String title = "Edit - series " + UUID.randomUUID();
        given().auth().oauth2(token("bob")).contentType("application/json")
                .body(Map.of("book", Map.of("kind", "MANGA", "title", title + " 1", "seriesTitle", title, "volumeNumber", 1),
                        "status", "TO_READ"))
                .when().post("/api/library").then().statusCode(201);
        String series = given().auth().oauth2(token("bob")).when().get("/api/series").then().statusCode(200)
                .extract().path("find { it.title == '" + title + "' }.id");

        propose("bob", proposal("SERIES", series, Map.of("status", "WHATEVER"), null)).statusCode(400);
        String edit = propose("bob", proposal("SERIES", series,
                Map.of("totalVolumes", "12", "status", "COMPLETED", "originalTitle", "オリジナル"), null))
                .statusCode(201).extract().path("id");
        decide("alice", edit, "approve", null).statusCode(200);

        given().auth().oauth2(token("bob")).when().get("/api/series/" + series).then().statusCode(200)
                .body("totalVolumes", is(12))
                .body("status", is("COMPLETED"))
                .body("originalTitle", is("オリジナル"));
    }

    // ── The shared kind (#650) ───────────────────────────────────────────────

    /**
     * The kind is part of the record: a proposal changes it for every reader of the book — but
     * a reader who filed their own copy under another kind (#454) keeps it there.
     */
    @Test
    void anApprovedKindReachesEveryReaderButTheOneWhoChoseTheirOwn() {
        String title = "Edit - kind " + UUID.randomUUID();
        String isbn = randomIsbn();
        String bobs = addBook("bob", title, isbn);
        String alices = addBook("alice", title, isbn);
        given().auth().oauth2(token("alice")).contentType("application/json").body(Map.of("kind", "COMIC"))
                .when().put("/api/library/" + alices + "/kind").then().statusCode(200);

        propose("bob", proposal("EDITION", editionOf("bob", bobs), Map.of("kind", "NOVEL"), null)).statusCode(400);
        String edit = proposeEdition("bob", editionOf("bob", bobs), Map.of("kind", "MANGA"));
        assertEquals("BOOK", book("bob", bobs).getString("book.kind"));
        decide("alice", edit, "approve", null).statusCode(200);

        assertEquals("MANGA", book("bob", bobs).getString("book.kind"));
        assertEquals("COMIC", book("alice", alices).getString("book.kind"));
    }

    /** A series changes kind as a whole: every volume follows, and the run stays one series. */
    @Test
    void aSeriesKindMovesEveryVolumeAndKeepsTheRunWhole() {
        String title = "Edit - series kind " + UUID.randomUUID();
        for (int volume = 1; volume <= 2; volume++) {
            given().auth().oauth2(token("bob")).contentType("application/json")
                    .body(Map.of("book", Map.of("kind", "MANGA", "title", title + " " + volume, "seriesTitle", title,
                            "volumeNumber", volume), "status", "TO_READ"))
                    .when().post("/api/library").then().statusCode(201);
        }
        String series = given().auth().oauth2(token("bob")).when().get("/api/series").then().statusCode(200)
                .extract().path("find { it.title == '" + title + "' }.id");

        String edit = propose("bob", proposal("SERIES", series, Map.of("kind", "COMIC"), null))
                .statusCode(201).extract().path("id");
        decide("alice", edit, "approve", null).statusCode(200);

        var detail = given().auth().oauth2(token("bob")).when().get("/api/series/" + series).then().statusCode(200)
                .body("kind", is("COMIC")).extract().jsonPath();
        assertEquals(2, detail.getList("volumes").size());
        given().auth().oauth2(token("bob")).queryParam("q", title).queryParam("size", 50)
                .when().get("/api/library").then().statusCode(200)
                .body("items.book.kind", org.hamcrest.Matchers.everyItem(is("COMIC")));
    }

    /** Two runs of one kind cannot share a title: moving a series onto a taken one is a conflict. */
    @Test
    void aSeriesCannotTakeAKindWhereItsTitleIsTaken() {
        String title = "Edit - kind clash " + UUID.randomUUID();
        for (String kind : List.of("MANGA", "COMIC")) {
            given().auth().oauth2(token("bob")).contentType("application/json")
                    .body(Map.of("book", Map.of("kind", kind, "title", title + " " + kind, "seriesTitle", title,
                            "volumeNumber", 1), "status", "TO_READ"))
                    .when().post("/api/library").then().statusCode(201);
        }
        String manga = given().auth().oauth2(token("bob")).when().get("/api/series").then().statusCode(200)
                .extract().path("find { it.title == '" + title + "' && it.kind == 'MANGA' }.id");

        propose("bob", proposal("SERIES", manga, Map.of("kind", "COMIC"), null)).statusCode(409);
    }

    // ── A duplicate series (#782) ────────────────────────────────────────────

    /** Founds a MANGA series named {@code title} for {@code user} with one volume, and answers its id. */
    private static String mangaSeries(String user, String title, int volume) {
        given().auth().oauth2(token(user)).contentType("application/json")
                .body(Map.of("book", Map.of("kind", "MANGA", "title", title + " " + volume, "seriesTitle", title,
                        "volumeNumber", volume), "status", "TO_READ"))
                .when().post("/api/library").then().statusCode(201);
        return seriesNamed(user, title);
    }

    /**
     * « Cette série est un doublon de… »: a member's proposal waits for an admin, then the
     * duplicate's volumes and follows join the other series, and the duplicate is gone.
     */
    @Test
    void anApprovedDuplicateMergesIntoTheOtherSeries() {
        String kept = "Berserk " + UUID.randomUUID();
        String duplicateTitle = kept + " Edition Prestige";
        String keptId = mangaSeries("bob", kept, 1);
        String duplicate = mangaSeries("bob", duplicateTitle, 2);
        given().auth().oauth2(token("bob")).when().put("/api/series/" + duplicate + "/follow")
                .then().statusCode(204);

        String edit = propose("bob", proposal("SERIES", duplicate, Map.of("duplicateOf", kept.toUpperCase()), null))
                .statusCode(201).body("status", is("PENDING"))
                .body("changes.find { it.field == 'duplicateOf' }.before", is(duplicateTitle))
                .body("changes.find { it.field == 'duplicateOf' }.after", is(kept))
                .extract().path("id");
        given().auth().oauth2(token("bob")).when().get("/api/series/" + duplicate).then().statusCode(200);

        decide("alice", edit, "approve", null).statusCode(200);

        given().auth().oauth2(token("bob")).when().get("/api/series/" + duplicate).then().statusCode(404);
        given().auth().oauth2(token("bob")).when().get("/api/series/" + keptId).then().statusCode(200)
                .body("volumes.size()", is(2))
                .body("followed", is(true));
        assertEquals(keptId, seriesNamed("bob", kept));
    }

    @Test
    void aDuplicateMustNameAnotherSeriesOfItsKindAndBeProposedAlone() {
        String title = "Doublon " + UUID.randomUUID();
        String series = mangaSeries("bob", title, 1);
        String other = "Doublon autre " + UUID.randomUUID();
        mangaSeries("bob", other, 1);

        propose("bob", proposal("SERIES", series, Map.of("duplicateOf", "Nobody's run " + UUID.randomUUID()), null))
                .statusCode(400);
        propose("bob", proposal("SERIES", series, Map.of("duplicateOf", title), null)).statusCode(400);
        propose("bob", proposal("SERIES", series, Map.of("duplicateOf", other, "totalVolumes", "3"), null))
                .statusCode(400);
    }

    /** A merge cannot be undone: the duplicate is gone, so a revert is refused rather than half-done. */
    @Test
    void anAppliedMergeCannotBeReverted() {
        String kept = "Fusion " + UUID.randomUUID();
        mangaSeries("alice", kept, 1);
        String duplicate = mangaSeries("alice", kept + " Deluxe", 2);

        String edit = propose("alice", proposal("SERIES", duplicate, Map.of("duplicateOf", kept), null))
                .statusCode(201).body("status", is("APPLIED")).body("targetTitle", is(kept))
                .extract().path("id");

        decide("alice", edit, "revert", null).statusCode(409);
    }

    // ── Sale links and the automatic check ───────────────────────────────────

    @Test
    void aSaleLinkMustPointAtAKnownStoreOverHttps() {
        String edition = editionOf("bob", addBook("bob", "Edit - links " + UUID.randomUUID(), randomIsbn()));

        for (String url : List.of("https://example.com/book", "http://www.fnac.com/a123",
                "https://www.fnac.com.evil.test/a123", "https://evilamazon.fr/dp/1", "not a url",
                "https://user@www.fnac.com/a1")) {
            propose("bob", proposal("EDITION", edition, Map.of(), List.of(url))).statusCode(400);
        }
        // One link per store.
        propose("bob", proposal("EDITION", edition, Map.of(),
                List.of("https://www.fnac.com/a1", "https://livre.fnac.com/a2"))).statusCode(400);
    }

    /** #628: a link with ad-tracking parameters is accepted, and stored without them. */
    @Test
    void aStoreLinkIsStoredWithoutItsTrackingParameters() {
        String edition = editionOf("alice", addBook("alice", "Edit - tracking " + UUID.randomUUID(), randomIsbn()));
        String tracked = "https://www.fnac.com/a22917644/Becky-Chambers?oref=0&esl-k=sem-google|nx|c|m&gclid=Cj0K";

        propose("alice", proposal("EDITION", edition, Map.of(), List.of(tracked))).statusCode(201);

        given().auth().oauth2(token("bob")).when().get("/api/editions/" + edition + "/sale-links")
                .then().statusCode(200).body("url", hasItem("https://www.fnac.com/a22917644/Becky-Chambers"));
    }

    @Test
    void aStorePageThatConfirmsTheBookAppliesTheProposalAtOnce() {
        String title = "Edit - verified " + UUID.randomUUID();
        String isbn = randomIsbn();
        String item = addBook("bob", title, isbn);
        String edition = editionOf("bob", item);
        String url = "https://www.fnac.com/a" + isbn;
        stores.serve(url, storePage(title.toUpperCase(), isbn));

        String edit = propose("bob", proposal("EDITION", edition, Map.of("publisher", "Verified Press"), List.of(url)))
                .statusCode(201)
                .body("status", is("APPLIED"))
                .body("verification", is("PASSED"))
                .extract().path("id");

        assertEquals("Verified Press", book("bob", item).getString("book.publisher"));
        given().auth().oauth2(token("carol")).when().get("/api/editions/" + edition + "/sale-links")
                .then().statusCode(200)
                .body("store", hasItem("FNAC"))
                .body("url", hasItem(url));
        Map<String, Object> entry = adminEntry(edit, "APPLIED");
        assertEquals("PASSED", entry.get("verification"));
        assertEquals(url, entry.get("verificationUrl"));
    }

    @Test
    void aStorePageThatDoesNotConfirmTheBookLeavesTheProposalToAnAdmin() {
        String title = "Edit - unverified " + UUID.randomUUID();
        String isbn = randomIsbn();
        String edition = editionOf("bob", addBook("bob", title, isbn));
        String url = "https://www.decitre.fr/livres/" + isbn;
        stores.serve(url, storePage(title, randomIsbn()));

        String edit = propose("bob", proposal("EDITION", edition, Map.of(), List.of(url)))
                .statusCode(201)
                .body("status", is("PENDING"))
                .body("verification", is("FAILED"))
                .body("verificationDetail", is("ISBN_NOT_FOUND"))
                .extract().path("id");

        given().auth().oauth2(token("bob")).when().get("/api/editions/" + edition + "/sale-links")
                .then().statusCode(200).body("url", not(hasItem(url)));
        assertEquals("FAILED", adminEntry(edit, "PENDING").get("verification"));

        decide("alice", edit, "approve", null).statusCode(200);
        given().auth().oauth2(token("bob")).when().get("/api/editions/" + edition + "/sale-links")
                .then().statusCode(200).body("url", hasItem(url));
    }

    @Test
    void aStoreThatCannotBeReachedLeavesTheProposalToAnAdmin() {
        String edition = editionOf("bob", addBook("bob", "Edit - blocked " + UUID.randomUUID(), randomIsbn()));

        propose("bob", proposal("EDITION", edition, Map.of(), List.of("https://www.amazon.fr/dp/2070612880")))
                .statusCode(201)
                .body("status", is("PENDING"))
                .body("verification", is("FAILED"))
                .body("verificationDetail", is("FETCH_FAILED"));
    }

    @Test
    void aStorePageWithTheWrongTitleIsNotAConfirmation() {
        String isbn = randomIsbn();
        String edition = editionOf("bob", addBook("bob", "Edit - title " + UUID.randomUUID(), isbn));
        String url = "https://www.cultura.com/p-" + isbn + ".html";
        stores.serve(url, storePage("Un tout autre livre", isbn));

        propose("bob", proposal("EDITION", edition, Map.of(), List.of(url)))
                .statusCode(201)
                .body("status", is("PENDING"))
                .body("verificationDetail", is("TITLE_NOT_FOUND"));
    }

    @Test
    void removingASaleLinkGoesThroughReview() {
        String title = "Edit - unlink " + UUID.randomUUID();
        String isbn = randomIsbn();
        String edition = editionOf("alice", addBook("alice", title, isbn));
        String url = "https://www.gibert.com/" + isbn;
        propose("alice", proposal("EDITION", edition, Map.of(), List.of(url))).statusCode(201);

        String edit = propose("bob", proposal("EDITION", edition, Map.of(), List.of()))
                .statusCode(201).body("status", is("PENDING")).body("verification", is("NOT_RUN"))
                .extract().path("id");
        List<Map<String, Object>> changes = cast(adminEntry(edit, "PENDING").get("changes"));
        assertEquals("saleLinks", changes.get(0).get("field"));
        assertEquals(url, changes.get(0).get("before"));

        decide("alice", edit, "approve", null).statusCode(200);
        given().auth().oauth2(token("bob")).when().get("/api/editions/" + edition + "/sale-links")
                .then().statusCode(200).body("size()", is(0));
    }

    @SuppressWarnings("unchecked")
    private static <T> T cast(Object value) {
        return (T) value;
    }
}
