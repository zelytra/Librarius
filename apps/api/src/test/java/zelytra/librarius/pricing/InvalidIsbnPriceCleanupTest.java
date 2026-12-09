package zelytra.librarius.pricing;

import io.agroal.api.AgroalDataSource;
import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;
import org.junit.jupiter.api.Test;

import java.io.InputStream;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;

/**
 * Replays {@code V59__clear_prices_of_invalid_isbns.sql} (#772) on prices seeded the way they
 * arose: a made-up ISBN priced from another record. Flyway ran it on an empty schema.
 */
@QuarkusTest
class InvalidIsbnPriceCleanupTest {

    @Inject
    AgroalDataSource dataSource;

    @Test
    void aPriceOnAnInvalidIsbnIsClearedAndARealOneKept() throws Exception {
        String sql;
        try (InputStream in = getClass().getResourceAsStream("/db/migration/V59__clear_prices_of_invalid_isbns.sql")) {
            assertNotNull(in);
            sql = new String(in.readAllBytes(), StandardCharsets.UTF_8);
        }
        UUID work = UUID.randomUUID();
        UUID bogus = UUID.randomUUID();
        UUID real = UUID.randomUUID();
        try (Connection connection = dataSource.getConnection()) {
            execute(connection, "insert into work (id, kind, title) values (?, 'BOOK', 'Price cleanup')", work);
            execute(connection, "insert into edition (id, work_id, isbn13, list_price, list_price_currency)"
                    + " values (?, ?, '1234', 19.90, 'EUR')", bogus, work);
            execute(connection, "insert into edition (id, work_id, isbn13, list_price, list_price_currency)"
                    + " values (?, ?, '9782070612758', 8.70, 'EUR')", real, work);

            connection.createStatement().execute(sql);

            assertNull(price(connection, bogus));
            assertEquals(0, new BigDecimal("8.70").compareTo(price(connection, real)));
        }
    }

    private static void execute(Connection connection, String sql, Object... values) throws Exception {
        try (PreparedStatement statement = connection.prepareStatement(sql)) {
            for (int i = 0; i < values.length; i++) {
                statement.setObject(i + 1, values[i]);
            }
            statement.executeUpdate();
        }
    }

    private static BigDecimal price(Connection connection, UUID edition) throws Exception {
        try (PreparedStatement statement = connection.prepareStatement("select list_price from edition where id = ?")) {
            statement.setObject(1, edition);
            try (ResultSet rows = statement.executeQuery()) {
                rows.next();
                return rows.getBigDecimal(1);
            }
        }
    }
}
