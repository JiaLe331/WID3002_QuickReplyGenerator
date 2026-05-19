"""
Interactive quick-reply demo.

Usage:
    python finetune/inference.py                        # Interactive mode
    python finetune/inference.py --message "Hey!"       # Single message
    python finetune/inference.py --no-adapter            # Base model comparison
"""

import argparse
from mlx_lm import load, generate

MODEL_PATH = "Qwen/Qwen3-1.7B"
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
