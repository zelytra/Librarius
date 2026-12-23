package zelytra.librarius.imports;

import io.agroal.api.AgroalDataSource;
import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;
import org.junit.jupiter.api.Test;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;

/**
 * Replays {@code V64__retry_covers_by_isbn.sql} (#845) on editions an earlier enrichment left
 * without a cover. Flyway ran it on an empty schema.
 */
@QuarkusTest
class CoverRetryMigrationTest {

    private static final String GUESSED = "https://covers.openlibrary.org/b/isbn/9782070360024-M.jpg?default=false";

    @Inject
    AgroalDataSource dataSource;

    @Test
    void onlyImportedEditionsWithAnIsbnAndNoRealCoverAreLookedUpAgain() throws Exception {
        String sql;
        try (InputStream in = getClass().getResourceAsStream("/db/migration/V64__retry_covers_by_isbn.sql")) {
            assertNotNull(in);
            sql = new String(in.readAllBytes(), StandardCharsets.UTF_8);
        }
        try (Connection connection = dataSource.getConnection()) {
            UUID work = UUID.randomUUID();
            execute(connection, "insert into work (id, kind, title) values (?, 'BOOK', 'Cover retry')", work);
            UUID bare = edition(connection, work, "9782070360024", null, null);
            UUID guessed = edition(connection, work, "9782070360024", GUESSED, null);
            UUID covered = edition(connection, work, "9782070360024", "https://example.org/a.jpg", null);
            UUID withoutIsbn = edition(connection, work, null, null, null);
            UUID fromCatalog = edition(connection, work, "9782070360024", null, "bnf");

            connection.createStatement().execute(sql);

            assertEquals(false, stamped(connection, bare));
            assertEquals(false, stamped(connection, guessed));
            assertEquals(true, stamped(connection, covered));
            assertEquals(true, stamped(connection, withoutIsbn));
            assertEquals(true, stamped(connection, fromCatalog));
        }
    }

    private static UUID edition(Connection connection, UUID work, String isbn, String cover, String provider)
            throws Exception {
        UUID id = UUID.randomUUID();
        execute(connection, "insert into edition (id, work_id, isbn13, cover_url, provider, provider_ref,"
                + " enrich_attempted_at) values (?, ?, ?, ?, ?, ?, now())",
                id, work, isbn, cover, provider, provider == null ? null : "ref-" + id);
        return id;
    }

    private static void execute(Connection connection, String sql, Object... values) throws Exception {
        try (PreparedStatement statement = connection.prepareStatement(sql)) {
            for (int i = 0; i < values.length; i++) {
                statement.setObject(i + 1, values[i]);
            }
            statement.executeUpdate();
        }
    }

    private static boolean stamped(Connection connection, UUID edition) throws Exception {
        try (PreparedStatement statement = connection
                .prepareStatement("select enrich_attempted_at is not null from edition where id = ?")) {
            statement.setObject(1, edition);
            try (ResultSet rows = statement.executeQuery()) {
                rows.next();
                return rows.getBoolean(1);
            }
        }
    }
}
