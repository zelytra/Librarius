package zelytra.librarius.library;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import zelytra.librarius.domain.AppUser;
import zelytra.librarius.domain.repository.AppUserRepository;

import java.time.Clock;
import java.time.DateTimeException;
import java.time.LocalDate;
import java.time.ZoneId;

/**
 * « Today » as the reader sees it (#787): the date in the time zone of their profile, or
 * Paris — the app's own — when they gave none. The server's clock runs in UTC, and a book
 * finished just after midnight in France must not be dated the day, or the year, before.
 */
@ApplicationScoped
public class ReaderClock {

    /** The zone of a reader who chose none: the app is French. */
    static final ZoneId DEFAULT_ZONE = ZoneId.of("Europe/Paris");

    private final AppUserRepository users;
    private final Clock clock;

    @Inject
    public ReaderClock(AppUserRepository users) {
        this(users, Clock.systemUTC());
    }

    ReaderClock(AppUserRepository users, Clock clock) {
        this.users = users;
        this.clock = clock;
    }

    /** Today's date for {@code userId}. */
    public LocalDate today(String userId) {
        AppUser user = users.findById(userId);
        return LocalDate.now(clock.withZone(zoneOf(user == null ? null : user.timeZone)));
    }

    /** A stored zone that no longer parses falls back to the default rather than failing a write. */
    static ZoneId zoneOf(String timeZone) {
        if (timeZone == null || timeZone.isBlank()) {
            return DEFAULT_ZONE;
        }
        try {
            return ZoneId.of(timeZone);
        } catch (DateTimeException e) {
            return DEFAULT_ZONE;
        }
    }
}
