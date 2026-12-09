import asyncio
from collections import defaultdict
from datetime import datetime, timezone
import json
from typing import Any, AsyncGenerator


class TraceBus:
    """In-memory per-report trace event history + live async subscribers for SSE."""

    def __init__(self) -> None:
        self._history: dict[str, list[dict[str, Any]]] = defaultdict(list)
        self._subscribers: dict[str, list[asyncio.Queue[dict[str, Any]]]] = defaultdict(list)
        self._completed: set[str] = set()

    def emit(
        self,
        report_id: str,
        *,
        event_type: str,
        agent: str,
        status: str,
        duration_ms: int | None = None,
        summary: str = "",
        payload: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        evt: dict[str, Any] = {
            "event": event_type,
            "agent": agent,
            "status": status,
            "started_at": datetime.now(timezone.utc).isoformat(),
            "duration_ms": duration_ms,
            "summary": summary,
            "payload": payload or {},
        }
        self._history[report_id].append(evt)
        if event_type == "pipeline.completed":
            self._completed.add(report_id)
        for q in list(self._subscribers.get(report_id, [])):
            q.put_nowait(evt)
        return evt

    def get_history(self, report_id: str) -> list[dict[str, Any]]:
        return list(self._history.get(report_id, []))

    def is_completed(self, report_id: str) -> bool:
        return report_id in self._completed

    async def stream(self, report_id: str) -> AsyncGenerator[str, None]:
        """Yield historical events first, then live events until pipeline.completed."""
        history = self.get_history(report_id)
        already_done = self.is_completed(report_id)

        for evt in history:
            yield f"event: {evt['event']}\ndata: {json.dumps(evt)}\n\n"

        if already_done:
            return

        q: asyncio.Queue[dict[str, Any]] = asyncio.Queue()
        self._subscribers[report_id].append(q)
        try:
            while True:
                try:
                    evt = await asyncio.wait_for(q.get(), timeout=20.0)
                    yield f"event: {evt['event']}\ndata: {json.dumps(evt)}\n\n"
                    if evt["event"] == "pipeline.completed":
                        break
                except asyncio.TimeoutError:
                    # Keep-alive SSE comment
                    yield ": keepalive\n\n"
        finally:
            if q in self._subscribers.get(report_id, []):
                self._subscribers[report_id].remove(q)


trace_bus = TraceBus()
