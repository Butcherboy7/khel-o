from pathlib import Path
from typing import Optional
from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent.parent  # e:\KHEL-O\backend

# Locate .env in backend directory first, then root directory
_backend_env = BASE_DIR / ".env"
_root_env = BASE_DIR.parent / ".env"
_env_files = [str(f) for f in [_backend_env, _root_env] if f.exists()]

class Settings(BaseSettings):
    # App Config
    ENVIRONMENT: str = "development"
    SECRET_KEY: str = "super-secret-key-change-in-production-at-least-32-chars"
    FRONTEND_URL: str = "http://localhost:3000"
    
    # Database Config
    DATABASE_URL: str = "postgresql+asyncpg://postgres:postgrespassword@localhost:5434/khel_o_db"
    
    # Security Expiry
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 15
    REFRESH_TOKEN_EXPIRE_DAYS: int = 30
    
    # Google OAuth 2.0
    GOOGLE_CLIENT_ID: Optional[str] = None
    GOOGLE_CLIENT_SECRET: Optional[str] = None
    
    # Razorpay Payment Gateway
    RAZORPAY_KEY_ID: str = "rzp_test_placeholder_key_id"
    RAZORPAY_KEY_SECRET: str = "rzp_test_placeholder_key_secret"
    RAZORPAY_WEBHOOK_SECRET: str = "rzp_test_webhook_secret"

    # Fernet key encrypting OwnerPayoutAccount.bank_account_number_encrypted at
    # rest (replaces the old plaintext details["full_account"] JSON field).
    # Must be a valid Fernet key (Fernet.generate_key()). This default is
    # fine for local dev only — validate_production_security below rejects
    # it in production, same pattern as SECRET_KEY.
    PAYOUT_ENCRYPTION_KEY: str = "GefeqN9hdywl4gOeFvNaL2VtxFvNObUDB_eqm5OtkaU="

    # Server-side mirror of the frontend's NEXT_PUBLIC_ENABLE_SANDBOX_MOCK_PAYMENTS
    # flag. Signature verification NEVER depends on ENVIRONMENT (a staging box
    # accidentally pointed at prod must still reject forged signatures) — this
    # is the only switch that unlocks the literal 'mock_signature_valid' test
    # marker, and it must be turned on explicitly, never implied by "not prod".
    ENABLE_SANDBOX_MOCK_PAYMENTS: bool = False
    
    # Transactional email — AWS SES (reuses the AWS_* credentials/region below)
    SES_SENDER_EMAIL: str = "KHEL-O <notifications@khel-o.com>"

    # Transactional email — Resend. Tried first when configured (SES production
    # access is still pending, so this is the path that actually reaches real
    # inboxes right now); SES remains the fallback.
    RESEND_API_KEY: Optional[str] = None
    RESEND_SENDER_EMAIL: str = "KHEL-O <notifications@khel-o.com>"

    # The three community emails come from a person, with the title beside the name.
    COMMUNITY_EMAIL_FROM: str = '"Abdullah, Founder of KHEL-O" <abdullah@khel-o.com>'
    COMMUNITY_EMAIL_REPLY_TO: str = "khelo.support@gmail.com"

    # Outside production, email only reaches these addresses. Dev runs on a copy
    # of prod's users, so without this a test booking or reset emails a real
    # person. Comma-separated; an entry starting with "@" allows a whole domain.
    EMAIL_ALLOWLIST: str = ""
    # Private founder feed (/admin/pulse): comma-separated user ids or emails. Unset = nobody.
    PULSE_ALLOWED_USER_IDS: str = ""
    # Who may reveal a person's phone/email in Admin > People (each reveal is written to the audit log).
    # Comma-separated user ids or emails. Unset = nobody; every other admin sees masked contact only.
    BEHAVIOUR_CONTACT_ADMIN_IDS: str = ""

    # Automatic reminders to café owners who have not finished their form or fixes (services/owner_reminders).
    # Off until the founder says yes: the first run writes to owners who are already waiting.
    OWNER_REMINDERS_ENABLED: bool = False

    # Dev site gate (HTTP basic auth for the whole site). Set both on dev only;
    # empty = gate off. The frontend middleware reads the same two values, so a
    # person who passes the browser prompt once gets a cookie that also opens
    # /api/*. See app/core/dev_gate.py.
    DEV_GATE_USER: str = ""
    DEV_GATE_PASSWORD: str = ""

    # QA bypass for the bot guard: a request carrying header X-Khelo-Test-Key
    # equal to this skips the trap, speed and per-IP checks (never the
    # per-email limit). Empty = no bypass. See app/core/bot_guard.py.
    TEST_BYPASS_KEY: str = ""

    # Password for the demo accounts seeded at startup in development. Empty =
    # nothing is seeded. Never commit a value.
    DEMO_SEED_PASSWORD: str = ""

    # KHEL-O V2 Configurations
    RAZORPAY_ROUTE_ENABLED: bool = False
    # 0=Monday ... 6=Sunday. The day the weekly café payout allocation job
    # runs; also used to display "Next Payout" to owners. Env-overridable
    # rather than a DB setting/admin UI for now — revisit if ops needs to
    # change it without a redeploy.
    WEEKLY_PAYOUT_WEEKDAY: int = 0
    CONVENIENCE_FEE_AMOUNT: int = 10
    UNVERIFIED_CAFE_BOOKING_CAP_VALUE: int = 5000
    UNVERIFIED_CAFE_BOOKING_CAP_COUNT: int = 15

    # Platform service fee, charged to the gamer on top of the booking subtotal.
    # Replaces the old separate "gateway fee (2%) + flat convenience fee" line
    # items with a single combined percentage: Razorpay's real processing cost
    # (payment gateway fee + Route transfer fee, both +18% GST) plus KHEL-O's
    # margin. Bump PLATFORM_MARGIN_PERCENT via env var to change pricing without
    # a code change — no redeploy of logic needed, just the env var.
    RAZORPAY_COST_PERCENT: float = 2.65
    PLATFORM_MARGIN_PERCENT: float = 1.35
    
    # Sentry Error Monitoring
    SENTRY_DSN: Optional[str] = None

    # AWS — shared by S3 (café photos) and SES (transactional email)
    AWS_REGION: str = "ap-south-1"
    AWS_S3_BUCKET: Optional[str] = None
    AWS_ACCESS_KEY_ID: Optional[str] = None
    AWS_SECRET_ACCESS_KEY: Optional[str] = None
    CAFE_PHOTO_MAX_MB: int = 8
    CAFE_PHOTO_MAX_COUNT: int = 10

    # Web Push (VAPID). Rotating these invalidates every existing browser
    # subscription, so they are generated once and left alone. Absent private
    # key => push is disabled and the rest of notifications still works.
    VAPID_PUBLIC_KEY: str = ""
    VAPID_PRIVATE_KEY: str = ""
    VAPID_SUBJECT: str = "mailto:support@khel-o.com"

    @field_validator("DATABASE_URL", mode="after")
    @classmethod
    def normalize_sqlite_url(cls, v: str) -> str:
        """Resolve relative SQLite paths to absolute paths anchored to BASE_DIR."""
        if v and "sqlite" in v and ":///" in v:
            prefix, db_path = v.split(":///", 1)
            if db_path in (":memory:", ""):
                return v
            path_obj = Path(db_path)
            if not path_obj.is_absolute():
                abs_path = (BASE_DIR / path_obj).resolve()
                return f"{prefix}:///{abs_path.as_posix()}"
        return v

    @model_validator(mode="after")
    def validate_production_security(self) -> "Settings":
        """Enforce strict security and database constraints in production."""
        if self.ENVIRONMENT == "production":
            if "sqlite" in self.DATABASE_URL.lower():
                raise ValueError("CRITICAL: SQLite cannot be used as DATABASE_URL in production. A PostgreSQL connection is required.")
            if self.SECRET_KEY == "super-secret-key-change-in-production-at-least-32-chars":
                raise ValueError("CRITICAL: Default insecure SECRET_KEY detected in production. A secure SECRET_KEY must be provided.")
            if self.PAYOUT_ENCRYPTION_KEY == "GefeqN9hdywl4gOeFvNaL2VtxFvNObUDB_eqm5OtkaU=":
                raise ValueError("CRITICAL: Default insecure PAYOUT_ENCRYPTION_KEY detected in production. A secure Fernet key must be provided.")
        return self

    model_config = SettingsConfigDict(
        env_file=_env_files if _env_files else None,
        env_file_encoding="utf-8",
        extra="ignore"
    )

settings = Settings()

