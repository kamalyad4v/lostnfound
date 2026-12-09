export interface TraceEvent {
  event: string;
  agent: string;
  status: string;
  started_at?: string;
  duration_ms?: number | null;
  summary?: string;
  payload?: Record<string, unknown>;
}

type Subscriber = (evt: TraceEvent) => void;

class ReportTraceBus {
  private history = new Map<string, TraceEvent[]>();
  private subscribers = new Map<string, Set<Subscriber>>();
  private completed = new Set<string>();

  emit(reportId: string, event: TraceEvent): void {
    const stamped: TraceEvent = {
      ...event,
      started_at: event.started_at || new Date().toISOString(),
    };
    const arr = this.history.get(reportId) || [];
    arr.push(stamped);
    this.history.set(reportId, arr);

    if (event.event === "pipeline.completed") {
      this.completed.add(reportId);
    }

    const subs = this.subscribers.get(reportId);
    if (subs) {
      for (const cb of subs) {
        try {
          cb(stamped);
        } catch {
          // Ignore closed SSE subscriber
        }
      }
    }
  }

  getHistory(reportId: string): TraceEvent[] {
    return this.history.get(reportId) || [];
  }

  isCompleted(reportId: string): boolean {
    return this.completed.has(reportId);
  }

  reset(reportId: string): void {
    this.history.delete(reportId);
    this.completed.delete(reportId);
  }

  subscribe(reportId: string, cb: Subscriber): () => void {
    let set = this.subscribers.get(reportId);
    if (!set) {
      set = new Set();
      this.subscribers.set(reportId, set);
    }
    set.add(cb);
    return () => {
      set?.delete(cb);
    };
  }
}

declare global {
  var __reuniteTraceBus: ReportTraceBus | undefined;
}

export const traceBus = globalThis.__reuniteTraceBus || new ReportTraceBus();
globalThis.__reuniteTraceBus = traceBus;
