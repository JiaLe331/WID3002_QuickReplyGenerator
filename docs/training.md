# Training run — 2026-05-19

## Hardware
- Apple Silicon Mac
- Python 3.11.7 (Homebrew)
- mlx-lm 0.31.3, mlx 0.31.2

## Datasets prepared
`backend/finetune/prepare_data.py` — total **222,399 examples** after dropping 3 datasets whose load scripts are no longer supported by `datasets >= 4`.

| Dataset | Lang | Examples | Status |
|---|---|---:|---|
| elricwan/dailydialog | EN | 89,862 | ✅ |
| AlekseyKorshuk/persona-chat | EN | ~100,000 | ✅ |
| Bitext/Bitext-customer-support-llm-chatbot-training-dataset | EN | 26,872 | ✅ |
| mesolitica/Malaysian-SFT (force_malay, 15k cap) | MS | ~15,000 | ✅ |
| facebook/empathetic_dialogues | EN | 0 | ❌ load script removed in datasets v4 |
| pfb30/multi_woz_v22 | EN | 0 | ❌ same |
| silver/lccc | ZH | 0 | ❌ same |

Splits: train 200,159 / valid 11,119 / test 11,121.

## Training
- Base model: `Qwen/Qwen3-1.7B`
- LoRA: rank 4, alpha 8, 16 layers, max_seq_length 512
- Config: `backend/finetune/config.yaml`
- 800 iters planned. **Crashed at iter 670** with a Metal driver error
  (`[METAL] Command buffer execution failed: Internal Error (0000000e)`).
- Adapter checkpoints saved every 200 iters; **iter 600 is the latest usable adapter**
  at `backend/model/adapters/adapters.safetensors` (~19 MB).
- Final observed train loss: bouncing around 0.9–1.4. Validation not re-run after crash.

## Fuse
Run: `python backend/finetune/export.py --fuse-only`
Output: `backend/model/fused/model.safetensors` (3.2 GB) + tokenizer + config.

## MLC conversion (DEFERRED)
The mlc-llm nightly wheels for macOS-arm64 are currently broken
(missing `libtvm.dylib` symbols vs `libmlc_llm_module.dylib`). Local
conversion blocked.

**Recommended path:** run conversion in Google Colab (free Linux GPU is overkill;
CPU works for ~2GB Qwen3-1.7B). See `backend/finetune/convert_mlc.py` for the
exact three `mlc_llm` commands. Drop the output dir into
`public/models/qwen3-1.7b-quickreply-MLC/` and the fine-tuned card on
`/settings/models` becomes downloadable.

Until then, the app uses the base `Qwen3-1.7B-q4f16_1-MLC` from the WebLLM
prebuilt registry — agent loop, tool calling, slash commands, and calendar
all work end-to-end.

## Re-running
```bash
source backend/.venv/bin/activate
# 1. Data
python backend/finetune/prepare_data.py
# 2. Train
python backend/finetune/train.py
# 3. Fuse LoRA -> HF safetensors
python backend/finetune/export.py --fuse-only
# 4. Convert HF -> MLC (Colab recommended)
python backend/finetune/convert_mlc.py
```
