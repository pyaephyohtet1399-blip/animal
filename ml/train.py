"""Train the animal detector on the pilot dataset.

Usage (from ml/):
  .venv\\Scripts\\python train.py --dry-run   # validate images/labels only
  .venv\\Scripts\\python train.py             # full training run
  .venv\\Scripts\\python train.py --epochs 100 --device cpu

The trained weights land in ml/runs/animal-detector/*/weights/best.pt.
Export for the app afterwards:
  .venv\\Scripts\\yolo export model=runs\\animal-detector\\train\\weights\\best.pt format=tflite imgsz=320
and copy the .tflite to mobile/assets/models/animal_detector.tflite.
"""
import argparse
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATASET = ROOT / 'datasets' / 'animal-detector'
DATA_YAML = ROOT / 'data.yaml'
SPLITS = ('train', 'val', 'test')
IMAGE_EXTS = {'.jpg', '.jpeg', '.png', '.webp', '.bmp'}


def _dataset_dir(data_path: Path) -> Path:
    """Reads the `path:` entry of a data yaml (relative to ml/ if not absolute)."""
    if data_path.exists():
        for line in data_path.read_text(encoding='utf-8').splitlines():
            stripped = line.strip()
            if stripped.startswith('path:'):
                value = stripped.split(':', 1)[1].strip()
                candidate = Path(value)
                return candidate if candidate.is_absolute() else ROOT / candidate
    return DATASET


def dry_run(data_path: Path) -> int:
    dataset = _dataset_dir(data_path)
    names = _class_names(data_path)
    max_class = max(names) if names else 6
    problems = 0
    total_images = 0
    total_labels = 0
    class_counts = Counter()
    for split in SPLITS:
        image_dir = dataset / 'images' / split
        label_dir = dataset / 'labels' / split
        images = {p.stem: p for p in image_dir.glob('*') if p.suffix.lower() in IMAGE_EXTS} if image_dir.exists() else {}
        labels = {p.stem: p for p in label_dir.glob('*.txt')} if label_dir.exists() else {}
        orphans = set(labels) - set(images)
        if orphans:
            problems += len(orphans)
            print(f'[{split}] {len(orphans)} label(s) without an image')
        missing = set(images) - set(labels)
        for stem, path in images.items():
            total_images += 1
            label = labels.get(stem)
            if label is None:
                continue  # background image (no animals) is allowed
            for line_no, line in enumerate(label.read_text(encoding='utf-8').splitlines(), 1):
                line = line.strip()
                if not line:
                    continue
                parts = line.split()
                if len(parts) != 5:
                    print(f'[{split}] {path.name}:{line_no} expected 5 values, got {len(parts)}')
                    problems += 1
                    continue
                try:
                    class_id = int(parts[0])
                    coords = [float(v) for v in parts[1:]]
                except ValueError:
                    print(f'[{split}] {path.name}:{line_no} not numeric')
                    problems += 1
                    continue
                if not 0 <= class_id <= max_class:
                    print(f'[{split}] {path.name}:{line_no} class id {class_id} outside 0-{max_class}')
                    problems += 1
                if any(c < 0 or c > 1 for c in coords):
                    print(f'[{split}] {path.name}:{line_no} coordinates must be normalized 0-1')
                    problems += 1
                class_counts[class_id] += 1
                total_labels += 1
        print(f'[{split}] images={len(images)} labels={len(labels)}')

    print(f'total: images={total_images} boxes={total_labels}')
    if class_counts:
        names = _class_names(data_path)
        for class_id in sorted(class_counts):
            print(f'  {class_id} {names.get(class_id, "?"):<8} {class_counts[class_id]}')
    if total_images < 20:
        print('note: fewer than 20 images - add more before training')
    print('OK' if problems == 0 else f'{problems} problem(s) found')
    return 0 if problems == 0 else 1


def _class_names(data_path: Path) -> dict:
    names = {}
    if data_path.exists():
        inside = False
        for line in data_path.read_text(encoding='utf-8').splitlines():
            if line.strip() == 'names:':
                inside = True
                continue
            if inside and ':' in line:
                key, value = line.split(':', 1)
                key, value = key.strip(), value.strip()
                if key.isdigit():
                    names[int(key)] = value
    return names


def train(args) -> int:
    from ultralytics import YOLO

    data_path = Path(args.data)
    if not data_path.exists():
        print(f'missing {data_path}')
        return 1
    model = YOLO(args.model)
    model.train(
        data=str(data_path),
        epochs=args.epochs,
        imgsz=args.imgsz,
        batch=args.batch,
        device=args.device,
        project=str(ROOT / 'runs'),
        name='animal-detector',
        exist_ok=True,
        patience=15,
    )
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--model', default='yolo11n.pt')
    parser.add_argument('--epochs', type=int, default=50)
    parser.add_argument('--imgsz', type=int, default=640)
    parser.add_argument('--batch', type=int, default=16)
    parser.add_argument('--device', default='cpu', help='cpu, 0 (CUDA), mps ...')
    parser.add_argument('--data', default=str(DATA_YAML), help='dataset yaml')
    parser.add_argument('--dry-run', action='store_true')
    args = parser.parse_args()
    return dry_run(Path(args.data)) if args.dry_run else train(args)


if __name__ == '__main__':
    raise SystemExit(main())
