package zelytra.librarius.stats;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import zelytra.librarius.domain.repository.LibraryItemRepository;
import zelytra.librarius.domain.repository.ReadingProgressRepository;
import zelytra.librarius.domain.repository.ReadingProgressRepository.Breakdown;

import java.time.LocalDate;
import java.util.List;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * How many labels each breakdown asks the database for (#745): the reader wanted to see more
 * than six authors and publishers, so those two return a longer top the screen folds behind
 * « Voir plus ».
 */
class StatsBreakdownLimitTest {

    private final StatsService service = new StatsService();
    private final ReadingProgressRepository progresses = mock(ReadingProgressRepository.class);

    @BeforeEach
    void wire() {
        service.progresses = progresses;
        service.library = mock(LibraryItemRepository.class);
        when(progresses.breakdownOfRead(any(), any(), anyInt())).thenReturn(List.of());
        when(progresses.breakdown(any(), any(), any(), any(), anyInt())).thenReturn(List.of());
        when(progresses.timeline(any(), any(), any(), any())).thenReturn(List.of());
        when(progresses.timelineByKind(any(), any(), any(), any())).thenReturn(List.of());
        when(progresses.averageDaysToFinish(any(), any(), any())).thenReturn(java.util.OptionalDouble.empty());
    }

    @Test
    void theAllTimeBreakdownListsTwentyAuthorsAndPublishers() {
        service.breakdownAllTime("u");

        verify(progresses).breakdownOfRead("u", Breakdown.AUTHOR, 20);
        verify(progresses).breakdownOfRead("u", Breakdown.PUBLISHER, 20);
        verify(progresses).breakdownOfRead("u", Breakdown.LANGUAGE, 6);
    }

    @Test
    void theYearBreakdownListsTwentyAuthorsAndPublishers() {
        LocalDate from = LocalDate.of(2026, 1, 1);
        LocalDate to = LocalDate.of(2026, 12, 31);
        service.timeline("u", from, to, ReadingProgressRepository.TimelineGranularity.MONTH);

        verify(progresses).breakdown(eq("u"), eq(from), eq(to), eq(Breakdown.AUTHOR), eq(20));
        verify(progresses).breakdown(eq("u"), eq(from), eq(to), eq(Breakdown.PUBLISHER), eq(20));
        verify(progresses).breakdown(eq("u"), eq(from), eq(to), eq(Breakdown.LANGUAGE), eq(6));
    }
}
