package zelytra.librarius.imports;

import zelytra.librarius.author.AuthorNormalizer;

import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * An author a source lists family name first, as Babelio's export does: « Herbert Frank » (#847).
 *
 * <p>The family name is the first word, with the particles that open it: « van Vogt A. E. »,
 * « Le Guin Ursula K. ». One of several words without a particle (« García Márquez Gabriel »)
 * cannot be told from a family name followed by two first names (« Evans Richard Paul »), which is
 * the common case: its first word is taken alone.
 */
final class FamilyNameFirst {

    /** The words that open a family name rather than being one. */
    private static final Set<String> PARTICLES = Set.of("de", "du", "des", "la", "le", "les", "van", "von",
            "der", "den", "ter", "ten", "di", "da", "del", "della", "dos", "el", "al", "ben", "st", "saint");

    private FamilyNameFirst() {
    }

    /** « Frank Herbert » for « Herbert Frank »; a single word or several people are left as listed. */
    static String inReadingOrder(String listed) {
        if (listed == null || AuthorNormalizer.parts(listed).size() > 1) {
            return listed;
        }
        List<String> words = List.of(listed.trim().split("\\s+"));
        if (words.size() < 2) {
            return listed;
        }
        int family = 1;
        // At least one word is left for the first name: « Le Linda » is Linda Le.
        while (family < words.size() - 1 && PARTICLES.contains(words.get(family - 1).toLowerCase(Locale.ROOT))) {
            family++;
        }
        return String.join(" ", words.subList(family, words.size())) + " "
                + String.join(" ", words.subList(0, family));
    }
}
