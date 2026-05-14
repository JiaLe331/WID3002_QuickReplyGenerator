# Qwen3.5-2B LoRA Fine-Tuning for Quick Reply Generator

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fine-tune Qwen3.5-2B with LoRA on conversational datasets to generate 3 contextual quick-reply suggestions per message, optimized for on-device inference via MLX.

**Architecture:** Download 7 multilingual dialogue datasets (EN/ZH/MS) → preprocess into unified chat JSONL → LoRA fine-tune Qwen3.5-2B via mlx-lm → evaluate with BLEU/ROUGE + manual inspection → export fused GGUF for WebLLM deployment.

**Tech Stack:** Python 3.12, mlx-lm (Apple MLX), HuggingFace datasets, sacrebleu, rouge-score, evaluate

---

## File Structure

```
data/
  raw/                  # HuggingFace cache (auto-managed)
  processed/            # Intermediate unified format
    daily_dialog.jsonl
    empathetic.jsonl
    personachat.jsonl
    multiwoz.jsonl
    bitext_support.jsonl
    lccc_zh.jsonl
    malay_qa.jsonl
  train.jsonl           # Final MLX training set
  valid.jsonl           # Final MLX validation set
  test.jsonl            # Final MLX test set
model/
  adapters/             # LoRA adapter weights (output of training)
  fused/                # Merged model (base + adapter)
finetune/
  config.yaml           # LoRA training config
  prepare_data.py       # Dataset download + preprocessing
  train.py              # Training launcher
  evaluate.py           # Automated evaluation (BLEU, ROUGE, perplexity)
  inference.py          # Interactive quick-reply demo
  export.py             # Model fusion + GGUF export
requirements.txt        # All dependencies
```

---

### Task 1: Project Setup

**Files:**
- Create: `requirements.txt`
- Create: `finetune/config.yaml`
- Create dirs: `data/processed/`, `model/adapters/`, `model/fused/`

- [ ] **Step 1: Create directory structure**

```bash
cd "/Users/limziyang/Documents/RECENT PROJECT/Y3S2/NLP/WID3002_QuickReplyGenerator"
mkdir -p data/processed model/adapters model/fused finetune
```

- [ ] **Step 2: Create requirements.txt**

```txt
mlx-lm[train]>=0.22.0
datasets>=3.0.0
sacrebleu>=2.4.0
rouge-score>=0.1.2
evaluate>=0.4.0
bert-score>=0.3.13
tqdm>=4.66.0
```

- [ ] **Step 3: Install dependencies**

```bash
pip install -r requirements.txt
```

Expected: All packages install successfully. `mlx` is Apple Silicon only — will fail on non-Mac.

- [ ] **Step 4: Create LoRA config**

Create `finetune/config.yaml`:

```yaml
# LoRA Fine-Tuning Config for Qwen3.5-2B Quick Reply Generator
model: Qwen/Qwen3-2B
train: true
data: ./data
adapter_path: ./model/adapters

# Training hyperparameters
iters: 1000
batch_size: 2
learning_rate: 1e-5
steps_per_report: 10
steps_per_eval: 100
val_batches: 25
save_every: 200

# LoRA parameters
lora_rank: 8
lora_alpha: 16
num_layers: 16

# Memory optimization for Apple Silicon
grad_checkpoint: true
```

- [ ] **Step 5: Verify MLX installation**

```bash
python -c "import mlx; import mlx_lm; print(f'MLX version: {mlx.__version__}'); print(f'mlx-lm version: {mlx_lm.__version__}')"
```

Expected: Prints version numbers without errors.

- [ ] **Step 6: Commit**

```bash
git add requirements.txt finetune/config.yaml
git commit -m "feat: add project setup for Qwen LoRA fine-tuning

Add requirements.txt with MLX, datasets, and evaluation deps.
Add LoRA config with rank=8, alpha=16 for Qwen3.5-2B."
```

---

### Task 2: Data Download and Preprocessing

**Files:**
- Create: `finetune/prepare_data.py`

This is the largest task. Each dataset has a different structure and must be converted to a unified chat JSONL format.

**Target format (per line in JSONL):**
```json
{"messages": [{"role": "system", "content": "You are a quick reply assistant. Given the conversation context, suggest 3 short, contextually appropriate replies. Format each reply on a new line as:\n1. [reply]\n2. [reply]\n3. [reply]\nKeep each reply under 20 words. Vary the intent: one agreeing/positive, one asking a follow-up, one neutral/alternative."}, {"role": "user", "content": "Alice: Hey, are you coming to the party tonight?\nBob: I'm not sure yet.\nAlice: Come on, it'll be fun!"}, {"role": "assistant", "content": "1. Alright, you convinced me! I'll be there.\n2. What time does it start?\n3. Maybe, I'll see how I feel later."}]}
```

**Strategy for 3 replies:** Each dataset only has 1 ground-truth reply. We generate training data with 1 reply as the "primary" and craft 2 variations:
- Variation A: Shorter/more casual version of the same intent
- Variation B: Alternative intent (question, acknowledgment, or polite decline)

This is done via rule-based templates for simple cases, keeping the pipeline offline (no API calls needed).

- [ ] **Step 1: Create prepare_data.py with dataset loaders**

Create `finetune/prepare_data.py`:

```python
"""
Download and preprocess conversational datasets for quick-reply fine-tuning.

Datasets:
  EN: DailyDialog, EmpatheticDialogues, PersonaChat, MultiWOZ, Bitext Support
  ZH: LCCC
  MS: Mesolitica Malaysian QA

Output: data/train.jsonl, data/valid.jsonl, data/test.jsonl
"""

import json
import random
import re
from pathlib import Path
from datasets import load_dataset
from tqdm import tqdm

SYSTEM_PROMPT = (
    "You are a quick reply assistant. Given the conversation context, "
    "suggest 3 short, contextually appropriate replies. Format each reply "
    "on a new line as:\n1. [reply]\n2. [reply]\n3. [reply]\n"
    "Keep each reply under 20 words. Vary the intent across the 3 replies."
)

DATA_DIR = Path(__file__).parent.parent / "data"
PROCESSED_DIR = DATA_DIR / "processed"
PROCESSED_DIR.mkdir(parents=True, exist_ok=True)

SEED = 42
random.seed(SEED)


def make_example(context: str, replies: list[str]) -> dict:
    """Create a training example in MLX chat format."""
    # Ensure exactly 3 replies
    while len(replies) < 3:
        replies.append(replies[0])  # duplicate if insufficient
    replies = replies[:3]

    assistant_text = "\n".join(f"{i+1}. {r.strip()}" for i, r in enumerate(replies))
    return {
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": context.strip()},
            {"role": "assistant", "content": assistant_text},
        ]
    }


def generate_reply_variations(reply: str) -> list[str]:
    """Generate 2 additional reply variations from a single ground-truth reply.

    Simple rule-based approach:
    - Variation 1: Shortened/casual version
    - Variation 2: A follow-up question or acknowledgment
    """
    reply = reply.strip()
    # Variation 1: truncate to first sentence or shorten
    sentences = re.split(r'[.!?]+', reply)
    short = sentences[0].strip()
    if short and short[-1] not in '.!?':
        short += '.'
    if short == reply:
        short = reply[:50].strip() + ('...' if len(reply) > 50 else '')

    # Variation 2: simple follow-up templates
    followups = [
        "Got it, thanks!",
        "Sure, sounds good.",
        "Can you tell me more?",
        "I see, thanks for letting me know.",
        "Okay, I'll keep that in mind.",
        "Thanks for the info!",
        "Interesting, what else?",
        "Alright, noted.",
    ]
    followup = random.choice(followups)

    return [reply, short, followup]


# ─────────────────────────────────────────────
# Dataset Processors
# ─────────────────────────────────────────────

def process_daily_dialog() -> list[dict]:
    """Process DailyDialog: multi-turn casual conversations."""
    print("Downloading DailyDialog...")
    ds = load_dataset("li2017dailydialog/daily_dialog", split="train")
    examples = []
    for row in tqdm(ds, desc="DailyDialog"):
        dialog = row["dialog"]
        if len(dialog) < 2:
            continue
        # Create examples from consecutive turns
        for i in range(1, len(dialog)):
            # Context = all previous turns
            context_turns = dialog[max(0, i-4):i]  # last 4 turns as context
            context = "\n".join(context_turns)
            reply = dialog[i]
            if len(reply.strip()) < 3:
                continue
            variations = generate_reply_variations(reply)
            examples.append(make_example(context, variations))
    return examples


def process_empathetic_dialogues() -> list[dict]:
    """Process EmpatheticDialogues: emotion-aware conversations."""
    print("Downloading EmpatheticDialogues...")
    ds = load_dataset("facebook/empathetic_dialogues", split="train")

    # Group by conversation
    convos = {}
    for row in tqdm(ds, desc="EmpatheticDialogues (grouping)"):
        cid = row["conv_id"]
        if cid not in convos:
            convos[cid] = []
        convos[cid].append((row["utterance_idx"], row["utterance"]))

    examples = []
    for cid, turns in tqdm(convos.items(), desc="EmpatheticDialogues (processing)"):
        turns.sort(key=lambda x: x[0])
        utterances = [t[1].replace("_comma_", ",") for t in turns]
        for i in range(1, len(utterances)):
            context_turns = utterances[max(0, i-4):i]
            context = "\n".join(context_turns)
            reply = utterances[i]
            if len(reply.strip()) < 3:
                continue
            variations = generate_reply_variations(reply)
            examples.append(make_example(context, variations))
    return examples


def process_personachat() -> list[dict]:
    """Process PersonaChat: persona-grounded conversations with candidates."""
    print("Downloading PersonaChat...")
    ds = load_dataset("bavard/personachat_truecased", split="train")
    examples = []
    for row in tqdm(ds, desc="PersonaChat"):
        history = row["history"]
        candidates = row["candidates"]
        if not history or not candidates:
            continue
        # Context from history (last 4 turns)
        context = "\n".join(history[-4:])
        # True reply is last candidate; use other candidates as variations
        true_reply = candidates[-1]
        # Pick 2 more from candidates if available
        other_candidates = [c for c in candidates[:-1] if len(c.strip()) > 3]
        if len(other_candidates) >= 2:
            selected = random.sample(other_candidates, 2)
            replies = [true_reply, selected[0], selected[1]]
        else:
            replies = generate_reply_variations(true_reply)
        examples.append(make_example(context, replies))
    return examples


def process_multiwoz() -> list[dict]:
    """Process MultiWOZ: task-oriented dialogues (booking, scheduling)."""
    print("Downloading MultiWOZ...")
    ds = load_dataset("pfb30/multi_woz_v22", split="train")
    examples = []
    for row in tqdm(ds, desc="MultiWOZ"):
        turns = row["turns"]
        speakers = turns["speaker"]
        utterances = turns["utterance"]
        for i in range(1, len(utterances)):
            context_turns = []
            for j in range(max(0, i-4), i):
                prefix = "User" if speakers[j] == 0 else "System"
                context_turns.append(f"{prefix}: {utterances[j]}")
            context = "\n".join(context_turns)
            reply = utterances[i]
            if len(reply.strip()) < 3:
                continue
            variations = generate_reply_variations(reply)
            examples.append(make_example(context, variations))
    return examples


def process_bitext_support() -> list[dict]:
    """Process Bitext customer support: instruction-response pairs."""
    print("Downloading Bitext Customer Support...")
    ds = load_dataset(
        "Bitext/Bitext-customer-support-llm-chatbot-training-dataset", split="train"
    )
    examples = []
    for row in tqdm(ds, desc="Bitext Support"):
        instruction = row["instruction"]
        response = row["response"]
        if len(response.strip()) < 3:
            continue
        # These are single-turn, so context is just the instruction
        variations = generate_reply_variations(response)
        examples.append(make_example(instruction, variations))
    return examples


def process_lccc_chinese(max_examples: int = 50000) -> list[dict]:
    """Process LCCC: large-scale Chinese chat corpus. Sample subset."""
    print("Downloading LCCC (Chinese)...")
    ds = load_dataset("silver/lccc", "base", split="train")
    # Sample to keep dataset balanced
    indices = random.sample(range(len(ds)), min(max_examples, len(ds)))
    examples = []
    for idx in tqdm(indices, desc="LCCC Chinese"):
        dialog = ds[idx]["dialog"]
        if len(dialog) < 2:
            continue
        for i in range(1, len(dialog)):
            context_turns = dialog[max(0, i-4):i]
            # LCCC is character-tokenized with spaces, join them
            context = "\n".join("".join(t.split()) for t in context_turns)
            reply = "".join(dialog[i].split())
            if len(reply.strip()) < 2:
                continue
            variations = generate_reply_variations(reply)
            examples.append(make_example(context, variations))
    return examples


def process_malay_qa(max_examples: int = 15000) -> list[dict]:
    """Process Mesolitica Malaysian QA dataset."""
    print("Downloading Mesolitica Malaysian QA...")
    try:
        ds = load_dataset("mesolitica/mixtral-malaysian-general-qa", split="train")
    except Exception as e:
        print(f"Warning: Could not load mesolitica/mixtral-malaysian-general-qa: {e}")
        print("Trying mesolitica/malay-dataset...")
        try:
            ds = load_dataset("mesolitica/malay-dataset", split="train")
        except Exception as e2:
            print(f"Warning: Could not load mesolitica/malay-dataset either: {e2}")
            print("Skipping Malay dataset.")
            return []

    indices = random.sample(range(len(ds)), min(max_examples, len(ds)))
    examples = []
    # Adapt to actual column names
    columns = ds.column_names
    print(f"Malay dataset columns: {columns}")

    for idx in tqdm(indices, desc="Malay QA"):
        row = ds[idx]
        # Try common column patterns
        if "instruction" in columns and "output" in columns:
            context = row["instruction"]
            reply = row["output"]
        elif "question" in columns and "answer" in columns:
            context = row["question"]
            reply = row["answer"]
        elif "input" in columns and "output" in columns:
            context = row["input"]
            reply = row["output"]
        else:
            # Fallback: use first two text columns
            text_cols = [c for c in columns if isinstance(row[c], str)]
            if len(text_cols) >= 2:
                context = row[text_cols[0]]
                reply = row[text_cols[1]]
            else:
                continue

        if not context or not reply or len(reply.strip()) < 3:
            continue
        variations = generate_reply_variations(reply)
        examples.append(make_example(context, variations))
    return examples


# ─────────────────────────────────────────────
# Main Pipeline
# ─────────────────────────────────────────────

def save_jsonl(data: list[dict], path: Path):
    """Save list of dicts as JSONL."""
    with open(path, "w", encoding="utf-8") as f:
        for item in data:
            f.write(json.dumps(item, ensure_ascii=False) + "\n")
    print(f"Saved {len(data)} examples to {path}")


def main():
    print("=" * 60)
    print("Quick Reply Generator — Data Preparation")
    print("=" * 60)

    all_examples = []

    # English datasets
    processors = [
        ("daily_dialog", process_daily_dialog),
        ("empathetic", process_empathetic_dialogues),
        ("personachat", process_personachat),
        ("multiwoz", process_multiwoz),
        ("bitext_support", process_bitext_support),
    ]

    for name, processor in processors:
        examples = processor()
        save_jsonl(examples, PROCESSED_DIR / f"{name}.jsonl")
        print(f"  {name}: {len(examples)} examples")
        all_examples.extend(examples)

    # Chinese
    zh_examples = process_lccc_chinese(max_examples=50000)
    save_jsonl(zh_examples, PROCESSED_DIR / "lccc_zh.jsonl")
    print(f"  lccc_zh: {len(zh_examples)} examples")
    all_examples.extend(zh_examples)

    # Malay
    ms_examples = process_malay_qa(max_examples=15000)
    if ms_examples:
        save_jsonl(ms_examples, PROCESSED_DIR / "malay_qa.jsonl")
        print(f"  malay_qa: {len(ms_examples)} examples")
        all_examples.extend(ms_examples)

    # Shuffle and split
    random.shuffle(all_examples)
    total = len(all_examples)
    train_end = int(total * 0.9)
    valid_end = int(total * 0.95)

    train_data = all_examples[:train_end]
    valid_data = all_examples[train_end:valid_end]
    test_data = all_examples[valid_end:]

    save_jsonl(train_data, DATA_DIR / "train.jsonl")
    save_jsonl(valid_data, DATA_DIR / "valid.jsonl")
    save_jsonl(test_data, DATA_DIR / "test.jsonl")

    print("\n" + "=" * 60)
    print(f"Total examples: {total}")
    print(f"  Train: {len(train_data)}")
    print(f"  Valid: {len(valid_data)}")
    print(f"  Test:  {len(test_data)}")
    print("=" * 60)


if __name__ == "__main__":
    main()
```

- [ ] **Step 2: Run data preparation**

```bash
cd "/Users/limziyang/Documents/RECENT PROJECT/Y3S2/NLP/WID3002_QuickReplyGenerator"
python finetune/prepare_data.py
```

Expected output (approximate):
```
DailyDialog: ~40,000 examples
EmpatheticDialogues: ~60,000 examples
PersonaChat: ~100,000 examples
MultiWOZ: ~35,000 examples
Bitext Support: ~26,000 examples
LCCC Chinese: ~80,000 examples
Malay QA: ~15,000 examples

Total: ~350,000+ examples
Train: ~315,000
Valid: ~17,500
Test: ~17,500
```

Note: First run downloads datasets from HuggingFace (~2-5 GB total). Subsequent runs use cache.

- [ ] **Step 3: Verify output files**

```bash
wc -l data/train.jsonl data/valid.jsonl data/test.jsonl
head -1 data/train.jsonl | python -m json.tool
```

Expected: Line counts match split ratios. First line is valid JSON with `messages` array containing system/user/assistant roles.

- [ ] **Step 4: Commit**

```bash
git add finetune/prepare_data.py
git commit -m "feat: add data preparation pipeline for 7 dialogue datasets

Downloads and preprocesses DailyDialog, EmpatheticDialogues,
PersonaChat, MultiWOZ, Bitext Support (EN), LCCC (ZH),
and Mesolitica Malaysian QA (MS) into unified MLX chat format."
```

Note: Do NOT commit data files — they are large. Add to `.gitignore`:
```bash
echo "data/processed/" >> .gitignore
echo "data/*.jsonl" >> .gitignore
echo "model/" >> .gitignore
git add .gitignore
git commit -m "chore: add data and model dirs to gitignore"
```

---

### Task 3: LoRA Fine-Tuning

**Files:**
- Create: `finetune/train.py`

- [ ] **Step 1: Create training script**

Create `finetune/train.py`:

```python
"""
LoRA fine-tuning launcher for Qwen3.5-2B using mlx-lm.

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
        "--model", "Qwen/Qwen3-2B",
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
```

- [ ] **Step 2: Run training (start with small iteration count to verify)**

```bash
cd "/Users/limziyang/Documents/RECENT PROJECT/Y3S2/NLP/WID3002_QuickReplyGenerator"
python finetune/train.py --iters 50
```

Expected: Model downloads from HuggingFace (~4GB for Qwen3-2B), training starts, loss decreases over 50 iterations. Adapter saved to `model/adapters/`.

Watch for:
- Memory usage: Should be ~4-6 GB on Apple Silicon with grad_checkpoint
- Loss: Should start ~2-3 and decrease
- Speed: ~1-3 iterations/sec on M1/M2

- [ ] **Step 3: Run full training**

```bash
python finetune/train.py --iters 1000
```

Expected: ~15-30 minutes on M-series Mac. Checkpoints saved every 200 steps to `model/adapters/`.

- [ ] **Step 4: Run test evaluation (perplexity)**

```bash
python finetune/train.py --test
```

Expected: Prints test loss and perplexity. Good target: perplexity < 10.

- [ ] **Step 5: Commit**

```bash
git add finetune/train.py
git commit -m "feat: add LoRA training script wrapping mlx_lm.lora

Supports config.yaml defaults with CLI overrides for iters,
batch size, and learning rate. Includes test evaluation mode."
```

---

### Task 4: Evaluation Pipeline

**Files:**
- Create: `finetune/evaluate.py`

- [ ] **Step 1: Create evaluation script**

Create `finetune/evaluate.py`:

```python
"""
Evaluate fine-tuned Qwen quick-reply model.

Metrics:
  - Perplexity (via mlx_lm built-in)
  - BLEU (sacrebleu)
  - ROUGE-L (rouge-score)
  - BERTScore
  - Manual inspection samples

Usage:
    python finetune/evaluate.py                  # Full evaluation
    python finetune/evaluate.py --samples 20     # Manual inspection only
"""

import argparse
import json
import re
from pathlib import Path

from mlx_lm import load, generate
from rouge_score import rouge_scorer
from sacrebleu.metrics import BLEU
from tqdm import tqdm

PROJECT_ROOT = Path(__file__).parent.parent
MODEL_PATH = "Qwen/Qwen3-2B"
ADAPTER_PATH = PROJECT_ROOT / "model" / "adapters"
TEST_PATH = PROJECT_ROOT / "data" / "test.jsonl"


def load_test_data(path: Path, max_examples: int = None) -> list[dict]:
    """Load test JSONL and extract (context, reference_replies) pairs."""
    data = []
    with open(path, "r", encoding="utf-8") as f:
        for line in f:
            example = json.loads(line)
            messages = example["messages"]
            context = messages[1]["content"]  # user message
            reference = messages[2]["content"]  # assistant reply
            data.append({"context": context, "reference": reference})
            if max_examples and len(data) >= max_examples:
                break
    return data


def extract_replies(text: str) -> list[str]:
    """Extract individual replies from numbered format."""
    replies = re.findall(r'\d+\.\s*(.+)', text)
    return replies if replies else [text.strip()]


def generate_replies(model, tokenizer, context: str, system_prompt: str) -> str:
    """Generate quick replies for a given context."""
    messages = [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": context},
    ]
    # Apply chat template
    prompt = tokenizer.apply_chat_template(
        messages, tokenize=False, add_generation_prompt=True
    )
    response = generate(
        model, tokenizer, prompt=prompt, max_tokens=150, temp=0.7
    )
    return response


def compute_metrics(predictions: list[str], references: list[str]) -> dict:
    """Compute BLEU and ROUGE-L scores."""
    # BLEU
    bleu = BLEU()
    bleu_score = bleu.corpus_score(predictions, [references])

    # ROUGE-L
    scorer = rouge_scorer.RougeScorer(["rougeL"], use_stemmer=True)
    rouge_scores = []
    for pred, ref in zip(predictions, references):
        score = scorer.score(ref, pred)
        rouge_scores.append(score["rougeL"].fmeasure)
    avg_rouge = sum(rouge_scores) / len(rouge_scores)

    return {
        "bleu": bleu_score.score,
        "rouge_l": avg_rouge * 100,
    }


def main():
    parser = argparse.ArgumentParser(description="Evaluate Quick Reply Model")
    parser.add_argument(
        "--samples", type=int, default=0,
        help="Number of examples for manual inspection (0 = skip)"
    )
    parser.add_argument(
        "--max-eval", type=int, default=500,
        help="Max examples for automated metrics"
    )
    parser.add_argument(
        "--no-adapter", action="store_true",
        help="Evaluate base model without LoRA adapter (for comparison)"
    )
    args = parser.parse_args()

    # Load model
    print("Loading model...")
    adapter_path = None if args.no_adapter else str(ADAPTER_PATH)
    model, tokenizer = load(MODEL_PATH, adapter_path=adapter_path)

    system_prompt = (
        "You are a quick reply assistant. Given the conversation context, "
        "suggest 3 short, contextually appropriate replies. Format each reply "
        "on a new line as:\n1. [reply]\n2. [reply]\n3. [reply]\n"
        "Keep each reply under 20 words. Vary the intent across the 3 replies."
    )

    # Load test data
    test_data = load_test_data(TEST_PATH, max_examples=args.max_eval)
    print(f"Loaded {len(test_data)} test examples")

    # Generate predictions
    predictions = []
    references = []
    print("Generating replies...")
    for item in tqdm(test_data):
        pred = generate_replies(model, tokenizer, item["context"], system_prompt)
        predictions.append(pred)
        references.append(item["reference"])

    # Automated metrics
    print("\n" + "=" * 60)
    print("AUTOMATED METRICS")
    print("=" * 60)
    metrics = compute_metrics(predictions, references)
    for name, value in metrics.items():
        print(f"  {name}: {value:.2f}")

    # Manual inspection
    if args.samples > 0:
        print("\n" + "=" * 60)
        print(f"MANUAL INSPECTION ({args.samples} samples)")
        print("=" * 60)
        sample_indices = list(range(min(args.samples, len(test_data))))
        for idx in sample_indices:
            item = test_data[idx]
            print(f"\n--- Example {idx + 1} ---")
            print(f"CONTEXT:\n{item['context']}")
            print(f"\nREFERENCE:\n{item['reference']}")
            print(f"\nGENERATED:\n{predictions[idx]}")
            print("-" * 40)

    # Save results
    results_path = PROJECT_ROOT / "finetune" / "eval_results.json"
    results = {
        "metrics": metrics,
        "num_examples": len(test_data),
        "adapter": "none" if args.no_adapter else str(ADAPTER_PATH),
    }
    with open(results_path, "w") as f:
        json.dump(results, f, indent=2)
    print(f"\nResults saved to {results_path}")


if __name__ == "__main__":
    main()
```

- [ ] **Step 2: Evaluate base model (no adapter) as baseline**

```bash
python finetune/evaluate.py --no-adapter --max-eval 100 --samples 5
```

Expected: Baseline BLEU/ROUGE scores. These will likely be low since the base model hasn't been tuned for the quick-reply format.

- [ ] **Step 3: Evaluate fine-tuned model**

```bash
python finetune/evaluate.py --max-eval 500 --samples 10
```

Expected: Higher BLEU/ROUGE than baseline. Manual samples should show properly formatted 3-reply output.

- [ ] **Step 4: Compare results**

Check `finetune/eval_results.json` for both runs. Fine-tuned model should show improvement in:
- BLEU: format adherence and word overlap
- ROUGE-L: content relevance
- Manual: replies are contextual, concise, varied in intent

- [ ] **Step 5: Commit**

```bash
git add finetune/evaluate.py
git commit -m "feat: add evaluation pipeline with BLEU, ROUGE-L, and manual inspection

Supports base vs fine-tuned comparison, configurable sample sizes,
and saves results to eval_results.json."
```

---

### Task 5: Interactive Inference Demo

**Files:**
- Create: `finetune/inference.py`

- [ ] **Step 1: Create inference script**

Create `finetune/inference.py`:

```python
"""
Interactive quick-reply demo.

Usage:
    python finetune/inference.py                        # Interactive mode
    python finetune/inference.py --message "Hey!"       # Single message
    python finetune/inference.py --no-adapter            # Base model comparison
"""

import argparse
from mlx_lm import load, generate

MODEL_PATH = "Qwen/Qwen3-2B"
ADAPTER_PATH = "./model/adapters"

SYSTEM_PROMPT = (
    "You are a quick reply assistant. Given the conversation context, "
    "suggest 3 short, contextually appropriate replies. Format each reply "
    "on a new line as:\n1. [reply]\n2. [reply]\n3. [reply]\n"
    "Keep each reply under 20 words. Vary the intent across the 3 replies."
)


def get_reply(model, tokenizer, message: str) -> str:
    messages = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": message},
    ]
    prompt = tokenizer.apply_chat_template(
        messages, tokenize=False, add_generation_prompt=True
    )
    return generate(model, tokenizer, prompt=prompt, max_tokens=150, temp=0.7)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--message", type=str, help="Single message to reply to")
    parser.add_argument("--no-adapter", action="store_true", help="Use base model only")
    args = parser.parse_args()

    adapter = None if args.no_adapter else ADAPTER_PATH
    print("Loading model...")
    model, tokenizer = load(MODEL_PATH, adapter_path=adapter)
    print("Ready!\n")

    if args.message:
        reply = get_reply(model, tokenizer, args.message)
        print(f"Quick Replies:\n{reply}")
        return

    # Interactive loop
    print("Type a message to get quick reply suggestions. Type 'quit' to exit.\n")
    while True:
        message = input("Message: ").strip()
        if message.lower() in ("quit", "exit", "q"):
            break
        if not message:
            continue
        reply = get_reply(model, tokenizer, message)
        print(f"\nQuick Replies:\n{reply}\n")


if __name__ == "__main__":
    main()
```

- [ ] **Step 2: Test single message**

```bash
python finetune/inference.py --message "Hey, are you coming to dinner tonight?"
```

Expected output (example):
```
Quick Replies:
1. Yes, I'll be there!
2. What time are we meeting?
3. Sorry, I can't make it tonight.
```

- [ ] **Step 3: Test interactive mode**

```bash
python finetune/inference.py
```

Try various message types:
- Casual: "What are you up to?"
- Scheduling: "Can we reschedule our meeting to 3pm?"
- Support: "My order hasn't arrived yet"
- Chinese: "你好，今天有空吗？"
- Malay: "Bila kita nak jumpa?"

- [ ] **Step 4: Commit**

```bash
git add finetune/inference.py
git commit -m "feat: add interactive inference demo for quick reply testing

Supports single message, interactive mode, and base vs fine-tuned
model comparison."
```

---

### Task 6: Model Export for WebLLM

**Files:**
- Create: `finetune/export.py`

- [ ] **Step 1: Create export script**

Create `finetune/export.py`:

```python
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
MODEL_PATH = "Qwen/Qwen3-2B"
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
    # Try mlx_lm.fuse --export-gguf first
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
```

- [ ] **Step 2: Run export**

```bash
python finetune/export.py
```

Expected: Fused model at `model/fused/`, GGUF file at `model/fused/quick-reply-qwen3-2b.gguf`.

If GGUF export fails for Qwen, follow the llama.cpp fallback instructions printed by the script.

- [ ] **Step 3: Commit**

```bash
git add finetune/export.py
git commit -m "feat: add model export pipeline for LoRA fusion and GGUF conversion

Fuses LoRA adapter into base model and exports GGUF for
WebLLM/llama.cpp deployment. Includes llama.cpp fallback."
```

---

## Execution Order

```
Task 1 (Setup) → Task 2 (Data) → Task 3 (Training) → Task 4 (Evaluation) → Task 5 (Inference) → Task 6 (Export)
```

Each task is independent after its predecessor completes. The critical path is Task 2 (data prep takes the longest due to dataset downloads).

## Key Tuning Knobs

| Parameter | Default | When to Change |
|-----------|---------|----------------|
| `iters` | 1000 | Increase if val loss still dropping; decrease if overfitting |
| `lora_rank` | 8 | Increase to 16 if model underfits |
| `lora_alpha` | 16 | Keep at 2x rank |
| `batch_size` | 2 | Decrease to 1 if OOM; increase if memory allows |
| `learning_rate` | 1e-5 | Decrease if loss spikes; increase if too slow to converge |
| `num_layers` | 16 | Decrease to 8 if memory tight; increase for more capacity |
| `max_examples` (LCCC) | 50000 | Adjust for dataset balance |
