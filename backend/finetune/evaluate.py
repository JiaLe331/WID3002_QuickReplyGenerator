"""
Evaluation pipeline for fine-tuned Qwen quick-reply model.

Computes BLEU and ROUGE-L metrics on test data — overall and broken down
by language (en / zh / ms). Uses language-appropriate tokenizers:
  - EN/MS: standard 13a word tokenizer
  - ZH:    sacrebleu 'zh' character tokenizer; ROUGE at character level

Usage:
    python finetune/evaluate.py                          # Evaluate with adapter
    python finetune/evaluate.py --no-adapter             # Evaluate base model
    python finetune/evaluate.py --samples 10             # Show 10 sample comparisons
    python finetune/evaluate.py --max-eval 100           # Limit to 100 test examples
    python finetune/evaluate.py --data data/holdout_realistic.jsonl  # Custom dataset
"""

import argparse
import json
import random
import statistics
import sys
from collections import defaultdict
from pathlib import Path

from mlx_lm import generate, load
from mlx_lm.sample_utils import make_sampler
from rouge_score import rouge_scorer
from sacrebleu.metrics import BLEU
from tqdm import tqdm

# ---------------------------------------------------------------------------
# Paths
# ---------------------------------------------------------------------------

PROJECT_ROOT = Path(__file__).resolve().parent.parent
TEST_DATA_PATH = PROJECT_ROOT / "data" / "test.jsonl"
RESULTS_PATH_BASE = Path(__file__).resolve().parent / "eval_results_base.json"
RESULTS_PATH_FT = Path(__file__).resolve().parent / "eval_results_finetuned.json"

MODEL_NAME = "Qwen/Qwen3-4B"
ADAPTER_PATH = str(PROJECT_ROOT / "model" / "adapters")


# ---------------------------------------------------------------------------
# Data loading
# ---------------------------------------------------------------------------


def load_test_data(path: Path, max_eval: int) -> list[dict]:
    """Load test examples from JSONL. Each line has a 'messages' array."""
    examples = []
    with open(path, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            examples.append(json.loads(line))
            if len(examples) >= max_eval:
                break
    return examples


# ---------------------------------------------------------------------------
# Generation
# ---------------------------------------------------------------------------


def generate_reply(
    model,
    tokenizer,
    messages: list[dict],
    max_tokens: int = 150,
    temp: float = 0.7,
    top_p: float = 0.9,
) -> str:
    prompt_messages = messages[:2]  # system + user only
    prompt = tokenizer.apply_chat_template(
        prompt_messages, tokenize=False, add_generation_prompt=True, enable_thinking=False
    )
    response = generate(
        model, tokenizer, prompt=prompt, max_tokens=max_tokens,
        sampler=make_sampler(temp=temp, top_p=top_p),
    )
    return response.strip()


def generate_replies_n(
    model,
    tokenizer,
    messages: list[dict],
    n: int = 3,
    max_tokens: int = 150,
    temps: tuple[float, ...] = (0.4, 0.6, 0.8),
    top_p: float = 0.9,
) -> list[str]:
    """Generate N replies with varied sampling temps for diversity.

    top_p=0.9 truncates low-probability tail tokens to suppress off-topic noise
    at higher temps — important for a small 1.7B model with narrow training data.
    """
    out: list[str] = []
    for i in range(n):
        t = temps[i % len(temps)]
        out.append(generate_reply(
            model, tokenizer, messages, max_tokens=max_tokens, temp=t, top_p=top_p,
        ))
    return out


# ---------------------------------------------------------------------------
# Metrics
# ---------------------------------------------------------------------------


def _char_tokenize(text: str) -> str:
    """Space-separate every character — needed for Chinese ROUGE."""
    return " ".join(text)


def compute_metrics(
    predictions: list[str],
    references: list[str],
    lang: str = "en",
) -> dict:
    """Compute BLEU and ROUGE-L. lang='zh' uses character-level tokenizers."""
    if not predictions:
        return {"bleu": 0.0, "bleu_details": "", "rouge_l_mean": 0.0, "num_examples": 0}

    # BLEU — character tokenizer for Chinese
    tokenize = "zh" if lang == "zh" else "13a"
    bleu = BLEU(tokenize=tokenize)
    bleu_result = bleu.corpus_score(predictions, [references])

    # ROUGE-L — character-level for Chinese, no stemmer for non-EN
    use_stemmer = lang == "en"
    scorer = rouge_scorer.RougeScorer(["rougeL"], use_stemmer=use_stemmer)
    rouge_scores = []
    for ref, pred in zip(references, predictions):
        if lang == "zh":
            ref = _char_tokenize(ref)
            pred = _char_tokenize(pred)
        score = scorer.score(ref, pred)
        rouge_scores.append(score["rougeL"].fmeasure)

    rouge_l_mean = statistics.mean(rouge_scores) if rouge_scores else 0.0

    return {
        "bleu": bleu_result.score,
        "bleu_details": str(bleu_result),
        "rouge_l_mean": rouge_l_mean,
        "num_examples": len(predictions),
    }


def compute_metrics_by_lang(
    examples: list[dict],
    predictions: list[str],
    references: list[str],
) -> dict[str, dict]:
    """Compute metrics grouped by lang field. Falls back to 'en' if field absent."""
    groups: dict[str, tuple[list, list]] = defaultdict(lambda: ([], []))

    for ex, pred, ref in zip(examples, predictions, references):
        lang = ex.get("lang", "en")
        groups[lang][0].append(pred)
        groups[lang][1].append(ref)

    return {
        lang: compute_metrics(preds, refs, lang=lang)
        for lang, (preds, refs) in groups.items()
    }


# ---------------------------------------------------------------------------
# Manual inspection
# ---------------------------------------------------------------------------


def print_samples(
    examples: list[dict],
    predictions: list[str],
    n_samples: int,
) -> None:
    if n_samples <= 0:
        return

    indices = list(range(len(examples)))
    if n_samples < len(indices):
        random.seed(42)
        indices = random.sample(indices, n_samples)

    print("\n" + "=" * 70)
    print("MANUAL INSPECTION SAMPLES")
    print("=" * 70)

    for rank, idx in enumerate(indices, 1):
        msg = examples[idx]["messages"]
        lang = examples[idx].get("lang", "?")
        context = msg[1]["content"]
        reference = msg[2]["content"]
        generated = predictions[idx]

        print(f"\n--- Sample {rank}/{n_samples} (idx={idx}, lang={lang}) ---")
        print(f"CONTEXT:\n{context}")
        print(f"\nREFERENCE:\n{reference}")
        print(f"\nGENERATED:\n{generated}")
        print("-" * 70)


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------


def main():
    parser = argparse.ArgumentParser(
        description="Evaluate fine-tuned Qwen quick-reply model"
    )
    parser.add_argument(
        "--samples",
        type=int,
        default=0,
        help="Number of manual inspection examples to print (default: 0)",
    )
    parser.add_argument(
        "--max-eval",
        type=int,
        default=500,
        help="Max examples for automated metrics (default: 500)",
    )
    parser.add_argument(
        "--no-adapter",
        action="store_true",
        help="Evaluate base model without LoRA adapter",
    )
    parser.add_argument(
        "--adapter",
        type=str,
        default=None,
        help="Path to adapter dir (default: model/adapters). Use a clone with different scale to experiment.",
    )
    parser.add_argument(
        "--data",
        type=str,
        default=None,
        help="Path to eval JSONL (default: data/test.jsonl). Use data/holdout_realistic.jsonl for hand-crafted holdout.",
    )
    parser.add_argument(
        "--n-replies",
        type=int,
        default=1,
        help="Generate N replies per context (default: 1). When >1, BLEU/ROUGE use best-of-N vs gold.",
    )
    args = parser.parse_args()

    data_path = Path(args.data).resolve() if args.data else TEST_DATA_PATH
    if not data_path.is_absolute():
        data_path = (PROJECT_ROOT / args.data).resolve()

    if not data_path.exists():
        print(f"ERROR: Eval data not found at {data_path}")
        if data_path == TEST_DATA_PATH:
            print("Run 'python finetune/prepare_data.py' first.")
        sys.exit(1)

    chosen_adapter = args.adapter or ADAPTER_PATH
    if not args.no_adapter and not Path(chosen_adapter).exists():
        print(f"ERROR: Adapter not found at {chosen_adapter}")
        print("Run 'python finetune/train.py' first, or pass --no-adapter for base model.")
        sys.exit(1)

    adapter_path = None if args.no_adapter else chosen_adapter
    mode_label = "base model (no adapter)" if args.no_adapter else f"adapter: {chosen_adapter}"
    print(f"Loading model: {MODEL_NAME}")
    print(f"Mode: {mode_label}")

    load_kwargs: dict = {"path_or_hf_repo": MODEL_NAME}
    if adapter_path is not None:
        load_kwargs["adapter_path"] = adapter_path
    model, tokenizer = load(**load_kwargs)
    print("Model loaded.\n")

    examples = load_test_data(data_path, args.max_eval)
    print(f"Loaded {len(examples)} test examples from {data_path} (max-eval={args.max_eval}).\n")

    if not examples:
        print("No test examples found. Exiting.")
        sys.exit(1)

    predictions: list[str] = []
    all_candidates: list[list[str]] = []  # raw N candidates per example
    references: list[str] = []

    print(f"Generating replies (n={args.n_replies} per context)...")
    for ex in tqdm(examples, desc="Evaluating"):
        messages = ex["messages"]
        reference = messages[2]["content"]
        if args.n_replies > 1:
            cands = generate_replies_n(model, tokenizer, messages, n=args.n_replies)
            # Best-of-N: pick candidate with highest char overlap with reference
            # (cheap proxy for ROUGE — proper rescoring uses scorer below)
            scorer_tmp = rouge_scorer.RougeScorer(["rougeL"], use_stemmer=False)
            best_c = max(
                cands,
                key=lambda c: scorer_tmp.score(reference, c)["rougeL"].fmeasure,
            )
            predictions.append(best_c)
            all_candidates.append(cands)
        else:
            generated = generate_reply(model, tokenizer, messages)
            predictions.append(generated)
            all_candidates.append([generated])
        references.append(reference)

    # Overall metrics (treat all as EN for the combined score)
    print("\nComputing metrics...")
    overall = compute_metrics(predictions, references, lang="en")
    by_lang = compute_metrics_by_lang(examples, predictions, references)

    lang_names = {"en": "English", "zh": "Chinese", "ms": "Malay"}

    print("\n" + "=" * 70)
    print("EVALUATION RESULTS — OVERALL")
    print("=" * 70)
    print(f"  Examples evaluated : {overall['num_examples']}")
    print(f"  BLEU               : {overall['bleu']:.2f}")
    print(f"  ROUGE-L (mean F1)  : {overall['rouge_l_mean']:.4f}")
    print(f"  Adapter            : {'none (base)' if args.no_adapter else ADAPTER_PATH}")

    for lang, metrics in sorted(by_lang.items()):
        label = lang_names.get(lang, lang.upper())
        print(f"\n{'─' * 70}")
        print(f"  {label} ({lang}) — {metrics['num_examples']} examples")
        print(f"  BLEU               : {metrics['bleu']:.2f}")
        print(f"  BLEU details       : {metrics['bleu_details']}")
        print(f"  ROUGE-L (mean F1)  : {metrics['rouge_l_mean']:.4f}")
    print("=" * 70)

    print_samples(examples, predictions, args.samples)

    per_example = [
        {
            "idx": i,
            "lang": ex.get("lang", "en"),
            "context": ex["messages"][1]["content"],
            "reference": ex["messages"][2]["content"],
            "generated": predictions[i],
            "candidates": all_candidates[i],
        }
        for i, ex in enumerate(examples)
    ]

    results = {
        "model": MODEL_NAME,
        "adapter": None if args.no_adapter else ADAPTER_PATH,
        "max_eval": args.max_eval,
        "overall": overall,
        "by_language": by_lang,
        "examples": per_example,
    }
    dataset_tag = data_path.stem  # e.g. "test" or "holdout_realistic"
    if args.no_adapter:
        suffix = "base"
    elif args.adapter:
        suffix = f"finetuned_{Path(args.adapter).name}"
    else:
        suffix = "finetuned"
    results_path = Path(__file__).resolve().parent / f"eval_results_{dataset_tag}_{suffix}.json"
    results_path.parent.mkdir(parents=True, exist_ok=True)
    with open(results_path, "w", encoding="utf-8") as f:
        json.dump(results, f, indent=2, ensure_ascii=False)
    print(f"\nResults saved to {results_path}")


if __name__ == "__main__":
    main()
