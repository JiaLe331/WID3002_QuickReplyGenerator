"""
Download and preprocess 7 conversational datasets from HuggingFace
into unified MLX chat JSONL format for quick-reply fine-tuning.

Each training example contains ONE real reply — the model learns reply
quality/style. At inference, the system prompt asks for 3 varied replies,
leveraging Qwen3's instruction-following capability.

Datasets:
  1. DailyDialog          (EN, multi-turn)
  2. Empathetic Dialogues  (EN, multi-turn)
  3. PersonaChat           (EN, multi-candidate — each candidate = 1 example)
  4. MultiWOZ 2.2          (EN, multi-turn)
  5. Bitext Customer Svc   (EN, single-turn)
  6. LCCC-base             (ZH, multi-turn, sampled)
  7. Malay QA              (MS, single-turn, sampled)

Output: data/train.jsonl, data/valid.jsonl, data/test.jsonl
"""

import json
import os
import random
from pathlib import Path

from datasets import load_dataset
from tqdm import tqdm

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
PROCESSED_DIR = DATA_DIR / "processed"

SYSTEM_PROMPT = (
    "You are a quick reply assistant. Given the conversation context, "
    "suggest 3 short, contextually appropriate replies. Format each reply "
    "on a new line as:\n"
    "1. [reply]\n"
    "2. [reply]\n"
    "3. [reply]\n"
    "Keep each reply under 20 words. Vary the intent across the 3 replies."
)

SEED = 42
random.seed(SEED)

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def make_example(context: str, reply: str, lang: str = "en") -> dict:
    """Build a single MLX chat-format example with one real reply."""
    return {
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": context.strip()},
            {"role": "assistant", "content": reply.strip()},
        ],
        "lang": lang,
    }


def save_jsonl(examples: list[dict], path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        for ex in examples:
            f.write(json.dumps(ex, ensure_ascii=False) + "\n")
    print(f"  Saved {len(examples):,} examples -> {path}")


def context_from_turns(turns: list[str], end_idx: int, window: int = 4) -> str:
    """Build context string from the last `window` turns before end_idx."""
    start = max(0, end_idx - window)
    return "\n".join(turns[start:end_idx])


# ---------------------------------------------------------------------------
# Dataset processors
# ---------------------------------------------------------------------------


def process_daily_dialog() -> list[dict]:
    """1. DailyDialog — multi-turn EN dialogue."""
    print("\n[1/7] Processing DailyDialog...")
    ds = load_dataset("elricwan/dailydialog", split="train")
    examples = []
    for row in tqdm(ds, desc="DailyDialog"):
        dialog = row["conversation"]
        for i in range(1, len(dialog)):
            reply = dialog[i].strip()
            if len(reply) < 3:
                continue
            context = context_from_turns(dialog, i)
            if not context.strip():
                continue
            examples.append(make_example(context, reply))
    return examples


def process_empathetic_dialogues() -> list[dict]:
    """2. Empathetic Dialogues — group by conv_id, multi-turn EN."""
    print("\n[2/7] Processing Empathetic Dialogues...")
    ds = load_dataset("facebook/empathetic_dialogues", split="train", trust_remote_code=True)

    convos: dict[str, list[str]] = {}
    for row in tqdm(ds, desc="EmpatheticDialogues (grouping)"):
        cid = row["conv_id"]
        utt = row["utterance"].replace("_comma_", ",").strip()
        if cid not in convos:
            convos[cid] = []
        convos[cid].append(utt)

    examples = []
    for turns in tqdm(convos.values(), desc="EmpatheticDialogues (examples)"):
        for i in range(1, len(turns)):
            reply = turns[i].strip()
            if len(reply) < 3:
                continue
            context = context_from_turns(turns, i)
            if not context.strip():
                continue
            examples.append(make_example(context, reply))
    return examples


def process_personachat() -> list[dict]:
    """3. PersonaChat — each candidate reply becomes its own training example."""
    print("\n[3/7] Processing PersonaChat...")
    ds = load_dataset("AlekseyKorshuk/persona-chat", split="train")
    examples = []
    for row in tqdm(ds, desc="PersonaChat"):
        for utterance in row["utterances"]:
            history = utterance["history"]
            candidates = utterance["candidates"]
            if not history or not candidates:
                continue
            context = "\n".join(history[-4:])
            if not context.strip():
                continue
            for candidate in candidates:
                candidate = candidate.strip()
                if len(candidate) >= 3:
                    examples.append(make_example(context, candidate))

    # Cap to prevent dominating the dataset
    if len(examples) > 100_000:
        random.shuffle(examples)
        examples = examples[:100_000]
    return examples


def process_multiwoz() -> list[dict]:
    """4. MultiWOZ 2.2 — task-oriented dialogue, multi-turn EN."""
    print("\n[4/7] Processing MultiWOZ 2.2...")
    ds = load_dataset("pfb30/multi_woz_v22", split="train", trust_remote_code=True)
    examples = []
    for row in tqdm(ds, desc="MultiWOZ"):
        turns_data = row["turns"]
        speakers = turns_data["speaker"]
        utterances = turns_data["utterance"]

        all_turns = []
        for spk, utt in zip(speakers, utterances):
            label = "User" if spk == 0 else "System"
            all_turns.append(f"{label}: {utt.strip()}")

        for i in range(1, len(all_turns)):
            reply = utterances[i].strip()
            if len(reply) < 3:
                continue
            context = context_from_turns(all_turns, i)
            if not context.strip():
                continue
            examples.append(make_example(context, reply))
    return examples


def process_bitext() -> list[dict]:
    """5. Bitext Customer Support — single-turn EN pairs."""
    print("\n[5/7] Processing Bitext Customer Support...")
    ds = load_dataset(
        "Bitext/Bitext-customer-support-llm-chatbot-training-dataset", split="train"
    )
    examples = []
    for row in tqdm(ds, desc="Bitext"):
        instruction = row["instruction"].strip()
        response = row["response"].strip()
        if len(instruction) < 3 or len(response) < 3:
            continue
        examples.append(make_example(instruction, response))
    return examples


def process_lccc() -> list[dict]:
    """6. LCCC-base — Chinese multi-turn dialogue, sampled."""
    print("\n[6/7] Processing LCCC (Chinese)...")
    ds = load_dataset("silver/lccc", "base", split="train", trust_remote_code=True)

    indices = list(range(len(ds)))
    if len(indices) > 50_000:
        random.shuffle(indices)
        indices = indices[:50_000]

    examples = []
    for idx in tqdm(indices, desc="LCCC"):
        row = ds[idx]
        dialog = ["".join(utt.split()) for utt in row["dialog"]]
        for i in range(1, len(dialog)):
            reply = dialog[i].strip()
            if len(reply) < 3:
                continue
            context = context_from_turns(dialog, i)
            if not context.strip():
                continue
            examples.append(make_example(context, reply, lang="zh"))
    return examples


def process_malay_qa() -> list[dict]:
    """7. Malay QA — mesolitica/Malaysian-SFT force_malay split."""
    print("\n[7/7] Processing Malay QA...")
    try:
        ds = load_dataset("mesolitica/Malaysian-SFT", split="force_malay")
        print(f"  Loaded mesolitica/Malaysian-SFT (force_malay), {len(ds):,} rows")
    except Exception as e:
        print(f"  ERROR: {e}\n  Skipping Malay QA dataset.")
        return []

    indices = list(range(len(ds)))
    if len(indices) > 15_000:
        random.shuffle(indices)
        indices = indices[:15_000]

    examples = []
    for idx in tqdm(indices, desc="MalayQA"):
        row = ds[idx]
        inp = str(row["input"]).strip()
        out = str(row["output"]).strip()
        if len(inp) < 3 or len(out) < 3:
            continue
        examples.append(make_example(inp, out, lang="ms"))
    return examples


# ---------------------------------------------------------------------------
# Main pipeline
# ---------------------------------------------------------------------------

PROCESSORS = {
    "daily_dialog": process_daily_dialog,
    "empathetic_dialogues": process_empathetic_dialogues,
    "personachat": process_personachat,
    "multiwoz": process_multiwoz,
    "bitext_customer_support": process_bitext,
    "lccc_chinese": process_lccc,
    "malay_qa": process_malay_qa,
}


def combine_and_split() -> None:
    print("\n" + "=" * 60)
    print("Combining and splitting...")
    all_examples = []
    for jsonl_path in sorted(PROCESSED_DIR.glob("*.jsonl")):
        with open(jsonl_path, "r", encoding="utf-8") as f:
            lines = [json.loads(l) for l in f if l.strip()]
        print(f"  Loaded {len(lines):>8,} <- {jsonl_path.name}")
        all_examples.extend(lines)

    random.seed(SEED)
    random.shuffle(all_examples)

    n = len(all_examples)
    n_train = int(n * 0.90)
    n_valid = int(n * 0.05)

    save_jsonl(all_examples[:n_train], DATA_DIR / "train.jsonl")
    save_jsonl(all_examples[n_train : n_train + n_valid], DATA_DIR / "valid.jsonl")
    save_jsonl(all_examples[n_train + n_valid :], DATA_DIR / "test.jsonl")

    print(f"\n  {'TOTAL':30s} {n:>8,}")
    print(f"  {'train':30s} {n_train:>8,}")
    print(f"  {'valid':30s} {n_valid:>8,}")
    print(f"  {'test':30s} {n - n_train - n_valid:>8,}")
    print("=" * 60)
    print("Done!")


def main():
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--only", nargs="+", metavar="DATASET",
        help=f"Re-run specific datasets only. Choices: {list(PROCESSORS)}"
    )
    parser.add_argument(
        "--combine-only", action="store_true",
        help="Skip all processors — just re-merge existing processed/*.jsonl into splits"
    )
    args = parser.parse_args()

    print("=" * 60)
    print("Quick Reply Generator — Data Preparation Pipeline")
    print("=" * 60)

    PROCESSED_DIR.mkdir(parents=True, exist_ok=True)

    if not args.combine_only:
        to_run = args.only if args.only else list(PROCESSORS)
        for name in to_run:
            if name not in PROCESSORS:
                print(f"  Unknown dataset: {name}. Choices: {list(PROCESSORS)}")
                continue
            try:
                examples = PROCESSORS[name]()
            except Exception as e:
                print(f"  ERROR processing {name}: {e}")
                examples = []
            save_jsonl(examples, PROCESSED_DIR / f"{name}.jsonl")

    combine_and_split()


if __name__ == "__main__":
    main()
