from collections.abc import Generator
import ssl
from typing import Any
import urllib.parse

from sqlalchemy import create_engine
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.pool import NullPool

from app.config import get_settings


def _psycopg2_available() -> bool:
    try:
        import psycopg2  # noqa: F401

        return True
    except Exception:
        return False


def _psycopg_available() -> bool:
    try:
        import psycopg  # noqa: F401

        return True
    except Exception:
        return False


def _prepare_engine_args(raw_url: str) -> tuple[str, dict[str, Any]]:
    """Build SQLAlchemy URL and connect_args for SQLite or Neon Lakebase Postgres."""
    if raw_url.startswith("sqlite"):
        return raw_url, {"check_same_thread": False}

    normalized = raw_url
    if normalized.startswith("postgres://"):
        normalized = "postgresql://" + normalized[len("postgres://") :]

    if _psycopg2_available():
        if normalized.startswith("postgresql://"):
            normalized = "postgresql+psycopg2://" + normalized[len("postgresql://") :]
        return normalized, {"connect_timeout": 15}

    if _psycopg_available():
        if normalized.startswith("postgresql://"):
            normalized = "postgresql+psycopg://" + normalized[len("postgresql://") :]
        return normalized, {}

    parsed = urllib.parse.urlparse(normalized)
    clean_url = urllib.parse.urlunparse(("postgresql+pg8000", parsed.netloc, parsed.path, "", "", ""))
    return clean_url, {"ssl_context": ssl.create_default_context()}


def build_engine(raw_url: str) -> Engine:
    url, connect_args = _prepare_engine_args(raw_url)
    if url.startswith("sqlite"):
        return create_engine(url, connect_args=connect_args, future=True)
    if "pg8000" in url:
        return create_engine(url, connect_args=connect_args, poolclass=NullPool, future=True)
    return create_engine(
        url,
        connect_args=connect_args,
        pool_pre_ping=True,
        pool_recycle=180,
        pool_size=5,
        max_overflow=10,
        future=True,
    )


settings = get_settings()
engine = build_engine(settings.DATABASE_URL)
ddl_engine = build_engine(settings.DATABASE_URL_UNPOOLED or settings.DATABASE_URL)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)


class Base(DeclarativeBase):
    """Base SQLAlchemy declarative class."""


def init_db() -> None:
    """Create all database tables using the direct (unpooled) connection when configured."""
    from app import models  # noqa: F401

    Base.metadata.create_all(bind=ddl_engine)


def get_db() -> Generator[Session, None, None]:
    """Yield a database session per request."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
