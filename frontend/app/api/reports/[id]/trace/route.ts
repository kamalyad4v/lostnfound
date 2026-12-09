import { NextRequest } from "next/server";
import { executePipelineForItem } from "@/lib/server/ai/pipeline";
import { traceBus, type TraceEvent } from "@/lib/server/ai/trace";
import { dbQueryOne } from "@/lib/server/db";
import { apiError } from "@/lib/server/security";
import type { DbItem } from "@/lib/server/serializers";

export const runtime = "nodejs";
export const maxDuration = 60;

function formatSse(evt: TraceEvent): string {
  return `event: ${evt.event}\ndata: ${JSON.stringify(evt)}\n\n`;
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const item = await dbQueryOne<DbItem>("SELECT id, status FROM items WHERE id = $1", [id]);
  if (!item) {
    return apiError(404, "REPORT_NOT_FOUND", "Report not found.");
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      const send = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          closed = true;
        }
      };

      // Replay existing buffered events first
      const history = traceBus.getHistory(id);
      for (const evt of history) {
        send(formatSse(evt));
      }

      if (item.status !== "processing" && traceBus.isCompleted(id)) {
        controller.close();
        return;
      }

      const unsubscribe = traceBus.subscribe(id, (evt) => {
        send(formatSse(evt));
        if (evt.event === "pipeline.completed") {
          unsubscribe();
          if (!closed) {
            closed = true;
            controller.close();
          }
        }
      });

      // Vercel-safe guarantee: if still processing & not yet finished, run/await the pipeline inside this stream
      if (item.status === "processing" || !traceBus.isCompleted(id)) {
        try {
          if (item.status === "processing") {
            await executePipelineForItem(id, { emitTrace: true });
          } else if (history.length === 0) {
            send(
              formatSse({
                event: "pipeline.completed",
                agent: "pipeline",
                status: "done",
                summary: `Report ready (${item.status})`,
                payload: { status: item.status },
              })
            );
          }
        } catch (err) {
          send(
            formatSse({
              event: "pipeline.completed",
              agent: "pipeline",
              status: "error",
              summary: String(err),
              payload: { error: String(err) },
            })
          );
        } finally {
          unsubscribe();
          if (!closed) {
            closed = true;
            controller.close();
          }
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
