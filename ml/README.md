# ML workspace - animal detector training

YOLO-based animal detector for the mobile counting feature. The trained
`.tflite` model is copied to `mobile/assets/models/animal_detector.tflite`.

## Setup

```powershell
python -m venv .venv
.venv\Scripts\pip install ultralytics
```

## Layout

```
datasets/    photos + YOLO labels (not committed)
runs/        training output (not committed)
```

Class order must match `TfliteAnimalDetector.labels` in
`mobile/lib/core/ai/animal_detector.dart`:

cattle, buffalo, goat, sheep, pig, chicken, duck
