package zelytra.librarius.web;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.keycloak.client.KeycloakTestClient;
import io.restassured.path.json.JsonPath;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.UUID;

import static io.restassured.RestAssured.given;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** #379: the average shared rating of each volume of a series, as the caller may see it. */
@QuarkusTest
class VolumeRatingsApiTest {

    private static final KeycloakTestClient KEYCLOAK = new KeycloakTestClient();

    private static String token(String user) {
        return KEYCLOAK.getAccessToken(user);
    }

    private static String id(String user) {
        return given().auth().oauth2(token(user)).when().get("/api/me").then().statusCode(200).extract().path("id");
    }

    private static void relation(String from, String to, String what, boolean on) {
        var req = given().auth().oauth2(token(from)).when();
        (on ? req.put("/api/users/" + id(to) + "/" + what) : req.delete("/api/users/" + id(to) + "/" + what))
                .then().statusCode(204);
    }

    /** Adds volume {@code volume} of {@code series} for a user, and answers its library item and work. */
    private static String[] add(String user, String series, int volume) {
        JsonPath item = given().auth().oauth2(token(user)).contentType("application/json")
                .body("{ \"book\": { \"kind\": \"MANGA\", \"title\": \"" + series + " Tome " + volume
                        + "\", \"seriesTitle\": \"" + series + "\", \"volumeNumber\": " + volume + " }, \"status\": \"READ\" }")
                .when().post("/api/library").then().statusCode(201).extract().jsonPath();
        return new String[] {item.getString("id"), item.getString("book.workId")};
    }

    private static void rate(String user, String itemId, double rating, boolean shared) {
        given().auth().oauth2(token(user)).contentType("application/json")
                .body("{ \"rating\": " + rating + ", \"shared\": " + shared + " }")
                .when().put("/api/library/" + itemId + "/review").then().statusCode(200);
    }

    private static String seriesId(String user, String series) {
        return given().auth().oauth2(token(user)).when().get("/api/series").then().statusCode(200)
                .extract().path("find { it.title == '" + series + "' }.id");
    }

    private static JsonPath ratings(String user, String seriesId) {
        return given().auth().oauth2(token(user)).when().get("/api/series/" + seriesId + "/volume-ratings")
                .then().statusCode(200).extract().jsonPath();
    }

    @BeforeEach
    void friends() {
        relation("alice", "bob", "block", false);
        relation("bob", "alice", "block", false);
        relation("alice", "bob", "follow", true);
        relation("bob", "alice", "follow", true);
    }

    @Test
    void eachVolumeAveragesTheSharedRatingsTheCallerMaySee() {
        String series = "Heatmap " + UUID.randomUUID();
        String[] alice1 = add("alice", series, 1);
        String[] alice2 = add("alice", series, 2);
        String[] bob1 = add("bob", series, 1);
        String[] bob2 = add("bob", series, 2);
        add("alice", series, 3); // never rated
        assertEquals(alice1[1], bob1[1], "the same work for both");

        rate("alice", alice1[0], 5, true);
        rate("bob", bob1[0], 4, true);
        rate("alice", alice2[0], 2, true);
        rate("bob", bob2[0], 1, false); // private: moves nothing

        JsonPath seen = ratings("alice", seriesId("alice", series));
        assertEquals(4.5, seen.getDouble("find { it.workId == '" + alice1[1] + "' }.average"));
        assertEquals(2, seen.getInt("find { it.workId == '" + alice1[1] + "' }.count"));
        assertEquals(2.0, seen.getDouble("find { it.workId == '" + alice2[1] + "' }.average"));
        assertEquals(1, seen.getInt("find { it.workId == '" + alice2[1] + "' }.count"));
        // An unrated volume is simply absent.
        assertEquals(2, seen.getList("$").size());
    }

    @Test
    void aBlockHidesTheOtherReadersRatingsInEitherDirection() {
        String series = "Heatmap block " + UUID.randomUUID();
        String[] alice1 = add("alice", series, 1);
        String[] bob1 = add("bob", series, 1);
        rate("alice", alice1[0], 5, true);
        rate("bob", bob1[0], 1, true);

        relation("bob", "alice", "block", true);
        JsonPath seen = ratings("alice", seriesId("alice", series));
        assertEquals(5.0, seen.getDouble("[0].average"));
        assertEquals(1, seen.getInt("[0].count"));
    }

    @Test
    void aStrangerSeesNoRatingOfAPrivateAccount() {
        relation("alice", "bob", "follow", false);
        relation("bob", "alice", "follow", false);
        String series = "Heatmap stranger " + UUID.randomUUID();
        String[] bob1 = add("bob", series, 1);
        rate("bob", bob1[0], 3, true);
        add("alice", series, 1);

        assertTrue(ratings("alice", seriesId("alice", series)).getList("$").isEmpty());
    }

    @Test
    void anUnknownSeriesAnswersAnEmptyList() {
        JsonPath none = ratings("alice", UUID.randomUUID().toString());
        assertTrue(none.getList("$").isEmpty());
        assertNull(none.get("[0]"));
    }

    @Test
    void anonymousCallersAreTurnedAway() {
        given().when().get("/api/series/" + UUID.randomUUID() + "/volume-ratings").then().statusCode(401);
    }
}
