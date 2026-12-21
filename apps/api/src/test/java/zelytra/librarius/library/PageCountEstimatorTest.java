package zelytra.librarius.library;

import org.junit.jupiter.api.Test;
import zelytra.librarius.domain.Kind;

import static org.junit.jupiter.api.Assertions.assertEquals;

/** The typical length each kind is estimated at when a catalog gives none. */
class PageCountEstimatorTest {

    /** #818: a poetry collection is short, nowhere near a novel's 320 pages. */
    @Test
    void aPoetryCollectionIsEstimatedShort() {
        assertEquals(128, PageCountEstimator.defaultFor(Kind.POETRY));
    }

    @Test
    void everyKindHasAnEstimate() {
        for (Kind kind : Kind.values()) {
            assertEquals(true, PageCountEstimator.defaultFor(kind) > 0, kind.name());
        }
    }
}
