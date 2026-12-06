"""Word lists. Plain data so a person can add a word without touching logic.

BLOCK_STEMS  : blocked when they appear inside a word (4+ letters, so low risk of false hits).
BLOCK_EXACT  : blocked only as a whole word (short forms and words that sit inside innocent ones).
ALLOW        : whole words that contain a blocked stem but are fine (the Scunthorpe problem).
Romanised Hindi / Telugu and native-script entries live together; matching runs on a lower-cased,
leet-folded copy of the text, native script is matched as written.
"""

# Blocked anywhere inside a word (English only; these letter runs do not sit inside ordinary words).
ENGLISH_STEMS = {
    "fuck", "shit", "bitch", "bastard", "asshole", "arsehole", "cunt", "dickhead", "motherfuck", "slut", "whore", "wanker", "twat", "douche", "jackass", "dumbass", "pussy",
}

# Romanised Hindi / Telugu: blocked when a word STARTS with them ("randi" must not catch "brandi", "lauda" must not catch "applauded").
INDIC_PREFIXES = {
    # Hindi
    "chutiya", "chutiye", "chutia", "chutad", "madarchod", "maderchod", "madarchud", "bhenchod", "behenchod", "benchod", "bhosd", "bhosad", "gandu", "gaandu", "raand", "chootiya", "chotiya", "harami", "haramkhor", "haramzad",
    "bhadwa", "bhadwe", "bhadve", "lavda", "lavde", "laude", "lauda", "chodu", "chodna", "chudai", "jhaatu", "jhatu", "kutiya", "kuttiya", "bakchod",
    # Telugu
    "lanja", "lanjakodaka", "lanjakoduku", "dengu", "dengey", "denga", "munda", "mundakoduku", "nakodaka", "kodaka", "kojja", "erripuku", "erripook", "pooku", "puku", "gudda", "sulli", "modda", "dongakoduku", "thuu",
}

# Blocked only as a whole word: short forms, and words that live inside innocent ones.
BLOCK_EXACT = {
    "fck", "fuk", "fuq", "fvck", "phuck", "wtf", "stfu", "mf", "mofo", "ass", "arse", "dick", "cock", "prick", "piss",
    "mc", "bc", "bsdk", "bkl", "randi", "randiya", "bhosdike", "bhosdi", "bhosda", "lund", "lodu", "chod", "chodo", "chutiyapa", "bakchodi",
    "lanj", "bokka", "gaand",
}

# Native script (Devanagari for Hindi, Telugu): matched anywhere in the text.
BLOCK_SCRIPT = {
    # Hindi
    "चूतिया", "चुतिया", "मादरचोद", "मादर चोद", "भेनचोद", "बहनचोद", "बहन चोद", "भोसड़ी", "भोसडी", "गांडू", "गान्डू", "रंडी", "रांड", "हरामी", "हरामखोर", "हरामज़ादा", "भड़वा", "भडवा", "लौड़ा", "लौडा", "लंड", "बकचोद", "झांटू",
    # Telugu
    "లంజ", "లంజకొడుకు", "దెంగు", "దెంగ", "ముండ", "నా కొడకా", "నాకొడకా", "కొడకా", "ఎర్రిపుకు", "పూకు", "గుద్ద", "సుల్లి", "మొడ్డ", "దొంగకొడుకు",
}

ALLOW = {
    "scunthorpe", "assassin", "assassins", "assassination", "assistant", "assist", "assess", "assets", "assembly", "assemble", "associate", "class", "classic", "pass", "passes", "passed", "bass", "mass", "massive",
    "glass", "grass", "brass", "compass", "harass", "cassette", "hello", "shell", "shellfish", "peacock", "cockpit", "cocktail", "hancock", "dickens", "dickinson", "analysis", "analyst", "analytics",
    "shiitake", "shitake", "mundane", "dengue", "sullivan", "mundakayam", "gandhi", "gandhinagar", "pukka",
}

# ----------------------------------------------------------------------------- sentiment

POSITIVE = {
    "good", "great", "awesome", "amazing", "excellent", "fantastic", "love", "loved", "best", "nice", "clean", "friendly", "fast", "smooth", "comfortable", "comfy", "fun", "perfect", "wonderful", "superb", "recommend", "recommended",
    "worth", "cheap", "affordable", "helpful", "polite", "lit", "vibe", "vibes", "enjoyed", "enjoy", "happy", "pleasant", "spacious", "cool", "brilliant", "neat", "quick", "professional", "tasty", "relaxing", "legit", "solid", "mast", "badhiya", "badiya", "zabardast", "shandar", "mazaa", "maza", "accha", "acha", "bagundi", "super", "chala", "adbhutam", "bavundi", "thopu",
}
NEGATIVE = {
    "bad", "worst", "terrible", "awful", "horrible", "dirty", "slow", "rude", "laggy", "lag", "lags", "broken", "disappointed", "disappointing", "waste", "overpriced", "expensive", "noisy", "crowded", "cold", "hot", "smelly", "boring", "poor", "pathetic", "useless",
    "unhygienic", "unprofessional", "late", "delay", "delayed", "cancelled", "scam", "cheated", "refund", "problem", "issues", "issue", "hang", "hangs", "crash", "crashed", "disconnect", "disconnected", "stuffy", "uncomfortable", "faltu", "bekar", "ganda", "gande", "ghatiya", "bakwas", "bakwaas", "mosam", "waste", "baledu", "chetta", "worse",
}
NEGATORS = {"not", "no", "never", "dont", "don't", "didnt", "didn't", "isnt", "isn't", "wasnt", "wasn't", "wont", "won't", "cant", "can't", "nahi", "nahin", "kaadu", "ledu", "without", "hardly", "barely"}
