"""QC helper: flags images the current detector finds no animal in.

Those are candidates for junk (skulls, scenery, toys) and should be reviewed
visually before labeling.

Usage (from ml/):
  .venv\\Scripts\\python scripts\\qc_with_model.py
"""
from pathlib import Path

from ultralytics import YOLO

ROOT = Path(__file__).resolve().parent.parent
MODEL = ROOT / 'runs' / 'animal-detector' / 'weights' / 'best.pt'
SOURCES = [ROOT / 'datasets' / 'raw' / 'web', ROOT / 'datasets' / 'raw' / 'web-batch2']
IMAGE_EXTS = {'.jpg', '.jpeg', '.png', '.webp'}


def main() -> None:
    model = YOLO(str(MODEL))
    empty = []
    total = 0
    for source in SOURCES:
        if not source.exists():
            continue
        for kind_dir in sorted(p for p in source.iterdir() if p.is_dir()):
            for image in sorted(kind_dir.iterdir()):
                if image.suffix.lower() not in IMAGE_EXTS:
                    continue
                total += 1
                result = model(str(image), conf=0.1, verbose=False)[0]
                if len(result.boxes) == 0:
                    empty.append(image.relative_to(ROOT).as_posix())
    print(f'checked {total}, no-detection: {len(empty)}')
    for path in empty:
        print(path)


if __name__ == '__main__':
    main()
