import os
import sys
from pathlib import Path

import pytest

# Ensure backend/ is on sys.path and TESTING mode is active before importing app
BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ["TESTING"] = "true"
os.environ["LOST_AND_FOUND_MOCK"] = "true"
os.environ["DATABASE_URL"] = f"sqlite:///{(BACKEND_DIR / 'test_reunite.db').as_posix()}"
os.environ["DATABASE_URL_UNPOOLED"] = ""
os.environ["NEON_AI_GATEWAY_BASE_URL"] = ""
os.environ["NEON_AI_GATEWAY_TOKEN"] = ""

from app.config import get_settings  # noqa: E402
from app.db import Base, engine  # noqa: E402
from app.security import rate_limiter  # noqa: E402

get_settings.cache_clear()


@pytest.fixture(autouse=True)
def clean_db():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    rate_limiter.reset()
    yield
