package zelytra.librarius.web;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.keycloak.client.KeycloakTestClient;
import org.junit.jupiter.api.Test;

import java.util.UUID;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.not;

/** The readings of a period, start to finish, for the Stats calendar (#479). */
@QuarkusTest
class ReadingCalendarApiTest {

    private final KeycloakTestClient keycloak = new KeycloakTestClient();

    @jakarta.inject.Inject
    zelytra.librarius.domain.repository.ReadingProgressRepository progresses;

    private String token(String user) {
        return keycloak.getAccessToken(user);
    }

    private String read(String user, String title, String startedAt, String finishedAt) {
        String id = given().auth().oauth2(token(user)).contentType("application/json")
                .body("{ \"book\": { \"kind\": \"BOOK\", \"title\": \"" + title + "\" } }")
                .when().post("/api/library").then().statusCode(201).extract().path("id");
        given().auth().oauth2(token(user)).contentType("application/json")
                .body("{ \"status\": \"READ\", \"startedAt\": \"" + startedAt + "\", \"finishedAt\": \"" + finishedAt + "\" }")
                .when().put("/api/library/" + id + "/progress").then().statusCode(204);
        return id;
    }

    @Test
    void listsTheReadingsFinishedInThePeriodWithHowLongEachTook() {
        String title = "Calendar " + UUID.randomUUID();
        String id = read("bob", title, "2021-03-05", "2021-03-19");
        read("bob", title + " later", "2021-04-02", "2021-04-03");

        given().auth().oauth2(token("bob"))
                .when().get("/api/stats/readings?from=2021-03-01&to=2021-03-31")
                .then().statusCode(200)
                .body("find { it.itemId == '" + id + "' }.title", is(title))
                .body("find { it.itemId == '" + id + "' }.startedAt", is("2021-03-05"))
                .body("find { it.itemId == '" + id + "' }.finishedAt", is("2021-03-19"))
                .body("find { it.itemId == '" + id + "' }.days", is(15))
                .body("title", not(hasItem(title + " later")));

        // Another reader's calendar holds none of it.
        given().auth().oauth2(token("alice"))
                .when().get("/api/stats/readings?from=2021-03-01&to=2021-03-31")
                .then().statusCode(200).body("itemId", not(hasItem(id)));
    }

    /** #661: the yearly reading list prints each title's rating and page count. */
    @Test
    void givesEachReadingItsRatingAndPageCount() {
        String title = "Listed " + UUID.randomUUID();
        String rated = given().auth().oauth2(token("bob")).contentType("application/json")
                .body("{ \"book\": { \"kind\": \"BOOK\", \"title\": \"" + title + "\", \"pageCount\": 312 }, \"rating\": 4.5 }")
                .when().post("/api/library").then().statusCode(201).extract().path("id");
        given().auth().oauth2(token("bob")).contentType("application/json")
                .body("{ \"status\": \"READ\", \"finishedAt\": \"2019-06-10\" }")
                .when().put("/api/library/" + rated + "/progress").then().statusCode(204);
        String bare = read("bob", title + " bare", "2019-06-01", "2019-06-12");

        given().auth().oauth2(token("bob"))
                .when().get("/api/stats/readings?from=2019-06-01&to=2019-06-30")
                .then().statusCode(200)
                .body("find { it.itemId == '" + rated + "' }.rating", is(4.5f))
                .body("find { it.itemId == '" + rated + "' }.pageCount", is(312))
                .body("find { it.itemId == '" + bare + "' }.rating", org.hamcrest.Matchers.nullValue())
                .body("find { it.itemId == '" + bare + "' }.pageCount", org.hamcrest.Matchers.nullValue());
    }

    /** #786: a reading that runs on into the next month shows in both. */
    @Test
    void listsAReadingInEveryMonthItOverlaps() {
        String title = "Spanning " + UUID.randomUUID();
        String id = read("bob", title, "2020-11-25", "2020-12-03");
        String before = read("bob", title + " before", "2020-10-01", "2020-10-31");
        String after = read("bob", title + " after", "2020-12-01", "2020-12-02");

        given().auth().oauth2(token("bob"))
                .when().get("/api/stats/readings?from=2020-11-01&to=2020-11-30")
                .then().statusCode(200)
                .body("find { it.itemId == '" + id + "' }.startedAt", is("2020-11-25"))
                .body("find { it.itemId == '" + id + "' }.finishedAt", is("2020-12-03"))
                .body("itemId", not(hasItem(before)))
                .body("itemId", not(hasItem(after)));
        given().auth().oauth2(token("bob"))
                .when().get("/api/stats/readings?from=2020-12-01&to=2020-12-31")
                .then().statusCode(200)
                .body("itemId", hasItem(id))
                .body("itemId", hasItem(after));
    }

    /** #790: the months that hold a reading, newest first, and how many read titles have no date. */
    @Test
    void namesTheMonthsWithReadingsAndCountsTheUndatedOnes() {
        String user = "alice";
        String title = "Months " + UUID.randomUUID();
        int undatedBefore = given().auth().oauth2(token(user))
                .when().get("/api/stats/readings/months").then().statusCode(200)
                .extract().path("undated");

        read(user, title + " a", "1931-02-01", "1931-02-03");
        read(user, title + " b", "1931-02-10", "1931-02-12");
        read(user, title + " c", "1930-07-01", "1930-07-04");
        // Read, but with no date — as an import leaves it (#645): it counts as undated.
        String undated = given().auth().oauth2(token(user)).contentType("application/json")
                .body("{ \"status\": \"READ\", \"book\": { \"kind\": \"BOOK\", \"title\": \"" + title + " undated\" } }")
                .when().post("/api/library").then().statusCode(201).extract().path("id");
        io.quarkus.narayana.jta.QuarkusTransaction.requiringNew().run(() ->
                progresses.findByItem(UUID.fromString(undated)).orElseThrow().finishedAt = null);

        java.util.List<String> months = given().auth().oauth2(token(user))
                .when().get("/api/stats/readings/months")
                .then().statusCode(200)
                .body("months.find { it.month == '1931-02' }.readings", is(2))
                .body("months.find { it.month == '1930-07' }.readings", is(1))
                .body("undated", is(undatedBefore + 1))
                .extract().path("months.month");
        org.junit.jupiter.api.Assertions.assertTrue(months.indexOf("1931-02") < months.indexOf("1930-07"),
                "newest first: " + months);

        // Another reader's months hold none of it.
        given().auth().oauth2(token("bob"))
                .when().get("/api/stats/readings/months")
                .then().statusCode(200).body("months.month", not(hasItem("1931-02")));
    }

    @Test
    void refusesAWindowThatEndsBeforeItStarts() {
        given().auth().oauth2(token("bob"))
                .when().get("/api/stats/readings?from=2021-03-31&to=2021-03-01")
                .then().statusCode(400);
    }
}
