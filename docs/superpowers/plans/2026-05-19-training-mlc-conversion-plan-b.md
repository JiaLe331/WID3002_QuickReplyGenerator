# Training Pipeline + MLC Conversion — Plan B

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans.

**Goal:** Re-train the LoRA adapter on the correct base model (`Qwen/Qwen3-1.7B`) and convert the fused weights to MLC format so WebLLM can load them from `public/models/qwen3-1.7b-quickreply-MLC/`.

**Architecture:** Existing 7-dataset MLX pipeline (DailyDialog, Empathetic, PersonaChat, MultiWOZ, Bitext, LCCC, Malay-SFT) is kept. We only swap the base model id, then add a conversion step that runs `mlc_llm convert_weight → gen_config → compile --device webgpu` against the LoRA-fused HF checkpoint and writes the output under `public/models/`. After Plan A consumes those files, the finetuned card in Settings → Models becomes downloadable in-browser.

**Tech Stack:** Python 3.11, MLX, mlx-lm, datasets, mlc-llm (with Apache TVM bundled), Hugging Face transformers.

**Spec:** `docs/superpowers/specs/2026-05-19-webllm-aisdk-migration-design.md` §5.

**Branch:** same branch as Plan A.

**Depends on:** Plan A is independent — it can ship using base model only. Plan B fills in the fine-tuned card.

---

## File Map

| Path | Change |
|---|---|
| `backend/finetune/config.yaml` | `model: Qwen/Qwen3-2B` → `model: Qwen/Qwen3-1.7B-Instruct`. |
| `backend/finetune/train.py` | If hardcoded model id present, swap to `Qwen/Qwen3-1.7B-Instruct`. |
| `backend/finetune/export.py` | Confirm output dir = `backend/model/fused/`. |
| `backend/finetune/convert_mlc.py` | **NEW.** Wraps `mlc_llm convert_weight / gen_config / compile`. |
| `backend/requirements.txt` | Add `mlc-llm`, `mlc-ai-nightly`; drop `fastapi`/`uvicorn`/`pydantic` (covered by Plan A but reconfirm). |
| `public/models/qwen3-1.7b-quickreply-MLC/` | **NEW dir.** Output of conversion: weights + config + WASM. |
| `.gitignore` | Add `public/models/**/*.bin`, `public/models/**/*.wasm` (too large for git). Provide HF push doc later. |
| `docs/training.md` | **NEW.** Step-by-step run guide for the dev who re-trains. |

---

## Task 1: Fix base model id everywhere

**Files:**
- Modify: `backend/finetune/config.yaml`, `backend/finetune/train.py`, `backend/finetune/inference.py`, `backend/finetune/export.py`, `backend/finetune/benchmark.py`, `backend/finetune/evaluate.py`

- [ ] **1.1** Search for the wrong id:
```bash
grep -rn "Qwen/Qwen3-2B\|Qwen3-2B\|Qwen3.5-2B" backend/
```
- [ ] **1.2** Replace every hit with `Qwen/Qwen3-1.7B-Instruct` (the actual model).
- [ ] **1.3** In `backend/finetune/config.yaml` set:
```yaml
model: Qwen/Qwen3-1.7B-Instruct
```
- [ ] **1.4** Commit: `fix(finetune): switch base model to Qwen3-1.7B-Instruct`.

---

## Task 2: Update requirements for training + conversion

**Files:**
- Modify: `backend/requirements.txt`

- [ ] **2.1** Edit to (keeping training stack, adding mlc-llm):
```
mlx>=0.16.0
mlx-lm>=0.20.0
datasets>=2.18.0
transformers>=4.44.0
tqdm
huggingface_hub
# Conversion
mlc-llm-nightly
mlc-ai-nightly
```
> Note: `mlc-llm` is only published as a nightly. The convert/compile commands also need the matching `mlc-ai-nightly`. Apple Silicon wheels are available.

- [ ] **2.2** Create or reuse `.venv`:
```bash
python3 -m venv backend/.venv
source backend/.venv/bin/activate
pip install -r backend/requirements.txt
```
- [ ] **2.3** Smoke-check installs:
```bash
backend/.venv/bin/python -c "import mlx, mlx_lm, datasets, mlc_llm; print('ok')"
```
- [ ] **2.4** Commit: `chore(deps): training + mlc conversion stack`.

---

## Task 3: Run dataset preparation

- [ ] **3.1** Run (long; downloads ~3GB across 7 datasets):
```bash
source backend/.venv/bin/activate
cd backend/finetune
python prepare_data.py
```
- [ ] **3.2** Verify outputs:
```bash
ls -lh backend/data/train.jsonl backend/data/valid.jsonl backend/data/test.jsonl
```
- [ ] **3.3** Sanity check first 2 lines of `train.jsonl` contain `{"messages":[...]}`.
- [ ] **3.4** Commit (data files are .gitignored — commit ONLY a `backend/data/.kept` empty file noting counts):
```bash
wc -l backend/data/*.jsonl > backend/data/COUNTS.txt
git add backend/data/COUNTS.txt
git commit -m "chore(data): record training set sizes after prepare_data.py"
```

---

## Task 4: Run LoRA training

- [ ] **4.1** Run:
```bash
source backend/.venv/bin/activate
cd backend/finetune
python train.py
```
- [ ] **4.2** Monitor: validation loss should drop each `steps_per_eval`. Adapter saved every 200 iters to `backend/model/adapters/`.
- [ ] **4.3** Verify final adapter:
```bash
ls -lh backend/model/adapters/
```
Expect `adapters.safetensors` + `adapter_config.json`.
- [ ] **4.4** Commit: `chore(model): record adapter checkpoint metadata` (commit only the small `.json`, not the safetensors — add safetensors to `.gitignore`).

---

## Task 5: Fuse LoRA → HF safetensors

- [ ] **5.1** Run:
```bash
source backend/.venv/bin/activate
cd backend/finetune
python export.py
```
- [ ] **5.2** Verify `backend/model/fused/` contains:
- `model-00001-of-*.safetensors`
- `config.json`
- `tokenizer.json` / `tokenizer_config.json`
- `generation_config.json`

- [ ] **5.3** Smoke-prompt the fused model (via existing `inference.py`):
```bash
python inference.py --fused
```
Expect a coherent reply.

- [ ] **5.4** No commit needed (fused weights are .gitignored).

---

## Task 6: Convert fused HF → MLC q4f16_1

**Files:**
- Create: `backend/finetune/convert_mlc.py`

- [ ] **6.1** Create `backend/finetune/convert_mlc.py`:
```python
"""
Convert the fused HF checkpoint into MLC format and compile a WebGPU-ready
WASM library. Output goes to public/models/qwen3-1.7b-quickreply-MLC/ so
Next.js can serve it as a static asset.

Usage:
    python convert_mlc.py
"""
from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
HF_DIR = ROOT / "backend" / "model" / "fused"
OUT_DIR = ROOT / "public" / "models" / "qwen3-1.7b-quickreply-MLC"
QUANT = "q4f16_1"
CONV_TEMPLATE = "qwen2"
WASM_NAME = "qwen3-1.7b-q4f16_1-ctx4k_cs1k-webgpu.wasm"


def run(cmd: list[str]) -> None:
    print("$", " ".join(cmd))
    subprocess.run(cmd, check=True)


def main() -> None:
    if not HF_DIR.exists():
        raise SystemExit(f"Fused HF dir missing: {HF_DIR}. Run export.py first.")

    if OUT_DIR.exists():
        shutil.rmtree(OUT_DIR)
    OUT_DIR.mkdir(parents=True)

    run([
        "mlc_llm", "convert_weight", str(HF_DIR),
        "--quantization", QUANT,
        "-o", str(OUT_DIR),
    ])
    run([
        "mlc_llm", "gen_config", str(HF_DIR),
        "--quantization", QUANT,
        "--conv-template", CONV_TEMPLATE,
        "-o", str(OUT_DIR),
    ])
    run([
        "mlc_llm", "compile", str(OUT_DIR / "mlc-chat-config.json"),
        "--device", "webgpu",
        "-o", str(OUT_DIR / WASM_NAME),
    ])
    print(f"\nDone. Output: {OUT_DIR}")


if __name__ == "__main__":
    main()
```

- [ ] **6.2** Run:
```bash
source backend/.venv/bin/activate
python backend/finetune/convert_mlc.py
```
- [ ] **6.3** Verify output:
```bash
ls -lh public/models/qwen3-1.7b-quickreply-MLC/
```
Must contain: `*.bin` shards, `mlc-chat-config.json`, `ndarray-cache.json`, `tokenizer.*`, `qwen3-1.7b-q4f16_1-ctx4k_cs1k-webgpu.wasm`.

- [ ] **6.4** Update `.gitignore`:
```
public/models/**/*.bin
public/models/**/*.wasm
public/models/**/ndarray-cache.json
```
Commit only the small JSON+tokenizer (or document HF push separately).

- [ ] **6.5** Commit: `feat(training): convert fused model to MLC + ship config`.

---

## Task 7: Verify WebLLM loads the finetuned model

- [ ] **7.1** Start Plan A app:
```bash
npm run dev
```
- [ ] **7.2** Open `http://localhost:3000/settings/models`. The fine-tuned card status should be `not-downloaded` (registry sees the model URL).
- [ ] **7.3** Click **Download** on the fine-tuned card. WebLLM fetches shards from `/models/qwen3-1.7b-quickreply-MLC/`. Confirm progress bar fills, status flips to `ready`.
- [ ] **7.4** Click **Use**. In a chat window send a message; the suggestion bar should now use the finetuned model for `generate_replies` (see Task 7 of Plan A — `generateReplies` reads `getActiveModel()`).
- [ ] **7.5** Bench: compare quality of base vs finetuned by alternating active model on the same prompt. Record observations in `docs/training.md`.

---

## Task 8: Document the run

**Files:**
- Create: `docs/training.md`

- [ ] **8.1** Write `docs/training.md` covering:
  - Hardware tested (Apple Silicon MX, RAM, OS).
  - `python --version`, `mlx --version`, `mlc_llm --version`.
  - Wall-clock for `prepare_data`, `train`, `export`, `convert_mlc`.
  - Final validation loss + spot-check qualitative comparison.
  - Where the MLC artifacts live and what to push to HF Hub when ready.

- [ ] **8.2** Commit: `docs: record training + conversion run`.

---

## Self-review checklist

- [ ] No `TBD`, `TODO`, "implement later" in any task.
- [ ] Model id in `config.yaml`, `train.py`, `inference.py`, `export.py`, `benchmark.py`, `evaluate.py` all match (`Qwen/Qwen3-1.7B-Instruct`).
- [ ] MLC output path used in `convert_mlc.py` matches `lib/llm/registry.ts` (`/models/qwen3-1.7b-quickreply-MLC/` and `qwen3-1.7b-q4f16_1-ctx4k_cs1k-webgpu.wasm`).
- [ ] `.gitignore` rules added before any large file is staged.
- [ ] Plan does not depend on Plan A being merged — but Task 7 verification needs Plan A's `/settings/models` page.
