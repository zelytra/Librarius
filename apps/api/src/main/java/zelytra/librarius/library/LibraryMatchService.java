package zelytra.librarius.library;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import zelytra.librarius.catalog.VolumeParser;
import zelytra.librarius.domain.LibraryItem;
import zelytra.librarius.domain.repository.LibraryItemRepository;
import zelytra.librarius.domain.Kind;
import zelytra.librarius.genre.GenreNormalizer;
import zelytra.librarius.domain.repository.LibraryItemRepository.HeldTitle;
import zelytra.librarius.domain.repository.LibraryItemRepository.HeldVolume;
import zelytra.librarius.scan.Isbn;
import zelytra.librarius.web.ApiDtos.CatalogRefDto;
import zelytra.librarius.web.ApiDtos.LibraryMatchDto;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

/**
 * Which search results a reader already holds (#757): the same printing (its ISBN), the same
 * volume of the same series in another printing, or — for a title in no series, or held without
 * an ISBN — the same title of the same kind in another printing (#816). Discover then says
 * « Dans ta bibliothèque » rather than offering to add a second copy.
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
        titleMatches(userId, refs, matches);
        return matches;
    }

    /** The results still unmatched, matched by kind and folded title: one query per kind asked. */
    private void titleMatches(String userId, List<CatalogRefDto> refs, List<LibraryMatchDto> matches) {
        Set<Integer> matched = new HashSet<>();
        matches.forEach(m -> matched.add(m.index()));
        Map<Kind, Set<String>> titlesByKind = new LinkedHashMap<>();
        for (int index = 0; index < refs.size(); index++) {
            CatalogRefDto ref = refs.get(index);
            if (!matched.contains(index) && ref.kind() != null && ref.title() != null && !ref.title().isBlank()) {
                String code = GenreNormalizer.code(ref.title());
                if (code != null) {
                    titlesByKind.computeIfAbsent(ref.kind(), k -> new LinkedHashSet<>()).add(code);
                }
            }
        }
        Map<Kind, Map<String, HeldTitle>> held = new HashMap<>();
        titlesByKind.forEach((kind, titles) -> {
            Map<String, HeldTitle> byTitle = new HashMap<>();
            items.heldTitles(userId, kind, titles).forEach(h -> byTitle.putIfAbsent(h.code(), h));
            held.put(kind, byTitle);
        });
        for (int index = 0; index < refs.size(); index++) {
            CatalogRefDto ref = refs.get(index);
            HeldTitle title = matched.contains(index) || ref.kind() == null ? null
                    : held.getOrDefault(ref.kind(), Map.of()).get(GenreNormalizer.code(ref.title()));
            if (title != null) {
                matches.add(new LibraryMatchDto(index, title.itemId(), title.status().name(), title.ownership(), "TITLE"));
            }
        }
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
