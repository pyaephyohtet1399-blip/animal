import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';

import 'package:animalcensus/core/ai/animal_detector.dart';
import 'package:animalcensus/features/counting/counting_controller.dart';

class CountingScreen extends ConsumerWidget {
  const CountingScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final state = ref.watch(countingControllerProvider);
    final controller = ref.read(countingControllerProvider.notifier);
    final theme = Theme.of(context);

    return Scaffold(
      appBar: AppBar(title: const Text('ဓာတ်ပုံမှ တိရစ္ဆာန် ရေတွက်')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (state.imagePath != null) ...[
            ClipRRect(
              borderRadius: BorderRadius.circular(14),
              child: Image.file(
                File(state.imagePath!),
                height: 230,
                width: double.infinity,
                fit: BoxFit.cover,
              ),
            ),
            const SizedBox(height: 12),
          ],
          if (state.isDetecting)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 24),
              child: Column(
                children: [
                  CircularProgressIndicator(),
                  SizedBox(height: 12),
                  Text('ဓာတ်ပုံကို ရေတွက်နေသည်…'),
                ],
              ),
            ),
          if (state.status == CountingStatus.result) ...[
            if (state.isDemo)
              Card(
                color: theme.colorScheme.tertiaryContainer,
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Row(
                    children: [
                      Icon(Icons.science_outlined,
                          color: theme.colorScheme.onTertiaryContainer),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          'Demo mode — trained model file မထည့်ရသေးလို့ နမူနာရလဒ် ပြသနေသည်။',
                          style: TextStyle(
                              color: theme.colorScheme.onTertiaryContainer),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            const SizedBox(height: 8),
            _ResultCard(state: state),
          ],
          if (state.status == CountingStatus.error)
            Card(
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Text(
                  'ရေတွက်၍ မရပါ: ${state.error}',
                  style: TextStyle(color: theme.colorScheme.error),
                ),
              ),
            ),
          const SizedBox(height: 16),
          FilledButton.icon(
            onPressed: state.isDetecting
                ? null
                : () => controller.pickAndDetect(ImageSource.camera),
            icon: const Icon(Icons.photo_camera_outlined),
            label: const Text('ကင်မရာဖြင့် ရိုက်ပြီး ရေတွက်'),
          ),
          const SizedBox(height: 12),
          OutlinedButton.icon(
            onPressed: state.isDetecting
                ? null
                : () => controller.pickAndDetect(ImageSource.gallery),
            icon: const Icon(Icons.photo_library_outlined),
            label: const Text('ဂယ်လရီမှ ဓာတ်ပုံ ရွေး'),
          ),
          if (state.imagePath != null) ...[
            const SizedBox(height: 8),
            TextButton.icon(
              onPressed: controller.reset,
              icon: const Icon(Icons.refresh),
              label: const Text('ပြန်စရန်'),
            ),
          ],
          const SizedBox(height: 16),
          Text(
            'မှတ်ချက်: ဓာတ်ပုံသည် ဖုန်းပေါ်တွင်သာ ရေတွက်ပြီး ဆာဗာသို့ မပို့ပါ။ ရလဒ်ကို အိမ်ထောင်စု ဖောင် ဖြည့်ချိန်တွင် ကိုယ်တိုင် ပြန်စစ်နိုင်ပါသည်။',
            style: theme.textTheme.bodySmall?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
        ],
      ),
    );
  }
}

class _ResultCard extends StatelessWidget {
  const _ResultCard({required this.state});

  final CountingState state;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final counts = state.byKind;
    final kinds = counts.keys.toList()
      ..sort((a, b) => counts[b]!.compareTo(counts[a]!));

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    'ရေတွက်ရလဒ်',
                    style: theme.textTheme.titleMedium
                        ?.copyWith(fontWeight: FontWeight.w700),
                  ),
                ),
                Text(
                  'စုစုပေါင်း ${state.total}',
                  style: theme.textTheme.titleMedium?.copyWith(
                    fontWeight: FontWeight.w700,
                    color: theme.colorScheme.primary,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            if (kinds.isEmpty)
              Text('တိရစ္ဆာန် မတွေ့ပါ', style: theme.textTheme.bodyMedium)
            else
              for (final kind in kinds) ...[
                const Divider(height: 16),
                Row(
                  children: [
                    Icon(Icons.pets_outlined,
                        size: 18, color: theme.colorScheme.primary),
                    const SizedBox(width: 8),
                    Expanded(child: Text(kind.labelMm)),
                    Text(
                      '${counts[kind]}',
                      style: theme.textTheme.bodyLarge
                          ?.copyWith(fontWeight: FontWeight.w600),
                    ),
                  ],
                ),
              ],
          ],
        ),
      ),
    );
  }
}
