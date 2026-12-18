"""Turn a referrer host + campaign tags + landing path into one plain source name. Pure function, no I/O.

Used on every analytics event (last touch = this event's campaign or landing, first touch = the browser's very first
visit) and to fill users.acquisition_* at sign-up. AI assistants are their own sources so their traffic can be counted.
"""
from typing import Optional

AI = (("chatgpt", "ai_chatgpt"), ("openai", "ai_chatgpt"), ("perplexity", "ai_perplexity"), ("gemini", "ai_gemini"),
      ("bard.google", "ai_gemini"), ("claude.ai", "ai_claude"), ("copilot", "ai_copilot"), ("meta.ai", "ai_meta"), ("deepseek", "ai_deepseek"),
      ("grok", "ai_grok"), ("you.com", "ai_you"), ("phind", "ai_phind"))
SEARCH = ("google", "bing", "duckduckgo", "yahoo", "ecosia", "baidu", "brave", "yandex", "googlequicksearchbox")

LABELS = {"ai_chatgpt": "AI: ChatGPT", "ai_perplexity": "AI: Perplexity", "ai_gemini": "AI: Gemini", "ai_claude": "AI: Claude",
          "ai_copilot": "AI: Copilot", "ai_meta": "AI: Meta AI", "ai_deepseek": "AI: DeepSeek", "ai_grok": "AI: Grok", "ai_you": "AI: You.com",
          "ai_phind": "AI: Phind", "paid_meta": "Paid ads (Meta)", "whatsapp": "WhatsApp / shared link", "instagram": "Instagram",
          "facebook": "Facebook", "search": "Search (Google etc.)", "khelo_msg": "KHEL-O message / community", "jobs": "LinkedIn / job sites",
          "slot_link": "Hand-sent slot link", "referral": "Friend referral", "campaign": "Campaign link", "email": "Email", "app": "KHEL-O app",
          "youtube": "YouTube", "reddit": "Reddit", "qr": "QR / poster", "direct": "Direct / typed / unknown", "other": "Other"}


def classify(ref: Optional[str], s: Optional[str] = None, m: Optional[str] = None, path: Optional[str] = None, iab: Optional[str] = None) -> str:
    host = (ref or "").lower().strip()
    host = "" if host == "direct" else host
    src, med, path = (s or "").lower(), (m or "").lower(), path or ""
    if path.startswith("/s/"):
        return "slot_link"
    if path.startswith("/r/"):
        return "referral"
    for k, v in AI:
        if k in src or k in host:
            return v
    if "paid" in med or src in ("meta", "fb_ads") or (src == "ig" and med == "paid"):
        return "paid_meta"
    if src in ("whatsapp", "wa", "share") or med == "whatsapp" or "whatsapp" in host or host == "wa.me":
        return "whatsapp"
    if src in ("instagram", "ig") or "instagram" in host or iab == "instagram":
        return "instagram"
    if src in ("facebook", "fb") or "facebook" in host or iab == "facebook":
        return "facebook"
    if src == "seo" or any(k in host for k in SEARCH):
        return "search"
    if src in ("bell", "community", "email-nudge") or med in ("announce", "community"):
        return "khelo_msg"
    if src in ("qr", "card", "poster") or med == "qr" or "qr" in host:
        return "qr"
    if src == "email" or "mail" in host or host.startswith("com.google.android.gm"):
        return "email"
    if "linkedin" in host or "internshala" in host or "naukri" in host:
        return "jobs"
    if "youtube" in host:
        return "youtube"
    if "reddit" in host:
        return "reddit"
    if host.startswith("com.khelo"):
        return "app"
    if path.startswith("/c/"):
        return "campaign"
    if host or src:
        return "other"
    return "direct"
