package zelytra.librarius.web;

import io.quarkus.security.Authenticated;
import jakarta.inject.Inject;
import jakarta.ws.rs.BadRequestException;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import zelytra.librarius.domain.repository.ReadingProgressRepository.TimelineGranularity;
import zelytra.librarius.security.CurrentUser;
import zelytra.librarius.stats.StatsService;
import zelytra.librarius.stats.ValueService;
import zelytra.librarius.web.ApiDtos.BreakdownDto;
import zelytra.librarius.web.ApiDtos.ValueDto;
import zelytra.librarius.web.ApiDtos.StatsDto;
import zelytra.librarius.web.ApiDtos.TimelineDto;

import java.time.LocalDate;
import java.time.Year;
import java.time.format.DateTimeParseException;

/**
 * The user's aggregated reading statistics.
 *
 * <p>Everything is aggregated by the database — see {@link StatsService}. Both endpoints
 * are hit on every Home and Stats render, so their cost must not follow the number of
 * titles in the collection.
 */
@Path("/api/stats")
@Authenticated
@Produces(MediaType.APPLICATION_JSON)
public class StatsResource {

    @Inject
    CurrentUser currentUser;

    @Inject
    StatsService stats;

    @Inject
    ValueService values;

    @GET
    public StatsDto stats() {
        return stats.stats(currentUser.id());
    }

    /**
     * Reading over time, built on the day each title was finished.
     *
     * <p>The window defaults to the current calendar year, which is what both the goal
     * gauge and the yearly charts are about. Only the buckets holding something come back:
     * padding a range out to its every month would make the answer grow with the range
     * asked for rather than with the data behind it, and is a rendering concern.
     *
     * @param from        first day counted, ISO {@code yyyy-MM-dd}, 1 January by default
     * @param to          last day counted, inclusive, 31 December by default
     * @param granularity {@code month} (default) or {@code year}
     * @throws BadRequestException on an unparseable date, an unknown granularity, or a
     *                             window that ends before it starts
     */
    @GET
    @Path("/timeline")
    public TimelineDto timeline(
            @QueryParam("from") String from,
            @QueryParam("to") String to,
            @QueryParam("granularity") String granularity) {

        int year = Year.now().getValue();
        LocalDate start = parseDate("from", from, LocalDate.of(year, 1, 1));
        LocalDate end = parseDate("to", to, LocalDate.of(year, 12, 31));
        if (end.isBefore(start)) {
            throw new BadRequestException("The window ends before it starts: " + start + " > " + end);
        }
        TimelineGranularity bucket = TimelineGranularity.parse(granularity)
                .orElseThrow(() -> new BadRequestException("Unknown granularity: " + granularity));

        return stats.timeline(currentUser.id(), start, end, bucket);
    }

    @jakarta.inject.Inject
    zelytra.librarius.domain.repository.ReadingProgressRepository progresses;

    /**
     * The finished readings that overlap a window, with when each was started and how long it
     * took (#479) — the Stats calendar. One that ends after the window is included (#786); a
     * caller that wants the readings finished in it alone filters on {@code finishedAt}.
     * Defaults to the current month.
     */
    @GET
    @Path("/readings")
    public java.util.List<zelytra.librarius.web.ApiDtos.ReadingSpanDto> readings(
            @QueryParam("from") String from, @QueryParam("to") String to) {
        LocalDate today = LocalDate.now();
        LocalDate start = parseDate("from", from, today.withDayOfMonth(1));
        LocalDate end = parseDate("to", to, today.withDayOfMonth(today.lengthOfMonth()));
        if (end.isBefore(start)) {
            throw new BadRequestException("The window ends before it starts: " + start + " > " + end);
        }
        return progresses.finishedOverlapping(currentUser.id(), start, end).stream()
                .map(row -> {
                    LocalDate started = (LocalDate) row[4];
                    LocalDate finished = (LocalDate) row[5];
                    Integer days = started != null && !finished.isBefore(started)
                            ? (int) java.time.temporal.ChronoUnit.DAYS.between(started, finished) + 1 : null;
                    return new zelytra.librarius.web.ApiDtos.ReadingSpanDto((java.util.UUID) row[0],
                            (String) row[1], (String) row[2], String.valueOf(row[3]), started, finished, days,
                            Boolean.TRUE.equals(row[6]), (Double) row[7], (Integer) row[8]);
                })
                .toList();
    }

    /** The months the Stats calendar can show, and the read titles it cannot (#790). */
    @GET
    @Path("/readings/months")
    public zelytra.librarius.web.ApiDtos.ReadingMonthsDto readingMonths() {
        String userId = currentUser.id();
        var months = progresses.finishedMonths(userId).stream()
                .map(row -> new zelytra.librarius.web.ApiDtos.ReadingMonthDto(
                        String.format("%04d-%02d", ((Number) row[0]).intValue(), ((Number) row[1]).intValue()),
                        ((Number) row[2]).longValue()))
                .toList();
        return new zelytra.librarius.web.ApiDtos.ReadingMonthsDto(months, progresses.countReadUndated(userId));
    }

    /**
     * What the reader has read, all time (#419): every title marked read, dated or not, by
     * author, publisher, language and rank.
     */
    @GET
    @Path("/breakdown")
    public BreakdownDto breakdown() {
        return stats.breakdownAllTime(currentUser.id());
    }

    /**
     * What the library and the wishlist are worth (#421), at the publisher's price of a new
     * copy — see {@link ValueDto}.
     */
    @GET
    @Path("/value")
    public ValueDto value() {
        return values.value(currentUser.id());
    }

    /**
     * Reads an ISO date query parameter. Dates are parsed here rather than declared as
     * {@code LocalDate} parameters so that a typo answers 400 with the offending value
     * instead of the framework's own message.
     */
    private static LocalDate parseDate(String name, String value, LocalDate fallback) {
        if (value == null || value.isBlank()) {
            return fallback;
        }
        try {
            return LocalDate.parse(value.trim());
        } catch (DateTimeParseException e) {
            throw new BadRequestException("Invalid " + name + " date: " + value);
        }
    }
}
