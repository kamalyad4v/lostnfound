import asyncio
import hashlib
import io
import json
from pathlib import Path
import time
from typing import Any, Callable, TypeVar

import httpx
from PIL import Image
from pydantic import BaseModel

from app.ai.mock_client import mock_embed_text
from app.config import get_settings

T = TypeVar("T", bound=BaseModel)


class GeminiClientWrapper:
    """Resilient wrapper routing via Neon AI Gateway (if funded) or direct Gemini API, with mock fallback."""

    def __init__(self) -> None:
        self._settings = get_settings()
        self._semaphores: dict[int, asyncio.Semaphore] = {}
        self._cache: dict[str, Any] = {}
        self.last_used_mock: bool = self._settings.mock_mode
        self.last_provider: str = "mock" if self._settings.mock_mode else "uninitialized"
        self._gateway_blocked_until: float = 0.0
        self._pro_blocked_until: float = 0.0

    def _get_semaphore(self) -> asyncio.Semaphore:
        loop = asyncio.get_running_loop()
        lid = id(loop)
        sem = self._semaphores.get(lid)
        if sem is None:
            sem = asyncio.Semaphore(3)
            self._semaphores[lid] = sem
        return sem

    def _has_neon_gateway(self) -> bool:
        s = get_settings()
        return bool(s.NEON_AI_GATEWAY_BASE_URL.strip() and s.NEON_AI_GATEWAY_TOKEN.strip())

    def _get_clients(self) -> list[tuple[str, Any]]:
        """Return ordered list of (provider_name, genai.Client) to try."""
        from google import genai
        from google.genai import types

        s = get_settings()
        clients: list[tuple[str, Any]] = []
        if self._has_neon_gateway() and time.monotonic() >= self._gateway_blocked_until:
            gw_base = f"{s.NEON_AI_GATEWAY_BASE_URL.rstrip('/')}/gemini"
            clients.append(
                (
                    "neon_ai_gateway",
                    genai.Client(
                        api_key=s.NEON_AI_GATEWAY_TOKEN,
                        http_options=types.HttpOptions(base_url=gw_base),
                    ),
                )
            )
        if s.GEMINI_API_KEY.strip():
            clients.append(("gemini_direct", genai.Client(api_key=s.GEMINI_API_KEY)))
        return clients

    def check_neon_gateway_status(self) -> dict[str, Any]:
        """Query Neon AI Gateway /v1/models to inspect branch availability and enabled models."""
        s = get_settings()
        if not self._has_neon_gateway():
            return {"configured": False, "reachable": False, "enabled_models": 0, "total_models": 0}
        try:
            resp = httpx.get(
                f"{s.NEON_AI_GATEWAY_BASE_URL.rstrip('/')}/v1/models",
                headers={"Authorization": f"Bearer {s.NEON_AI_GATEWAY_TOKEN}"},
                timeout=8.0,
            )
            data = resp.json() if resp.status_code == 200 else {}
            models = data.get("data", [])
            enabled = [m for m in models if m.get("enabled")]
            reason = models[0].get("unavailable_reason") if models and not enabled else None
            return {
                "configured": True,
                "reachable": resp.status_code == 200,
                "status_code": resp.status_code,
                "total_models": len(models),
                "enabled_models": len(enabled),
                "unavailable_reason": reason,
            }
        except Exception as exc:
            return {"configured": True, "reachable": False, "error": str(exc)}

    def _hash_key(self, namespace: str, payload: Any) -> str:
        raw = f"{namespace}:{json.dumps(payload, sort_keys=True, default=str)}"
        return hashlib.sha256(raw.encode("utf-8")).hexdigest()

    def _load_resized_image_parts(self, photo_paths: list[str]) -> list[Any]:
        from google.genai import types

        parts: list[Any] = []
        base = Path(__file__).resolve().parent.parent.parent
        for rel in photo_paths[:3]:
            try:
                if rel.startswith("http://") or rel.startswith("https://"):
                    resp = httpx.get(rel, timeout=10.0)
                    if resp.status_code != 200:
                        continue
                    raw_stream: Any = io.BytesIO(resp.content)
                else:
                    p = Path(rel.lstrip("/"))
                    if not p.exists():
                        p = base / rel.lstrip("/")
                    if not p.exists():
                        continue
                    raw_stream = p
                with Image.open(raw_stream) as img:
                    rgb = img.convert("RGB")
                    rgb.thumbnail((1280, 1280), Image.Resampling.LANCZOS)
                    buf = io.BytesIO()
                    rgb.save(buf, format="JPEG", quality=85)
                    parts.append(types.Part.from_bytes(data=buf.getvalue(), mime_type="image/jpeg"))
            except Exception:
                continue
        return parts

    async def generate_structured(
        self,
        *,
        namespace: str,
        model_tier: str,
        system_prompt: str,
        user_prompt: str,
        schema: type[T],
        fallback_fn: Callable[[], T],
        photo_paths: list[str] | None = None,
        labeled_photos: list[tuple[str, list[str]]] | None = None,
    ) -> T:
        """Call Neon AI Gateway / Gemini for schema-validated JSON, falling back cleanly."""
        settings = get_settings()
        cache_key = self._hash_key(
            namespace,
            {
                "tier": model_tier,
                "prompt": user_prompt,
                "photos": photo_paths or [],
                "labeled_photos": labeled_photos or [],
                "mock": settings.mock_mode,
            },
        )
        if cache_key in self._cache:
            return self._cache[cache_key]

        if settings.mock_mode:
            self.last_used_mock = True
            self.last_provider = "mock"
            res = fallback_fn()
            self._cache[cache_key] = res
            return res

        candidate_models: list[str] = []
        if model_tier == "pro" and time.monotonic() >= self._pro_blocked_until:
            candidate_models.append(settings.GEMINI_MODEL_PRO)
        if settings.GEMINI_MODEL_FAST not in candidate_models:
            candidate_models.append(settings.GEMINI_MODEL_FAST)

        image_parts: list[Any] = []
        if labeled_photos:
            for label, paths in labeled_photos:
                loaded = self._load_resized_image_parts(paths)
                if loaded:
                    image_parts.append(label)
                    image_parts.extend(loaded)
        elif photo_paths:
            image_parts = self._load_resized_image_parts(photo_paths)

        async with self._get_semaphore():
            for provider_name, client in self._get_clients():
                for model_id in candidate_models:
                    for attempt in range(2):
                        try:
                            result = await asyncio.wait_for(
                                asyncio.to_thread(
                                    self._sync_generate,
                                    client,
                                    model_id,
                                    system_prompt,
                                    user_prompt,
                                    image_parts,
                                    schema,
                                ),
                                timeout=25.0,
                            )
                            self.last_used_mock = False
                            self.last_provider = provider_name
                            self._cache[cache_key] = result
                            return result
                        except Exception as exc:
                            msg = str(exc).lower()
                            if provider_name == "neon_ai_gateway" and ("403" in msg or "paid_plan_required" in msg):
                                # Cache gateway cooldown for 60s when credits are not yet enabled
                                self._gateway_blocked_until = time.monotonic() + 60.0
                                break
                            if (
                                model_id == settings.GEMINI_MODEL_PRO
                                and ("429" in msg or "resource_exhausted" in msg or "404" in msg or "not_found" in msg)
                            ):
                                # Pro tier quota exhausted or unavailable; fall back immediately to fast model
                                self._pro_blocked_until = time.monotonic() + 300.0
                                break
                            if attempt == 0:
                                await asyncio.sleep(0.5)
                    if provider_name == "neon_ai_gateway" and time.monotonic() < self._gateway_blocked_until:
                        break

        self.last_used_mock = True
        self.last_provider = "mock"
        res = fallback_fn()
        self._cache[cache_key] = res
        return res

    def _sync_generate(
        self,
        client: Any,
        model_id: str,
        system_prompt: str,
        user_prompt: str,
        image_parts: list[Any],
        schema: type[T],
    ) -> T:
        from google.genai import types

        contents: list[Any] = [user_prompt, *image_parts]
        config = types.GenerateContentConfig(
            system_instruction=system_prompt,
            response_mime_type="application/json",
            response_schema=schema,
            temperature=0.1,
        )
        response = client.models.generate_content(
            model=model_id,
            contents=contents,
            config=config,
        )
        raw_text = (response.text or "").strip()
        try:
            return schema.model_validate_json(raw_text)
        except Exception:
            for _ in range(2):
                fix_resp = client.models.generate_content(
                    model=get_settings().GEMINI_MODEL_FAST,
                    contents=(
                        "Fix this malformed JSON to strictly match the required schema. "
                        f"Return JSON only:\n<raw>{raw_text}</raw>"
                    ),
                    config=types.GenerateContentConfig(
                        response_mime_type="application/json",
                        response_schema=schema,
                        temperature=0.0,
                    ),
                )
                raw_text = (fix_resp.text or "").strip()
                try:
                    return schema.model_validate_json(raw_text)
                except Exception:
                    continue
            raise ValueError("Invalid JSON after repair retries")

    async def embed_text(self, text: str) -> list[float]:
        settings = get_settings()
        cache_key = self._hash_key("embed_text", {"text": text, "mock": settings.mock_mode})
        if cache_key in self._cache:
            return self._cache[cache_key]

        if settings.mock_mode:
            vec = mock_embed_text(text)
            self._cache[cache_key] = vec
            return vec

        async with self._get_semaphore():
            for provider_name, client in self._get_clients():
                for attempt in range(2):
                    try:
                        vec = await asyncio.wait_for(
                            asyncio.to_thread(
                                self._sync_embed,
                                client,
                                settings.GEMINI_EMBED_MODEL,
                                text,
                            ),
                            timeout=20.0,
                        )
                        self._cache[cache_key] = vec
                        return vec
                    except Exception as exc:
                        msg = str(exc).lower()
                        if provider_name == "neon_ai_gateway" and ("403" in msg or "paid_plan_required" in msg):
                            self._gateway_blocked_until = time.monotonic() + 60.0
                            break
                        if attempt == 0:
                            await asyncio.sleep(0.5)

        vec = mock_embed_text(text)
        self._cache[cache_key] = vec
        return vec

    def _sync_embed(self, client: Any, model_id: str, text: str) -> list[float]:
        from google.genai import types

        resp = client.models.embed_content(
            model=model_id,
            contents=text,
            config=types.EmbedContentConfig(output_dimensionality=128),
        )
        return [float(v) for v in resp.embeddings[0].values]


gemini_client = GeminiClientWrapper()
