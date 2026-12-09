package zelytra.librarius.library;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import zelytra.librarius.catalog.VolumeParser;
import zelytra.librarius.domain.LibraryItem;
import zelytra.librarius.domain.repository.LibraryItemRepository;
import zelytra.librarius.domain.repository.LibraryItemRepository.HeldVolume;
import zelytra.librarius.scan.Isbn;
import zelytra.librarius.web.ApiDtos.CatalogRefDto;
import zelytra.librarius.web.ApiDtos.LibraryMatchDto;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * Which search results a reader already holds (#757): the same printing (its ISBN), or the same
 * volume of the same series in another printing. Discover then says « Dans ta bibliothèque »
 * rather than offering to add a second copy.
 */
@ApplicationScoped
public class LibraryMatchService {

    @Inject
    LibraryItemRepository items;

    public List<LibraryMatchDto> match(String userId, List<CatalogRefDto> refs) {
        Map<String, LibraryItem> byIsbn = new HashMap<>();
        List<String> isbns = refs.stream().map(r -> Isbn.toIsbn13(r.isbn13())).filter(i -> i != null).distinct().toList();
        for (LibraryItem item : items.listByIsbns(userId, isbns)) {
            byIsbn.putIfAbsent(item.edition.isbn13, item);
        }

        // One lookup per series named on the page, not one per result: a search for a run
        // answers twenty volumes of the same one.
        Map<String, List<HeldVolume>> volumesBySeries = new LinkedHashMap<>();
        List<LibraryMatchDto> matches = new ArrayList<>();
        for (int index = 0; index < refs.size(); index++) {
            CatalogRefDto ref = refs.get(index);
            LibraryItem edition = byIsbn.get(Isbn.toIsbn13(ref.isbn13()));
            if (edition != null) {
                matches.add(new LibraryMatchDto(index, edition.id, edition.status.name(),
                        edition.ownership.name(), "EDITION"));
                continue;
            }
            int position = index;
            seriesVolume(ref).flatMap(sv -> volumesBySeries
                            .computeIfAbsent(ref.kind() + "\u0000" + sv.seriesTitle(),
                                    key -> items.heldVolumes(userId, ref.kind(), sv.seriesTitle()))
                            .stream().filter(v -> v.volumeNumber() == sv.volumeNumber()).findFirst())
                    .ifPresent(v -> matches.add(new LibraryMatchDto(position, v.itemId(), v.status().name(),
                            v.ownership(), "VOLUME")));
        }
        return matches;
    }

    /** The series and volume a result names, given or read out of its title. */
    private static Optional<VolumeParser.Parsed> seriesVolume(CatalogRefDto ref) {
        if (ref.kind() == null) {
            return Optional.empty();
        }
        if (ref.seriesTitle() != null && !ref.seriesTitle().isBlank() && ref.volumeNumber() != null) {
            return Optional.of(new VolumeParser.Parsed(ref.seriesTitle().trim(), ref.volumeNumber()));
        }
        if (ref.title() == null) {
            return Optional.empty();
        }
        VolumeParser.Parsed parsed = VolumeParser.parse(ref.title());
        return parsed.seriesTitle() != null && parsed.volumeNumber() != null ? Optional.of(parsed) : Optional.empty();
    }

}
