import 'package:flutter/material.dart';

import 'package:animalcensus/core/ai/animal_detector.dart';
import 'package:animalcensus/core/ai/category_mapping.dart';
import 'package:animalcensus/core/models/household.dart';
import 'package:animalcensus/core/reference/reference_repository.dart';

/// Opens the AI review sheet and returns the confirmed animal entries
/// (empty list or null = user cancelled).
Future<List<AnimalEntry>?> showPrefillReviewSheet(
  BuildContext context, {
  required AnimalGroup group,
  required List<AnimalDetection> detections,
  required List<CategoryOption> categories,
  required bool isDemo,
}) {
  return showModalBottomSheet<List<AnimalEntry>>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    builder: (_) => PrefillReviewSheet(
      group: group,
      detections: detections,
      categories: categories,
      isDemo: isDemo,
    ),
  );
}

/// Lets the user confirm what the AI counted before it is copied into the
/// household form. The species and count come from the detector; the exact
/// category, age limit and sex are confirmed by the user.
class PrefillReviewSheet extends StatefulWidget {
  const PrefillReviewSheet({
    super.key,
    required this.group,
    required this.detections,
    required this.categories,
    required this.isDemo,
  });

  final AnimalGroup group;
  final List<AnimalDetection> detections;
  final List<CategoryOption> categories;
  final bool isDemo;

  @override
  State<PrefillReviewSheet> createState() => _PrefillReviewSheetState();
}

class _ReviewRow {
  _ReviewRow({
    required this.kind,
    required this.count,
    required this.categoryId,
    required this.ageLimit,
    required this.sex,
  });

  final AnimalKind kind;
  int count;
  int categoryId;
  String ageLimit;
  String sex;
  bool included = true;
}

class _PrefillReviewSheetState extends State<PrefillReviewSheet> {
  late final List<_ReviewRow> _rows;

  @override
  void initState() {
    super.initState();
    _rows = [];
    for (final detection in widget.detections) {
      if (detection.count <= 0) continue;
      final suggestion = categorySuggestionFor(detection.kind, widget.group);
      if (suggestion == null) continue;
      final options = _optionsFor(suggestion.candidates);
      if (options.isEmpty) continue;
      final defaultId = options.any(
        (option) => option.categoryId == suggestion.defaultCategoryId,
      )
          ? suggestion.defaultCategoryId
          : options.first.categoryId;
      _rows.add(
        _ReviewRow(
          kind: detection.kind,
          count: detection.count,
          categoryId: defaultId,
          ageLimit: widget.group.ageLimits.isEmpty
              ? ''
              : widget.group.ageLimits.first,
          sex: widget.group.sexes.first,
        ),
      );
    }
  }

  List<CategoryOption> _optionsFor(List<int> candidates) {
    final matching = widget.categories
        .where((option) => candidates.contains(option.categoryId))
        .toList();
    // Reference list drifted from the mapping: fall back to every category so
    // the detected animals are never silently dropped.
    return matching.isEmpty ? widget.categories : matching;
  }

  void _apply() {
    final entries = [
      for (final row in _rows)
        if (row.included && row.count > 0)
          AnimalEntry(
            group: widget.group.code,
            categoryId: row.categoryId,
            ageLimit: row.ageLimit,
            sex: row.sex,
            count: row.count,
          ),
    ];
    if (entries.isEmpty) return;
    Navigator.of(context).pop(entries);
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final selected = _rows.where((row) => row.included).length;

    return Padding(
      padding: EdgeInsets.only(
        left: 16,
        right: 16,
        top: 12,
        bottom: 12 + MediaQuery.of(context).viewInsets.bottom,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  'AI ရလဒ် အတည်ပြုရန် · ${widget.group.displayName}',
                  style: theme.textTheme.titleMedium
                      ?.copyWith(fontWeight: FontWeight.w700),
                ),
              ),
              IconButton(
                tooltip: 'ပိတ်ရန်',
                icon: const Icon(Icons.close),
                onPressed: () => Navigator.of(context).pop(),
              ),
            ],
          ),
          if (widget.isDemo)
            Card(
              color: theme.colorScheme.tertiaryContainer,
              margin: const EdgeInsets.only(bottom: 8),
              child: Padding(
                padding: const EdgeInsets.all(10),
                child: Row(
                  children: [
                    Icon(
                      Icons.science_outlined,
                      color: theme.colorScheme.onTertiaryContainer,
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        'Demo mode — နမူနာရလဒ် ဖြစ်သည်။ ကိုယ်တိုင် ပြန်စစ်ပါ။',
                        style: TextStyle(
                          color: theme.colorScheme.onTertiaryContainer,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          if (_rows.isEmpty)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 24),
              child: Text(
                'ဒီဓာတ်ပုံထဲက တိရစ္ဆာန်များကို ဤအပိုင်းနှင့် မကိုက်ညီနိုင်ပါ။',
                textAlign: TextAlign.center,
                style: theme.textTheme.bodyMedium,
              ),
            )
          else
            Flexible(
              child: ListView(
                shrinkWrap: true,
                children: [
                  for (final row in _rows) _rowTile(row),
                ],
              ),
            ),
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: OutlinedButton(
                  onPressed: () => Navigator.of(context).pop(),
                  child: const Text('ပယ်ရန်'),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                flex: 2,
                child: FilledButton(
                  onPressed: selected == 0 ? null : _apply,
                  child: Text('ဖောင်ထဲ ထည့်ရန် ($selected)'),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _rowTile(_ReviewRow row) {
    final theme = Theme.of(context);
    final group = widget.group;
    final options = _optionsFor(
      categorySuggestionFor(row.kind, group)?.candidates ?? const [],
    );

    return Container(
      margin: const EdgeInsets.only(top: 10),
      padding: const EdgeInsets.fromLTRB(8, 4, 8, 12),
      decoration: BoxDecoration(
        color: const Color(0xFFF7F9F6),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: const Color(0xFFE1E8DF)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Checkbox(
                value: row.included,
                onChanged: (value) =>
                    setState(() => row.included = value ?? false),
              ),
              Icon(Icons.pets_outlined,
                  size: 18, color: theme.colorScheme.primary),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  row.kind.labelMm,
                  style: theme.textTheme.bodyLarge
                      ?.copyWith(fontWeight: FontWeight.w600),
                ),
              ),
              IconButton(
                tooltip: 'လျှော့ရန်',
                icon: const Icon(Icons.remove_circle_outline),
                onPressed: row.count > 1
                    ? () => setState(() => row.count -= 1)
                    : null,
              ),
              SizedBox(
                width: 32,
                child: Text(
                  '${row.count}',
                  textAlign: TextAlign.center,
                  style: theme.textTheme.bodyLarge
                      ?.copyWith(fontWeight: FontWeight.w700),
                ),
              ),
              IconButton(
                tooltip: 'တိုးရန်',
                icon: const Icon(Icons.add_circle_outline),
                onPressed: row.count < 99999
                    ? () => setState(() => row.count += 1)
                    : null,
              ),
            ],
          ),
          const SizedBox(height: 4),
          Row(
            children: [
              Expanded(
                flex: 5,
                child: _dropdown<int>(
                  label: 'အမျိုးအစား',
                  value: row.categoryId,
                  onChanged: row.included
                      ? (value) {
                          if (value != null) {
                            setState(() => row.categoryId = value);
                          }
                        }
                      : null,
                  items: [
                    for (final option in options)
                      DropdownMenuItem(
                        value: option.categoryId,
                        child: Text(
                          option.name,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                  ],
                ),
              ),
              if (group.ageLimits.isNotEmpty) ...[
                const SizedBox(width: 8),
                Expanded(
                  flex: 4,
                  child: _dropdown<String>(
                    label: 'အသက်',
                    value: group.ageLimits.contains(row.ageLimit)
                        ? row.ageLimit
                        : group.ageLimits.first,
                    onChanged: row.included
                        ? (value) => setState(
                              () => row.ageLimit = value ?? group.ageLimits.first,
                            )
                        : null,
                    items: [
                      for (final limit in group.ageLimits)
                        DropdownMenuItem(
                          value: limit,
                          child: Text(group.ageLabel(limit)),
                        ),
                    ],
                  ),
                ),
              ],
              const SizedBox(width: 8),
              Expanded(
                flex: 4,
                child: _dropdown<String>(
                  label: 'ကျား/မ',
                  value: group.sexes.contains(row.sex)
                      ? row.sex
                      : group.sexes.first,
                  onChanged: row.included
                      ? (value) => setState(
                            () => row.sex = value ?? group.sexes.first,
                          )
                      : null,
                  items: [
                    for (final sex in group.sexes)
                      DropdownMenuItem(
                        value: sex,
                        child: Text(
                          group.sexLabel(sex),
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                  ],
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _dropdown<T>({
    required String label,
    required T? value,
    required List<DropdownMenuItem<T>> items,
    required ValueChanged<T?>? onChanged,
  }) {
    return InputDecorator(
      decoration: InputDecoration(
        labelText: label,
        isDense: true,
        floatingLabelBehavior: FloatingLabelBehavior.always,
      ),
      child: DropdownButtonHideUnderline(
        child: DropdownButton<T>(
          value: value,
          isExpanded: true,
          items: items,
          style: TextStyle(
            fontSize: 14,
            color: Theme.of(context).colorScheme.onSurface,
          ),
          onChanged: onChanged,
        ),
      ),
    );
  }
}
