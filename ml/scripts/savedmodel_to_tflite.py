"""Converts an onnx2tf SavedModel into a TFLite flatbuffer for the mobile app.

Usage (from ml/):
  .venv\\Scripts\\python scripts\\savedmodel_to_tflite.py runs\\animal-detector\\weights\\saved_model

Writes animal_detector.tflite next to the SavedModel directory.
"""
import sys
from pathlib import Path

import tensorflow as tf


def main() -> int:
    source = Path(
        sys.argv[1] if len(sys.argv) > 1 else 'runs/animal-detector/weights/saved_model'
    )
    if not source.exists():
        print(f'SavedModel not found: {source}')
        return 1

    converter = tf.lite.TFLiteConverter.from_saved_model(str(source))
    tflite_model = converter.convert()

    out = source.parent / 'animal_detector.tflite'
    out.write_bytes(tflite_model)
    print(f'wrote {out} ({len(tflite_model)} bytes)')

    interpreter = tf.lite.Interpreter(model_path=str(out))
    interpreter.allocate_tensors()
    print('inputs:', interpreter.get_input_details()[0]['shape'])
    print('outputs:', interpreter.get_output_details()[0]['shape'])
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
