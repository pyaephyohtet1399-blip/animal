"""Merges the external YOLO datasets into one training set.

Steps: remap class ids to the app's canonical order, keep only wanted
classes, drop images without labels, remove exact duplicates (sha256), then
split 70/20/10 into ml/datasets/animal-detector-v2/.

Usage (from ml/):
  .venv\\Scripts\\python scripts\\merge_datasets.py
"""
import hashlib
import random
import shutil
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EXTERNAL = ROOT / 'datasets' / 'external'
OUT = ROOT / 'datasets' / 'animal-detector-v2'
IMAGE_EXTS = ('.jpg', '.jpeg', '.png', '.webp')

# Canonical class order (must match mobile/lib/core/ai/animal_detector.dart).
CLASS_NAMES = ['cattle', 'buffalo', 'goat', 'sheep', 'pig', 'chicken', 'duck', 'horse', 'dog']

# name -> (class map or None, fallback target or None)
#   map    : {source class id: target class id} - unlisted ids are dropped
#   to_all : every source class id maps to this target (Goat names individuals)
SOURCES = [
    ('cattle', {0: 0}, None),
    ('buffalo', {0: 1}, None),      # African buffalo - accepted by decision
    ('buffalo-v', {0: 1}, None),
    ('Goat', None, 2),
    ('Sheep', {14: 3}, None),       # COCO subset - sheep boxes only
    ('Pig', {0: 4}, None),
    ('chicken', {0: 5}, None),
    ('Duck', {0: 6}, None),
    ('horse', {0: 7}, None),
    ('Dog', {0: 8}, None),
]


def find_image(label: Path) -> Path | None:
    """Given a label file, find the image it belongs to."""
    images_dir = Path(str(label.parent).replace('\\labels', '\\images').replace('/labels', '/images'))
    for ext in IMAGE_EXTS:
        candidate = images_dir / (label.stem + ext)
        if candidate.exists():
            return candidate
    return None


def main() -> int:
    if OUT.exists():
        shutil.rmtree(OUT)
    for split in ('train', 'val', 'test'):
        (OUT / 'images' / split).mkdir(parents=True, exist_ok=True)
        (OUT / 'labels' / split).mkdir(parents=True, exist_ok=True)

    pool = []  # (image_path, label_lines, source_name)
    seen_hashes = set()
    duplicates = 0
    skipped_no_box = 0

    for name, mapping, to_all in SOURCES:
        source_root = EXTERNAL / name
        if not source_root.exists():
            print(f'[{name}] missing - skipped')
            continue
        added = 0
        labels = [p for p in source_root.rglob('*.txt') if 'labels' in p.parts]
        for label in labels:
            image = find_image(label)
            if image is None:
                continue
            digest = hashlib.sha256(image.read_bytes()).hexdigest()
            if digest in seen_hashes:
                duplicates += 1
                continue

            lines = []
            for raw in label.read_text(encoding='utf-8', errors='ignore').splitlines():
                parts = raw.split()
                if len(parts) < 5:
                    continue
                source_id = int(parts[0])
                target = to_all if to_all is not None else mapping.get(source_id)
                if target is None:
                    continue
                coords = [min(max(float(v), 0.0), 1.0) for v in parts[1:5]]
                if coords[2] <= 0 or coords[3] <= 0:
                    continue
                lines.append(' '.join([str(target)] + [f'{c:.6f}' for c in coords]))
            if not lines:
                skipped_no_box += 1
                continue

            seen_hashes.add(digest)
            pool.append((image, lines, name))
            added += 1
        print(f'[{name}] added {added} images')

    random.Random(42).shuffle(pool)
    total = len(pool)
    train_end = int(total * 0.70)
    val_end = int(total * 0.85)
    splits = {'train': pool[:train_end], 'val': pool[train_end:val_end], 'test': pool[val_end:]}

    class_boxes = {split: Counter() for split in splits}
    for split, items in splits.items():
        for index, (image, lines, source) in enumerate(items):
            safe_source = source.lower().replace(' ', '-')
            # index ပါထည့်ထားလို့ အမည်ရှည်တဲ့ ပုံတွေ ထပ်၍ မပျောက်နိုင်တော့ဘူး
            stem = f'{safe_source}_{index}_{image.stem}'[:130].replace(' ', '_')
            target_image = OUT / 'images' / split / (stem + image.suffix.lower())
            shutil.copy2(image, target_image)
            (OUT / 'labels' / split / (stem + '.txt')).write_text(
                '\n'.join(lines) + '\n', encoding='utf-8'
            )
            for line in lines:
                class_boxes[split][int(line.split()[0])] += 1

    names_yaml = '\n'.join(f'  {i}: {n}' for i, n in enumerate(CLASS_NAMES))
    (ROOT / 'data-v2.yaml').write_text(
        'path: datasets/animal-detector-v2\n'
        'train: images/train\n'
        'val: images/val\n'
        'test: images/test\n\n'
        f'names:\n{names_yaml}\n',
        encoding='utf-8',
    )

    print(f'\nmerged {total} images (duplicates removed: {duplicates}, no-box skipped: {skipped_no_box})')
    for split in splits:
        boxes = sum(class_boxes[split].values())
        print(f'[{split}] images={len(splits[split])} boxes={boxes}')
        for class_id in sorted(class_boxes[split]):
            print(f'    {class_id} {CLASS_NAMES[class_id]:<8} {class_boxes[split][class_id]}')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
