"""
Export fine-tuned model: fuse LoRA adapter + convert to GGUF for WebLLM.

Usage:
    python finetune/export.py                    # Fuse + GGUF export
    python finetune/export.py --fuse-only        # Only fuse adapter
"""

import argparse
import subprocess
import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).parent.parent
MODEL_PATH = "Qwen/Qwen3-1.7B"
ADAPTER_PATH = PROJECT_ROOT / "model" / "adapters"
FUSED_PATH = PROJECT_ROOT / "model" / "fused"
GGUF_PATH = PROJECT_ROOT / "model" / "fused" / "quick-reply-qwen3-2b.gguf"


def fuse_adapter():
    """Fuse LoRA adapter with base model."""
    print("Fusing LoRA adapter with base model...")
    cmd = [
        sys.executable, "-m", "mlx_lm.fuse",
        "--model", MODEL_PATH,
        "--adapter-path", str(ADAPTER_PATH),
        "--save-path", str(FUSED_PATH),
    ]
    print(f"Running: {' '.join(cmd)}")
    subprocess.run(cmd, check=True)
    print(f"Fused model saved to {FUSED_PATH}")


def export_gguf():
    """Export fused model to GGUF format for WebLLM/llama.cpp."""
    print("Exporting to GGUF...")
    cmd = [
        sys.executable, "-m", "mlx_lm.fuse",
        "--model", MODEL_PATH,
        "--adapter-path", str(ADAPTER_PATH),
        "--export-gguf",
        "--gguf-path", str(GGUF_PATH),
    ]
    print(f"Running: {' '.join(cmd)}")
    try:
        subprocess.run(cmd, check=True)
        print(f"GGUF exported to {GGUF_PATH}")
    except subprocess.CalledProcessError:
        print("mlx_lm GGUF export failed (may not support Qwen architecture).")
        print("Fallback: use llama.cpp convert_hf_to_gguf.py on the fused model.")
        print(f"  1. git clone https://github.com/ggml-org/llama.cpp")
        print(f"  2. python llama.cpp/convert_hf_to_gguf.py {FUSED_PATH}")
        print(f"  3. Quantize: llama.cpp/build/bin/llama-quantize model.gguf model-q4_k_m.gguf q4_k_m")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--fuse-only", action="store_true")
    args = parser.parse_args()

    fuse_adapter()
    if not args.fuse_only:
        export_gguf()


if __name__ == "__main__":
    main()
