"""
Evaluation pipeline for fine-tuned Qwen quick-reply model.

Computes BLEU and ROUGE-L metrics on test data and optionally
prints sample comparisons for manual inspection.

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
from pathlib import Path

from mlx_lm import generate, load
from rouge_score import rouge_scorer
from sacrebleu.metrics import BLEU
from tqdm import tqdm

# ---------------------------------------------------------------------------
# Paths
# ---------------------------------------------------------------------------

PROJECT_ROOT = Path(__file__).resolve().parent.parent
TEST_DATA_PATH = PROJECT_ROOT / "data" / "test.jsonl"
RESULTS_PATH = Path(__file__).resolve().parent / "eval_results.json"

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
    """Generate a reply given the system + user messages."""
    # Build prompt from system and user messages only (exclude assistant reference)
    prompt_messages = messages[:2]  # system + user
    prompt = tokenizer.apply_chat_template(
        prompt_messages, tokenize=False, add_generation_prompt=True
    )
    response = generate(model, tokenizer, prompt=prompt, max_tokens=max_tokens, temp=temp)
    return response.strip()


# ---------------------------------------------------------------------------
# Metrics
# ---------------------------------------------------------------------------


def compute_metrics(
    predictions: list[str], references: list[str]
) -> dict:
    """Compute BLEU and ROUGE-L scores."""
    # BLEU (corpus-level)
    bleu = BLEU()
    bleu_result = bleu.corpus_score(predictions, [references])

    # ROUGE-L (average over examples)
    scorer = rouge_scorer.RougeScorer(["rougeL"], use_stemmer=True)
    rouge_scores = []
    for ref, pred in zip(references, predictions):
        score = scorer.score(ref, pred)
        rouge_scores.append(score["rougeL"].fmeasure)

    rouge_l_mean = statistics.mean(rouge_scores) if rouge_scores else 0.0

    return {
        "bleu": bleu_result.score,
        "bleu_details": str(bleu_result),
        "rouge_l_mean": rouge_l_mean,
        "num_examples": len(predictions),
    }


# ---------------------------------------------------------------------------
# Manual inspection
# ---------------------------------------------------------------------------


def print_samples(
    examples: list[dict],
    predictions: list[str],
    n_samples: int,
) -> None:
    """Print N sample comparisons for manual inspection."""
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
        context = msg[1]["content"]   # user message
        reference = msg[2]["content"] # assistant reference
        generated = predictions[idx]

        print(f"\n--- Sample {rank}/{n_samples} (idx={idx}) ---")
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
    args = parser.parse_args()

    # --- Validate test data ---
    if not TEST_DATA_PATH.exists():
        print(f"ERROR: Test data not found at {TEST_DATA_PATH}")
        print("Run 'python finetune/prepare_data.py' first to generate test data.")
        sys.exit(1)

    # --- Load model ---
    adapter_path = None if args.no_adapter else ADAPTER_PATH
    mode_label = "base model (no adapter)" if args.no_adapter else f"adapter: {ADAPTER_PATH}"
    print(f"Loading model: {MODEL_NAME}")
    print(f"Mode: {mode_label}")

    load_kwargs = {"path_or_hf_repo": MODEL_NAME}
    if adapter_path is not None:
        load_kwargs["adapter_path"] = adapter_path
    model, tokenizer = load(**load_kwargs)
    print("Model loaded.\n")

    # --- Load test data ---
    examples = load_test_data(TEST_DATA_PATH, args.max_eval)
    print(f"Loaded {len(examples)} test examples (max-eval={args.max_eval}).\n")

    if not examples:
        print("No test examples found. Exiting.")
        sys.exit(1)

    # --- Generate predictions ---
    predictions = []
    references = []

    print("Generating replies...")
    for ex in tqdm(examples, desc="Evaluating"):
        messages = ex["messages"]
        reference = messages[2]["content"]  # assistant reference
        generated = generate_reply(model, tokenizer, messages)
        predictions.append(generated)
        references.append(reference)

    # --- Compute metrics ---
    print("\nComputing metrics...")
    metrics = compute_metrics(predictions, references)

    print("\n" + "=" * 70)
    print("EVALUATION RESULTS")
    print("=" * 70)
    print(f"  Examples evaluated : {metrics['num_examples']}")
    print(f"  BLEU               : {metrics['bleu']:.2f}")
    print(f"  BLEU details       : {metrics['bleu_details']}")
    print(f"  ROUGE-L (mean F1)  : {metrics['rouge_l_mean']:.4f}")
    print(f"  Adapter            : {'none (base)' if args.no_adapter else ADAPTER_PATH}")
    print("=" * 70)

    # --- Manual inspection ---
    print_samples(examples, predictions, args.samples)

    # --- Save results ---
    results = {
        "model": MODEL_NAME,
        "adapter": None if args.no_adapter else ADAPTER_PATH,
        "max_eval": args.max_eval,
        "num_examples": metrics["num_examples"],
        "bleu": metrics["bleu"],
        "bleu_details": metrics["bleu_details"],
        "rouge_l_mean": metrics["rouge_l_mean"],
    }
    RESULTS_PATH.parent.mkdir(parents=True, exist_ok=True)
    with open(RESULTS_PATH, "w", encoding="utf-8") as f:
        json.dump(results, f, indent=2, ensure_ascii=False)
    print(f"\nResults saved to {RESULTS_PATH}")


if __name__ == "__main__":
    main()
