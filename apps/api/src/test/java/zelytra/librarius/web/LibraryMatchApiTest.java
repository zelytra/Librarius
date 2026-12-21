package zelytra.librarius.web;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.keycloak.client.KeycloakTestClient;
import org.junit.jupiter.api.Test;

import java.util.UUID;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.nullValue;

/**
 * {@code POST /api/library/matches} (#757): which search results the reader already holds, so
 * Discover says « Dans ta bibliothèque » instead of offering a blind add — the persona's first
 * need is never to buy a volume twice.
 */
@QuarkusTest
class LibraryMatchApiTest {

    private final KeycloakTestClient keycloak = new KeycloakTestClient();

    private String token(String user) {
        return keycloak.getAccessToken(user);
    }

    /** A unique run name with no digit in it, so a volume number read out of a title is unambiguous. */
    private static String uniqueName(String prefix) {
        StringBuilder name = new StringBuilder(prefix).append(' ');
        for (char c : UUID.randomUUID().toString().replace("-", "").substring(0, 12).toCharArray()) {
            name.append((char) ('a' + Character.digit(c, 16)));
        }
        return name.toString();
    }

    /** A valid ISBN-13, unique to the test run. */
    private static String uniqueIsbn() {
        String body = "978" + String.format("%09d", (long) (Math.random() * 1_000_000_000L));
        int sum = 0;
        for (int i = 0; i < 12; i++) {
            sum += Character.digit(body.charAt(i), 10) * (i % 2 == 0 ? 1 : 3);
        }
        return body + (10 - sum % 10) % 10;
    }

    private String add(String user, String body) {
        return given().auth().oauth2(token(user)).contentType("application/json").body(body)
                .when().post("/api/library")
                .then().statusCode(201)
                .extract().path("id");
    }

    @Test
    void aResultIsMatchedByItsIsbnOrItsSeriesAndVolume() {
        String run = uniqueName("Match Run");
        String isbn = uniqueIsbn();
        String byIsbn = add("alice", """
                { "book": { "kind": "MANGA", "title": "%s 3", "isbn13": "%s",
                            "seriesTitle": "%s", "volumeNumber": 3 },
                  "status": "READ" }
                """.formatted(run, isbn, run));
        String byVolume = add("alice", """
                { "book": { "kind": "MANGA", "title": "%s 66", "seriesTitle": "%s", "volumeNumber": 66 },
                  "status": "TO_READ" }
                """.formatted(run, run));

        // Another printing of volume 66, the series spelled another way, and a volume not held.
        given().auth().oauth2(token("alice")).contentType("application/json")
                .body("""
                        { "items": [
                          { "kind": "MANGA", "title": "Autre chose", "isbn13": "%s" },
                          { "kind": "MANGA", "title": "%s - Tome 66 : Vers le soleil",
                            "seriesTitle": "%s", "volumeNumber": 66 },
                          { "kind": "MANGA", "title": "%s - Tome 67" },
                          { "kind": "MANGA", "title": "%s - Tome 66" }
                        ] }
                        """.formatted(isbn, run.toUpperCase(), run.replace(' ', '-'), run, run))
                .when().post("/api/library/matches")
                .then().statusCode(200)
                .body("size()", is(3))
                .body("find { it.index == 0 }.libraryItemId", is(byIsbn))
                .body("find { it.index == 0 }.status", is("READ"))
                .body("find { it.index == 0 }.match", is("EDITION"))
                .body("find { it.index == 1 }.libraryItemId", is(byVolume))
                .body("find { it.index == 1 }.status", is("TO_READ"))
                .body("find { it.index == 1 }.match", is("VOLUME"))
                .body("find { it.index == 2 }", nullValue())
                // No series given: the volume is read out of the title.
                .body("find { it.index == 3 }.libraryItemId", is(byVolume));
    }

    /**
     * #816: a standalone title held in another printing — or with no ISBN at all, as an import
     * leaves it — is matched by its kind and its folded title, so it is not offered as new.
     */
    @Test
    void aStandaloneTitleIsMatchedByItsTitleInAnotherPrinting() {
        String title = uniqueName("Le Livre maudit d'Azraël");
        String held = add("alice", """
                { "book": { "kind": "BOOK", "title": "%s", "isbn13": "%s" }, "status": "READ" }
                """.formatted(title, uniqueIsbn()));
        add("bob", """
                { "book": { "kind": "BOOK", "title": "%s" }, "status": "READ" }
                """.formatted(title + " bob"));

        given().auth().oauth2(token("alice")).contentType("application/json")
                .body("""
                        { "items": [
                          { "kind": "BOOK", "title": "%s", "isbn13": "%s" },
                          { "kind": "MANGA", "title": "%s" },
                          { "kind": "BOOK", "title": "%s" }
                        ] }
                        """.formatted(title.toUpperCase().replace("Ë", "E"), uniqueIsbn(), title, title + " bob"))
                .when().post("/api/library/matches")
                .then().statusCode(200)
                .body("size()", is(1))
                .body("find { it.index == 0 }.libraryItemId", is(held))
                .body("find { it.index == 0 }.status", is("READ"))
                .body("find { it.index == 0 }.match", is("TITLE"));
    }

    /** Another reader's library is never matched: the answer is about the caller alone. */
    @Test
    void anotherReadersTitlesAreNeverMatched() {
        String run = uniqueName("Match Private");
        add("bob", """
                { "book": { "kind": "MANGA", "title": "%s 1", "seriesTitle": "%s", "volumeNumber": 1 },
                  "status": "READ" }
                """.formatted(run, run));

        given().auth().oauth2(token("alice")).contentType("application/json")
                .body("""
                        { "items": [ { "kind": "MANGA", "title": "%s 1", "seriesTitle": "%s", "volumeNumber": 1 } ] }
                        """.formatted(run, run))
                .when().post("/api/library/matches")
                .then().statusCode(200)
                .body("size()", is(0));
    }

    @Test
    void anEmptyListMatchesNothingAndTooManyIsRefused() {
        given().auth().oauth2(token("alice")).contentType("application/json")
                .body("{ \"items\": [] }")
                .when().post("/api/library/matches")
                .then().statusCode(200)
                .body("size()", is(0));

        String many = "{ \"items\": [" + String.join(",",
                java.util.Collections.nCopies(41, "{ \"kind\": \"BOOK\", \"title\": \"x\" }")) + "] }";
        given().auth().oauth2(token("alice")).contentType("application/json")
                .body(many)
                .when().post("/api/library/matches")
                .then().statusCode(400);
    }

    @Test
    void requiresAuthentication() {
        given().contentType("application/json").body("{ \"items\": [] }")
                .when().post("/api/library/matches")
                .then().statusCode(401);
    }
}
