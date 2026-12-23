package zelytra.librarius.imports;

import jakarta.enterprise.context.ApplicationScoped;

import java.util.List;

/**
 * Mangacollec by pseudo is gone (#503): the HTML of a member's public page carries no data, and
 * the site's API answers its own clients only (#836). The collection is read in the member's own
 * browser instead (#839). The source stays registered so that a request for it says where to go.
 */
@ApplicationScoped
public class MangacollecUserImporter implements LibraryImporter {

    @Override
    public String source() {
        return MangacollecImporter.SOURCE;
    }

    @Override
    public List<ImportedBook> fetch(String handle) {
        throw new ImportException("Une collection Mangacollec ne s'importe pas depuis un pseudo. Dans "
                + "Réglages, Données et compte, choisis Mangacollec et suis les étapes.");
    }
}
