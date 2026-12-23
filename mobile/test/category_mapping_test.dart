import 'package:flutter_test/flutter_test.dart';

import 'package:animalcensus/core/ai/animal_detector.dart';
import 'package:animalcensus/core/ai/category_mapping.dart';
import 'package:animalcensus/core/models/household.dart';

void main() {
  group('categorySuggestionFor', () {
    test('maps cattle in big to the four cattle categories, default 1', () {
      final suggestion =
          categorySuggestionFor(AnimalKind.cattle, AnimalGroup.big)!;

      expect(suggestion.candidates, [1, 2, 3, 4]);
      expect(suggestion.defaultCategoryId, 1);
    });

    test('maps buffalo in big to the buffalo categories only', () {
      final suggestion =
          categorySuggestionFor(AnimalKind.buffalo, AnimalGroup.big)!;

      expect(suggestion.candidates, [5, 6]);
      expect(suggestion.defaultCategoryId, 5);
    });

    test('maps poultry species to their category families', () {
      expect(
        categorySuggestionFor(AnimalKind.chicken, AnimalGroup.poultry)!
            .candidates,
        [1, 2, 3],
      );
      expect(
        categorySuggestionFor(AnimalKind.duck, AnimalGroup.poultry)!.candidates,
        [4, 5, 6],
      );
    });

    test('maps breeding species without age-limit categories', () {
      expect(
        categorySuggestionFor(AnimalKind.cattle, AnimalGroup.breeding)!
            .candidates,
        [1],
      );
      expect(
        categorySuggestionFor(AnimalKind.buffalo, AnimalGroup.breeding)!
            .defaultCategoryId,
        2,
      );
    });

    test('returns null for species the section does not record', () {
      expect(categorySuggestionFor(AnimalKind.duck, AnimalGroup.big), isNull);
      expect(categorySuggestionFor(AnimalKind.pig, AnimalGroup.poultry), isNull);
      expect(categorySuggestionFor(AnimalKind.other, AnimalGroup.big), isNull);
    });

    test('every suggestion is non-empty and contains its default', () {
      for (final group in AnimalGroup.values) {
        for (final kind in AnimalKind.values) {
          final suggestion = categorySuggestionFor(kind, group);
          if (suggestion == null) continue;
          expect(suggestion.candidates, isNotEmpty);
          expect(
            suggestion.candidates,
            contains(suggestion.defaultCategoryId),
            reason: '$group/$kind default must be a candidate',
          );
          expect(
            suggestion.candidates.toSet().length,
            suggestion.candidates.length,
            reason: '$group/$kind candidates must be unique',
          );
        }
      }
    });
  });

  group('categoryMatchesKind', () {
    test('accepts every candidate of the species', () {
      for (final id in [1, 2, 3, 4]) {
        expect(categoryMatchesKind(AnimalGroup.big, id, AnimalKind.cattle),
            isTrue);
      }
      expect(categoryMatchesKind(AnimalGroup.big, 5, AnimalKind.cattle),
          isFalse);
    });

    test('category ids are scoped per group', () {
      expect(categoryMatchesKind(AnimalGroup.small, 1, AnimalKind.goat),
          isTrue);
      expect(categoryMatchesKind(AnimalGroup.big, 1, AnimalKind.goat), isFalse);
    });

    test('is false for unmapped species', () {
      expect(categoryMatchesKind(AnimalGroup.big, 8, AnimalKind.other),
          isFalse);
    });
  });

  group('kindForCategory', () {
    test('returns the species owning a category', () {
      expect(kindForCategory(AnimalGroup.big, 4), AnimalKind.cattle);
      expect(kindForCategory(AnimalGroup.big, 6), AnimalKind.buffalo);
      expect(kindForCategory(AnimalGroup.small, 2), AnimalKind.sheep);
      expect(kindForCategory(AnimalGroup.poultry, 5), AnimalKind.duck);
      expect(kindForCategory(AnimalGroup.big, 7), AnimalKind.horse);
      expect(kindForCategory(AnimalGroup.small, 4), AnimalKind.dog);
    });

    test('returns null for categories without a detector class', () {
      expect(kindForCategory(AnimalGroup.big, 8), isNull); // အခြား
      expect(kindForCategory(AnimalGroup.small, 5), isNull); // အခြား
      expect(kindForCategory(AnimalGroup.poultry, 11), isNull); // အခြား
    });
  });
}
