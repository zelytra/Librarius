package zelytra.librarius.imports;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;

import static org.junit.jupiter.api.Assertions.assertEquals;

/** #847: Babelio's export writes « Herbert Frank ». */
class FamilyNameFirstTest {

    @ParameterizedTest
    @CsvSource({
            "Herbert Frank, Frank Herbert",
            "Martin George R.R., George R.R. Martin",
            "Rowling J. K., J. K. Rowling",
            "Evans Richard Paul, Richard Paul Evans",
            "Carrière Jean-Claude, Jean-Claude Carrière",
            // A Chinese author reads family name first, and so do his French covers.
            "Cixin Liu, Liu Cixin",
            // A particle opens the family name…
            "van Vogt A. E., A. E. van Vogt",
            "Le Guin Ursula K., Ursula K. Le Guin",
            "Da Costa Mélissa, Mélissa Da Costa",
            "de La Fontaine Jean, Jean de La Fontaine",
            // …or closes the first names.
            "Maupassant Guy de, Guy de Maupassant",
            // A particle alone is a family name: a first name is left to the other word.
            "Le Linda, Linda Le",
            "'  Herbert   Frank ', Frank Herbert",
    })
    void turnsTheNameRound(String listed, String expected) {
        assertEquals(expected, FamilyNameFirst.inReadingOrder(listed));
    }

    /** One word has no order, and several people are not one name. */
    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"Voltaire", "SenLinYu", "", "Goscinny René, Uderzo Albert"})
    void leavesTheRestAlone(String listed) {
        assertEquals(listed, FamilyNameFirst.inReadingOrder(listed));
    }
}
