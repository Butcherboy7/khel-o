"""Turn whatever someone pastes into a LinkedIn field into one clean link that the LinkedIn app can open.

People paste: "linkedin.com/in/asha", "www.linkedin.com/in/asha/", "in/asha", "@asha", just "asha-rao-123",
"https://in.linkedin.com/in/asha?trk=public_profile&originalSubdomain=in", the share link from the app
("...?utm_source=share&utm_medium=member_android"), a short lnkd.in link, or a whole sentence with the link inside.
All of them become https://www.linkedin.com/in/<handle> (tracking removed). A lnkd.in short link is kept as it is."""
import re
from typing import Optional
from urllib.parse import urlparse

_URL = re.compile(r"(?:https?://)?(?:[a-z0-9-]+\.)*(?:linkedin\.com|lnkd\.in)/[^\s<>\"']+", re.I)
_KINDS = ("in", "pub", "company", "school", "showcase", "posts", "pulse", "feed")
_HANDLE = re.compile(r"^@?([A-Za-z0-9\-_%À-ɏ]{3,100})$")


def clean_linkedin(raw: Optional[str]) -> Optional[str]:
    v = (raw or "").strip()
    if not v:
        return None
    m = _URL.search(v)
    if m:
        v = m.group(0).rstrip(".,;)")
    elif _HANDLE.match(v):
        return f"https://www.linkedin.com/in/{_HANDLE.match(v).group(1)}"
    elif v.lower().startswith(("in/", "/in/")):
        v = "linkedin.com/" + v.lstrip("/")
    if "://" not in v:
        v = "https://" + v
    u = urlparse(v)
    host = (u.hostname or "").lower()
    if not host:
        return None
    if host == "lnkd.in" or host.endswith(".lnkd.in"):
        return f"https://lnkd.in{u.path}"[:300]
    if host == "linkedin.com" or host.endswith(".linkedin.com"):
        parts = [p for p in u.path.split("/") if p]
        if parts and parts[0] in _KINDS:
            return ("https://www.linkedin.com/" + "/".join(parts[:2]))[:300]  # no tracking, no trailing slash
        return ("https://www.linkedin.com/" + "/".join(parts))[:300] if parts else "https://www.linkedin.com"
    return v[:300]  # not LinkedIn (a portfolio, say): keep what they typed
