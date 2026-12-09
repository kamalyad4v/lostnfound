from functools import lru_cache
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent.parent
ROOT_DIR = BASE_DIR.parent


class Settings(BaseSettings):
    """Application settings loaded from environment variables or .env file."""

    BRAND_NAME: str = "Reunite AI"
    SECRET_KEY: str = "reunite-ai-dev-secret-change-me-in-production"
    DATABASE_URL: str = f"sqlite:///{(BASE_DIR / 'reunite.db').as_posix()}"
    DATABASE_URL_UNPOOLED: str = ""
    NEON_BRANCH: str = ""
    NEON_BRANCH_ID: str = ""
    NEON_AI_GATEWAY_BASE_URL: str = ""
    NEON_AI_GATEWAY_TOKEN: str = ""
    CLOUDINARY_CLOUD_NAME: str = ""
    CLOUDINARY_API_KEY: str = ""
    CLOUDINARY_API_SECRET: str = ""
    CLOUDINARY_UPLOAD_PRESET: str = ""
    CLOUDINARY_FOLDER: str = "reunite-ai"
    FRONTEND_ORIGIN: str = "http://localhost:3000"
    UPLOAD_DIR: str = str(BASE_DIR / "uploads")
    OUTBOX_DIR: str = str(BASE_DIR / "outbox")
    COOKIE_SECURE: bool = False

    GEMINI_API_KEY: str = ""
    GEMINI_MODEL_FAST: str = "gemini-2.5-flash"
    GEMINI_MODEL_PRO: str = "gemini-3.8-flash"
    GEMINI_EMBED_MODEL: str = "gemini-embedding-001"
    LOST_AND_FOUND_MOCK: bool = True

    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24 * 7  # 7 days
    TESTING: bool = False

    model_config = SettingsConfigDict(
        env_file=[str(ROOT_DIR / ".env"), str(BASE_DIR / ".env")],
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def mock_mode(self) -> bool:
        """Return True when offline deterministic mock AI should be used."""
        return self.LOST_AND_FOUND_MOCK or not bool(self.GEMINI_API_KEY.strip())


@lru_cache
def get_settings() -> Settings:
    return Settings()
