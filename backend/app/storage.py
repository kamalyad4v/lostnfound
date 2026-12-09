import hashlib
import io
from pathlib import Path
import time
import uuid

from fastapi import HTTPException, UploadFile, status
import httpx
from PIL import Image, ImageDraw, ImageFont

from app.config import get_settings

settings = get_settings()

ALLOWED_MIME_TYPES = {"image/jpeg", "image/png", "image/webp"}
ALLOWED_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}
MAX_FILE_BYTES = 5 * 1024 * 1024  # 5 MB
MAX_FILES_PER_ITEM = 4
MAX_DIMENSION = 1600


def ensure_upload_dir() -> Path:
    path = Path(settings.UPLOAD_DIR).resolve()
    path.mkdir(parents=True, exist_ok=True)
    return path


def ensure_outbox_dir() -> Path:
    path = Path(settings.OUTBOX_DIR).resolve()
    path.mkdir(parents=True, exist_ok=True)
    return path


def cloudinary_configured() -> bool:
    s = get_settings()
    if s.TESTING or not s.CLOUDINARY_CLOUD_NAME.strip():
        return False
    has_signed = bool(s.CLOUDINARY_API_KEY.strip() and s.CLOUDINARY_API_SECRET.strip())
    has_unsigned = bool(s.CLOUDINARY_UPLOAD_PRESET.strip())
    return has_signed or has_unsigned


def _sign_cloudinary(params: dict[str, str], api_secret: str) -> str:
    sorted_items = "&".join(f"{k}={v}" for k, v in sorted(params.items()) if v)
    return hashlib.sha1(f"{sorted_items}{api_secret}".encode("utf-8")).hexdigest()


async def upload_bytes_to_cloudinary(
    raw_bytes: bytes,
    filename: str,
    mime_type: str,
    subfolder: str = "items",
) -> str:
    """Upload sanitized image bytes to Cloudinary and return secure_url."""
    s = get_settings()
    cloud = s.CLOUDINARY_CLOUD_NAME.strip()
    folder = f"{s.CLOUDINARY_FOLDER.strip('/')}/{subfolder}".strip("/")
    url = f"https://api.cloudinary.com/v1_1/{cloud}/image/upload"

    data: dict[str, str] = {"folder": folder}
    if s.CLOUDINARY_API_KEY.strip() and s.CLOUDINARY_API_SECRET.strip():
        ts = str(int(time.time()))
        data["timestamp"] = ts
        data["api_key"] = s.CLOUDINARY_API_KEY.strip()
        data["signature"] = _sign_cloudinary(
            {"folder": folder, "timestamp": ts},
            s.CLOUDINARY_API_SECRET.strip(),
        )
    elif s.CLOUDINARY_UPLOAD_PRESET.strip():
        data["upload_preset"] = s.CLOUDINARY_UPLOAD_PRESET.strip()

    async with httpx.AsyncClient(timeout=25.0) as client:
        resp = await client.post(
            url,
            data=data,
            files={"file": (filename, raw_bytes, mime_type)},
        )
    if resp.status_code >= 400:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail={
                "error": {
                    "code": "CLOUDINARY_UPLOAD_FAILED",
                    "message": f"Cloudinary upload failed ({resp.status_code}): {resp.text[:200]}",
                }
            },
        )
    payload = resp.json()
    return str(payload["secure_url"])


async def save_validated_image(file: UploadFile, subdir: str = "") -> str:
    """Validate an uploaded image by content, strip EXIF, resize, and store in Cloudinary or local disk."""
    raw = await file.read()
    if len(raw) > MAX_FILE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "error": {
                    "code": "FILE_TOO_LARGE",
                    "message": f"Image '{file.filename}' exceeds the 5 MB limit.",
                }
            },
        )
    if file.content_type and file.content_type.lower() not in ALLOWED_MIME_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "error": {
                    "code": "INVALID_FILE_TYPE",
                    "message": "Only JPG, PNG, and WebP images are allowed.",
                }
            },
        )

    try:
        with Image.open(io.BytesIO(raw)) as img:
            img.verify()
        with Image.open(io.BytesIO(raw)) as img:
            fmt = (img.format or "").upper()
            if fmt not in {"JPEG", "PNG", "WEBP"}:
                raise ValueError("Unsupported image format")
            mode = "RGBA" if fmt in {"PNG", "WEBP"} and img.mode in {"RGBA", "LA", "P"} else "RGB"
            converted = img.convert(mode)
            converted.thumbnail((MAX_DIMENSION, MAX_DIMENSION), Image.Resampling.LANCZOS)

            ext = ".png" if mode == "RGBA" else ".jpg"
            mime = "image/png" if mode == "RGBA" else "image/jpeg"
            filename = f"{uuid.uuid4().hex}{ext}"

            buf = io.BytesIO()
            if ext == ".png":
                converted.save(buf, format="PNG", optimize=True)
            else:
                converted.save(buf, format="JPEG", quality=88, optimize=True)
            clean_bytes = buf.getvalue()
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "error": {
                    "code": "CORRUPT_IMAGE",
                    "message": f"Could not process image '{file.filename}': invalid or corrupt file.",
                }
            },
        ) from exc

    if cloudinary_configured():
        try:
            return await upload_bytes_to_cloudinary(clean_bytes, filename, mime, subfolder=subdir or "items")
        except Exception as exc:
            print(f"[storage] Cloudinary upload failed, falling back to local disk: {exc}")

    base_dir = ensure_upload_dir()
    target_dir = base_dir / subdir if subdir else base_dir
    target_dir.mkdir(parents=True, exist_ok=True)
    out_path = target_dir / filename
    out_path.write_bytes(clean_bytes)

    rel = f"{subdir}/{filename}" if subdir else filename
    return f"/uploads/{rel}"


def generate_seed_illustration(
    filename: str,
    title: str,
    category: str,
    color_hex: str,
    accent_hex: str = "#F2A541",
    label: str = "",
) -> str:
    """Create a clean PNG illustration locally (and upload to Cloudinary if configured)."""
    upload_dir = ensure_upload_dir() / "seed"
    upload_dir.mkdir(parents=True, exist_ok=True)
    out_path = upload_dir / filename

    w, h = 640, 480
    img = Image.new("RGB", (w, h), "#F3F6FA")
    draw = ImageDraw.Draw(img)

    draw.ellipse([130, 50, 510, 430], fill="#E6EEF5")
    draw.ellipse([180, 100, 460, 380], fill="#FFFFFF", outline="#D5E0EB", width=3)

    cat = category.lower()
    if cat == "wallet":
        draw.rounded_rectangle([225, 175, 415, 305], radius=18, fill=color_hex, outline="#14213D", width=4)
        draw.line([225, 215, 415, 215], fill=accent_hex, width=4)
        draw.rounded_rectangle([365, 228, 422, 262], radius=8, fill=accent_hex, outline="#14213D", width=3)
    elif cat == "earphones":
        draw.rounded_rectangle([245, 165, 395, 315], radius=38, fill=color_hex, outline="#14213D", width=4)
        draw.line([245, 225, 395, 225], fill="#94A3B8", width=3)
        draw.ellipse([306, 250, 334, 278], fill=accent_hex)
    elif cat == "calculator":
        draw.rounded_rectangle([245, 130, 395, 350], radius=16, fill=color_hex, outline="#14213D", width=4)
        draw.rounded_rectangle([265, 150, 375, 200], radius=6, fill="#DDF1F2", outline="#14213D", width=2)
        for row in range(3):
            for col in range(4):
                bx = 266 + col * 28
                by = 220 + row * 34
                draw.rounded_rectangle([bx, by, bx + 20, by + 22], radius=4, fill="#CBD5E1")
    elif cat == "bag":
        draw.arc([275, 120, 365, 195], 180, 360, fill="#14213D", width=6)
        draw.rounded_rectangle([230, 160, 410, 345], radius=28, fill=color_hex, outline="#14213D", width=4)
        draw.rounded_rectangle([255, 240, 385, 325], radius=14, fill="#1E3A5F", outline=accent_hex, width=3)
    elif cat == "bottle":
        draw.rounded_rectangle([292, 120, 348, 155], radius=6, fill="#14213D")
        draw.rounded_rectangle([272, 155, 368, 350], radius=24, fill=color_hex, outline="#14213D", width=4)
        draw.rectangle([272, 220, 368, 255], fill=accent_hex)
    elif cat == "keys":
        draw.ellipse([235, 185, 315, 265], outline="#14213D", width=8)
        draw.rounded_rectangle([305, 205, 405, 250], radius=12, fill=color_hex, outline="#14213D", width=4)
        draw.rectangle([380, 250, 395, 310], fill="#94A3B8", outline="#14213D", width=2)
    elif cat == "charger":
        draw.rounded_rectangle([255, 175, 385, 290], radius=16, fill=color_hex, outline="#14213D", width=4)
        draw.rectangle([235, 210, 255, 225], fill="#64748B")
        draw.rectangle([235, 240, 255, 255], fill="#64748B")
        draw.arc([350, 230, 430, 330], 270, 90, fill="#14213D", width=5)
    else:
        draw.rounded_rectangle([230, 165, 410, 320], radius=22, fill=color_hex, outline="#14213D", width=4)
        draw.ellipse([295, 218, 345, 268], fill=accent_hex)

    font = ImageFont.load_default()
    caption = label or f"{category.upper()} • {title[:30]}"
    draw.rounded_rectangle([140, 405, 500, 445], radius=20, fill="#14213D")
    draw.text((168, 419), caption[:42], fill="#FFFFFF", font=font)

    img.save(out_path, format="PNG", optimize=True)
    if cloudinary_configured():
        try:
            s = get_settings()
            cloud = s.CLOUDINARY_CLOUD_NAME.strip()
            folder = f"{s.CLOUDINARY_FOLDER.strip('/')}/seed".strip("/")
            url = f"https://api.cloudinary.com/v1_1/{cloud}/image/upload"
            data: dict[str, str] = {"folder": folder}
            if s.CLOUDINARY_API_KEY.strip() and s.CLOUDINARY_API_SECRET.strip():
                ts = str(int(time.time()))
                data["timestamp"] = ts
                data["api_key"] = s.CLOUDINARY_API_KEY.strip()
                data["signature"] = _sign_cloudinary(
                    {"folder": folder, "timestamp": ts},
                    s.CLOUDINARY_API_SECRET.strip(),
                )
            elif s.CLOUDINARY_UPLOAD_PRESET.strip():
                data["upload_preset"] = s.CLOUDINARY_UPLOAD_PRESET.strip()
            resp = httpx.post(
                url,
                data=data,
                files={"file": (filename, out_path.read_bytes(), "image/png")},
                timeout=20.0,
            )
            if resp.status_code < 400:
                return str(resp.json()["secure_url"])
        except Exception as exc:
            print(f"[storage] Cloudinary seed upload failed, using local path: {exc}")
    return f"/uploads/seed/{filename}"
