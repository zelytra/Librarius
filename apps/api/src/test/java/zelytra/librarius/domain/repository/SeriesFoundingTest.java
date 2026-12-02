package zelytra.librarius.domain.repository;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;
import org.junit.jupiter.api.Test;
import zelytra.librarius.domain.Kind;

import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;

/**
 * Founding a series nobody has founded yet, from two transactions at once (#665): the second
 * joins the series the first one founded instead of failing on {@code uq_series_kind_title}.
 */
@QuarkusTest
class SeriesFoundingTest {

    @Inject
    SeriesRepository series;

    @Test
    void anExistingSeriesIsFoundRatherThanFoundedAgain() {
        String title = "Run " + UUID.randomUUID();
        UUID first = QuarkusTransaction.requiringNew().call(() -> series.findOrFound(Kind.COMIC, title).id);
        UUID again = QuarkusTransaction.requiringNew().call(() -> series.findOrFound(Kind.COMIC, title.toUpperCase()).id);

        assertEquals(first, again);
    }

    @Test
    void twoTransactionsFoundingTheSameSeriesAtOnceShareOne() throws Exception {
        String title = "Run " + UUID.randomUUID();
        CountDownLatch founded = new CountDownLatch(1);
        CountDownLatch secondStarted = new CountDownLatch(1);

        // The first founds the series and holds its transaction open, so the second runs while
        // the row is written but not committed: exactly the instant two edits collide.
        CompletableFuture<UUID> first = CompletableFuture.supplyAsync(() -> QuarkusTransaction.requiringNew().call(() -> {
            UUID id = series.findOrFound(Kind.COMIC, title).id;
            series.flush();
            founded.countDown();
            secondStarted.await(10, TimeUnit.SECONDS);
            Thread.sleep(300);
            return id;
        }));
        founded.await(10, TimeUnit.SECONDS);
        CompletableFuture<UUID> second = CompletableFuture.supplyAsync(() -> QuarkusTransaction.requiringNew().call(() -> {
            secondStarted.countDown();
            return series.findOrFound(Kind.COMIC, title).id;
        }));

        UUID firstId = first.get(20, TimeUnit.SECONDS);
        UUID secondId = second.get(20, TimeUnit.SECONDS);
        assertNotNull(firstId);
        assertEquals(firstId, secondId);
    }
}
