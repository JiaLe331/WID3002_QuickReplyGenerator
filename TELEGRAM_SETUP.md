# Telegram Connection Setup

## Prerequisites

- Python 3.8+
- A Telegram account

---

## Step 1 — Get Telegram API Credentials

1. Go to [my.telegram.org](https://my.telegram.org) and log in with your phone number
2. Click **API development tools**
3. Fill in any app name (e.g. `QuickReplyGenerator`) and select platform `Desktop`
4. Copy your **`api_id`** (number) and **`api_hash`** (string)

---

## Step 2 — Install Dependencies

```bash
python -m venv venv
source venv/bin/activate        # Windows: venv\Scripts\activate
pip install telethon python-dotenv
```

---

## Step 3 — Configure Environment Variables

Create a `.env` file in the project root:

```
TG_API_ID=your_api_id_here
TG_API_HASH=your_api_hash_here
TG_PHONE=+60xxxxxxxxx
```

> `TG_PHONE` must include the country code (e.g. `+60` for Malaysia).

---

## Step 4 — Run the Listener

```bash
python telegram_listener.py
```

**First run only:** Telegram will send an OTP to your phone. Enter it in the terminal when prompted. A `quick_reply_session.session` file will be created — this stores your login token so future runs skip authentication.

Expected output:
```
Telegram client connected. Listening for new messages... (Ctrl+C to stop)
```

---

## Step 5 — Test the Connection

Send yourself a message via **Saved Messages** on Telegram. You should see:

```
[New Message] From: YourName
  Text: Hello, this is a test
```
