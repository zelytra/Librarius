package zelytra.librarius.security;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.keycloak.client.KeycloakTestClient;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static io.restassured.RestAssured.given;
import static org.junit.jupiter.api.Assertions.assertEquals;

/**
 * #721: on a new member's first sign-in the web app sends several requests at once, and each
 * one provisions the {@code app_user} row just in time. They used to race: every request but
 * the first failed its commit on the primary key and answered 500.
 *
 * <p>Runs as <b>dave</b>, a Dev Services account that exists for this test alone: each round
 * removes his row so that the next requests are a first sign-in again.
 */
@QuarkusTest
class FirstSignInRaceTest {

    private static final int PARALLEL = 12;
    private static final int ROUNDS = 5;
    private static final List<String> FIRST_SCREEN =
            List.of("/api/me", "/api/achievements", "/api/notifications/unread");

    private final KeycloakTestClient keycloak = new KeycloakTestClient();

    @Inject
    EntityManager em;

    @Test
    void parallelFirstRequestsAllSucceedAndCreateOneAccount() throws Exception {
        String token = keycloak.getAccessToken("dave");
        String subject = subject(token);
        ExecutorService pool = Executors.newFixedThreadPool(PARALLEL);
        try {
            for (int round = 0; round < ROUNDS; round++) {
                QuarkusTransaction.requiringNew().run(() -> em
                        .createNativeQuery("delete from app_user where id = :id")
                        .setParameter("id", subject).executeUpdate());

                CyclicBarrier start = new CyclicBarrier(PARALLEL);
                List<Future<Integer>> answers = new ArrayList<>();
                for (int i = 0; i < PARALLEL; i++) {
                    String path = FIRST_SCREEN.get(i % FIRST_SCREEN.size());
                    answers.add(pool.submit(() -> {
                        start.await();
                        return given().auth().oauth2(token).when().get(path).then().extract().statusCode();
                    }));
                }
                for (int i = 0; i < PARALLEL; i++) {
                    assertEquals(200, answers.get(i).get(),
                            "round " + round + ": " + FIRST_SCREEN.get(i % FIRST_SCREEN.size()));
                }
                long rows = QuarkusTransaction.requiringNew().call(() -> ((Number) em
                        .createNativeQuery("select count(*) from app_user where id = :id")
                        .setParameter("id", subject).getSingleResult()).longValue());
                assertEquals(1, rows, "round " + round + ": one account");
            }
        } finally {
            pool.shutdownNow();
        }
    }

    /** The token's {@code sub}, the account's id, read without calling the API. */
    private static String subject(String token) {
        String payload = new String(Base64.getUrlDecoder().decode(token.split("\\.")[1]), StandardCharsets.UTF_8);
        Matcher sub = Pattern.compile("\"sub\"\\s*:\\s*\"([^\"]+)\"").matcher(payload);
        if (!sub.find()) {
            throw new IllegalStateException("No sub in the token: " + payload);
        }
        return sub.group(1);
    }
}
