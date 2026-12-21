# On-device animal detector

Drop the exported model here as `animal_detector.tflite` (YOLO-style export from
`ultralytics`: `yolo export model=best.pt format=tflite imgsz=320`).

- Input: `[1, H, W, 3]` float32, RGB, 0-1 normalized.
- Output: `[1, N, 4 + C]` or `[1, N, 5 + C]` (box `cx, cy, w, h` in pixels).
- Class order must match `TfliteAnimalDetector.labels` in
  `lib/core/ai/animal_detector.dart`.

Until the file exists the app falls back to `DemoAnimalDetector` so the
counting screen still works for demos.
