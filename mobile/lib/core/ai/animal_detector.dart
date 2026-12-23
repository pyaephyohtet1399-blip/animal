import 'dart:io';
import 'dart:math' as math;

import 'package:image/image.dart' as img;
import 'package:flutter_litert/flutter_litert.dart';

/// Animal classes the counter can recognise.
enum AnimalKind { cattle, buffalo, goat, sheep, pig, chicken, duck, horse, dog, other }

extension AnimalKindInfo on AnimalKind {
  String get labelMm => switch (this) {
        AnimalKind.cattle => 'နွား',
        AnimalKind.buffalo => 'ကျွဲ',
        AnimalKind.goat => 'ဆိတ်',
        AnimalKind.sheep => 'သိုး',
        AnimalKind.pig => 'ဝက်',
        AnimalKind.chicken => 'ကြက်',
        AnimalKind.duck => 'ဘဲ',
        AnimalKind.horse => 'မြင်း',
        AnimalKind.dog => 'ခွေး',
        AnimalKind.other => 'အခြား',
      };

  /// Upload group code used by the backend survey payload (`big`, `small`, `poultry`).
  String get groupCode => switch (this) {
        AnimalKind.cattle || AnimalKind.buffalo => 'big',
        AnimalKind.goat || AnimalKind.sheep || AnimalKind.pig => 'small',
        AnimalKind.chicken || AnimalKind.duck => 'poultry',
        AnimalKind.horse => 'big',
        AnimalKind.dog => 'small',
        AnimalKind.other => 'other',
      };
}

/// One detected animal (or a group of identical ones) in a photo.
class AnimalDetection {
  const AnimalDetection({
    required this.kind,
    required this.confidence,
    this.count = 1,
  });

  final AnimalKind kind;
  final double confidence;
  final int count;
}

/// Detects animals in a photo. Implementations: on-device TFLite model, or a
/// deterministic demo fallback while the trained model is not bundled yet.
abstract class AnimalDetector {
  /// True when results are simulated (no trained model loaded).
  bool get isDemo;

  Future<List<AnimalDetection>> detect(File image);
}

/// Runs a YOLO-style TFLite model exported from `ultralytics` on the device.
///
/// The model file is not committed: drop the exported
/// `assets/models/animal_detector.tflite` in place and this detector is used
/// automatically. Label order must match the training `data.yaml`.
class TfliteAnimalDetector implements AnimalDetector {
  TfliteAnimalDetector._(this._interpreter);

  static const String modelAsset = 'assets/models/animal_detector.tflite';

  /// Class labels in training order (update together with the model).
  /// Must match ml/data-v2.yaml.
  static const List<String> labels = [
    'cattle',
    'buffalo',
    'goat',
    'sheep',
    'pig',
    'chicken',
    'duck',
    'horse',
    'dog',
  ];

  static const double _confidenceThreshold = 0.35;
  static const double _iouThreshold = 0.45;

  final Interpreter _interpreter;

  @override
  bool get isDemo => false;

  static Future<TfliteAnimalDetector> load() async {
    final options = InterpreterOptions()..threads = 2;
    final interpreter = await Interpreter.fromAsset(modelAsset, options: options);
    return TfliteAnimalDetector._(interpreter);
  }

  @override
  Future<List<AnimalDetection>> detect(File imageFile) async {
    final bytes = await imageFile.readAsBytes();
    final decoded = img.decodeImage(bytes);
    if (decoded == null) return const [];

    final inputShape = _interpreter.getInputTensor(0).shape;
    // The exported model is either NHWC [1, h, w, 3] or NCHW [1, 3, h, w]
    // depending on the export pipeline.
    final channelsFirst =
        inputShape.length == 4 && inputShape[1] == 3 && inputShape[3] != 3;
    final height = channelsFirst ? inputShape[2] : inputShape[1];
    final width = channelsFirst ? inputShape[3] : inputShape[2];
    final resized = img.copyResize(decoded, width: width, height: height);
    final input = _toInput(resized, height, width, channelsFirst);

    final outputShape = _interpreter.getOutputTensor(0).shape;
    final output = _allocateOutput(outputShape);
    _interpreter.run(input, output);

    return _parseOutput(output, outputShape);
  }

  Object _toInput(img.Image image, int height, int width, bool channelsFirst) {
    final pixels = List.generate(
      height,
      (y) => List.generate(width, (x) {
        final pixel = image.getPixel(x, y);
        return [pixel.r / 255.0, pixel.g / 255.0, pixel.b / 255.0];
      }),
    );
    if (!channelsFirst) return [pixels];
    return [
      List.generate(
        3,
        (c) => List.generate(
          height,
          (y) => List.generate(width, (x) => pixels[y][x][c]),
        ),
      ),
    ];
  }

  dynamic _allocateOutput(List<int> shape) {
    if (shape.length == 3) {
      return List.generate(
        shape[0],
        (_) => List.generate(
          shape[1],
          (_) => List.filled(shape[2], 0.0),
        ),
      );
    }
    return List.generate(
      shape[0],
      (_) => List.filled(shape[1], 0.0),
    );
  }

  /// Supports the common YOLO exports: `[1, N, 4+C]` (v8/v11),
  /// `[1, N, 5+C]` (v5 with objectness) and their transposed variants.
  List<AnimalDetection> _parseOutput(dynamic output, List<int> shape) {
    final rows = <List<double>>[];
    if (shape.length == 3) {
      final a = shape[1];
      final b = shape[2];
      final channelsFirst = b > a; // [1, 4+C, N] layout
      final n = channelsFirst ? b : a;
      final cols = channelsFirst ? a : b;
      for (var i = 0; i < n; i++) {
        rows.add([
          for (var c = 0; c < cols; c++)
            channelsFirst
                ? (output[0][c][i] as double)
                : (output[0][i][c] as double),
        ]);
      }
    }

    final numClasses = labels.length;
    final candidates = <_Candidate>[];
    for (final row in rows) {
      if (row.length < 4 + numClasses) continue;
      final hasObjectness = row.length == 5 + numClasses;
      final classOffset = hasObjectness ? 5 : 4;
      final objectness = hasObjectness ? row[4] : 1.0;

      var bestScore = 0.0;
      var bestClass = -1;
      for (var c = 0; c < numClasses; c++) {
        final score = row[classOffset + c] * objectness;
        if (score > bestScore) {
          bestScore = score;
          bestClass = c;
        }
      }
      if (bestClass < 0 || bestScore < _confidenceThreshold) continue;

      final cx = row[0];
      final cy = row[1];
      final w = row[2];
      final h = row[3];
      if (w <= 0 || h <= 0) continue;
      candidates.add(
        _Candidate(
          kind: _kindFromLabel(labels[bestClass]),
          confidence: bestScore,
          x: cx - w / 2,
          y: cy - h / 2,
          w: w,
          h: h,
        ),
      );
    }
    return _group(_nms(candidates));
  }

  List<_Candidate> _nms(List<_Candidate> candidates) {
    final sorted = [...candidates]..sort((a, b) => b.confidence.compareTo(a.confidence));
    final kept = <_Candidate>[];
    for (final candidate in sorted) {
      if (kept.every((other) => _iou(candidate, other) < _iouThreshold)) {
        kept.add(candidate);
      }
    }
    return kept;
  }

  double _iou(_Candidate a, _Candidate b) {
    final interLeft = math.max(a.x, b.x);
    final interTop = math.max(a.y, b.y);
    final interRight = math.min(a.x + a.w, b.x + b.w);
    final interBottom = math.min(a.y + a.h, b.y + b.h);
    final interW = math.max(0.0, interRight - interLeft);
    final interH = math.max(0.0, interBottom - interTop);
    final intersection = interW * interH;
    final union = a.w * a.h + b.w * b.h - intersection;
    return union <= 0 ? 0 : intersection / union;
  }

  List<AnimalDetection> _group(List<_Candidate> detections) {
    final byKind = <AnimalKind, List<double>>{};
    for (final detection in detections) {
      byKind.putIfAbsent(detection.kind, () => []).add(detection.confidence);
    }
    return byKind.entries
        .map(
          (entry) => AnimalDetection(
            kind: entry.key,
            confidence:
                entry.value.reduce((a, b) => a + b) / entry.value.length,
            count: entry.value.length,
          ),
        )
        .toList();
  }

  static AnimalKind _kindFromLabel(String label) {
    final lower = label.toLowerCase();
    if (lower.contains('buffalo')) return AnimalKind.buffalo;
    if (lower.contains('cow') || lower.contains('cattle')) return AnimalKind.cattle;
    if (lower.contains('goat')) return AnimalKind.goat;
    if (lower.contains('sheep')) return AnimalKind.sheep;
    if (lower.contains('pig')) return AnimalKind.pig;
    if (lower.contains('chicken') || lower.contains('hen')) return AnimalKind.chicken;
    if (lower.contains('duck')) return AnimalKind.duck;
    if (lower.contains('horse')) return AnimalKind.horse;
    if (lower.contains('dog')) return AnimalKind.dog;
    return AnimalKind.other;
  }
}

/// Deterministic stand-in used until the trained model is bundled, so the
/// screen is demoable end-to-end. Counts derive from the file size.
class DemoAnimalDetector implements AnimalDetector {
  const DemoAnimalDetector();

  @override
  bool get isDemo => true;

  @override
  Future<List<AnimalDetection>> detect(File image) async {
    final bytes = await image.length();
    return [
      AnimalDetection(kind: AnimalKind.cattle, confidence: 0.92, count: 1 + bytes % 5),
      AnimalDetection(kind: AnimalKind.goat, confidence: 0.87, count: bytes % 4),
      AnimalDetection(kind: AnimalKind.chicken, confidence: 0.9, count: 2 + bytes % 12),
    ].where((d) => d.count > 0).toList();
  }
}

class _Candidate {
  const _Candidate({
    required this.kind,
    required this.confidence,
    required this.x,
    required this.y,
    required this.w,
    required this.h,
  });

  final AnimalKind kind;
  final double confidence;
  final double x;
  final double y;
  final double w;
  final double h;
}
