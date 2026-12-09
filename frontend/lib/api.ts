import { API_BASE } from "./constants";

export class ApiError extends Error {
  code: string;
  status: number;

  constructor(message: string, code = "API_ERROR", status = 500) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const url = path.startsWith("http") ? path : `${API_BASE}${path.startsWith("/") ? path : `/${path}`}`;
  const isFormData = typeof FormData !== "undefined" && init.body instanceof FormData;

  const headers = new Headers(init.headers);
  if (!isFormData && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(url, {
    ...init,
    headers,
    credentials: "include",
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    let code = "HTTP_ERROR";
    try {
      const data = await res.json();
      if (data?.error?.message) {
        message = data.error.message;
        code = data.error.code || code;
      } else if (data?.detail?.error?.message) {
        message = data.detail.error.message;
        code = data.detail.error.code || code;
      } else if (typeof data?.detail === "string") {
        message = data.detail;
      }
    } catch {
      // ignore json parse errors
    }
    throw new ApiError(message, code, res.status);
  }

  if (res.status === 204) {
    return {} as T;
  }
  return (await res.json()) as T;
}
