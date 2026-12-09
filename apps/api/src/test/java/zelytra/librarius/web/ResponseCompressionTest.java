package zelytra.librarius.web;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.keycloak.client.KeycloakTestClient;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.nullValue;

/**
 * The API's JSON travels compressed (#784): a 2 854-title account received {@code /api/series}
 * as 178 KB of plain text, nothing on the way gzipping it.
 */
@QuarkusTest
class ResponseCompressionTest {

    private final KeycloakTestClient keycloak = new KeycloakTestClient();

    @Test
    void jsonIsGzippedForAClientThatAcceptsIt() {
        given().auth().oauth2(keycloak.getAccessToken("alice")).header("Accept-Encoding", "gzip")
                .when().get("/api/series")
                .then().statusCode(200)
                .header("Content-Encoding", is("gzip"));
    }

    @Test
    void jsonIsPlainForAClientThatDoesNot() {
        // No content decoder: RestAssured then sends no Accept-Encoding of its own.
        given().config(io.restassured.RestAssured.config().decoderConfig(
                        io.restassured.config.DecoderConfig.decoderConfig().noContentDecoders()))
                .auth().oauth2(keycloak.getAccessToken("alice"))
                .when().get("/api/series")
                .then().statusCode(200)
                .header("Content-Encoding", nullValue());
    }
}
