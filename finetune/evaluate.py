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

MODEL_NAME = "Qwen/Qwen3-2B"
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


def load_test_data_balanced(path: Path, max_eval: int) -> list[dict]:
    """Read all test data, stratified-sample equally per language up to max_eval total."""
    by_lang: dict[str, list[dict]] = defaultdict(list)
    with open(path, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            ex = json.loads(line)
            lang = ex.get("lang", "en")
            by_lang[lang].append(ex)

    langs = sorted(by_lang.keys())
    quota = max_eval // len(langs)
    remainder = max_eval - quota * len(langs)

    result = []
    random.seed(42)
    for i, lang in enumerate(langs):
        pool = by_lang[lang]
        random.shuffle(pool)
        n = quota + (1 if i < remainder else 0)
        result.extend(pool[:n])
        print(f"  [{lang}] available={len(pool):,}  sampled={min(n, len(pool))}")

    random.shuffle(result)
    return result


# ---------------------------------------------------------------------------
# Generation
# ---------------------------------------------------------------------------


def generate_reply(
    model,
    tokenizer,
    messages: list[dict],
    max_tokens: int = 150,
    temp: float = 0.7,
) -> str:
    prompt_messages = messages[:2]  # system + user only
    prompt = tokenizer.apply_chat_template(
        prompt_messages, tokenize=False, add_generation_prompt=True, enable_thinking=False
    )
    response = generate(model, tokenizer, prompt=prompt, max_tokens=max_tokens, sampler=make_sampler(temp=temp))
    return response.strip()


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
        "--balanced",
        action="store_true",
        help="Stratified-sample equally per language (en/zh/ms) up to --max-eval total",
    )
    args = parser.parse_args()

    if not TEST_DATA_PATH.exists():
        print(f"ERROR: Test data not found at {TEST_DATA_PATH}")
        print("Run 'python finetune/prepare_data.py' first.")
        sys.exit(1)

    if not args.no_adapter and not Path(ADAPTER_PATH).exists():
        print(f"ERROR: Adapter not found at {ADAPTER_PATH}")
        print("Run 'python finetune/train.py' first, or pass --no-adapter for base model.")
        sys.exit(1)

    adapter_path = None if args.no_adapter else ADAPTER_PATH
    mode_label = "base model (no adapter)" if args.no_adapter else f"adapter: {ADAPTER_PATH}"
    print(f"Loading model: {MODEL_NAME}")
    print(f"Mode: {mode_label}")

    load_kwargs: dict = {"path_or_hf_repo": MODEL_NAME}
    if adapter_path is not None:
        load_kwargs["adapter_path"] = adapter_path
    model, tokenizer = load(**load_kwargs)
    print("Model loaded.\n")

    if args.balanced:
        print("Balanced sampling — equal quota per language:")
        examples = load_test_data_balanced(TEST_DATA_PATH, args.max_eval)
    else:
        examples = load_test_data(TEST_DATA_PATH, args.max_eval)
    print(f"Loaded {len(examples)} test examples (max-eval={args.max_eval}).\n")

    if not examples:
        print("No test examples found. Exiting.")
        sys.exit(1)

    predictions: list[str] = []
    references: list[str] = []

    print("Generating replies...")
    for ex in tqdm(examples, desc="Evaluating"):
        messages = ex["messages"]
        reference = messages[2]["content"]
        generated = generate_reply(model, tokenizer, messages)
        predictions.append(generated)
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

    results = {
        "model": MODEL_NAME,
        "adapter": None if args.no_adapter else ADAPTER_PATH,
        "max_eval": args.max_eval,
        "overall": overall,
        "by_language": by_lang,
    }
    results_path = RESULTS_PATH_BASE if args.no_adapter else RESULTS_PATH_FT
    results_path.parent.mkdir(parents=True, exist_ok=True)
    with open(results_path, "w", encoding="utf-8") as f:
        json.dump(results, f, indent=2, ensure_ascii=False)
    print(f"\nResults saved to {results_path}")


if __name__ == "__main__":
    main()
