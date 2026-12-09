package zelytra.librarius.web;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.keycloak.client.KeycloakTestClient;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static io.restassured.RestAssured.given;
import static org.hamcrest.CoreMatchers.is;

/**
 * #771: a hand-typed entry with an impossible value was stored as is — ISBN « 1234 », -5
 * pages (which then lowered the reader's pages-read total), a {@code javascript:} cover. The
 * server now refuses them with a 400; the form says why before it gets there.
 */
@QuarkusTest
class ManualBookValidationTest {

    private final KeycloakTestClient keycloak = new KeycloakTestClient();

    private int add(String bookFields) {
        return given().auth().oauth2(keycloak.getAccessToken("alice"))
                .contentType("application/json")
                .body("""
                        { "book": { "kind": "BOOK", "title": "Manual Validation", "authors": "QA" %s },
                          "status": "TO_READ" }
                        """.formatted(bookFields))
                .when().post("/api/library")
                .then().extract().statusCode();
    }

    @ParameterizedTest
    @ValueSource(strings = {
            ", \"pageCount\": -5",
            ", \"pageCount\": 0",
            ", \"volumeNumber\": -1",
            ", \"isbn13\": \"1234\"",
            ", \"isbn13\": \"9782070612757\"",
            ", \"coverUrl\": \"javascript:alert(1)\"",
            ", \"coverUrl\": \"http://example.test/cover.jpg\"",
            ", \"coverUrl\": \"//example.test/cover.jpg\"",
    })
    void anImpossibleValueIsRefused(String field) {
        org.junit.jupiter.api.Assertions.assertEquals(400, add(field), field);
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "",
            ", \"pageCount\": 1",
            ", \"isbn13\": \"9782070612758\"",
            ", \"isbn13\": \"978-2-07-061275-8\"",
            ", \"isbn13\": \"2070612759\"",
            ", \"isbn13\": \"\"",
            ", \"coverUrl\": \"https://covers.test/1.jpg\"",
            ", \"coverUrl\": \"/api/covers/bnf/cb123\"",
            ", \"coverUrl\": \"\"",
    })
    void aPlausibleValueIsAccepted(String field) {
        org.junit.jupiter.api.Assertions.assertEquals(201, add(field), field);
    }

    @Test
    void theRefusalNamesTheField() {
        given().auth().oauth2(keycloak.getAccessToken("alice"))
                .contentType("application/json")
                .body("""
                        { "book": { "kind": "BOOK", "title": "Manual Validation", "pageCount": -5 } }
                        """)
                .when().post("/api/library")
                .then().statusCode(400)
                .body("violations[0].field", org.hamcrest.Matchers.containsString("pageCount"));
    }
}
