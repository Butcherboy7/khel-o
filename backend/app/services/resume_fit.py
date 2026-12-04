"""How close an application is to the Gaming Café Sales & Onboarding Intern job description.

Plain keyword scoring, no AI and no outside service: the résumé text is read from the PDF and compared with
what the role needs. Every point has a reason a founder can read, so a score can be argued with.
A high score means "worth a call first", not "hire". 0-100."""
import io
import json
import re

# (label, patterns, points each, cap). Patterns are matched as whole-ish words in lower-cased text.
OUTREACH_STRONG = [r"cold[- ]?call", r"tele[- ]?(?:calling|caller|sales|marketing)", r"outbound", r"outreach",
                   r"lead[- ]?gen", r"business development", r"inside sales", r"\bbde\b", r"\bbda\b", r"field sales"]
OUTREACH_MEDIUM = [r"\bsales\b", r"customer (?:service|support|success)", r"call cent(?:er|re)", r"client acquisition",
                   r"onboarding", r"negotiat", r"relationship", r"partnership", r"campus ambassador", r"\bcrm\b"]
GAMING = [r"gaming", r"gamer", r"esports", r"e-sports", r"valorant", r"bgmi", r"pubg", r"fifa", r"gta", r"playstation",
          r"\bps5\b", r"xbox", r"\bpc gaming", r"streaming", r"twitch", r"discord", r"minecraft", r"cs ?go|counter[- ]strike"]
TOOLS = [r"excel", r"google sheets", r"spreadsheet", r"data entry", r"hubspot", r"zoho", r"salesforce", r"notion",
         r"reporting", r"tracking", r"\bcrm\b"]
EXPERIENCE = [r"intern(?:ship)?", r"startup|start-up", r"volunteer", r"leadership", r"president|head of|captain|lead\b",
              r"club|society|committee", r"award|winner|rank"]
COMMS = [r"communication", r"presentation", r"public speaking", r"debate", r"persuasion", r"pitch", r"hindi", r"telugu"]


def pdf_text(data: bytes, max_chars: int = 40_000) -> str:
    """The résumé's text, or '' for a scanned/picture PDF or one that cannot be read."""
    try:
        from pypdf import PdfReader
        reader = PdfReader(io.BytesIO(data))
        out = []
        for page in reader.pages[:6]:
            out.append(page.extract_text() or "")
            if sum(map(len, out)) > max_chars:
                break
        return " ".join(" ".join(out).split())[:max_chars]
    except Exception:  # noqa: BLE001 - a bad PDF must never block an application
        return ""


def _hits(text: str, pats: list[str]) -> list[str]:
    found = []
    for p in pats:
        m = re.search(p, text)
        if m:
            found.append(m.group(0).strip())
    return found


def label(score: int) -> str:
    return "Strong fit" if score >= 70 else "Good fit" if score >= 50 else "Maybe" if score >= 30 else "Weak fit"


def score_application(*, text: str, english: str, hindi: str, telugu: bool, why: str, linkedin: bool) -> tuple[int, list[str]]:
    t = text.lower()
    notes: list[str] = []
    total = 0

    # 1. Cold calling / outreach / sales experience: the one the role leans on most (35).
    strong, medium = _hits(t, OUTREACH_STRONG), _hits(t, OUTREACH_MEDIUM)
    pts = min(35, len(strong) * 14 + len(medium) * 4)
    total += pts
    if strong:
        notes.append("Cold calling / outreach experience: " + ", ".join(strong[:4]))
    elif medium:
        notes.append("Some sales or customer-facing experience: " + ", ".join(medium[:4]) + " (no cold calling mentioned)")
    elif t:
        notes.append("No cold calling, outreach or sales experience found in the résumé")

    # 2. Languages, from what they declared (25): English and Hindi are a must, Telugu a plus.
    lv = {"native": 10, "fluent": 8, "basic": 2}
    total += lv.get(english, 0) + lv.get(hindi, 0) + (5 if telugu else 0)
    notes.append(f"English {english}, Hindi {hindi}" + (", Telugu" if telugu else ""))
    if english == "basic" or hindi == "basic":
        notes.append("Basic English or Hindi: the role is on calls all day")

    # 3. Gaming interest (10).
    g = _hits(t, GAMING) + _hits(why.lower(), GAMING)
    g = list(dict.fromkeys(g))
    total += min(10, len(g) * 4)
    if g:
        notes.append("Gaming interest: " + ", ".join(g[:4]))

    # 4. Tools and care with details (8).
    tl = _hits(t, TOOLS)
    total += min(8, len(tl) * 4)
    if tl:
        notes.append("Tools / tracking: " + ", ".join(tl[:3]))

    # 5. Experience and drive (10).
    ex = _hits(t, EXPERIENCE)
    total += min(10, len(ex) * 3)
    if ex:
        notes.append("Experience and drive: " + ", ".join(ex[:4]))

    # 6. Communication (4).
    cm = _hits(t, COMMS)
    total += min(4, len(cm) * 2)

    # 7. The application itself (8): a real answer to "why", and a LinkedIn link.
    w = len(why.strip())
    total += 5 if w >= 300 else 3 if w >= 120 else 1
    total += 3 if linkedin else 0
    if w < 120:
        notes.append("Short answer for why they fit")

    if not t:
        notes.append("Résumé text could not be read (scanned or image PDF): score is from the form only")
    return max(0, min(100, total)), notes


def fit_for(data: bytes, *, english: str, hindi: str, telugu: bool, why: str, linkedin_url: str | None) -> tuple[int, str]:
    """(score, notes as JSON) for one application."""
    score, notes = score_application(text=pdf_text(data), english=english, hindi=hindi, telugu=telugu, why=why, linkedin=bool(linkedin_url))
    return score, json.dumps(notes, ensure_ascii=False)
