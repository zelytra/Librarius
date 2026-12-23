package zelytra.librarius.imports;

import jakarta.enterprise.context.ApplicationScoped;

import java.util.List;

/**
 * Mangacollec by pseudo is gone (#503): the public page of a member carries no data, and the
 * site's API answers its own clients only (#836). The source stays registered so that a request
 * for it gets a reason.
 */
@ApplicationScoped
public class MangacollecUserImporter implements LibraryImporter {

    @Override
    public String source() {
        return MangacollecImporter.SOURCE;
    }

    @Override
    public List<ImportedBook> fetch(String handle) {
        throw new ImportException("L'import Mangacollec n'est pas disponible : le site ne permet ni "
                + "l'export d'une collection, ni sa lecture par une autre application.");
    }
}
