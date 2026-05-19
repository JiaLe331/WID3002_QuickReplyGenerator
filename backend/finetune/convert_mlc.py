"""
Convert the fused HF checkpoint into MLC format and compile a WebGPU-ready
WASM library. Output goes to public/models/qwen3-1.7b-quickreply-MLC/ so
Next.js can serve it as a static asset and WebLLM can fetch it from
http://localhost:3000/models/qwen3-1.7b-quickreply-MLC/.

Prereqs:
    pip install --pre mlc-llm-nightly mlc-ai-nightly -f https://mlc.ai/wheels

Usage:
    python convert_mlc.py
"""
from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
HF_DIR = ROOT / "backend" / "model" / "fused"
OUT_DIR = ROOT / "public" / "models" / "qwen3-1.7b-quickreply-MLC"
QUANT = "q4f16_1"
CONV_TEMPLATE = "qwen2"
WASM_NAME = "qwen3-1.7b-q4f16_1-ctx4k_cs1k-webgpu.wasm"


def run(cmd: list[str]) -> None:
    print("$", " ".join(cmd))
    subprocess.run(cmd, check=True)


def main() -> None:
    if not HF_DIR.exists():
        raise SystemExit(
            f"Fused HF dir missing: {HF_DIR}. Run export.py first."
        )

    if OUT_DIR.exists():
        print(f"Wiping previous output: {OUT_DIR}")
        shutil.rmtree(OUT_DIR)
    OUT_DIR.mkdir(parents=True)

    run([
        "mlc_llm", "convert_weight", str(HF_DIR),
        "--quantization", QUANT,
        "-o", str(OUT_DIR),
    ])
    run([
        "mlc_llm", "gen_config", str(HF_DIR),
        "--quantization", QUANT,
        "--conv-template", CONV_TEMPLATE,
        "-o", str(OUT_DIR),
    ])
    run([
        "mlc_llm", "compile", str(OUT_DIR / "mlc-chat-config.json"),
        "--device", "webgpu",
        "-o", str(OUT_DIR / WASM_NAME),
    ])
    print(f"\nDone. Output: {OUT_DIR}")
    print(
        "Files served from /models/qwen3-1.7b-quickreply-MLC/ by Next.js — "
        "click Download on the fine-tuned card at /settings/models."
    )


if __name__ == "__main__":
    main()
