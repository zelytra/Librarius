package zelytra.librarius.library;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusMock;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.keycloak.client.KeycloakTestClient;
import jakarta.inject.Inject;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import zelytra.librarius.domain.repository.AppUserRepository;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.UUID;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.is;

/**
 * « Today » is the reader's (#787): 31 December at 23:30 UTC is already 1 January in Paris, so
 * a book finished then counts in the new year.
 */
@QuarkusTest
public class ReaderClockTest {

    /** The zone a reader without one is dated in: tests that check a stamped « today » use it. */
    public static final java.time.ZoneId PARIS = java.time.ZoneId.of("Europe/Paris");

    private static final Instant NEW_YEAR_NIGHT = Instant.parse("2026-12-31T23:30:00Z");

    private final KeycloakTestClient keycloak = new KeycloakTestClient();

    @Inject
    AppUserRepository users;

    @BeforeEach
    void freezeTheClock() {
        QuarkusMock.installMockForType(new ReaderClock(users, Clock.fixed(NEW_YEAR_NIGHT, ZoneOffset.UTC)),
                ReaderClock.class);
        // Provisions bob, then leaves his zone unset: Paris, the app's own.
        given().auth().oauth2(keycloak.getAccessToken("bob")).when().get("/api/me").then().statusCode(200);
        zone(null);
    }

    @AfterEach
    void clearTheZone() {
        zone(null);
    }

    private void zone(String timeZone) {
        QuarkusTransaction.requiringNew().run(() -> users.findById(bobId()).timeZone = timeZone);
    }

    private String bobId() {
        return given().auth().oauth2(keycloak.getAccessToken("bob")).when().get("/api/me")
                .then().statusCode(200).extract().path("id");
    }

    private String add(String status) {
        return given().auth().oauth2(keycloak.getAccessToken("bob")).contentType("application/json")
                .body("{ \"status\": \"" + status + "\", \"book\": { \"kind\": \"BOOK\", \"title\": \"Clock "
                        + UUID.randomUUID() + "\" } }")
                .when().post("/api/library").then().statusCode(201).extract().path("id");
    }

    private void progress(String id, String body) {
        given().auth().oauth2(keycloak.getAccessToken("bob")).contentType("application/json").body(body)
                .when().put("/api/library/" + id + "/progress").then().statusCode(204);
    }

    private String field(String id, String name) {
        return given().auth().oauth2(keycloak.getAccessToken("bob")).when().get("/api/library/" + id)
                .then().statusCode(200).extract().path("progress." + name);
    }

    @Test
    void datesAReadingInParisWhenTheReaderGaveNoZone() {
        String added = add("READ");
        org.junit.jupiter.api.Assertions.assertEquals("2027-01-01", field(added, "finishedAt"));

        String id = add("TO_READ");
        progress(id, "{ \"status\": \"READING\" }");
        org.junit.jupiter.api.Assertions.assertEquals("2027-01-01", field(id, "startedAt"));
        progress(id, "{ \"status\": \"READ\", \"startedAt\": \"2027-01-01\" }");
        org.junit.jupiter.api.Assertions.assertEquals("2027-01-01", field(id, "finishedAt"));
    }

    @Test
    void datesAReadingInTheReadersOwnZone() {
        zone("America/New_York");
        String id = add("READING");
        given().auth().oauth2(keycloak.getAccessToken("bob")).when().get("/api/library/" + id)
                .then().statusCode(200).body("progress.startedAt", is("2026-12-31"));
    }
}
