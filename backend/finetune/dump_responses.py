"""
Dump side-by-side model responses (base vs fine-tuned) into a readable
markdown file for manual inspection.

Reads eval_results_<tag>_base.json and eval_results_<tag>_finetuned.json,
emits responses_<tag>.md grouped by language with context + reference + both
model outputs per example.

Usage:
    python finetune/dump_responses.py                          # tag=test
    python finetune/dump_responses.py --tag holdout_realistic  # holdout
    python finetune/dump_responses.py --tag holdout_realistic --limit 30
"""

import argparse
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
LANG_NAMES = {"en": "English", "zh": "Chinese", "ms": "Malay"}


def load(tag: str, suffix: str) -> dict:
    p = HERE / f"eval_results_{tag}_{suffix}.json"
    if not p.exists():
        print(f"ERROR: missing {p}")
        sys.exit(1)
    return json.loads(p.read_text(encoding="utf-8"))


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--tag", default="holdout_realistic")
    parser.add_argument("--limit", type=int, default=0,
                        help="Max examples to dump (0 = all)")
    parser.add_argument("--lang", default=None,
                        help="Filter by lang (en|zh|ms)")
    args = parser.parse_args()

    base = load(args.tag, "base")
    ft = load(args.tag, "finetuned")

    base_ex = {e["idx"]: e for e in base.get("examples", [])}
    ft_ex = {e["idx"]: e for e in ft.get("examples", [])}
    if not base_ex or not ft_ex:
        print("ERROR: eval results missing 'examples'. Re-run evaluate.py.")
        sys.exit(1)

    indices = sorted(set(base_ex) & set(ft_ex))
    if args.lang:
        indices = [i for i in indices if base_ex[i]["lang"] == args.lang]
    if args.limit > 0:
        indices = indices[: args.limit]

    out_path = HERE / f"responses_{args.tag}.md"
    lines: list[str] = []
    lines.append(f"# Model responses — {args.tag}")
    lines.append("")
    lines.append(f"Base BLEU: {base['overall']['bleu']:.2f}  |  "
                 f"FT BLEU: {ft['overall']['bleu']:.2f}  |  "
                 f"Base ROUGE-L: {base['overall']['rouge_l_mean']:.4f}  |  "
                 f"FT ROUGE-L: {ft['overall']['rouge_l_mean']:.4f}")
    lines.append("")

    # Group by language for readability
    by_lang: dict[str, list[int]] = {}
    for i in indices:
        by_lang.setdefault(base_ex[i]["lang"], []).append(i)

    for lang in ("en", "zh", "ms"):
        if lang not in by_lang:
            continue
        lines.append("")
        lines.append(f"## {LANG_NAMES.get(lang, lang.upper())} ({lang}) — {len(by_lang[lang])} examples")
        lines.append("")
        for i in by_lang[lang]:
            b = base_ex[i]
            f = ft_ex[i]
            lines.append(f"### #{i} ({lang})")
            lines.append("")
            lines.append("**Context:**")
            lines.append("```")
            lines.append(b["context"])
            lines.append("```")
            lines.append("")
            lines.append(f"**Reference:** `{b['reference']}`")
            lines.append("")
            lines.append("**Base:**")
            lines.append("```")
            lines.append(b["generated"])
            lines.append("```")
            lines.append("")
            ft_cands = f.get("candidates", [f["generated"]])
            if len(ft_cands) > 1:
                lines.append(f"**Fine-tuned (best of {len(ft_cands)}, all candidates below):**")
                lines.append("```")
                for k, c in enumerate(ft_cands, 1):
                    marker = " ← chosen" if c == f["generated"] else ""
                    lines.append(f"{k}. {c}{marker}")
                lines.append("```")
            else:
                lines.append("**Fine-tuned:**")
                lines.append("```")
                lines.append(f["generated"])
                lines.append("```")
            lines.append("")
            lines.append("---")
            lines.append("")

    out_path.write_text("\n".join(lines), encoding="utf-8")
    print(f"Wrote {out_path} ({len(indices)} examples)")


if __name__ == "__main__":
    main()
