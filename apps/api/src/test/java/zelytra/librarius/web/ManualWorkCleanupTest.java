package zelytra.librarius.web;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.keycloak.client.KeycloakTestClient;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.Test;

import java.util.UUID;

import static io.restassured.RestAssured.given;
import static org.junit.jupiter.api.Assertions.assertEquals;

/**
 * #772: a title typed by hand stayed in the shared catalog after its only reader deleted it.
 * A hand-typed work nobody holds nor wishes any more goes with its last copy; one somebody
 * else still has, or one a catalog provider knows, stays.
 */
@QuarkusTest
class ManualWorkCleanupTest {

    private final KeycloakTestClient keycloak = new KeycloakTestClient();

    @Inject
    EntityManager em;

    private String add(String user, String body) {
        return given().auth().oauth2(keycloak.getAccessToken(user)).contentType("application/json")
                .body(body)
                .when().post("/api/library")
                .then().statusCode(201).extract().path("id");
    }

    private String workOf(String user, String item) {
        return given().auth().oauth2(keycloak.getAccessToken(user))
                .when().get("/api/library/" + item)
                .then().statusCode(200).extract().path("book.workId");
    }

    private void delete(String user, String item) {
        given().auth().oauth2(keycloak.getAccessToken(user))
                .when().delete("/api/library/" + item).then().statusCode(204);
    }

    private long works(String workId) {
        return ((Number) em.createNativeQuery("select count(*) from work where id = :id")
                .setParameter("id", UUID.fromString(workId)).getSingleResult()).longValue();
    }

    private static String manual(String title) {
        return """
                { "book": { "kind": "BOOK", "title": "%s", "authors": "Cleanup QA" }, "status": "TO_READ" }
                """.formatted(title);
    }

    @Test
    void aHandTypedWorkGoesWithItsLastCopy() {
        String item = add("alice", manual("Inventé " + UUID.randomUUID()));
        String work = workOf("alice", item);

        delete("alice", item);

        assertEquals(0, works(work));
    }

    @Test
    void aHandTypedWorkSomebodyElseHoldsStays() {
        String title = "Inventé partagé " + UUID.randomUUID();
        String alices = add("alice", manual(title));
        add("bob", manual(title));
        String work = workOf("alice", alices);

        delete("alice", alices);

        assertEquals(1, works(work));
    }

    @Test
    void aHandTypedWorkStillWishedStays() {
        String title = "Inventé souhaité " + UUID.randomUUID();
        String alices = add("alice", manual(title));
        given().auth().oauth2(keycloak.getAccessToken("bob")).contentType("application/json")
                .body("{ \"book\": { \"kind\": \"BOOK\", \"title\": \"%s\", \"authors\": \"Cleanup QA\" } }".formatted(title))
                .when().post("/api/wishlist").then().statusCode(201);
        String work = workOf("alice", alices);

        delete("alice", alices);

        assertEquals(1, works(work));
    }

    @Test
    void aWorkACatalogKnowsStays() {
        String item = add("alice", """
                { "book": { "kind": "BOOK", "title": "Catalogued %s", "authors": "Cleanup QA",
                            "provider": "openlibrary", "providerRef": "OL%sW" }, "status": "TO_READ" }
                """.formatted(UUID.randomUUID(), System.nanoTime()));
        String work = workOf("alice", item);

        delete("alice", item);

        assertEquals(1, works(work));
    }
}
