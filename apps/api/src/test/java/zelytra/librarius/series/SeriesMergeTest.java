package zelytra.librarius.series;

import io.agroal.api.AgroalDataSource;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.keycloak.client.KeycloakTestClient;
import jakarta.inject.Inject;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;

import static io.restassured.RestAssured.given;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Replays {@code V58__merge_folded_duplicate_series.sql} (#767) against two spellings of one
 * run founded before #642 folded them (« Toilet Bound » / « Toilet-Bound »). Flyway applies it
 * to an empty schema, where it has nothing to do.
 */
@QuarkusTest
class SeriesMergeTest {

    private static final String MIGRATION = "/db/migration/V58__merge_folded_duplicate_series.sql";

    private static List<String> statements;

    private final KeycloakTestClient keycloak = new KeycloakTestClient();

    @Inject
    AgroalDataSource dataSource;

    @BeforeAll
    static void readTheMigration() throws IOException {
        try (InputStream stream = SeriesMergeTest.class.getResourceAsStream(MIGRATION)) {
            assertTrue(stream != null, MIGRATION + " is on the classpath");
            // No string literal in the file carries a `;` or a `--`.
            String sql = new String(stream.readAllBytes(), StandardCharsets.UTF_8).replaceAll("(?m)--.*$", "");
            statements = Arrays.stream(sql.split(";")).map(String::trim).filter(s -> !s.isEmpty()).toList();
        }
    }

    @Test
    void foldedSpellingsOfOneRunMergeIntoTheOldestWithTheirVolumesFollowsAndReviews() throws SQLException {
        String stem = "Merge " + UUID.randomUUID().toString().substring(0, 8);
        // Two readers make sure a second user's follow is carried, not only the first one's.
        String alice = given().auth().oauth2(keycloak.getAccessToken("alice")).when().get("/api/me")
                .then().statusCode(200).extract().path("id");
        String bob = given().auth().oauth2(keycloak.getAccessToken("bob")).when().get("/api/me")
                .then().statusCode(200).extract().path("id");

        try (Connection connection = dataSource.getConnection()) {
            UUID kept = UUID.randomUUID();
            UUID duplicate = UUID.randomUUID();
            execute(connection, "insert into series (id, kind, title, created_at) values (?, 'MANGA', ?, now() - interval '2 days')",
                    kept, stem + " Toilet Bound Hanako-Kun");
            execute(connection, "insert into series (id, kind, title, cover_url, total_volumes, created_at)"
                    + " values (?, 'MANGA', ?, 'https://covers.test/hanako.jpg', 25, now() - interval '1 day')",
                    duplicate, stem + " Toilet-Bound Hanako-kun");
            UUID volume = UUID.randomUUID();
            execute(connection, "insert into work (id, kind, title, series_id, volume_number) values (?, 'MANGA', ?, ?, 2)",
                    volume, stem + " Tome 2", duplicate);
            // Alice follows both spellings, Bob only the duplicate one.
            execute(connection, "insert into series_follow (user_id, series_id) values (?, ?), (?, ?), (?, ?)",
                    alice, kept, alice, duplicate, bob, duplicate);
            execute(connection, "insert into series_review (id, user_id, series_id, rating) values (?, ?, ?, 4)",
                    UUID.randomUUID(), bob, duplicate);

            connection.setAutoCommit(false);
            try (Statement statement = connection.createStatement()) {
                for (String sql : statements) {
                    statement.execute(sql);
                }
            }
            connection.commit();
            connection.setAutoCommit(true);

            assertEquals(0, count(connection, "select count(*) from series where id = ?", duplicate));
            assertEquals(kept, uuid(connection, "select series_id from work where id = ?", volume));
            assertEquals(1, count(connection, "select count(*) from series_follow where user_id = ? and series_id = ?", alice, kept));
            assertEquals(1, count(connection, "select count(*) from series_follow where user_id = ? and series_id = ?", bob, kept));
            assertEquals(1, count(connection, "select count(*) from series_review where user_id = ? and series_id = ?", bob, kept));
            // What only the duplicate knew fills the gaps of the series kept.
            assertEquals("https://covers.test/hanako.jpg", one(connection, "select cover_url from series where id = ?", kept));
            assertEquals(25, ((Number) one(connection, "select total_volumes from series where id = ?", kept)).intValue());
        }
    }

    private static void bind(PreparedStatement statement, Object... values) throws SQLException {
        for (int i = 0; i < values.length; i++) {
            statement.setObject(i + 1, values[i]);
        }
    }

    private static void execute(Connection connection, String sql, Object... values) throws SQLException {
        try (PreparedStatement statement = connection.prepareStatement(sql)) {
            bind(statement, values);
            statement.executeUpdate();
        }
    }

    private static Object one(Connection connection, String sql, Object... values) throws SQLException {
        try (PreparedStatement statement = connection.prepareStatement(sql)) {
            bind(statement, values);
            try (ResultSet rows = statement.executeQuery()) {
                assertTrue(rows.next(), sql);
                return rows.getObject(1);
            }
        }
    }

    private static UUID uuid(Connection connection, String sql, Object... values) throws SQLException {
        return (UUID) one(connection, sql, values);
    }

    private static long count(Connection connection, String sql, Object... values) throws SQLException {
        return ((Number) one(connection, sql, values)).longValue();
    }
}
