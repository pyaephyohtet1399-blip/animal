import 'dart:io';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';

import 'package:animalcensus/core/ai/animal_detector.dart';

/// Loads the on-device model when it is bundled; otherwise falls back to the
/// deterministic demo detector so the screen always works.
final animalDetectorProvider = FutureProvider<AnimalDetector>((ref) async {
  try {
    return await TfliteAnimalDetector.load();
  } catch (_) {
    return const DemoAnimalDetector();
  }
});

enum CountingStatus { idle, detecting, result, error }

class CountingState {
  const CountingState({
    this.status = CountingStatus.idle,
    this.imagePath,
    this.detections = const [],
    this.isDemo = false,
    this.error,
  });

  final CountingStatus status;
  final String? imagePath;
  final List<AnimalDetection> detections;
  final bool isDemo;
  final String? error;

  bool get isDetecting => status == CountingStatus.detecting;

  int get total => detections.fold(0, (sum, detection) => sum + detection.count);

  Map<AnimalKind, int> get byKind {
    final counts = <AnimalKind, int>{};
    for (final detection in detections) {
      counts[detection.kind] = (counts[detection.kind] ?? 0) + detection.count;
    }
    return counts;
  }
}

final countingControllerProvider =
    NotifierProvider<CountingController, CountingState>(CountingController.new);

class CountingController extends Notifier<CountingState> {
  @override
  CountingState build() => const CountingState();

  Future<void> pickAndDetect(ImageSource source) async {
    if (state.isDetecting) return;
    final picked = await ImagePicker().pickImage(
      source: source,
      imageQuality: 85,
      maxWidth: 1600,
    );
    if (picked == null) return;

    state = CountingState(
      status: CountingStatus.detecting,
      imagePath: picked.path,
    );

    try {
      final detector = await ref.read(animalDetectorProvider.future);
      final detections = await detector.detect(File(picked.path));
      state = CountingState(
        status: CountingStatus.result,
        imagePath: picked.path,
        detections: detections,
        isDemo: detector.isDemo,
      );
    } catch (error) {
      state = CountingState(
        status: CountingStatus.error,
        imagePath: picked.path,
        error: '$error',
      );
    }
  }

  void reset() => state = const CountingState();
}
