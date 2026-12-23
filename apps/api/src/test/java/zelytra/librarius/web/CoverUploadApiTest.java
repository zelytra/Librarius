package zelytra.librarius.web;

import io.quarkus.test.junit.QuarkusTest;
import org.junit.jupiter.api.Test;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.UUID;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.startsWith;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static zelytra.librarius.web.AvatarApiTest.image;
import static zelytra.librarius.web.AvatarApiTest.jpegWithExif;
import static zelytra.librarius.web.SocialTestSupport.token;

/**
 * #198: a cover sent by a member — what is accepted, what is stored, and its life as the value of
 * a catalog edit. alice is the admin; bob is a member like any other.
 */
@QuarkusTest
class CoverUploadApiTest {

    private static io.restassured.response.ValidatableResponse upload(byte[] body, String type) {
        return given().auth().oauth2(token("bob")).contentType(type).body(body)
                .when().post("/api/catalog-edits/covers").then();
    }

    private static String uploaded(byte[] body) {
        return upload(body, "image/jpeg").statusCode(201).extract().path("url");
    }

    /** As an {@code <img>} asks for it: with no token. */
    private static io.restassured.response.ValidatableResponse served(String url) {
        return given().when().get(url).then();
    }

    /** A book bob adds: its library item, whose view carries the edition and its cover. */
    private static String addBook() {
        return given().auth().oauth2(token("bob")).contentType("application/json")
                .body(Map.of("book", Map.of("kind", "BOOK", "title", "Cover " + UUID.randomUUID(),
                        "authors", "Upload Test"), "status", "TO_READ"))
                .when().post("/api/library").then().statusCode(201).extract().path("id");
    }

    private static String book(String item, String field) {
        return given().auth().oauth2(token("bob")).when().get("/api/library/" + item)
                .then().statusCode(200).extract().path("book." + field);
    }

    private static io.restassured.response.ValidatableResponse propose(String item, String url) {
        return given().auth().oauth2(token("bob")).contentType("application/json")
                .body(Map.of("targetType", "EDITION", "targetId", book(item, "editionId"),
                        "fields", Map.of("coverUrl", url)))
                .when().post("/api/catalog-edits").then();
    }

    private static void decide(String edit, String decision) {
        given().auth().oauth2(token("alice")).contentType("application/json").body(Map.of())
                .when().post("/api/admin/catalog-edits/" + edit + "/" + decision).then().statusCode(200);
    }

    @Test
    void anUploadIsReEncodedToFitKeepingItsRatioWithoutItsMetadata() throws Exception {
        byte[] tall = served(uploaded(image("jpeg", 1000, 1500))).statusCode(200).extract().asByteArray();
        BufferedImage read = ImageIO.read(new ByteArrayInputStream(tall));
        assertEquals(600, read.getHeight());
        assertEquals(400, read.getWidth());

        byte[] small = served(uploaded(jpegWithExif())).statusCode(200).extract().asByteArray();
        read = ImageIO.read(new ByteArrayInputStream(small));
        assertEquals(400, read.getWidth(), "never upscaled");
        assertEquals(300, read.getHeight());
        String raw = new String(small, StandardCharsets.ISO_8859_1);
        assertFalse(raw.contains("Exif"), "the EXIF segment is gone");
        assertFalse(raw.contains("GPSLatitude"));
    }

    @Test
    void itIsServedAsAnImageAndNothingElse() throws Exception {
        String url = upload(image("png", 300, 450), "image/png").statusCode(201)
                .body("url", startsWith("/api/covers/uploads/")).extract().path("url");

        served(url).statusCode(200)
                .header("Content-Type", is("image/jpeg"))
                .header("X-Content-Type-Options", is("nosniff"))
                .header("Content-Security-Policy", is("default-src 'none'"));
        served("/api/covers/uploads/" + UUID.randomUUID()).statusCode(404);
        served("/api/covers/uploads/not-an-id").statusCode(404);
    }

    @Test
    void whatIsNotAPictureOrIsTooBigIsRefused() throws Exception {
        byte[] svg = "<svg xmlns=\"http://www.w3.org/2000/svg\"><script>alert(1)</script></svg>"
                .getBytes(StandardCharsets.UTF_8);
        upload(svg, "image/png").statusCode(415);
        upload(new byte[0], "image/jpeg").statusCode(400);
        upload(new byte[2 * 1024 * 1024 + 1], "image/jpeg").statusCode(413);
        upload(image("png", 9000, 4), "image/png").statusCode(413);
        given().contentType("image/jpeg").body(image("jpeg", 8, 8))
                .when().post("/api/catalog-edits/covers").then().statusCode(401);
    }

    @Test
    void anyMemberProposesItAndTheBookShowsItOnceApproved() throws Exception {
        String item = addBook();
        String url = uploaded(image("jpeg", 200, 300));

        String edit = propose(item, url).statusCode(201).body("status", is("PENDING")).extract().path("id");
        assertNull(book(item, "coverUrl"));

        decide(edit, "approve");
        assertEquals(url, book(item, "coverUrl"));
        served(url).statusCode(200);
    }

    @Test
    void aRefusedOrRevertedCoverIsNoLongerServed() throws Exception {
        String refused = uploaded(image("jpeg", 200, 300));
        decide(propose(addBook(), refused).statusCode(201).extract().path("id"), "reject");
        served(refused).statusCode(404);

        String item = addBook();
        String reverted = uploaded(image("jpeg", 200, 300));
        String edit = propose(item, reverted).statusCode(201).extract().path("id");
        decide(edit, "approve");
        decide(edit, "revert");
        assertNull(book(item, "coverUrl"));
        served(reverted).statusCode(404);
    }

    @Test
    void aRefusedProposalDoesNotTakeAwayTheCoverOfAnotherBook() throws Exception {
        String url = uploaded(image("jpeg", 200, 300));
        decide(propose(addBook(), url).statusCode(201).extract().path("id"), "approve");

        decide(propose(addBook(), url).statusCode(201).extract().path("id"), "reject");

        served(url).statusCode(200);
    }

    @Test
    void onlyAnUploadThatExistsMayBeProposed() {
        String item = addBook();
        propose(item, "/api/covers/uploads/" + UUID.randomUUID()).statusCode(400);
        propose(item, "/api/covers/uploads/not-an-id").statusCode(400);
        propose(item, "/api/me/avatar").statusCode(400);
    }
}
