"""The one call KHEL-O makes to CafeSynk. Read only, no retry, no cache."""
import time
from urllib.parse import urlparse

import httpx
import structlog

logger = structlog.get_logger(__name__)

TIMEOUT_SECONDS = 4.0


class CafeSynkError(Exception):
    pass


def check_base_url(base_url: str) -> str:
    """The API key is sent to this address, so it must be CafeSynk over https."""
    url = urlparse(base_url)
    if url.scheme != "https" or not (url.hostname or "").endswith(".cafesynk.com"):
        raise CafeSynkError("base_url must be an https://<name>.cafesynk.com address")
    return f"https://{url.netloc}"


async def get_pc_availability(base_url: str, api_key: str) -> list[dict]:
    """[{"number": 1, "free": True}, ...] for every PC, from the current slot."""
    url = f"{check_base_url(base_url)}/v1/availability"
    started = time.monotonic()
    status = None
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT_SECONDS) as client:
            res = await client.get(url, params={"type": "pc"}, headers={"x-api-key": api_key})
        status = res.status_code
        if status != 200:
            raise CafeSynkError(f"HTTP {status}")
        return [
            {"number": r.get("number"), "free": r["available"] is True and r["currentStatus"] == "free"}
            for r in res.json()["resources"]
            if r.get("type") == "pc"
        ]
    except (httpx.HTTPError, ValueError, KeyError, TypeError) as exc:
        raise CafeSynkError(type(exc).__name__) from exc
    finally:
        # Status and duration only: how we learn their real rate limit.
        logger.info("cafesynk_call", status=status, ms=int((time.monotonic() - started) * 1000))
