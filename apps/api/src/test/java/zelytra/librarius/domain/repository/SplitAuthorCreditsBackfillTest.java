package zelytra.librarius.domain.repository;

import io.agroal.api.AgroalDataSource;
import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import zelytra.librarius.author.AuthorNormalizer;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Replays {@code V61__split_concatenated_author_credits.sql} over seeded rows (#783): Flyway
 * runs it on an empty schema at start-up, where it has nothing to split.
 */
@QuarkusTest
class SplitAuthorCreditsBackfillTest {

    private static final String MIGRATION = "/db/migration/V61__split_concatenated_author_credits.sql";

    private static String migration;

    /** Carried by every name and title of this test, so it never meets another test's rows. */
    private final String tag = UUID.randomUUID().toString().substring(0, 8);

    @Inject
    AgroalDataSource dataSource;

    @BeforeAll
    static void readTheMigration() throws IOException {
        try (InputStream stream = SplitAuthorCreditsBackfillTest.class.getResourceAsStream(MIGRATION)) {
            assertTrue(stream != null, MIGRATION + " is on the classpath");
            migration = new String(stream.readAllBytes(), StandardCharsets.UTF_8);
        }
    }

    @Test
    void aWorkCreditedToAConcatenationOfKnownAuthorsIsCreditedToEachOfThem() {
        UUID adam = author("Adam Silvera" + tag);
        UUID becky = author("Becky Albertalli" + tag);
        UUID combined = author("Adam Silvera" + tag + " Becky Albertalli" + tag);
        UUID work = work(combined);

        replay();

        assertEquals(sorted(adam, becky), authorsOf(work));
        assertEquals(0, count("SELECT count(*) FROM author WHERE id = ?", combined),
                "the concatenation is no author any more");
    }

    @Test
    void aReaderFollowingTheConcatenationFollowsEachAuthor() {
        UUID adam = author("Adam Silvera" + tag);
        UUID becky = author("Becky Albertalli" + tag);
        UUID combined = author("Adam Silvera" + tag + " Becky Albertalli" + tag);
        work(combined);
        String alice = "split-reader-" + tag;
        update("INSERT INTO app_user (id) VALUES (?)", alice);
        update("INSERT INTO author_follow (user_id, author_id) VALUES (?, ?)", alice, combined);

        replay();

        assertEquals(2, count("SELECT count(*) FROM author_follow WHERE user_id = ? AND author_id IN (?, ?)",
                alice, adam, becky));
    }

    @Test
    void aNameOnlyPartlyMadeOfKnownAuthorsIsLeftAlone() {
        author("Alyson Derrick" + tag);
        UUID combined = author("Alyson Derrick" + tag + " Rachael Lippincott" + tag);
        UUID work = work(combined);

        replay();

        assertEquals(List.of(combined.toString()), authorsOf(work));
    }

    @Test
    void singleWordAuthorsNeverCutAName() {
        author("Victor" + tag);
        author("Hugo" + tag);
        author("Adam" + tag);
        author("Silvera" + tag);
        UUID combined = author("Victor" + tag + " Hugo" + tag + " Adam" + tag + " Silvera" + tag);
        UUID work = work(combined);

        replay();

        assertEquals(List.of(combined.toString()), authorsOf(work));
    }

    @Test
    void replayingChangesNothingMore() {
        UUID adam = author("Adam Silvera" + tag);
        UUID becky = author("Becky Albertalli" + tag);
        UUID work = work(author("Adam Silvera" + tag + " Becky Albertalli" + tag));
        replay();
        long authors = count("SELECT count(*) FROM author");

        replay();

        assertEquals(authors, count("SELECT count(*) FROM author"));
        assertEquals(sorted(adam, becky), authorsOf(work));
    }

    // ── Fixtures ──────────────────────────────────────────────────────────────

    private UUID author(String name) {
        UUID id = UUID.randomUUID();
        update("INSERT INTO author (id, name, name_key) VALUES (?, ?, ?)",
                id, name, AuthorNormalizer.key(name));
        return id;
    }

    private UUID work(UUID author) {
        UUID id = UUID.randomUUID();
        update("INSERT INTO work (id, kind, title) VALUES (?, 'BOOK', ?)", id, "split-" + tag + " " + id);
        update("INSERT INTO work_author (work_id, author_id) VALUES (?, ?)", id, author);
        return id;
    }

    private void replay() {
        try (Connection connection = dataSource.getConnection();
                Statement statement = connection.createStatement()) {
            statement.execute(migration);
        } catch (SQLException e) {
            throw new IllegalStateException("replaying " + MIGRATION, e);
        }
    }

    private List<String> authorsOf(UUID work) {
        // Sorted here, as text: PostgreSQL and java.util.UUID order identifiers differently.
        return query("SELECT author_id FROM work_author WHERE work_id = ?", work).stream().sorted().toList();
    }

    private static List<String> sorted(UUID... ids) {
        return java.util.Arrays.stream(ids).map(UUID::toString).sorted().toList();
    }

    private long count(String sql, Object... parameters) {
        return Long.parseLong(query(sql, parameters).get(0));
    }

    private void update(String sql, Object... parameters) {
        try (Connection connection = dataSource.getConnection();
                PreparedStatement statement = connection.prepareStatement(sql)) {
            bind(statement, parameters);
            statement.executeUpdate();
        } catch (SQLException e) {
            throw new IllegalStateException(sql, e);
        }
    }

    private List<String> query(String sql, Object... parameters) {
        try (Connection connection = dataSource.getConnection();
                PreparedStatement statement = connection.prepareStatement(sql)) {
            bind(statement, parameters);
            try (ResultSet results = statement.executeQuery()) {
                List<String> values = new ArrayList<>();
                while (results.next()) {
                    values.add(results.getString(1));
                }
                return values;
            }
        } catch (SQLException e) {
            throw new IllegalStateException(sql, e);
        }
    }

    private static void bind(PreparedStatement statement, Object... parameters) throws SQLException {
        for (int i = 0; i < parameters.length; i++) {
            statement.setObject(i + 1, parameters[i]);
        }
    }
}
