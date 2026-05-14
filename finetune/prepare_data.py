"""
Download and preprocess 7 conversational datasets from HuggingFace
into unified MLX chat JSONL format for quick-reply fine-tuning.

Datasets:
  1. DailyDialog          (EN, multi-turn)
  2. Empathetic Dialogues  (EN, multi-turn)
  3. PersonaChat           (EN, multi-candidate)
  4. MultiWOZ 2.2          (EN, multi-turn)
  5. Bitext Customer Svc   (EN, single-turn)
  6. LCCC-base             (ZH, multi-turn, sampled)
  7. Malay QA              (MS, single-turn, sampled)

Output: data/train.jsonl, data/valid.jsonl, data/test.jsonl
"""

import json
import os
import random
import textwrap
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

GENERIC_FOLLOWUPS = [
    "Can you tell me more?",
    "I see, thanks for sharing.",
    "Got it, let me think about that.",
    "Interesting, what else?",
    "Thanks for letting me know!",
    "Sounds good to me.",
    "I appreciate that.",
    "Okay, I understand.",
    "That makes sense.",
    "Sure, no problem!",
    "I'll keep that in mind.",
    "Good to know, thanks!",
    "Noted, anything else?",
    "Fair enough!",
    "Right, I see your point.",
    "Let me get back to you on that.",
    "That's helpful, thank you.",
    "Absolutely, I agree.",
    "I'll look into it.",
    "Great, thanks for the update.",
]

SEED = 42
random.seed(SEED)

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def make_example(context: str, reply1: str, reply2: str, reply3: str) -> dict:
    """Build a single MLX chat-format example."""
    assistant_content = f"1. {reply1}\n2. {reply2}\n3. {reply3}"
    return {
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": context.strip()},
            {"role": "assistant", "content": assistant_content},
        ]
    }


def shorten(text: str) -> str:
    """Return a shortened version: first sentence or first 15 words."""
    # Try splitting by sentence-ending punctuation
    for sep in [".", "!", "?"]:
        idx = text.find(sep)
        if 0 < idx < len(text) - 1:
            candidate = text[: idx + 1].strip()
            if len(candidate.split()) >= 3:
                return candidate
    # Fallback: first 15 words
    words = text.split()
    if len(words) > 15:
        return " ".join(words[:15]) + "..."
    return text


def random_followup() -> str:
    return random.choice(GENERIC_FOLLOWUPS)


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
    ds = load_dataset("li2017dailydialog/daily_dialog", split="train")
    examples = []
    for row in tqdm(ds, desc="DailyDialog"):
        dialog = row["dialog"]
        for i in range(1, len(dialog)):
            reply = dialog[i].strip()
            if len(reply) < 3:
                continue
            context = context_from_turns(dialog, i)
            if not context.strip():
                continue
            examples.append(
                make_example(context, reply, shorten(reply), random_followup())
            )
    return examples


def process_empathetic_dialogues() -> list[dict]:
    """2. Empathetic Dialogues — group by conv_id, multi-turn EN."""
    print("\n[2/7] Processing Empathetic Dialogues...")
    ds = load_dataset("facebook/empathetic_dialogues", split="train")

    # Group utterances by conversation
    convos: dict[str, list[str]] = {}
    for row in tqdm(ds, desc="EmpatheticDialogues (grouping)"):
        cid = row["conv_id"]
        utt = row["utterance"].replace("_comma_", ",").strip()
        if cid not in convos:
            convos[cid] = []
        convos[cid].append(utt)

    examples = []
    for cid, turns in tqdm(convos.items(), desc="EmpatheticDialogues (examples)"):
        for i in range(1, len(turns)):
            reply = turns[i].strip()
            if len(reply) < 3:
                continue
            context = context_from_turns(turns, i)
            if not context.strip():
                continue
            examples.append(
                make_example(context, reply, shorten(reply), random_followup())
            )
    return examples


def process_personachat() -> list[dict]:
    """3. PersonaChat — uses multiple candidates for the 3 replies."""
    print("\n[3/7] Processing PersonaChat...")
    ds = load_dataset("bavard/personachat_truecased", split="train")
    examples = []
    for row in tqdm(ds, desc="PersonaChat"):
        history = row["history"]
        candidates = row["candidates"]
        if not history or not candidates:
            continue

        context = "\n".join(history[-4:])
        if not context.strip():
            continue

        # True reply is the last candidate
        true_reply = candidates[-1].strip()
        if len(true_reply) < 3:
            continue

        # Pick 2 more from the other candidates (or use fallbacks)
        other_candidates = [c.strip() for c in candidates[:-1] if len(c.strip()) >= 3]
        if len(other_candidates) >= 2:
            picked = random.sample(other_candidates, 2)
            reply2, reply3 = picked[0], picked[1]
        elif len(other_candidates) == 1:
            reply2 = other_candidates[0]
            reply3 = random_followup()
        else:
            reply2 = shorten(true_reply)
            reply3 = random_followup()

        examples.append(make_example(context, true_reply, reply2, reply3))
    return examples


def process_multiwoz() -> list[dict]:
    """4. MultiWOZ 2.2 — task-oriented dialogue, multi-turn EN."""
    print("\n[4/7] Processing MultiWOZ 2.2...")
    ds = load_dataset("pfb30/multi_woz_v22", split="train")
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
            reply_text = utterances[i].strip()
            if len(reply_text) < 3:
                continue
            context = context_from_turns(all_turns, i)
            if not context.strip():
                continue
            examples.append(
                make_example(context, reply_text, shorten(reply_text), random_followup())
            )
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
        examples.append(
            make_example(instruction, response, shorten(response), random_followup())
        )
    return examples


def process_lccc() -> list[dict]:
    """6. LCCC-base — Chinese multi-turn dialogue, sampled."""
    print("\n[6/7] Processing LCCC (Chinese)...")
    ds = load_dataset("silver/lccc", "base", split="train")

    # Sample max 50,000 dialogues
    indices = list(range(len(ds)))
    if len(indices) > 50_000:
        random.shuffle(indices)
        indices = indices[:50_000]

    examples = []
    for idx in tqdm(indices, desc="LCCC"):
        row = ds[idx]
        dialog = row["dialog"]
        # LCCC dialogs may be character-tokenized with spaces — rejoin
        dialog = ["".join(utt.split()) for utt in dialog]

        for i in range(1, len(dialog)):
            reply = dialog[i].strip()
            if len(reply) < 3:
                continue
            context = context_from_turns(dialog, i)
            if not context.strip():
                continue
            examples.append(
                make_example(context, reply, shorten(reply), random_followup())
            )
    return examples


def process_malay_qa() -> list[dict]:
    """7. Malay QA — try mesolitica datasets with common column patterns."""
    print("\n[7/7] Processing Malay QA...")

    ds = None
    input_col = None
    output_col = None

    # Try primary dataset first
    try:
        ds = load_dataset("mesolitica/mixtral-malaysian-general-qa", split="train")
        print("  Loaded mesolitica/mixtral-malaysian-general-qa")
    except Exception as e:
        print(f"  Primary dataset failed: {e}")
        try:
            ds = load_dataset("mesolitica/malay-dataset", split="train")
            print("  Loaded mesolitica/malay-dataset (fallback)")
        except Exception as e2:
            print(f"  Fallback dataset also failed: {e2}")
            print("  Skipping Malay QA dataset.")
            return []

    # Detect column pattern
    cols = ds.column_names
    print(f"  Available columns: {cols}")

    col_pairs = [
        ("instruction", "output"),
        ("question", "answer"),
        ("input", "output"),
        ("instruction", "response"),
        ("prompt", "response"),
        ("prompt", "completion"),
    ]
    for in_c, out_c in col_pairs:
        if in_c in cols and out_c in cols:
            input_col, output_col = in_c, out_c
            break

    if input_col is None:
        # Last resort: take first two text-like columns
        text_cols = [c for c in cols if c not in ("id", "idx", "index")]
        if len(text_cols) >= 2:
            input_col, output_col = text_cols[0], text_cols[1]
        else:
            print(f"  Could not determine column mapping from {cols}. Skipping.")
            return []

    print(f"  Using columns: {input_col} -> {output_col}")

    # Sample max 15,000
    indices = list(range(len(ds)))
    if len(indices) > 15_000:
        random.shuffle(indices)
        indices = indices[:15_000]

    examples = []
    for idx in tqdm(indices, desc="MalayQA"):
        row = ds[idx]
        inp = str(row[input_col]).strip()
        out = str(row[output_col]).strip()
        if len(inp) < 3 or len(out) < 3:
            continue
        examples.append(
            make_example(inp, out, shorten(out), random_followup())
        )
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


def main():
    print("=" * 60)
    print("Quick Reply Generator — Data Preparation Pipeline")
    print("=" * 60)

    PROCESSED_DIR.mkdir(parents=True, exist_ok=True)

    all_examples = []
    summary = {}

    for name, processor in PROCESSORS.items():
        try:
            examples = processor()
        except Exception as e:
            print(f"  ERROR processing {name}: {e}")
            examples = []

        save_jsonl(examples, PROCESSED_DIR / f"{name}.jsonl")
        summary[name] = len(examples)
        all_examples.extend(examples)

    # Shuffle and split 90/5/5
    print("\n" + "=" * 60)
    print("Combining and splitting...")
    random.seed(SEED)
    random.shuffle(all_examples)

    n = len(all_examples)
    n_train = int(n * 0.90)
    n_valid = int(n * 0.05)
    # n_test = remainder

    train_data = all_examples[:n_train]
    valid_data = all_examples[n_train : n_train + n_valid]
    test_data = all_examples[n_train + n_valid :]

    save_jsonl(train_data, DATA_DIR / "train.jsonl")
    save_jsonl(valid_data, DATA_DIR / "valid.jsonl")
    save_jsonl(test_data, DATA_DIR / "test.jsonl")

    # Summary
    print("\n" + "=" * 60)
    print("SUMMARY")
    print("=" * 60)
    for name, count in summary.items():
        print(f"  {name:30s} {count:>8,}")
    print(f"  {'─' * 40}")
    print(f"  {'TOTAL':30s} {n:>8,}")
    print(f"  {'train':30s} {len(train_data):>8,}")
    print(f"  {'valid':30s} {len(valid_data):>8,}")
    print(f"  {'test':30s} {len(test_data):>8,}")
    print("=" * 60)
    print("Done!")


if __name__ == "__main__":
    main()
