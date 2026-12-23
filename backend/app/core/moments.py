"""Dates when people suddenly search for places to play, and the words that show it is happening.

GTA 6 (19 Nov 2026) took "gaming cafe" searches in India from 30 to 72 on Google Trends within a week. A page
made that week is too late, so each moment here warns admins 30, 14 and 3 days ahead with the one job to do.
Add the next ones as they are announced; take dates from the publisher, never from a leak.
"""
from datetime import date

# (key, day it starts, what it is, what to do)
MOMENTS: list[tuple[str, date, str, str]] = [
    ("new-year-2027", date(2026, 12, 31), "New Year's Eve and the holidays", "Ask the 24-hour and late cafés for their real 31 Dec hours, then share /cafes/hyderabad/open-late."),
    ("vct-kickoff-2027", date(2027, 1, 14), "Valorant's VCT Kickoff starts", "Push /cafes/hyderabad/valorant and Valorant Open 2.0 (16-17 Jan)."),
    ("forza-horizon-6-ps5", date(2027, 1, 26), "Forza Horizon 6 comes to PS5", "Ask PS5 and racing-rig cafés if they will have it. When one adds it to their games, /play/forza-horizon-6 shows it."),
    ("god-of-war-laufey", date(2027, 2, 16), "God of War Laufey comes out on PS5", "Ask PS5 cafés if they will have it. When one adds it to their games, /play/god-of-war-laufey shows it."),
    ("summer-2027", date(2027, 5, 10), "Summer holidays: the busiest weeks of the year for gaming searches (mid May to mid June)", "Get day passes and weekday offers live, and check every café's price."),
]
WARN_DAYS = (30, 14, 3)

# Matched as whole words against what is trending in India right now.
TREND_WORDS = (
    "gta", "grand theft auto", "rockstar games", "valorant", "vct", "riot games", "counter strike", "cs2", "csgo", "bgmi",
    "playstation", "ps5", "ps6", "xbox", "nintendo", "steam", "esports", "gaming", "forza", "god of war", "tekken",
    "ea fc", "fc 27", "call of duty", "warzone", "fortnite", "minecraft", "roblox", "elden ring", "spider man", "snooker", "f1 25", "f1 26",
)
