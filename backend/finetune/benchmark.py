"""
Manual benchmark: 5 EN + 5 ZH + 5 MS hardcoded chat contexts.
Runs through base model (no adapter) then fine-tuned model (with adapter)
and prints side-by-side comparison per language.

Usage:
    python finetune/benchmark.py              # base + fine-tuned (sequential)
    python finetune/benchmark.py --base-only  # base model only
    python finetune/benchmark.py --ft-only    # fine-tuned only

Output: finetune/benchmark_results.json
"""

import argparse
import gc
import json
from pathlib import Path

from mlx_lm import generate, load
from mlx_lm.sample_utils import make_sampler

PROJECT_ROOT = Path(__file__).resolve().parent.parent
MODEL_NAME = "Qwen/Qwen3-1.7B"
ADAPTER_PATH = str(PROJECT_ROOT / "model" / "adapters")
RESULTS_PATH = Path(__file__).resolve().parent / "benchmark_results.json"

SYSTEM_PROMPT = (
    "You are a quick reply assistant. Given the conversation context, "
    "suggest 3 short, contextually appropriate replies. Format each reply "
    "on a new line as:\n1. [reply]\n2. [reply]\n3. [reply]\n"
    "Keep each reply under 20 words. Vary the intent across the 3 replies."
)

BENCHMARK_CONTEXTS = [
    # ── English ──────────────────────────────────────────────────────────────
    {
        "id": "en_1", "lang": "en",
        "context": "Hey, are you free this weekend? We're planning a BBQ at my place.",
    },
    {
        "id": "en_2", "lang": "en",
        "context": "Just got promoted at work! Can't believe it after all that effort.",
    },
    {
        "id": "en_3", "lang": "en",
        "context": "My online order still hasn't arrived after 2 weeks. I'm really frustrated.",
    },
    {
        "id": "en_4", "lang": "en",
        "context": "Have you watched the new movie everyone's been talking about this week?",
    },
    {
        "id": "en_5", "lang": "en",
        "context": "Feeling really stressed about my exams next week. Any advice on how to cope?",
    },
    # ── Chinese ───────────────────────────────────────────────────────────────
    {
        "id": "zh_1", "lang": "zh",
        "context": "你今天有空吗？我们想一起去吃火锅。",
    },
    {
        "id": "zh_2", "lang": "zh",
        "context": "刚刚面试完了，感觉还不错，希望能通过！",
    },
    {
        "id": "zh_3", "lang": "zh",
        "context": "最近天气太热了，你有什么消暑的好方法？",
    },
    {
        "id": "zh_4", "lang": "zh",
        "context": "我的快递已经三天没有更新了，不知道怎么办。",
    },
    {
        "id": "zh_5", "lang": "zh",
        "context": "周末有什么好玩的地方推荐吗？好久没出去玩了。",
    },
    # ── Malay ─────────────────────────────────────────────────────────────────
    {
        "id": "ms_1", "lang": "ms",
        "context": "Eh, kau free tak hujung minggu ni? Nak pergi makan ramai-ramai.",
    },
    {
        "id": "ms_2", "lang": "ms",
        "context": "Baru habis interview tadi, rasa okay lah. Doakan aku boleh dapat kerja tu!",
    },
    {
        "id": "ms_3", "lang": "ms",
        "context": "Cuaca panas sangat hari ni, ada cadangan nak buat apa untuk sejukkan badan?",
    },
    {
        "id": "ms_4", "lang": "ms",
        "context": "Order aku dah seminggu tak sampai lagi, dah contact seller pun tak balas.",
    },
    {
        "id": "ms_5", "lang": "ms",
        "context": "Ada movie best nak tengok minggu ni? Boleh rekomen tak, lama dah tak keluar wayang.",
    },
]


# ---------------------------------------------------------------------------
# Core runner
# ---------------------------------------------------------------------------


def run_benchmark(model, tokenizer, label: str) -> list[dict]:
    """Generate replies for all 15 contexts. Returns list of result dicts."""
    results = []
    for item in BENCHMARK_CONTEXTS:
        messages = [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": item["context"]},
        ]
        prompt = tokenizer.apply_chat_template(
            messages, tokenize=False, add_generation_prompt=True, enable_thinking=False
        )
        reply = generate(model, tokenizer, prompt=prompt, max_tokens=150, sampler=make_sampler(temp=0.7))
        results.append({
            "id": item["id"],
            "lang": item["lang"],
            "context": item["context"],
            "model": label,
            "reply": reply.strip(),
        })
    return results


# ---------------------------------------------------------------------------
# Display
# ---------------------------------------------------------------------------


def print_single(results: list[dict], label: str) -> None:
    lang_names = {"en": "ENGLISH", "zh": "CHINESE", "ms": "MALAY"}
    for lang in ["en", "zh", "ms"]:
        print(f"\n{'=' * 70}")
        print(f"  {lang_names[lang]}  [{label}]")
        print("=" * 70)
        for r in results:
            if r["lang"] != lang:
                continue
            print(f"\nContext : {r['context']}")
            print(f"Reply   :\n{r['reply']}")
            print("-" * 70)


def print_comparison(base: list[dict], ft: list[dict]) -> None:
    lang_names = {"en": "ENGLISH", "zh": "CHINESE", "ms": "MALAY"}
    base_map = {r["id"]: r["reply"] for r in base}
    ft_map = {r["id"]: r["reply"] for r in ft}

    for lang in ["en", "zh", "ms"]:
        print(f"\n{'=' * 70}")
        print(f"  {lang_names[lang]}")
        print("=" * 70)
        for item in BENCHMARK_CONTEXTS:
            if item["lang"] != lang:
                continue
            print(f"\nContext:\n  {item['context']}")
            print(f"\n[BASE MODEL]")
            print(base_map.get(item["id"], "(not run)"))
            print(f"\n[FINE-TUNED]")
            print(ft_map.get(item["id"], "(not run)"))
            print("-" * 70)


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------


def main():
    parser = argparse.ArgumentParser(
        description="Manual benchmark: base vs fine-tuned, 5 sentences per language"
    )
    parser.add_argument("--base-only", action="store_true", help="Run base model only")
    parser.add_argument("--ft-only", action="store_true", help="Run fine-tuned only")
    args = parser.parse_args()

    all_results: list[dict] = []
    base_results: list[dict] = []
    ft_results: list[dict] = []

    # ── Base model ────────────────────────────────────────────────────────────
    if not args.ft_only:
        print(f"\nLoading base model: {MODEL_NAME} (no adapter)")
        model, tokenizer = load(MODEL_NAME)
        print("Generating base model replies...\n")
        base_results = run_benchmark(model, tokenizer, label="base")
        all_results.extend(base_results)
        del model, tokenizer
        gc.collect()

    # ── Fine-tuned model ──────────────────────────────────────────────────────
    if not args.base_only:
        if not Path(ADAPTER_PATH).exists():
            print(f"\nERROR: Adapter not found at {ADAPTER_PATH}")
            print("Run 'python finetune/train.py' first.")
            if not base_results:
                return
            print("Showing base model results only.\n")
            print_single(base_results, "base")
        else:
            print(f"\nLoading fine-tuned model with adapter: {ADAPTER_PATH}")
            model, tokenizer = load(MODEL_NAME, adapter_path=ADAPTER_PATH)
            print("Generating fine-tuned replies...\n")
            ft_results = run_benchmark(model, tokenizer, label="finetuned")
            all_results.extend(ft_results)
            del model, tokenizer
            gc.collect()

    # ── Print results ─────────────────────────────────────────────────────────
    if base_results and ft_results:
        print_comparison(base_results, ft_results)
    elif base_results:
        print_single(base_results, "base")
    elif ft_results:
        print_single(ft_results, "finetuned")

    # ── Save ──────────────────────────────────────────────────────────────────
    RESULTS_PATH.parent.mkdir(parents=True, exist_ok=True)
    with open(RESULTS_PATH, "w", encoding="utf-8") as f:
        json.dump(all_results, f, indent=2, ensure_ascii=False)
    print(f"\nBenchmark results saved to {RESULTS_PATH}")


if __name__ == "__main__":
    main()
