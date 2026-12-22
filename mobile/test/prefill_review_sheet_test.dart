import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:animalcensus/core/ai/animal_detector.dart';
import 'package:animalcensus/core/models/household.dart';
import 'package:animalcensus/core/reference/reference_repository.dart';
import 'package:animalcensus/features/counting/prefill_review_sheet.dart';

const _bigCategories = [
  CategoryOption(categoryId: 1, name: 'ဒေသနွား'),
  CategoryOption(categoryId: 2, name: 'အသားစားနွား'),
  CategoryOption(categoryId: 5, name: 'ဒေသကျွဲ'),
];

Future<Future<List<AnimalEntry>?> Function()> _pumpOpener(
  WidgetTester tester, {
  required AnimalGroup group,
  required List<AnimalDetection> detections,
  List<CategoryOption> categories = _bigCategories,
  bool isDemo = false,
}) async {
  List<AnimalEntry>? result;
  await tester.pumpWidget(
    MaterialApp(
      home: Builder(
        builder: (context) => Scaffold(
          body: Center(
            child: ElevatedButton(
              onPressed: () async {
                result = await showPrefillReviewSheet(
                  context,
                  group: group,
                  detections: detections,
                  categories: categories,
                  isDemo: isDemo,
                );
              },
              child: const Text('open'),
            ),
          ),
        ),
      ),
    ),
  );
  return () async => result;
}

void main() {
  testWidgets('applies the confirmed species with default category and count',
      (tester) async {
    final result = await _pumpOpener(
      tester,
      group: AnimalGroup.big,
      detections: const [
        AnimalDetection(kind: AnimalKind.cattle, confidence: 0.9, count: 2),
      ],
    );
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();

    expect(find.text('နွား'), findsOneWidget);
    expect(find.text('ဒေသနွား'), findsOneWidget);

    await tester.tap(find.textContaining('ဖောင်ထဲ ထည့်ရန်'));
    await tester.pumpAndSettle();

    final entries = await result();
    expect(entries, hasLength(1));
    expect(entries!.first.group, 'big');
    expect(entries.first.categoryId, 1);
    expect(entries.first.count, 2);
  });

  testWidgets('count stepper changes the applied count', (tester) async {
    final result = await _pumpOpener(
      tester,
      group: AnimalGroup.big,
      detections: const [
        AnimalDetection(kind: AnimalKind.buffalo, confidence: 0.9, count: 1),
      ],
    );
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();

    await tester.tap(find.byTooltip('တိုးရန်'));
    await tester.pump();
    expect(find.text('2'), findsOneWidget);

    await tester.tap(find.textContaining('ဖောင်ထဲ ထည့်ရန်'));
    await tester.pumpAndSettle();

    final entries = await result();
    expect(entries!.single.count, 2);
    expect(entries.single.categoryId, 5);
  });

  testWidgets('unchecked rows are not applied', (tester) async {
    final result = await _pumpOpener(
      tester,
      group: AnimalGroup.big,
      detections: const [
        AnimalDetection(kind: AnimalKind.cattle, confidence: 0.9, count: 2),
        AnimalDetection(kind: AnimalKind.buffalo, confidence: 0.8, count: 1),
      ],
    );
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();

    await tester.tap(find.byType(Checkbox).first);
    await tester.pumpAndSettle();

    await tester.tap(find.textContaining('ဖောင်ထဲ ထည့်ရန်'));
    await tester.pumpAndSettle();

    final entries = await result();
    expect(entries, hasLength(1));
    expect(entries!.single.categoryId, 5);
  });

  testWidgets('species the section cannot record are skipped', (tester) async {
    final result = await _pumpOpener(
      tester,
      group: AnimalGroup.big,
      detections: const [
        AnimalDetection(kind: AnimalKind.duck, confidence: 0.9, count: 3),
      ],
    );
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();

    expect(find.textContaining('မကိုက်ညီနိုင်ပါ'), findsOneWidget);
    expect(find.textContaining('ဖောင်ထဲ ထည့်ရန် (0)'), findsOneWidget);

    await tester.tap(find.textContaining('ဖောင်ထဲ ထည့်ရန်'));
    await tester.pumpAndSettle();

    expect(await result(), isNull);
  });
}
