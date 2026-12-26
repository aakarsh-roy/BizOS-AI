"""Settings. Everything that differs between installs is an environment variable."""

from functools import lru_cache
from typing import Literal
from urllib.parse import urlparse

from pydantic import AliasChoices, Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

DEV_SECRET = "dev-only-secret-do-not-use-in-production-0000"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=("../.env", ".env"), env_file_encoding="utf-8", extra="ignore", populate_by_name=True)

    # App
    ENVIRONMENT: Literal["development", "test", "production"] = "development"
    FRONTEND_URL: str = "http://localhost:3000"
    LOG_LEVEL: str = "INFO"
    LOG_FORMAT: Literal["json", "text"] = "json"
    # Number of reverse proxies in front of the API whose X-Forwarded-For entry can be trusted.
    TRUSTED_PROXY_HOPS: int = Field(1, ge=0, le=5)
    SIGNUP_ENABLED: bool = True
    SUPERADMIN_EMAILS: str = ""

    # Branding (white label)
    BRAND_NAME: str = "BizOS AI"
    BRAND_LOGO_URL: str = ""
    BRAND_COLOR: str = "#0f6b4f"
    BRAND_SUPPORT_EMAIL: str = ""
    BRAND_POWERED_BY_TEXT: str = ""
    BRAND_POWERED_BY_URL: str = ""

    # Database
    MONGODB_URI: str = "mongodb://localhost:27017"
    DATABASE_NAME: str = "bizos_ai"

    # Security
    JWT_SECRET_KEY: str = DEV_SECRET
    ACCESS_TOKEN_MINUTES: int = Field(15, ge=1, le=120)
    REFRESH_TOKEN_DAYS: int = Field(30, ge=1, le=90)
    WIDGET_TOKEN_MINUTES: int = Field(30, ge=5, le=240)
    REQUIRE_EMAIL_VERIFICATION: bool | None = None  # default: on when SMTP is configured

    # Chat model: any OpenAI-compatible endpoint
    LLM_PROVIDER: Literal["auto", "live", "basic"] = "auto"
    LLM_BASE_URL: str = "https://api.groq.com/openai/v1"
    LLM_API_KEY: str = Field("", validation_alias=AliasChoices("LLM_API_KEY", "GROQ_API_KEY"))
    LLM_MODEL: str = Field("openai/gpt-oss-20b", validation_alias=AliasChoices("LLM_MODEL", "GROQ_MODEL"))
    LLM_FAST_MODEL: str = ""  # used to rewrite follow-up questions; defaults to LLM_MODEL
    LLM_FALLBACK_MODEL: str = "openai/gpt-oss-120b"
    LLM_TIMEOUT_SECONDS: float = 30
    LLM_MAX_OUTPUT_TOKENS: int = 900
    LLM_TEMPERATURE: float = 0.2
    LLM_REASONING_EFFORT: str = ""  # low/medium/high for models that support it
    LLM_INPUT_COST_PER_MILLION: float = 0.075
    LLM_OUTPUT_COST_PER_MILLION: float = 0.30

    # Embeddings
    EMBEDDING_PROVIDER: Literal["auto", "gemini", "local", "hash"] = "auto"
    GEMINI_API_KEY: str = ""
    GEMINI_EMBEDDING_MODEL: str = "gemini-embedding-2"
    LOCAL_EMBEDDING_MODEL: str = "Xenova/multilingual-e5-small"
    MODEL_CACHE_DIR: str = ""

    # Search
    VECTOR_SEARCH: Literal["exact", "atlas"] = "exact"
    ATLAS_VECTOR_INDEX: str = "vector_index"

    # Background work
    RUN_WORKER: bool = True
    WORKER_CONCURRENCY: int = Field(2, ge=1, le=16)

    # Website importer. Private addresses are only for local development and tests.
    CRAWLER_ALLOW_PRIVATE: bool = False

    # Email
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USERNAME: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_TLS: Literal["starttls", "ssl", "none"] = "starttls"
    EMAIL_FROM: str = ""

    # Limits for the public widget
    WIDGET_IP_PER_MINUTE: int = 30
    WIDGET_VISITOR_PER_MINUTE: int = 12
    WIDGET_WORKSPACE_PER_MINUTE: int = 240
    WIDGET_SESSIONS_IP_PER_MINUTE: int = 30
    MAX_CONCURRENT_CHATS: int = 100

    # Billing: disabled for one-off client installs
    BILLING_PROVIDER: Literal["disabled", "test", "stripe", "razorpay"] = "disabled"
    DEFAULT_PLAN: str = ""  # defaults to "unlimited" when billing is disabled, else "free"
    STRIPE_SECRET_KEY: str = ""
    STRIPE_WEBHOOK_SECRET: str = ""
    STRIPE_PRICE_IDS: str = ""  # starter=price_x,growth=price_y
    RAZORPAY_KEY_ID: str = ""
    RAZORPAY_KEY_SECRET: str = ""
    RAZORPAY_WEBHOOK_SECRET: str = ""
    RAZORPAY_PLAN_IDS: str = ""

    # Error tracking
    SENTRY_DSN: str = ""

    @property
    def is_production(self) -> bool:
        return self.ENVIRONMENT == "production"

    @property
    def app_url(self) -> str:
        return self.FRONTEND_URL.rstrip("/")

    @property
    def secure_cookies(self) -> bool:
        return self.app_url.startswith("https://")

    @property
    def smtp_enabled(self) -> bool:
        return bool(self.SMTP_HOST)

    @property
    def verification_required(self) -> bool:
        return self.smtp_enabled if self.REQUIRE_EMAIL_VERIFICATION is None else self.REQUIRE_EMAIL_VERIFICATION

    @property
    def llm_mode(self) -> Literal["live", "basic"]:
        if self.LLM_PROVIDER == "auto":
            return "live" if self.LLM_API_KEY else "basic"
        return self.LLM_PROVIDER

    @property
    def default_plan(self) -> str:
        return self.DEFAULT_PLAN or ("unlimited" if self.BILLING_PROVIDER == "disabled" else "free")

    @property
    def superadmins(self) -> set[str]:
        return {e.strip().lower() for e in self.SUPERADMIN_EMAILS.split(",") if e.strip()}

    @model_validator(mode="after")
    def _check(self):
        problems: list[str] = []
        if urlparse(self.FRONTEND_URL).scheme not in ("http", "https"):
            problems.append("FRONTEND_URL must start with http:// or https://")
        if self.BILLING_PROVIDER == "stripe" and not (self.STRIPE_SECRET_KEY and self.STRIPE_WEBHOOK_SECRET):
            problems.append("BILLING_PROVIDER=stripe needs STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET")
        if self.BILLING_PROVIDER == "razorpay" and not (
            self.RAZORPAY_KEY_ID and self.RAZORPAY_KEY_SECRET and self.RAZORPAY_WEBHOOK_SECRET
        ):
            problems.append("BILLING_PROVIDER=razorpay needs RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET")
        if self.SMTP_HOST and not self.EMAIL_FROM:
            problems.append("SMTP_HOST is set but EMAIL_FROM is empty")
        if self.LLM_PROVIDER == "live" and not self.LLM_API_KEY:
            problems.append("LLM_PROVIDER=live needs LLM_API_KEY")
        if self.EMBEDDING_PROVIDER == "gemini" and not self.GEMINI_API_KEY:
            problems.append("EMBEDDING_PROVIDER=gemini needs GEMINI_API_KEY")
        if self.is_production:
            if len(self.JWT_SECRET_KEY) < 32 or self.JWT_SECRET_KEY == DEV_SECRET or "change-this" in self.JWT_SECRET_KEY:
                problems.append("JWT_SECRET_KEY must be a random value of at least 32 characters (openssl rand -hex 32)")
            if self.CRAWLER_ALLOW_PRIVATE:
                problems.append("CRAWLER_ALLOW_PRIVATE must be off in production")
            if self.EMBEDDING_PROVIDER == "hash":
                problems.append("EMBEDDING_PROVIDER=hash is only for tests")
            if self.BILLING_PROVIDER == "test":
                problems.append("BILLING_PROVIDER=test is not allowed in production")
        if problems:
            raise ValueError("; ".join(problems))
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
