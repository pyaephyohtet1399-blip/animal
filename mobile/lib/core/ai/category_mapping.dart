import 'package:animalcensus/core/ai/animal_detector.dart';
import 'package:animalcensus/core/models/household.dart';

/// One AI-detected species mapped onto the census category list of a single
/// MC section.
///
/// `categoryId` is only meaningful together with its [AnimalGroup] - the same
/// number means different animals in different groups (see
/// `backend/data/categories.json`).
class CategorySuggestion {
  const CategorySuggestion({
    required this.candidates,
    required this.defaultCategoryId,
  });

  /// Every category id of the group that can represent this species.
  final List<int> candidates;

  /// Preselected id shown in the review sheet (the most common local
  /// variety). Always one of [candidates].
  final int defaultCategoryId;
}

/// Species -> category candidates per MC section.
///
/// The AI counter only recognises species; a species maps to several
/// breed/purpose categories (e.g. နွား -> ဒေသနွား / အသားစားနွား /
/// နို့စားနွား / နွားနောက်), so the user confirms the exact category.
const Map<AnimalGroup, Map<AnimalKind, CategorySuggestion>> _suggestions = {
  AnimalGroup.big: {
    AnimalKind.cattle: CategorySuggestion(
      candidates: [1, 2, 3, 4],
      defaultCategoryId: 1,
    ),
    AnimalKind.buffalo: CategorySuggestion(
      candidates: [5, 6],
      defaultCategoryId: 5,
    ),
    AnimalKind.horse: CategorySuggestion(candidates: [7], defaultCategoryId: 7),
  },
  AnimalGroup.small: {
    AnimalKind.goat: CategorySuggestion(candidates: [1], defaultCategoryId: 1),
    AnimalKind.sheep: CategorySuggestion(candidates: [2], defaultCategoryId: 2),
    AnimalKind.pig: CategorySuggestion(candidates: [3], defaultCategoryId: 3),
    AnimalKind.dog: CategorySuggestion(candidates: [4], defaultCategoryId: 4),
  },
  AnimalGroup.poultry: {
    AnimalKind.chicken: CategorySuggestion(
      candidates: [1, 2, 3],
      defaultCategoryId: 3,
    ),
    AnimalKind.duck: CategorySuggestion(
      candidates: [4, 5, 6],
      defaultCategoryId: 6,
    ),
  },
  AnimalGroup.breeding: {
    AnimalKind.cattle: CategorySuggestion(candidates: [1], defaultCategoryId: 1),
    AnimalKind.buffalo: CategorySuggestion(
      candidates: [2, 3],
      defaultCategoryId: 2,
    ),
    AnimalKind.pig: CategorySuggestion(candidates: [4], defaultCategoryId: 4),
    AnimalKind.goat: CategorySuggestion(candidates: [5], defaultCategoryId: 5),
    AnimalKind.sheep: CategorySuggestion(candidates: [6], defaultCategoryId: 6),
  },
};

/// Category candidates for a detected species inside one MC section, or
/// `null` when the section does not record that species (or the detector
/// returned [AnimalKind.other], which cannot be placed in a group).
CategorySuggestion? categorySuggestionFor(AnimalKind kind, AnimalGroup group) =>
    _suggestions[group]?[kind];

/// True when [categoryId] of [group] is one of the categories that can
/// represent [kind] - used by the prefill cross-check.
bool categoryMatchesKind(
  AnimalGroup group,
  int categoryId,
  AnimalKind kind,
) =>
    _suggestions[group]?[kind]?.candidates.contains(categoryId) ?? false;

/// Reverse lookup: the species a confirmed category belongs to, or `null`
/// for categories without a detector class (e.g. ခွေး, အခြား).
AnimalKind? kindForCategory(AnimalGroup group, int categoryId) {
  for (final entry in (_suggestions[group] ?? const {}).entries) {
    if (entry.value.candidates.contains(categoryId)) return entry.key;
  }
  return null;
}
