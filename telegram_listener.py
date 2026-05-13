import os
from dotenv import load_dotenv
from telethon import TelegramClient, events

load_dotenv()

API_ID = int(os.getenv("TG_API_ID"))
API_HASH = os.getenv("TG_API_HASH")
PHONE = os.getenv("TG_PHONE")

client = TelegramClient("quick_reply_session", API_ID, API_HASH)


@client.on(events.NewMessage(incoming=True))
async def handle_new_message(event):
    sender = await event.get_sender()
    sender_name = getattr(sender, "first_name", None) or getattr(sender, "username", "Unknown")
    message_text = event.raw_text

    print(f"\n[New Message] From: {sender_name}")
    print(f"  Text: {message_text}")

    # TODO: pipe message_text into PII masking → Qwen3.5 quick reply generation


async def main():
    await client.start(phone=PHONE)
    print("Telegram client connected. Listening for new messages... (Ctrl+C to stop)")
    await client.run_until_disconnected()


if __name__ == "__main__":
    import asyncio
    asyncio.run(main())
