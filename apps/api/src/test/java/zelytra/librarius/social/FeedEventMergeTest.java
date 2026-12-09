package zelytra.librarius.social;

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
 * Replays {@code V57__merge_duplicate_feed_events.sql} (#761) against duplicates seeded the way
 * they arose: a reader's copy moved to another edition of the work and was finished again.
 * Flyway applies it to an empty schema, where it has nothing to do.
 */
@QuarkusTest
class FeedEventMergeTest {

    private static final String MIGRATION = "/db/migration/V57__merge_duplicate_feed_events.sql";

    private static List<String> statements;

    private final KeycloakTestClient keycloak = new KeycloakTestClient();

    @Inject
    AgroalDataSource dataSource;

    @BeforeAll
    static void readTheMigration() throws IOException {
        try (InputStream stream = FeedEventMergeTest.class.getResourceAsStream(MIGRATION)) {
            assertTrue(stream != null, MIGRATION + " is on the classpath");
            // No string literal in the file carries a `;` or a `--`.
            String sql = new String(stream.readAllBytes(), StandardCharsets.UTF_8).replaceAll("(?m)--.*$", "");
            statements = Arrays.stream(sql.split(";")).map(String::trim).filter(s -> !s.isEmpty()).toList();
        }
    }

    @Test
    void duplicatesMergeIntoTheEventOnTheCurrentCopyWithTheirCommentsAndReactions() throws SQLException {
        String title = "Merge " + UUID.randomUUID();
        UUID item = UUID.fromString(given().auth().oauth2(keycloak.getAccessToken("bob")).contentType("application/json")
                .body("{ \"book\": { \"kind\": \"BOOK\", \"title\": \"" + title + "\" }, \"status\": \"READ\" }")
                .when().post("/api/library").then().statusCode(201).extract().path("id"));
        // Alice exists as an app user once she has called the API.
        String alice = given().auth().oauth2(keycloak.getAccessToken("alice")).when().get("/api/me")
                .then().statusCode(200).extract().path("id");

        try (Connection connection = dataSource.getConnection()) {
            UUID current = uuid(connection, "select edition_id from library_item where id = ?", item);
            String bob = string(connection, "select user_id from library_item where id = ?", item);
            UUID kept = uuid(connection, "select id from feed_event where user_id = ? and edition_id = ?", bob, current);

            // An older event on another printing of the same work: the duplicate.
            UUID oldEdition = UUID.randomUUID();
            execute(connection, "insert into edition (id, work_id) select ?, work_id from edition where id = ?", oldEdition, current);
            UUID duplicate = UUID.randomUUID();
            execute(connection, "insert into feed_event (id, user_id, type, edition_id, created_at)"
                    + " values (?, ?, 'FINISHED_READING', ?, now() - interval '1 day')", duplicate, bob, oldEdition);
            execute(connection, "insert into feed_comment (id, feed_event_id, user_id, comment) values (?, ?, ?, 'Bravo')",
                    UUID.randomUUID(), duplicate, alice);
            execute(connection, "insert into feed_reaction (feed_event_id, user_id, emote) values (?, ?, 'LOVE')", duplicate, alice);

            connection.setAutoCommit(false);
            try (Statement statement = connection.createStatement()) {
                for (String sql : statements) {
                    statement.execute(sql);
                }
            }
            connection.commit();
            connection.setAutoCommit(true);

            assertEquals(1, count(connection, "select count(*) from feed_event fe join edition e on e.id = fe.edition_id"
                    + " where fe.user_id = ? and e.work_id = (select work_id from edition where id = ?)", bob, current));
            assertEquals(1, count(connection, "select count(*) from feed_event where id = ?", kept),
                    "the event on the reader's current copy is the one kept");
            assertEquals(1, count(connection, "select count(*) from feed_comment where feed_event_id = ?", kept));
            assertEquals(1, count(connection, "select count(*) from feed_reaction where feed_event_id = ? and user_id = ?", kept, alice));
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

    private static String string(Connection connection, String sql, Object... values) throws SQLException {
        return (String) one(connection, sql, values);
    }

    private static long count(Connection connection, String sql, Object... values) throws SQLException {
        return ((Number) one(connection, sql, values)).longValue();
    }
}
