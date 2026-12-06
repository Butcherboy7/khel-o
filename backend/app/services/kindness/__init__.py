"""Keeps reviews kind (no cuss words) and reads whether a review is positive, neutral or negative. No AI, no per-review cost."""
from app.services.kindness.check import Flag, check_text
from app.services.kindness.sentiment import sentiment_of

__all__ = ["Flag", "check_text", "sentiment_of"]
