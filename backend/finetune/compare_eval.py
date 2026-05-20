"""
Side-by-side comparison of base vs fine-tuned eval results.

Reads eval_results_<tag>_base.json and eval_results_<tag>_finetuned.json,
prints a per-language diff table.

Usage:
    python finetune/compare_eval.py                                  # tag=test
    python finetune/compare_eval.py --tag holdout_realistic          # holdout
"""

import argparse
import json
import sys
from pathlib import Path


HERE = Path(__file__).resolve().parent


def load(tag: str, suffix: str) -> dict:
    p = HERE / f"eval_results_{tag}_{suffix}.json"
    if not p.exists():
        print(f"ERROR: missing {p}")
        sys.exit(1)
    return json.loads(p.read_text(encoding="utf-8"))


def row(label: str, base: dict, ft: dict) -> str:
    b_bleu = base["bleu"]
    f_bleu = ft["bleu"]
    b_rouge = base["rouge_l_mean"]
    f_rouge = ft["rouge_l_mean"]
    d_bleu = f_bleu - b_bleu
    d_rouge = f_rouge - b_rouge
    arrow_b = "↑" if d_bleu > 0 else ("↓" if d_bleu < 0 else "=")
    arrow_r = "↑" if d_rouge > 0 else ("↓" if d_rouge < 0 else "=")
    return (
        f"  {label:<20} "
        f"BLEU {b_bleu:6.2f} → {f_bleu:6.2f} ({d_bleu:+5.2f} {arrow_b})   "
        f"ROUGE-L {b_rouge:.4f} → {f_rouge:.4f} ({d_rouge:+.4f} {arrow_r})   "
        f"n={base['num_examples']}"
    )


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--tag", default="test",
                        help="Dataset tag (stem of jsonl file). Default: test")
    args = parser.parse_args()

    base = load(args.tag, "base")
    ft = load(args.tag, "finetuned")

    print("=" * 90)
    print(f"COMPARE: base vs fine-tuned  —  dataset tag: {args.tag}")
    print("=" * 90)
    print(row("Overall", base["overall"], ft["overall"]))

    lang_names = {"en": "English", "zh": "Chinese", "ms": "Malay"}
    langs = sorted(set(base["by_language"]) & set(ft["by_language"]))
    for lang in langs:
        label = lang_names.get(lang, lang.upper())
        print(row(label, base["by_language"][lang], ft["by_language"][lang]))
    print("=" * 90)


if __name__ == "__main__":
    main()
