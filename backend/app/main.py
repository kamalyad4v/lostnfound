from contextlib import asynccontextmanager
from pathlib import Path
from typing import AsyncGenerator

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse

from sqlalchemy import text

from app.ai.gemini_client import gemini_client
from app.config import get_settings
from app.db import SessionLocal, init_db
from app.routers import admin, auth, items, matches, notifications, reports, stats, users, verification
from app.storage import ensure_outbox_dir, ensure_upload_dir

settings = get_settings()


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncGenerator[None, None]:
    init_db()
    ensure_upload_dir()
    ensure_outbox_dir()
    yield


app = FastAPI(title=f"{settings.BRAND_NAME} API", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.FRONTEND_ORIGIN, "http://127.0.0.1:3000", "http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(HTTPException)
async def custom_http_exception_handler(_: Request, exc: HTTPException) -> JSONResponse:
    detail = exc.detail
    if isinstance(detail, dict) and "error" in detail:
        return JSONResponse(status_code=exc.status_code, content=detail)
    return JSONResponse(
        status_code=exc.status_code,
        content={"error": {"code": "HTTP_ERROR", "message": str(detail)}},
    )


@app.get("/api/health")
def health_check() -> dict[str, object]:
    db_ok = False
    db_dialect = "unknown"
    try:
        db = SessionLocal()
        try:
            db.execute(text("SELECT 1"))
            db_ok = True
            db_dialect = db.bind.dialect.name if db.bind else "unknown"
        finally:
            db.close()
    except Exception:
        db_ok = False

    return {
        "status": "ok" if db_ok else "degraded",
        "brand": settings.BRAND_NAME,
        "mock_mode": settings.mock_mode,
        "database": {"connected": db_ok, "dialect": db_dialect, "branch": settings.NEON_BRANCH or None},
        "ai_gateway": gemini_client.check_neon_gateway_status(),
    }


@app.get("/uploads/{file_path:path}")
def serve_upload(file_path: str) -> FileResponse:
    """Safely serve uploaded or seed images from UPLOAD_DIR without directory traversal."""
    base = ensure_upload_dir().resolve()
    target = (base / file_path).resolve()
    if not str(target).startswith(str(base)) or not target.is_file():
        raise HTTPException(status_code=404, detail={"error": {"code": "FILE_NOT_FOUND", "message": "Image not found."}})
    return FileResponse(target)


app.include_router(auth.router)
app.include_router(users.router)
app.include_router(items.router)
app.include_router(reports.router)
app.include_router(matches.router)
app.include_router(verification.router)
app.include_router(notifications.router)
app.include_router(admin.router)
app.include_router(stats.router)
