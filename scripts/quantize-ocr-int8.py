#!/usr/bin/env python3
"""
Phase 3: INT8 Dynamic Quantization Evaluator for `ocr-det.js` & `ocr-rec.js`.

Extracts the embedded ONNX models from `public/ocr/ocr-det.js` and `public/ocr/ocr-rec.js`,
quantizes weights to INT8 (`onnxruntime.quantization.quantize_dynamic`), and outputs
candidate JS bundles into `benchmarks/int8/` so `scripts/benchmark-ocr.ts` can compare
accuracy & latency against FP32 on the Synthetic Golden Set before shipping.

Requirements (optional dev-only):
  pip install onnx onnxruntime
"""
import base64
import importlib
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OCR_DIR = ROOT / "public" / "ocr"
OUT_DIR = ROOT / "benchmarks" / "int8"


def extract_b64_var(js_path: Path, key: str) -> bytes:
    text = js_path.read_text(encoding="utf-8")
    m = re.search(rf"OCR_FILES\.{re.escape(key)}\s*=\s*['\"]([^'\"]+)['\"]", text)
    if not m:
        raise ValueError(f"Could not find OCR_FILES.{key} in {js_path}")
    return base64.b64decode(m.group(1))


def main():
    try:
        quant_mod = importlib.import_module("onnxruntime.quantization")
        QuantType = quant_mod.QuantType
        quantize_dynamic = quant_mod.quantize_dynamic
    except ImportError:
        print("onnxruntime (Python) is not installed in this environment.")
        print("To run INT8 quantization locally: pip install onnx onnxruntime")
        sys.exit(2)

    OUT_DIR.mkdir(parents=True, exist_ok=True)

    for key, fname in [("det", "ocr-det.js"), ("rec", "ocr-rec.js")]:
        raw_bytes = extract_b64_var(OCR_DIR / fname, key)
        fp32_path = OUT_DIR / f"{key}_fp32.onnx"
        int8_path = OUT_DIR / f"{key}_int8.onnx"
        fp32_path.write_bytes(raw_bytes)

        quantize_dynamic(
            model_input=str(fp32_path),
            model_output=str(int8_path),
            weight_type=QuantType.QUInt8,
        )
        int8_bytes = int8_path.read_bytes()
        ratio = (1.0 - len(int8_bytes) / len(raw_bytes)) * 100.0
        print(
            f"{key}: FP32={len(raw_bytes)/1e6:.2f} MB -> INT8={len(int8_bytes)/1e6:.2f} MB (-{ratio:.1f}%)"
        )

        # Wrap quantized model into candidate JS bundle for side-by-side benchmark
        orig_text = (OCR_DIR / fname).read_text(encoding="utf-8")
        b64_int8 = base64.b64encode(int8_bytes).decode("ascii")
        new_text = re.sub(
            rf"(OCR_FILES\.{re.escape(key)}\s*=\s*)['\"][^'\"]+['\"]",
            lambda m: f'{m.group(1)}"{b64_int8}"',
            orig_text,
            count=1,
        )
        (OUT_DIR / fname).write_text(new_text, encoding="utf-8")

    print(f"\nQuantized bundles written to {OUT_DIR}. Run benchmark with:")
    print("  OCR_MODEL_DIR=benchmarks/int8 npm run benchmark:ocr")


if __name__ == "__main__":
    main()

