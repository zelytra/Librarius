package zelytra.librarius.web;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.keycloak.client.KeycloakTestClient;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.Test;

import java.util.UUID;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.is;

/**
 * #777: a read title kept the page estimate it had when it was marked read — « 100 % · page 320
 * sur 477 » once the real length was known. A finished title stands on its last page, whatever
 * the page count is now.
 */
@QuarkusTest
class FinishedProgressTest {

    private final KeycloakTestClient keycloak = new KeycloakTestClient();

    @Inject
    EntityManager em;

    private String token() {
        return keycloak.getAccessToken("alice");
    }

    private void setPageCount(String item, int pages) {
        QuarkusTransaction.requiringNew().run(() -> em.createNativeQuery("""
                        update edition set page_count = :pages
                        where id = (select edition_id from library_item where id = :item)""")
                .setParameter("pages", pages)
                .setParameter("item", UUID.fromString(item))
                .executeUpdate());
    }

    @Test
    void aReadTitleFollowsItsPageCountOnceKnown() {
        String item = given().auth().oauth2(token()).contentType("application/json")
                .body("""
                        { "book": { "kind": "BOOK", "title": "Finished %s", "authors": "Progress QA" },
                          "status": "READ" }
                        """.formatted(UUID.randomUUID()))
                .when().post("/api/library").then().statusCode(201).extract().path("id");

        setPageCount(item, 477);

        given().auth().oauth2(token()).when().get("/api/library/" + item)
                .then().statusCode(200)
                .body("progress.percent", is(100))
                .body("progress.currentPage", is(477));
    }

    @Test
    void aReadTitleNeverStandsPastItsLastPage() {
        String item = given().auth().oauth2(token()).contentType("application/json")
                .body("""
                        { "book": { "kind": "BOOK", "title": "Shorter %s", "authors": "Progress QA", "pageCount": 320 },
                          "status": "READ" }
                        """.formatted(UUID.randomUUID()))
                .when().post("/api/library").then().statusCode(201).extract().path("id");

        setPageCount(item, 189);

        given().auth().oauth2(token()).when().get("/api/library/" + item)
                .then().statusCode(200)
                .body("progress.currentPage", is(189));
    }

    /** A title being read keeps the page the reader typed: only a finished one is moved. */
    @Test
    void aTitleBeingReadKeepsItsPage() {
        String item = given().auth().oauth2(token()).contentType("application/json")
                .body("""
                        { "book": { "kind": "BOOK", "title": "Reading %s", "authors": "Progress QA", "pageCount": 300 },
                          "status": "READING" }
                        """.formatted(UUID.randomUUID()))
                .when().post("/api/library").then().statusCode(201).extract().path("id");
        given().auth().oauth2(token()).contentType("application/json")
                .body("{ \"currentPage\": 120 }")
                .when().put("/api/library/" + item + "/progress").then().statusCode(204);

        setPageCount(item, 400);

        given().auth().oauth2(token()).when().get("/api/library/" + item)
                .then().statusCode(200)
                .body("progress.currentPage", is(120));
    }

    /** Replays V60 (#777): the stored page of a read title is moved to its last page. */
    @Test
    void theMigrationPutsStoredReadTitlesOnTheirLastPage() throws Exception {
        String read = given().auth().oauth2(token()).contentType("application/json")
                .body("""
                        { "book": { "kind": "BOOK", "title": "Stored %s", "authors": "Progress QA" },
                          "status": "READ" }
                        """.formatted(UUID.randomUUID()))
                .when().post("/api/library").then().statusCode(201).extract().path("id");
        setPageCount(read, 477);
        String sql;
        try (java.io.InputStream in = getClass().getResourceAsStream("/db/migration/V60__finished_progress_on_last_page.sql")) {
            org.junit.jupiter.api.Assertions.assertNotNull(in);
            sql = new String(in.readAllBytes(), java.nio.charset.StandardCharsets.UTF_8);
        }

        QuarkusTransaction.requiringNew().run(() -> em.createNativeQuery(sql).executeUpdate());

        Object[] row = QuarkusTransaction.requiringNew().call(() -> (Object[]) em.createNativeQuery(
                        "select current_page, percent from reading_progress where library_item_id = :item")
                .setParameter("item", UUID.fromString(read)).getSingleResult());
        org.junit.jupiter.api.Assertions.assertEquals(477, ((Number) row[0]).intValue());
        org.junit.jupiter.api.Assertions.assertEquals(100, ((Number) row[1]).intValue());
    }
}
