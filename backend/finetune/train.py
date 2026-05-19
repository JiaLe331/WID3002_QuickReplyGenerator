"""
LoRA fine-tuning launcher for Qwen3-1.7B using mlx-lm.

Usage:
    python finetune/train.py                    # Use config.yaml defaults
    python finetune/train.py --iters 2000       # Override iterations
    python finetune/train.py --test             # Evaluate on test set
"""

import argparse
import subprocess
import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).parent.parent
CONFIG_PATH = Path(__file__).parent / "config.yaml"


def run_training(extra_args: list[str] = None):
    """Launch mlx_lm.lora training with project config."""
    cmd = [
        sys.executable, "-m", "mlx_lm.lora",
        "--config", str(CONFIG_PATH),
    ]
    if extra_args:
        cmd.extend(extra_args)

    print(f"Running: {' '.join(cmd)}")
    print(f"Working directory: {PROJECT_ROOT}")
    subprocess.run(cmd, cwd=str(PROJECT_ROOT), check=True)


def run_test():
    """Evaluate adapter on test set."""
    cmd = [
        sys.executable, "-m", "mlx_lm.lora",
        "--model", "Qwen/Qwen3-1.7B",
        "--adapter-path", str(PROJECT_ROOT / "model" / "adapters"),
        "--data", str(PROJECT_ROOT / "data"),
        "--test",
    ]
    print(f"Running: {' '.join(cmd)}")
    subprocess.run(cmd, cwd=str(PROJECT_ROOT), check=True)


def main():
    parser = argparse.ArgumentParser(description="Qwen LoRA Fine-Tuning")
    parser.add_argument("--test", action="store_true", help="Run test evaluation only")
    parser.add_argument("--iters", type=int, help="Override training iterations")
    parser.add_argument("--batch-size", type=int, help="Override batch size")
    parser.add_argument("--lr", type=float, help="Override learning rate")
    args, extra = parser.parse_known_args()

    if args.test:
        run_test()
        return

    extra_args = extra[:]
    if args.iters:
        extra_args.extend(["--iters", str(args.iters)])
    if args.batch_size:
        extra_args.extend(["--batch-size", str(args.batch_size)])
    if args.lr:
        extra_args.extend(["--learning-rate", str(args.lr)])

    run_training(extra_args)


if __name__ == "__main__":
    main()
